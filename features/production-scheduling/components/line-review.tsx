"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Button, Modal } from "@/components/foundation";
import type { Release, Seed } from "../line-types";
import { reviewData, riskLabels, versionName, versionTime, type RiskKey } from "../line-diff";
import "./line-review.css";

type Props = {
  rows: Seed[];
  from: Release;
  to: Release;
  history: Release[];
  draft: boolean;
  busy: boolean;
  error: string;
  close: () => void;
  save: (note: string) => void;
};
type Kind = "changes" | "schedule";
type Filter = "priority" | "edits" | "capacity" | "unchanged" | RiskKey;
const keys = Object.keys(riskLabels) as RiskKey[];
const totals = (s: { late: number; days: number }) => s.late + " 段晚交 · 累计 " + s.days + " 天";
const title = (r: Release) => versionName(r) + " · " + versionTime(r.time) + (r.name ? " · " + r.name : "");

export function LineReview({ rows, from, to, history, draft, busy, error, close, save }: Props) {
  const [baseVersion, setBase] = useState(from.v);
  const [targetVersion, setTarget] = useState(to.v);
  const [group, setGroup] = useState(0);
  const [filter, setFilter] = useState<Filter>("priority");
  const [note, setNote] = useState(draft ? to.note || "" : "");
  const [exporting, setExporting] = useState<Kind>();
  const [pdfError, setPdfError] = useState("");
  const versions = useMemo(() => {
    const all = new Map([from, to, ...history].map((r) => [r.v, r]));
    return Array.from(all.values()).sort((a, b) => a.v - b.v);
  }, [from, to, history]);
  const base = draft ? from : (versions.find((r) => r.v === baseVersion) ?? from);
  const target = draft ? to : (versions.find((r) => r.v === targetVersion) ?? to);
  const data = useMemo(() => reviewData(rows, base.plan, target.plan, group), [rows, base.plan, target.plan, group]);
  const { capacity, counts } = data;
  const shifted = counts.short + counts.ripple;
  const unchanged = data.review.filter((item) => !item.changed && !!item.forecast);
  const visible =
    filter === "priority"
      ? data.review
      : filter === "edits"
        ? data.review.filter((item) => item.changed)
        : filter === "unchanged"
          ? unchanged
          : filter === "capacity"
            ? data.review.filter((item) => item.tags.includes("short") || item.tags.includes("ripple"))
            : data.review.filter((item) => item.tags.includes(filter));
  const toggle = (key: Filter) => setFilter(key === filter ? "priority" : key);
  const groups = Array.from(
    new Set([
      ...target.plan.groups.map((r) => r.groupNo),
      ...base.plan.slots.map((s) => s.group),
      ...target.plan.slots.map((s) => s.group),
    ]),
  )
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const locked = busy || !!exporting;
  const download = async (kind: Kind) => {
    if (locked) return;
    setExporting(kind);
    setPdfError("");
    try {
      const { downloadLinePdf } = await import("../line-pdf");
      await downloadLinePdf({ kind, from: base, to: target, data, group, draft, note: draft ? note.trim() : target.note });
    } catch {
      setPdfError("PDF 生成失败，请重试或按班组分别下载。");
    } finally {
      setExporting(undefined);
    }
  };
  return (
    <Modal
      open
      title={draft ? "核对排单变更" : "排单版本对比"}
      className="line-review"
      onClose={() => {
        if (!locked) close();
      }}
      closeDisabled={locked}
      footer={
        <>
          <Button variant="secondary" disabled={locked} onClick={close}>
            {draft ? "返回编辑" : "关闭"}
          </Button>
          {draft && (
            <Button disabled={locked || !data.total} onClick={() => save(note.trim())}>
              {busy ? "保存中…" : "确认保存（" + data.total + " 项）"}
            </Button>
          )}
        </>
      }
    >
      {draft ? (
        <div className="lv-heading">
          <strong>
            {versionName(base)} → {versionName(target, true)}
          </strong>
          <span>{versionTime(target.time)} · 未保存</span>
        </div>
      ) : (
        <div className="lv-versions">
          <label>
            基准版本
            <select
              value={base.v}
              disabled={locked}
              onChange={(e) => {
                setBase(Number(e.target.value));
                setFilter("priority");
              }}
            >
              {versions.map((v) => (
                <option key={v.v} value={v.v}>
                  {title(v)}
                </option>
              ))}
            </select>
            {base.note && <span>{base.note}</span>}
          </label>
          <label>
            对比版本
            <select
              value={target.v}
              disabled={locked}
              onChange={(e) => {
                setTarget(Number(e.target.value));
                setFilter("priority");
              }}
            >
              {versions.map((v) => (
                <option key={v.v} value={v.v}>
                  {title(v)}
                </option>
              ))}
            </select>
            {target.note && <span>{target.note}</span>}
          </label>
        </div>
      )}
      <div className="lv-toolbar">
        <select
          aria-label="班组范围"
          value={group}
          disabled={locked}
          onChange={(e) => {
            setGroup(Number(e.target.value));
            setFilter("priority");
          }}
        >
          <option value={0}>全部班组</option>
          {groups.map((n) => (
            <option key={n} value={n}>
              {n} 组
            </option>
          ))}
        </select>
        <span role="status">
          {data.changes.length} 项变更 · {capacity.byId.size} 段在制及待产
        </span>
        <div className="lv-actions">
          <Button
            size="compact"
            variant="secondary"
            disabled={locked || !data.changes.length}
            onClick={() => void download("changes")}
          >
            <Download />
            {exporting === "changes" ? "生成中…" : "变更 PDF"}
          </Button>
          <Button
            size="compact"
            variant="secondary"
            disabled={locked || !data.schedule.length}
            onClick={() => void download("schedule")}
          >
            <Download />
            {exporting === "schedule" ? "生成中…" : "计划 PDF"}
          </Button>
        </div>
      </div>
      {group > 0 && (
        <div className="lv-hint">
          当前查看和下载 {group} 组，变更包含调入与调出。{draft && "确认后保存全部班组的变更。"}
        </div>
      )}
      <div className="lv-compare">
        <div>
          <span>
            {versionName(base)}　{totals(capacity.base)}
          </span>
          <b>
            →　{versionName(target, draft)}　{totals(capacity.target)}
          </b>
        </div>
        <div className={capacity.added || capacity.worse ? "lv-watch" : ""}>
          <b>按日产推算　{totals(capacity.forecast)}</b>
          <span>
            较本版新增 {capacity.added} 段、加重 {capacity.worse} 段
          </span>
          <button type="button" aria-pressed={filter === "capacity"} onClick={() => toggle("capacity")}>
            查看受影响的 {shifted} 段
          </button>
        </div>
        <small>
          在制按预计日期下线，待产按日产顺推，周日休、交接日半产。推算不写入计划。
          {data.missingStock > 0 && "　" + data.missingStock + " 段待产未填现料，物料核查仅列明确风险。"}
        </small>
      </div>
      <div className="lv-filters" role="group" aria-label="复核范围">
        <button type="button" aria-pressed={filter === "priority"} onClick={() => setFilter("priority")}>
          风险优先
        </button>
        <button type="button" aria-pressed={filter === "edits"} onClick={() => toggle("edits")}>
          全部变更 {data.changes.length}
        </button>
        {keys.map((key) => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => toggle(key)}>
            {riskLabels[key]} {counts[key]}
          </button>
        ))}
        <button type="button" aria-pressed={filter === "unchanged"} onClick={() => toggle("unchanged")}>
          排期未改但受影响 {unchanged.length}
        </button>
      </div>
      {pdfError && (
        <div className="lv-warning" role="alert">
          {pdfError}
        </div>
      )}
      <div
        className="lv-grid"
        key={[group, filter, base.v, target.v].join("-")}
        role="region"
        aria-label="排单变更明细"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">订单 / 变更 · {visible.length}</th>
              <th scope="col">原排期 · {versionName(base)}</th>
              <th scope="col">本版排期 · {versionName(target, draft)}</th>
              <th scope="col">离厂 / 风险与原因</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item, index) => (
              <tr key={index}>
                <td>
                  <b>{item.style}</b>
                  {item.urgent && <strong>加急</strong>}
                  <small>{[item.customer, item.color].filter(Boolean).join(" · ")}</small>
                  <span className={item.changed ? "lv-kind" : "lv-muted"}>{item.kind}</span>
                </td>
                <td>{item.changed ? item.was : <small>与本版相同</small>}</td>
                <td>{item.now}</td>
                <td>
                  <b>{item.deadline}</b>
                  {item.current && (
                    <span className={item.tags.includes("late") ? "lv-warning" : item.tags.includes("tight") ? "lv-watch" : ""}>
                      {item.current}
                    </span>
                  )}
                  {item.forecast && <span className={item.priority === 1 ? "lv-warning" : "lv-watch"}>{item.forecast}</span>}
                  {item.supplyNote && <small className={item.supplyRisk ? "lv-watch" : ""}>{item.supplyNote}</small>}
                  {item.reason && <small>{item.reason}</small>}
                  {item.batches && <small>{item.batches}</small>}
                </td>
              </tr>
            ))}
            {!visible.length && (
              <tr>
                <td colSpan={4} className="lv-empty">
                  {filter !== "priority" && filter !== "edits"
                    ? "当前范围没有此类风险"
                    : group
                      ? "该组没有变更"
                      : base.v === target.v && !draft
                        ? "请选择两个不同版本进行对比"
                        : "两个版本没有排单差异"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {draft && (
        <label className="lv-note">
          变更说明
          <textarea
            rows={2}
            maxLength={200}
            value={note}
            disabled={locked}
            onChange={(e) => setNote(e.target.value)}
            placeholder="选填，最多 200 字"
          />
        </label>
      )}
      {error && (
        <div className="lv-warning" role="alert">
          {error}
        </div>
      )}
    </Modal>
  );
}
