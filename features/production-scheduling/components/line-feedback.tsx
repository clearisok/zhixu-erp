"use client";
import { factoryDate } from "../line-board-display";
import { useState } from "react";
import { Pencil } from "lucide-react";
import { Button, Modal } from "@/components/foundation";
import { applyFeedback, dailyTotal, defaultBalance, FEEDBACK_LIMIT } from "../line-feedback";
import {
  aggregateThrough,
  dailyRate,
  holidayOn,
  onlineProgress,
  productionDays,
  registeredTotal,
  tomorrow,
  type DailyRow,
} from "../line-board-display";
import { choiceFor, LinkPanel, type Policy } from "./line-link-panel";
import { links, withFacts, returnRisk } from "../line-link";
import { pauseLabels } from "../line-plan";
import { type LinkChoice, type PauseRule, type Feedback, type Line, type Plan, type Seed } from "../line-types";
import { useFactoryDay } from "./line-production";
import "./line-feedback.css";

type Props = {
  plan: Plan;
  draft?: Plan;
  rows: Seed[];
  slot: Line;
  busy: boolean;
  error: string;
  clearError: () => void;
  close: () => void;
  save: (input: Feedback, choice?: LinkChoice) => void;
};
type Action = Feedback["action"];
type Tab = Action | "log";
const actions: [Tab, string][] = [
  ["log", "生产日报"],
  ["progress", "登记进度"],
  ["forecast", "调整预计"],
  ["pause", "暂停返排"],
  ["finish", "确认下线"],
];
const submit: Record<Action, string> = {
  start: "确认上线",
  progress: "保存进度",
  forecast: "保存预计",
  pause: "暂停并退回余量",
  finish: "完成下线",
};
const pieces = (n: number) => n.toLocaleString("zh-CN") + " 件";
const integer = (s: string) => (/^\d+$/.test(s) ? Number(s) : NaN);
const format = (d: string) => d.replaceAll("-", "/");
const later = (...d: string[]) => d.sort().at(-1)!;

