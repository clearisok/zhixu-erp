import type { ServerResponse } from "node:http";
import type { Pool } from "pg";
import { costStyle, type Progress, type Reader } from "../../tools/cost/connector.js";
import { Ledger } from "../../tools/cost/ledger.js";
import { HttpError } from "../http/errors.js";
import { sendJson } from "../http/responses.js";
import { busy, execution } from "./lock.js";
import { CostError, type Evidence } from "./model.js";
import {
  digest, HostedLedger, inspect, jobLifetime, pendingTasks, requestKey,
  traceCost, type Receipt,
} from "./receipts.js";
import { checkCostSelection, resolveCostLookup, type CostDirectory } from "./search.js";
import { requireRate } from "./summary.js";

type Input = Record<string, unknown>;
type Lease = Awaited<ReturnType<typeof execution>>;
type Activity = Progress & { jobId: string; query?: string; factory?: string; action: string };
type Job = { file: string; progress: Activity; done?: Promise<void> };
const unknown = () => new HttpError(503, "costing_unconfirmed", "暂时无法核对本次结果，请继续查询");
const stopped = () => new HttpError(503, "costing_maintenance", "网页正在维护，本次核算未受理");
const mismatch = () => new HttpError(409, "costing_input_changed", "本次请求号已使用，请核对原记录");

function parse(action: "sync" | "rate", body: Input) {
  const keys = action === "sync" ? ["style", "factory"] : ["id"];
  if (Object.keys(body).some(k => !keys.includes(k) && k !== "requestId" && k !== "exchangeRate"))
    throw new CostError("核算请求不完整");
  if (action === "rate") {
    if (typeof body.id !== "string" || !requestKey.test(body.id)) throw new CostError("请选择核算记录");
    return { action, id: body.id, exchangeRate: requireRate(body.exchangeRate) } as const;
  }
  return {
    action, style: costStyle(body.style),
    factory: body.factory === undefined ? undefined : costStyle(body.factory),
    exchangeRate: body.exchangeRate === undefined || body.exchangeRate === "" ?
      body.exchangeRate : requireRate(body.exchangeRate),
  } as const;
}

// The receipt is authoritative. The in-process object is just a progress hint
// and a promise that must drain before the authentication pool is closed.
export class HostedCosting {
  private job?: Job;
  private closing = false;
  private admitting?: { file: string; id: string; done: Promise<void> };

  constructor(
    private readonly folder: string,
    private readonly read: Reader,
    private readonly directory?: CostDirectory,
    private readonly pool?: Pool,
  ) {
    if (!pool) return;
    try {
      for (const { task } of pendingTasks(folder))
        traceCost(task.id, "startup", task.started, "unconfirmed");
    } catch {
      // Keep the main application available. Admission rechecks every ledger.
      console.error('{"event":"cost_task","phase":"startup","outcome":"storage_error"}');
    }
  }

  async drain() {
    this.closing = true;
    await this.admitting?.done;
    await this.job?.done;
  }

  progress(file: string, task?: Receipt) {
    if (this.job?.file === file && (!task || task.id === this.job.progress.jobId))
      return { ...this.job.progress };
    if (task?.status === "running")
      return { jobId: task.id, action: task.action, done: 0, total: 0, checking: true };
    return null;
  }

  receipt(file: string, id: string, response: ServerResponse, fingerprint?: string) {
    const task = inspect(file, ledger => ledger?.find(id));
    if (!task) return false;
    if (fingerprint && task.action !== "cancel" && task.fingerprint !== fingerprint) {
      traceCost(id, "replay", task.started, "mismatch");
      throw mismatch();
    }
    if (fingerprint || task.status !== "running")
      traceCost(id, fingerprint ? "replay" : "poll", task.started, task.status);
    if (task.status === "failed")
      throw new HttpError(422, "costing_failed", task.reason || "未保存新记录");
    const progress = task.status === "running" ? this.progress(file, task) : null;
    sendJson(response, progress && fingerprint ? 202 : 200, {
      jobId: id, action: task.action, progress, reportId: task.reportId ?? undefined,
    });
    return true;
  }

