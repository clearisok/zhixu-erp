"use client";

import { useState } from "react";
import { Button, Modal } from "@/components/foundation";
import { restoreServerSession, serverAuthClient, useServerSession } from "@/features/server-auth";
import { mergeDraft, type DraftChoice, type DraftMerge } from "../model/draft-recovery";
import type { QuoteAttachmentController } from "../model/quote-attachment-controller";
import type { QuoteEditorData } from "../model/quote-editor-data";
import type { QuoteEditorPersistence } from "../server/quote-editor-persistence";
import { call } from "./fx-ledger/shared";
import "./draft-recovery.css";

type Snapshot = Awaited<ReturnType<QuoteEditorPersistence["readRecovery"]>>;
type Props = {
  persistence: QuoteEditorPersistence;
  draft: QuoteEditorData;
  planId: string;
  attachments?: Pick<QuoteAttachmentController, "load">;
  message: string;
  unsafe: boolean;
  busy: boolean;
  onDiscardInvalid: () => void;
  onApply: (snapshot: Snapshot, result: DraftMerge) => void;
  onDiscard: () => void;
};

export function DraftRecovery({ persistence, draft, planId, message, attachments, unsafe, busy, onDiscardInvalid, onApply, onDiscard }: Props) {
  const session = useServerSession();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [files, setFiles] = useState<{ id: string; name: string; added: boolean }[]>([]);
  const [choices, setChoices] = useState<Record<string, DraftChoice>>({});
  const revision = draft.revisions.find(r => r.revisionId === draft.defaultRevisionId)!;
  const review = async () => {
    if (reading || unsafe || busy) return;
    setReading(true);
    setOpen(true);
    setError("");
    setSnapshot(undefined);
    setChoices({});
    try {
      const current = await restoreServerSession(serverAuthClient);
      if (current.status !== "authenticated" || current.user.id !== session.user?.id ||
          current.permissions.length !== session.permissions.length ||
          !current.permissions.every(permission => session.permissions.includes(permission))) {
        setError("登录账号或权限有变化。请先核对身份，当前草稿仍在本页。");
        return;
      }
      const result = await persistence.readRecovery();
      const latest = result.latest.quote;
      const target = latest.revisions.find(r => r.revisionId === revision.revisionId);
      if (!target || latest.defaultRevisionId !== revision.revisionId || target.readOnly ||
          target.baseInfo.quoteType !== revision.baseInfo.quoteType || !target.priceVersions.some(p => p.id === planId)) {
        setError("报价已改版或当前方案已移除。为防止套用到其他方案，当前输入仅保留在本页。");
        return;
      }
      if (target.baseInfo.quoteType === "distribution") {
        const lock = await call<{ locked: boolean; enabled?: boolean }>("pricingLock", {
          quoteId: latest.id, revisionId: target.revisionId,
        });
        if (lock.enabled !== false && (lock.locked !== false || target.confirmationSummary.confirmedCount > 0)) {
          setError("此报价已锁定。当前输入仍在本页，修改明细需要新建报价版本。");
          return;
        }
      }
      if (attachments) {
        const rows = await attachments.load(target);
        const expected = new Set([...target.imageAttachmentIds, ...target.fileAttachmentIds]);
        if (rows.length !== expected.size || !rows.every(row => expected.delete(row.id))) {
          setError("附件清单又有变化，请重新核对。");
          return;
        }
        const previous = new Set([...revision.imageAttachmentIds, ...revision.fileAttachmentIds]);
        setFiles(rows.map(({ id, name }) => ({ id, name, added: !previous.has(id) })));
      }
      setSnapshot(result);
    } catch {
      setError("未能核对最新报价，草稿仍在本页。请检查网络和查看权限后重试。");
    } finally {
      setReading(false);
    }
  };
  const result = snapshot && mergeDraft(snapshot.base, draft, snapshot.latest.quote, choices, {
    costs: session.hasPermission("quote.cost.edit"), settings: session.hasPermission("quote.settings.edit"),
  });
  const remaining = result?.conflicts.filter(row => !choices[row.id]).length ?? 0;
  const apply = () => {
    if (!snapshot || !result || remaining || error || unsafe || busy) return;
    try { onApply(snapshot, result); }
    catch { setError("核对结果已过期，请重新核对。"); }
  };
  const label = attachments ? "核对附件与草稿" : "恢复草稿";
  return <>
    <div className="qd-recovery" role="alert">
      <div><strong>{attachments ? "附件结果待核对" : "草稿待核对"}</strong><span>{message}</span>
        {unsafe && <span>有数值无法精确读写，请先留存原始输入。</span>}
      </div>
      <div>
        <Button size="compact" variant="text" onClick={onDiscard} disabled={reading}>放弃草稿并重读</Button>
        {unsafe && <Button size="compact" variant="secondary" disabled={busy || reading}
          onClick={onDiscardInvalid}>仅放弃无效数值</Button>}
        <Button size="compact" onClick={review} disabled={reading || unsafe || busy}>{label}</Button>
      </div>
    </div>
    <Modal open={open} title={label} className="qd-review" onClose={() => setOpen(false)} closeDisabled={reading}
      description={[revision.baseInfo.quoteStyleNo, revision.revisionLabel, snapshot && "服务器 v" + snapshot.latest.expectedVersion].filter(Boolean).join(" · ")}
      footer={<>
        {!!remaining && <span className="qd-count">还有 {remaining} 项待选择</span>}
        <Button variant="secondary" disabled={reading} onClick={() => setOpen(false)}>取消</Button>
        {error ? <Button onClick={review}>重新核对</Button> :
          <Button disabled={!result || !!remaining || unsafe} onClick={apply}>{result?.changed || remaining ? "恢复到编辑页" : "使用最新内容"}</Button>}
      </>}>
      {reading && <div role="status">正在核对最新报价…</div>}
      {error && <div role="alert">{error}</div>}
      {result && <>
        {attachments && <section className="qd-files">
          <strong>服务器附件 · {files.length}</strong>
          <ul>{files.map(file => <li key={file.id}>{file.name}{file.added && <b>新增</b>}</li>)}</ul>
          <p>核对后可继续上传未发送的文件。已提交的文件不会自动重传。</p>
        </section>}
        {result.conflicts.length ? <>
          <p>请选择每项要保留的值。其余修改会合并到草稿，核对后再保存。</p>
          <div className="qd-head" aria-hidden="true"><span>冲突字段</span><span>我的修改</span><span>服务器最新值</span></div>
          {result.conflicts.map(row => <div className="qd-row" key={row.id} role="group" aria-label={row.label}>
            <div><strong>{row.label}</strong><small>原值　{row.base}</small></div>
            {(["local", "server"] as const).map(side =>
              <label key={side} className={choices[row.id] === side ? "is-selected" : ""}>
                <input type="radio" name={row.id} value={side} checked={choices[row.id] === side}
                  disabled={side === "local" && row.serverOnly}
                  onChange={() => setChoices(previous => ({ ...previous, [row.id]: side }))} />
                <span><small>{side === "local" ? "我的修改" : "服务器最新值"}</small>{row[side]}</span>
              </label>)}
            {row.serverOnly && <small>结构或权限有变化，无法直接恢复此项。请先留存需要的内容，再选择服务器值。</small>}
          </div>)}
        </> : <p>{result.changed
          ? "没有相互冲突的字段。恢复后将保留双方修改，请核对草稿再保存。"
          : "当前报价内容与服务器一致，无需再次保存。"}</p>}
      </>}
    </Modal>
  </>;
}