function DailyList({
  days,
  edit,
  busy,
  legacy,
}: {
  days: DailyRow[];
  edit?: (date: string) => void;
  busy: boolean;
  legacy: string;
}) {
  return (
    <div className="lf-log">
      {legacy && <div className="lf-legacy">{format(legacy)} 及以前仅有累计记录</div>}
      <table aria-label="生产日报">
        <thead>
          <tr>
            <th>日期</th>
            <th>日报数量</th>
            <th>日报依据</th>
          </tr>
        </thead>
        <tbody>
          {days.map(({ date, basis, quantity }) => {
            const day = "周" + "日一二三四五六"[new Date(date).getUTCDay()];
            return (
              <tr key={date} data-basis={basis}>
                <td>
                  <time dateTime={date}>{format(date)}</time>
                  <span>{day}</span>
                </td>
                <td>{pieces(quantity)}</td>
                <td>
                  {edit ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={
                        format(date) +
                        " " +
                        basis +
                        "，" +
                        (basis === "实际生产" ? "修改" : basis === "假期" ? "登记加班" : "登记") +
                        "产量"
                      }
                      onClick={() => edit(date)}
                    >
                      {basis}
                      <Pencil aria-hidden="true" size={13} />
                    </button>
                  ) : (
                    basis
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!days.length && !legacy && <p>暂无日报</p>}
    </div>
  );
}

export function LineFeedback(props: Props) {
  const { slot, clearError } = props;
  const today = useFactoryDay();
  const [view, setView] = useState<{ tab: Tab; date?: string; count?: number }>({
    tab: slot.state === "planned" ? "start" : "log",
  });
  function open(tab: Tab, date?: string, count?: number) {
    if (props.busy) return;
    clearError();
    setView({ tab, date, count });
  }
  return (
    <Dialog
      key={[slot.id, slot.lastReport, slot.completed, view.tab, view.date].join(":")}
      {...props}
      today={today}
      tab={view.tab}
      picked={view.date}
      count={view.count}
      open={open}
    />
  );
}

function Dialog({
  plan,
  draft = plan,
  rows,
  slot,
  busy,
  error,
  clearError,
  close,
  save,
  today,
  tab,
  picked,
  count,
  open,
}: Props & {
  today: string;
  tab: Tab;
  picked?: string;
  count?: number;
  open: (tab: Tab, date?: string, count?: number) => void;
}) {
  const row = rows.find((r) => r.j === slot.order);
  const archived = slot.state === "done" || slot.state === "paused";
  const starting = tab === "start";
  const progress = tab === "progress",
    forecast = tab === "forecast",
    pause = tab === "pause",
    finish = tab === "finish";
  const closing = pause || finish;
  const total = slot.original ?? slot.q;
  const begin = slot.actualStart || slot.start;
  const legacy = aggregateThrough(slot);
  const days = productionDays(slot, today);
  const current = onlineProgress(slot, today);
  const minimum = progress
    ? later(begin, legacy ? tomorrow(legacy) : "")
    : forecast
      ? begin
      : plan.slots.reduce(
          (day, x) => {
            if (x.group !== slot.group || (x.state !== "paused" && x.state !== "done")) return day;
            return later(day, x.actualEnd || x.end);
          },
          later(slot.actualStart || factoryDate(), slot.lastReport || "", slot.releaseDate || ""),
        );
  const maximum = today < FEEDBACK_LIMIT ? today : FEEDBACK_LIMIT;
  const weekday = new Date(today).getUTCDay() === 0 ? new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10) : today;
  const [date, setDate] = useState(picked || later(minimum, weekday <= FEEDBACK_LIMIT ? weekday : ""));
  const [amount, setAmount] = useState(count === undefined ? "" : String(count));
  const [acceptShort, setAcceptShort] = useState(false);
  const [confirmedBy, setConfirmedBy] = useState("");
  const [cumulative, setCumulative] = useState(false);
  const [daily, setDaily] = useState(String(dailyRate(slot, date)));
  const [end, setEnd] = useState("");
  const [policy, choose] = useState<Policy>("keep");
  const [adopt, setAdopt] = useState(false);
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<PauseRule["kind"]>("rush");
  const [resume, setResume] = useState("");
  const rushOptions = plan.slots.filter(
    (x) =>
      x.group === slot.group &&
      x.state === "planned" &&
      x.order !== slot.order &&
      draft.slots.some((y) => y.id === x.id && y.group === x.group),
  );
  const [rushId, setRush] = useState(rushOptions[0]?.id || 0);
  const pauseRule: PauseRule = { kind, ...(resume ? { resume } : {}), ...(kind === "rush" && rushId ? { rushId } : {}) };
  const pauseReason = kind === "other" ? reason : pauseLabels[kind];
  const [differenceReason, setDifferenceReason] = useState("");
  const [overtime, setOvertime] = useState(false);
  const [holiday, setHoliday] = useState(false);
  const fallback = row ? defaultBalance(row) : "";
  const [details, setDetails] = useState(fallback);
  const [replace, setReplace] = useState<Feedback>();
  const prior = slot.actualByDate?.[date];
  const off = progress && prior === undefined && holidayOn(slot, date);
  const counts = registeredTotal(slot, date, today);
  const priorDays = Object.entries(slot.actualByDate ?? {}).reduce((n, [d, q]) => n + (d < date ? q : 0), 0);
  const aggregate = slot.completed - Object.values(slot.actualByDate ?? {}).reduce((n, q) => n + q, 0);
  const previous = aggregate + priorDays;
  // A cumulative number cannot identify today's output if an earlier day
  // is unreported. Never turn the missing production into a single day's fact.
  const gap =
    progress && cumulative && date
      ? productionDays({ ...slot, end: date }, date < today ? date : today).find((d) => d.date < date && d.basis === "预计日产")
      : undefined;
  const output = holiday ? 0 : integer(amount) - (cumulative ? previous : 0);
  const completed = progress ? dailyTotal(slot, date, output) : closing ? integer(amount) : slot.completed;
  const remaining = total - completed;
  const partial = finish && Number.isSafeInteger(completed) && remaining > 0 && completed >= 0;
  const short = partial && completed > 0 && acceptShort;
  const difference = completed - counts.registered;
  const mismatch = closing && Number.isSafeInteger(difference) && completed >= 0 && completed <= total && difference !== 0;
  const variance = (delta: number) => (delta > 0 ? "多 " : "少 ") + pieces(Math.abs(delta));
  const dayRow = days.find((d) => d.date === date);
  const input: Feedback | undefined =
    tab === "log"
      ? undefined
      : {
          id: slot.id,
          action: tab,
          date,
          completed,
          ...(progress
            ? {
                output,
                ...(prior !== undefined ? { replaceOutput: prior } : {}),
                ...(holiday ? { holiday: true } : {}),
                ...(off && overtime ? { overtime: true } : {}),
              }
            : {}),
          ...(closing ? { registered: counts.registered, ...(mismatch ? { differenceReason } : {}) } : {}),
          ...(forecast ? { daily: integer(daily), ...(end ? { end } : {}) } : {}),
          ...(pause ? { reason: pauseReason, pauseRule, details } : {}),
          ...(adopt && (progress || (forecast && !end)) ? { adopt: true } : {}),
          ...(short ? { shortClose: { reason: differenceReason, confirmedBy } } : {}),
        };
  let projected: Line | undefined;
  let issue = "";
  // Simply opening the tab must not recalculate an imported, manual finish.
  const unchanged = forecast && !adopt && integer(daily) === dailyRate(slot, date) && (!end || end === slot.end);
  const incomplete =
    unchanged ||
    !date ||
    (partial && (!short || !confirmedBy.trim() || !differenceReason.trim())) ||
    ((closing || (progress && !holiday)) && amount === "") ||
    (off && !overtime) ||
    (mismatch && !differenceReason.trim()) ||
    (forecast && !daily) ||
    (pause && (!pauseReason.trim() || (!fallback && !details.trim())));
  if (input && !archived && date > maximum) issue = "不能登记工厂今天以后的生产反馈。";
  else if (progress && minimum > maximum) issue = "没有可登记的生产日期。";
  else if (gap) issue = format(gap.date) + " 尚未登记，无法拆出当日产量。请补报或改填当日。";
  else if (closing && amount !== "" && (!Number.isSafeInteger(completed) || completed < 0 || completed > total))
    issue = "实际累计完成数量须为 0 至 " + total + " 之间的整数。";
  else if (pause && completed === total) issue = "已全部完成，请确认下线。";
  else if (input && !archived && !incomplete) {
    try {
      if (progress && cumulative && output < 0)
        throw new Error("截至当日的累计不能少于之前已登记的 " + pieces(previous) + "。");
      projected = applyFeedback(plan, rows, input, today).slots.find((x) => x.id === slot.id);
    } catch (e) {
      issue = e instanceof Error ? e.message : "请核对生产反馈。";
    }
  }
  const tentative = projected ? withFacts(draft, [projected]) : null;
  const showLinks =
    !!projected &&
    (closing || starting || projected.end !== slot.end) &&
    draft.slots.some((x) => x.group === slot.group && x.state === "planned");
  const view = showLinks && tentative ? links(tentative, rows, slot.group, policy === "smart", today) : null;
  const choice = choiceFor(view, policy);
  const noChoice = !!view && policy !== "keep" && !choice;
  const risk =
    projected && tentative && pause
      ? returnRisk(choice && view ? (policy === "smart" ? view.best.plan : view.normal.plan) : tentative, rows, projected)
      : "";
  const dateLabel = starting ? "实际上线日" : pause ? "暂停日期" : finish ? "实际下线日" : forecast ? "生效日期" : "日报日期";
  const submitForm = () => {
    if (!input || busy || !projected || issue || replace || noChoice) return;
    if (progress && prior !== undefined) setReplace(input);
    else save(input, choice);
  };
  if (replace)
    return (
      <Modal
        open
        title="覆盖实际生产记录？"
        className="line-feedback lf-confirm"
        closeDisabled={busy}
        onClose={() => setReplace(undefined)}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                clearError();
                setReplace(undefined);
              }}
            >
              返回修改
            </Button>
            <Button disabled={busy} onClick={() => save(replace, choice)}>
              确认覆盖
            </Button>
          </>
        }
      >
        <b>
          {row?.d} · {slot.group} 组 · {format(replace.date)}
        </b>
        <p>
          当日产量将从 {pieces(replace.replaceOutput!)} 改为 {pieces(replace.output!)}，登记累计完成 {pieces(replace.completed)}
          。
        </p>
        {error && (
          <p role="alert" className="lf-error">
            {error}
          </p>
        )}
      </Modal>
    );
  return (
    <Modal
      open
      title={archived ? "生产记录" : starting ? "确认上线" : "生产反馈"}
      className="line-feedback"
      onClose={close}
      closeDisabled={busy}
      onSubmit={submitForm}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={close}>
            {tab === "log" ? "关闭" : "取消"}
          </Button>
          {tab !== "log" && (
            <Button type="submit" disabled={busy || !projected || noChoice}>
              {busy ? "正在保存…" : holiday ? "保存假期" : short ? "确认短装结单" : submit[tab]}
            </Button>
          )}
        </>
      }
    >
      <section className="lf-order">
        <div>
          <strong>{row?.d || "款号待核"}</strong>
          <span>{row?.c}</span>
          <b>{slot.group} 组</b>
        </div>
        <dl>
          <div>
            <dt>排入数量</dt>
            <dd>{pieces(total)}</dd>
          </div>
          <div>
            <dt>预计日产</dt>
            <dd>{pieces(dailyRate(slot, today))}</dd>
          </div>
          <div>
            <dt>完成数量</dt>
            <dd>
              {current.estimated && <small>预计</small>}
              {pieces(current.quantity)}
            </dd>
          </div>
          <div>
            <dt>上线日期</dt>
            <dd>{format(begin)}</dd>
          </div>
          <div>
            <dt>{slot.state === "paused" ? "暂停日期" : archived ? "下线日期" : "计划下线"}</dt>
            <dd>{format(slot.actualEnd || slot.end)}</dd>
          </div>
        </dl>
      </section>
      {!archived && !starting && (
        <div className="lf-actions" aria-label="反馈操作" role="group">
          {actions.map(([kind, label]) => (
            <button
              type="button"
              key={kind}
              disabled={busy}
              aria-pressed={tab === kind}
              onClick={() => {
                if (kind !== tab) open(kind);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {archived && (
        <section className="lf-result">
          <b>
            {slot.shortClose
              ? "短装结单 · " + pieces(slot.shortClose.quantity)
              : slot.state === "done"
                ? "已下线"
                : "已暂停，退回 " + pieces(total - slot.completed)}
          </b>
          {slot.shortClose && (
            <p>
              跟单确认　{slot.shortClose.confirmedBy}　·　{slot.shortClose.reason}
            </p>
          )}
          {slot.settlement && (
            <p>
              登记 {pieces(slot.settlement.registered)}（含预计 {pieces(slot.settlement.estimated)}），实盘{" "}
              {pieces(slot.completed)}
              {slot.settlement.difference !== 0 &&
                " · " +
                  variance(slot.settlement.difference) +
                  (slot.shortClose?.reason === slot.settlement.reason ? "" : "　" + slot.settlement.reason)}
            </p>
          )}
          {slot.reason && <p>暂停原因　{slot.reason}</p>}
          {slot.details && (
            <p>
              {slot.state === "paused" ? "余量明细" : "分配明细"}　{slot.details}
            </p>
          )}
        </section>
      )}
      {tab === "log" ? (
        <DailyList days={days} busy={busy} legacy={legacy} edit={archived ? undefined : (d) => open("progress", d)} />
      ) : (
        <>
          <fieldset
            disabled={busy}
            className={"lf-fields" + (closing ? " lf-closing" : forecast ? " lf-forecast" : "")}
            onChange={() => {
              clearError();
              choose("keep");
            }}
          >
            <label className={starting ? "lf-full" : ""}>
              <span>{dateLabel}</span>
              <input
                aria-label={dateLabel}
                type="date"
                required
                min={minimum}
                max={maximum}
                value={date}
                onChange={(e) => {
                  const d = e.currentTarget.value;
                  setDate(d);
                  setAdopt(false);
                  if (finish) {
                    setAcceptShort(false);
                    setConfirmedBy("");
                    setDifferenceReason("");
                  }
                  if (progress) {
                    setAmount("");
                    setCumulative(false);
                    setOvertime(false);
                    setHoliday(false);
                  }
                  if (forecast && d) setDaily(String(dailyRate(slot, d)));
                }}
              />
            </label>
            {progress && (
              <div className="lf-quantity">
                <span>
                  <label htmlFor="lf-output">{cumulative ? "截至当日累计（件）" : "当日实际产量（件）"}</label>
                  {!holiday && !off && (
                    <button
                      type="button"
                      onClick={() => {
                        clearError();
                        setAmount("");
                        setCumulative(!cumulative);
                      }}
                    >
                      {cumulative ? "改填当日" : "改填累计"}
                    </button>
                  )}
                </span>
                <input
                  id="lf-output"
                  type="text"
                  inputMode="numeric"
                  required
                  disabled={holiday || (off && !overtime)}
                  value={holiday ? "0" : amount}
                  onChange={(e) => setAmount(e.currentTarget.value)}
                  placeholder={
                    cumulative
                      ? "之前已报 " + pieces(previous)
                      : dayRow
                        ? dayRow.basis + " " + pieces(dayRow.quantity)
                        : "填写产量"
                  }
                />
              </div>
            )}
            {progress && prior === undefined && (
              <div className="lf-full lf-off">
                {off ? (
                  <label>
                    <input
                      type="checkbox"
                      checked={overtime}
                      onChange={(e) => {
                        setOvertime(e.target.checked);
                        setAmount("");
                      }}
                    />
                    确认当天加班
                  </label>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      clearError();
                      setAmount("");
                      setCumulative(false);
                      setHoliday(!holiday);
                    }}
                  >
                    {holiday ? "取消休假" : "将本段当天记为假期"}
                  </button>
                )}
              </div>
            )}
            {closing && (
              <>
                <label>
                  <span>登记累计完成（件）</span>
                  <input aria-label="登记累计完成" value={counts.registered.toLocaleString("zh-CN")} readOnly />
                  {counts.estimated > 0 && <small>含预计 {pieces(counts.estimated)}</small>}
                </label>
                <div className="lf-quantity">
                  <span>
                    <label htmlFor="lf-actual">实际累计完成（件）</label>
                    {finish && (
                      <button
                        type="button"
                        onClick={() => {
                          clearError();
                          setAcceptShort(false);
                          setConfirmedBy("");
                          setDifferenceReason("");
                          setAmount(String(total));
                        }}
                      >
                        全部完成
                      </button>
                    )}
                  </span>
                  <input
                    id="lf-actual"
                    aria-label="实际累计完成"
                    type="text"
                    inputMode="numeric"
                    placeholder="填写实数"
                    required
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.currentTarget.value);
                      if (finish && acceptShort) {
                        setAcceptShort(false);
                        setConfirmedBy("");
                        setDifferenceReason("");
                      }
                    }}
                  />
                </div>
              </>
            )}
            {partial && (
              <div className="lf-full lf-disposition">
                <b>{short ? "短装 " + pieces(remaining) + "，不再返排" : "剩余 " + pieces(remaining)}</b>
                <button type="button" onClick={() => open("pause", date, completed)}>
                  转到暂停返排
                </button>
                {completed > 0 && (
                  <button
                    type="button"
                    aria-pressed={short}
                    onClick={() => {
                      clearError();
                      setAcceptShort(!short);
                    }}
                  >
                    {short ? "取消短装" : "短装结单"}
                  </button>
                )}
              </div>
            )}
            {short && (
              <>
                <label>
                  <span>跟单确认人</span>
                  <input
                    aria-label="跟单确认人"
                    required
                    maxLength={60}
                    placeholder="填写姓名"
                    value={confirmedBy}
                    onChange={(e) => setConfirmedBy(e.currentTarget.value)}
                  />
                </label>
                <label className="lf-short-reason">
                  <span>
                    {mismatch ? "短装及差异原因" : "短装原因"}
                    {mismatch && <small>实盘比登记{variance(difference)}</small>}
                  </span>
                  <input
                    aria-label="短装原因"
                    required
                    maxLength={300}
                    placeholder="填写客户接受短装的依据"
                    value={differenceReason}
                    onChange={(e) => setDifferenceReason(e.currentTarget.value)}
                  />
                </label>
              </>
            )}
            {mismatch && !partial && (
              <label className="lf-full">
                <span>
                  差异原因 <small>实盘比登记{variance(difference)}</small>
                </span>
                <input
                  type="text"
                  aria-label="差异原因"
                  maxLength={300}
                  required
                  value={differenceReason}
                  onChange={(e) => setDifferenceReason(e.currentTarget.value)}
                  placeholder="填写盘点差异原因"
                />
              </label>
            )}
            {forecast && (
              <>
                <label>
                  <span>修正日产（件）</span>
                  <input
                    aria-label="修正日产"
                    type="text"
                    inputMode="numeric"
                    required
                    value={daily}
                    onChange={(e) => setDaily(e.currentTarget.value)}
                  />
                </label>
                <label className="lf-full">
                  <span>
                    计划下线日期 <small>选填</small>
                  </span>
                  <input
                    aria-label="计划下线日期"
                    type="date"
                    min={date || minimum}
                    max={FEEDBACK_LIMIT}
                    value={end}
                    onChange={(e) => {
                      setEnd(e.currentTarget.value);
                      setAdopt(false);
                    }}
                  />
                </label>
                {slot.forecastEnd && slot.forecastEnd !== slot.end && slot.forecastEnd >= date && (
                  <button
                    type="button"
                    className="lf-reuse"
                    onClick={() => {
                      setEnd(slot.forecastEnd!);
                      choose("keep");
                      clearError();
                    }}
                  >
                    采用推算 {format(slot.forecastEnd)}
                  </button>
                )}
              </>
            )}
            {pause && (
              <>
                <label>
                  <span>暂停原因</span>
                  <select
                    aria-label="暂停原因"
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value as PauseRule["kind"]);
                      setResume("");
                      setReason("");
                    }}
                  >
                    {Object.entries(pauseLabels).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {kind === "rush" ? (
                  <label className="lf-wide">
                    <span>先做急单</span>
                    <select aria-label="先做急单" value={rushId} onChange={(e) => setRush(+e.target.value)}>
                      <option value={0}>未排入，先冻结余量</option>
                      {rushOptions.map((l) => (
                        <option key={l.id} value={l.id}>
                          {rows.find((r) => r.j === l.order)?.d} · {pieces(l.q)} · {format(l.start)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : kind === "quality" ? (
                  <div className="lf-wide lf-hold">品质放行前不推荐返排</div>
                ) : (
                  <label className="lf-wide">
                    <span>
                      {kind === "supply" ? "预计到料日" : "最早恢复日"}
                      <small>{kind === "transfer" ? "限其他组" : kind === "supply" ? "未确认先冻结" : "选填"}</small>
                    </span>
                    <input
                      aria-label="最早恢复日"
                      type="date"
                      min={date}
                      max={FEEDBACK_LIMIT}
                      value={resume}
                      onChange={(e) => setResume(e.target.value)}
                    />
                  </label>
                )}
                {kind === "other" && (
                  <label className="lf-full">
                    <span>原因说明</span>
                    <input
                      aria-label="原因说明"
                      required
                      maxLength={300}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                )}
                <label className="lf-full">
                  <span>
                    剩余明细 <small>{fallback ? "请核实余量归属" : "请分色、尺码或 PO 填写"}</small>
                  </span>
                  <textarea
                    aria-label="剩余明细"
                    required={!fallback}
                    rows={1}
                    maxLength={1500}
                    value={details}
                    onChange={(e) => setDetails(e.currentTarget.value)}
                    placeholder="填写余量对应的颜色、尺码或 PO"
                  />
                </label>
              </>
            )}
          </fieldset>
          {pause && Number.isSafeInteger(remaining) && remaining > 0 && remaining <= total ? (
            <section className="lf-result lf-return" role="status">
              <b>暂停后 {pieces(remaining)} 回到未排订单</b>
              {risk && <span className={risk.includes("晚") ? "lf-late" : ""}>{risk}</span>}
            </section>
          ) : (
            projected &&
            !short && (
              <section className="lf-result" role="status">
                {finish ? (
                  <b>本段完成 {pieces(completed)}，下线后归档</b>
                ) : (
                  <>
                    {progress && (
                      <div>
                        <b>{holiday ? "假期 · 0 件" : "当日 " + pieces(output)}</b>
                        <span>累计实报 {pieces(completed)}</span>
                      </div>
                    )}
                    <div>
                      <b>推算下线 {format(projected.forecastEnd || projected.end)}</b>
                      {projected.end !== slot.end && <span>计划改至 {format(projected.end)}</span>}
                      {!starting && !end && completed !== total && projected.forecastEnd !== slot.end && (
                        <label className="lf-use">
                          <input
                            type="checkbox"
                            checked={adopt}
                            onChange={(e) => {
                              setAdopt(e.currentTarget.checked);
                              choose("keep");
                            }}
                          />
                          采用推算日期
                        </label>
                      )}
                    </div>
                    {completed === total && <p>已达到排入数量，仍需确认下线。</p>}
                  </>
                )}
              </section>
            )
          )}
          {view && <LinkPanel view={view} policy={policy} busy={busy} choose={choose} />}
          {(issue || error) && (
            <p role="alert" className="lf-error">
              {issue || error}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}