  private async execute(
    task: Receipt, command: ReturnType<typeof parse>, job: Job, lease: Lease,
    authorize: () => Promise<string>,
  ) {
    let timer: NodeJS.Timeout | undefined;
    const owns = () => this.job === job && lease.active() && Date.now() < task.started + jobLifetime;
    let phase = "read";
    const checked = async () => {
      await lease.verify();
      await authorize();
      if (!owns()) throw new CostError("核算已中断，未保存新记录");
    };
    const collect = async () => {
      let evidence: Evidence | undefined;
      if (command.action === "sync") {
        const { style, factory } = command;
        const published = this.directory ? resolveCostLookup(style, await this.directory()) : undefined;
        const target = published?.business ? published : resolveCostLookup(style, Ledger.directory(job.file));
        await checked();
        // Never start a reader so late that the job would stop protecting
        // it before the connector's absolute 235 second deadline.
        if (Date.now() + 235_000 >= task.started + jobLifetime)
          throw new CostError("核对目录超时，未发起读取");
        evidence = await this.read(target.lookup, p => {
          if (owns()) Object.assign(job.progress, { done: p.done, total: p.total });
        });
        if (evidence.schema !== 2) throw new CostError("只读连接未提供双口径数据");
        if (factory || target.business) checkCostSelection(evidence, style, factory);
      }
      phase = "verify";
      await checked();
      return evidence;
    };
    try {
      const evidence = await Promise.race([
        collect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new CostError("核算超时，未保存新记录")),
            Math.max(0, task.started + jobLifetime - Date.now()));
        }),
      ]);
      phase = "save";
      // The original session was revalidated after reading. No asynchronous
      // work is allowed between that check and this short transaction.
      const ledger = new HostedLedger(job.file);
      try {
        ledger.publish(task, owns, () => command.action === "sync"
          ? ledger.sync(evidence!, command.style, command.exchangeRate)
          : ledger.changeRate(command.id, command.exchangeRate));
      } finally { ledger.close(); }
      traceCost(task.id, phase, task.started, "saved");
    } catch (error) {
      const reason = error instanceof CostError ? error.message :
        error instanceof HttpError && [401, 403].includes(error.status)
          ? "登录或权限已变更，未保存新记录"
          : !lease.active() ? "核算连接中断，未保存新记录"
          : phase === "save" ? "核算结果保存失败，请检查历史存储"
          : phase === "verify" ? "暂时无法复核登录状态，未保存新记录"
          : "只读查询未完成，未保存新记录";
      // COMMIT may have succeeded even if the connection reported a failure.
      // Reopen read-only first. Never retry the insert or downgrade success.
      try {
        const state = inspect(job.file, ledger => ledger?.find(task.id));
        if (state?.status === "running" && state.owner === task.owner) {
          const ledger = new HostedLedger(job.file);
          try {
            if (!ledger.fail(task, reason)) throw unknown();
          } finally { ledger.close(); }
          traceCost(task.id, phase, task.started, "failed");
        } else if (state?.status === "saved") traceCost(task.id, phase, task.started, "committed");
        else traceCost(task.id, phase, task.started, "unconfirmed");
      } catch { traceCost(task.id, phase, task.started, "unconfirmed"); }
    } finally {
      clearTimeout(timer);
      this.job = undefined;
      lease.close();
    }
  }

  async submit(
    file: string, action: "sync" | "rate" | "resolve", body: Input,
    authorize: () => Promise<string>, response: ServerResponse,
  ) {
    const id = body.requestId;
    if (typeof id !== "string" || !requestKey.test(id))
      throw new HttpError(400, "costing_request_required", "请刷新页面后重新操作");
    if (action === "resolve" && Object.keys(body).length !== 1)
      throw new CostError("仅可核对原请求号");
    const command = action === "resolve" ? undefined : parse(action, body);
    const fingerprint = command && digest(command);
    if (this.receipt(file, id, response, fingerprint)) return;
    if (this.closing) throw stopped();
    if (this.admitting?.file === file && this.admitting.id === id) {
      await this.admitting.done;
      await authorize();
      if (this.receipt(file, id, response, fingerprint)) return;
      throw unknown();
    }
    if (this.admitting || this.job) throw busy();
    let finish!: () => void;
    const done = new Promise<void>(resolve => { finish = resolve; });
    this.admitting = { file, id, done };
    let lease: Lease | undefined;
    try {
      lease = await execution(this.pool);
      await authorize();
      await lease.verify();
      if (this.closing) throw stopped();
      if (this.receipt(file, id, response, fingerprint)) return;
      if (command && pendingTasks(this.folder).length) throw busy();
      const ledger = new HostedLedger(file);
      let claim;
      try {
        claim = ledger.register(id, command?.action ?? "cancel", fingerprint ?? "",
          command?.action === "sync" ? command.factory : undefined);
      } finally { ledger.close(); }
      if (!command || !claim.created) {
        if (!this.receipt(file, id, response, fingerprint)) throw unknown();
        return;
      }
      const progress: Activity = { jobId: id, done: 0, total: 0, action };
      if (command.action === "sync") {
        progress.query = command.factory ?? command.style;
        if (command.factory) progress.factory = command.factory;
      }
      const job: Job = { file, progress };
      this.job = job;
      traceCost(id, action, claim.task.started, "accepted");
      job.done = this.execute(claim.task, command, job, lease, authorize);
      lease = undefined; // execution now owns the session through commit
      sendJson(response, 202, { jobId: id, progress });
    } catch (error) {
      if (error instanceof HttpError || error instanceof CostError) throw error;
      throw unknown();
    } finally {
      lease?.close();
      this.admitting = undefined;
      finish();
    }
  }
}
