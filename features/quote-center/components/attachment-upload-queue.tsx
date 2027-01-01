"use client";

import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { Button } from "@/components/foundation";
import { isSupportedImageAttachment, isVideoAttachment, type AttachmentKind } from "../model/quote-attachments";
import {
  PartialAttachmentBatchError, type AttachmentSnapshot, type QuoteAttachmentController,
} from "../model/quote-attachment-controller";
import type { QuoteRevision } from "../model/quote-view-model";
import styles from "./attachment-upload-queue.module.css";

const stateLabels = {
  waiting: "待上传", uploading: "上传中", done: "已上传", failed: "上传失败",
  review: "结果待核对", refresh: "已上传，清单待核对",
};
type Upload = {
  token: string;
  reviewAt?: number;
  name: string;
  kind: AttachmentKind;
  status: keyof typeof stateLabels;
  file?: File;
  message?: string;
};
export type UploadQueueHandle = { add(kind: AttachmentKind, files: File[]): Promise<number> };

export function invalidUpload(kind: AttachmentKind, file: File) {
  if (isVideoAttachment(file)) return "不支持视频附件";
  if (kind === "image" && !isSupportedImageAttachment(file)) return "图片仅支持 JPG、JPEG、PNG、WEBP";
  if (kind === "file" && isSupportedImageAttachment(file)) return "图片请在“图片”页签上传";
}

function prepare(kind: AttachmentKind, file: File): Upload {
  const message = invalidUpload(kind, file);
  const identity = { token: crypto.randomUUID(), name: file.name, kind };
  return message ? { ...identity, status: "failed", message } : { ...identity, file, status: "waiting" };
}

/** Scoped to one mounted revision. No file, token or name is written to browser storage. */
export function AttachmentUploadQueue({ queueRef, revision, reloadId, controller, createdBy, blocked, run, onProgress, onError }: {
  queueRef: Ref<UploadQueueHandle>;
  revision: QuoteRevision;
  reloadId: number;
  controller: QuoteAttachmentController;
  createdBy: string;
  blocked: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onProgress: (snapshot: AttachmentSnapshot) => void;
  onError: (error: unknown) => void;
}) {
  const [uploads, setRows] = useState<Upload[]>([]);
  // The refreshed list is authoritative. Never infer success by filename,
  // and retire the warning only when the user accepts that server snapshot.
  const rows = uploads.filter(item => item.reviewAt === undefined || item.reviewAt === reloadId);
  const replace = useRef<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  function update(token: string, patch: Partial<Upload>) {
    setRows(items => items.map(item => item.token === token ? { ...item, ...patch } : item));
  }

  async function send(selected: Upload[]) {
    const pending = selected.filter(item => item.file && (item.status === "waiting" || item.status === "failed"));
    if (!pending.length || blocked) return 0;
    let saved = 0;
    await run(async () => {
      let current = revision;
      // A resume can include different attachment kinds. Keep each controller
      // call exclusive and feed its last acknowledged revision to the next.
      for (const kind of new Set(pending.map(item => item.kind))) {
        const group = pending.filter(item => item.kind === kind);
        let active: Upload | undefined;
        try {
          await controller.upload(current, group.map(item => item.file!), kind, createdBy, snapshot => {
            current = snapshot.revision;
            onProgress(snapshot);
            saved++;
            update(active!.token, { status: "done", file: undefined });
            active = undefined;
          }, {
            tokens: group.map(item => item.token),
            onStart(index) {
              active = group[index];
              update(active.token, { status: "uploading", message: undefined });
            },
            onRejected(index, message) {
              update(group[index].token, { status: "failed", message });
              active = undefined;
            },
          });
        } catch (error) {
          // The upload may already be recorded. Drop its bytes and never put
          // this item into a retry. Files not yet attempted can resume later.
          if (active) update(active.token, {
            status: error instanceof PartialAttachmentBatchError && error.phase === "refresh" ? "refresh" : "review",
            file: undefined, reviewAt: reloadId,
          });
          onError(error);
          break;
        }
      }
    });
    return saved;
  }

  useImperativeHandle(queueRef, () => ({
    async add(kind, files) {
      if (blocked) return 0;
      const items = files.map(file => prepare(kind, file));
      setRows(previous => [...previous.filter(item => item.status !== "done" && item.reviewAt === undefined), ...items]);
      return send(items);
    },
  }));

  if (!rows.length) return null;
  const failed = rows.filter(item => item.status === "failed");
  const retryable = failed.filter(item => item.file);
  const waiting = rows.filter(item => item.status === "waiting");
  const complete = rows.filter(item => item.status === "done" || item.status === "refresh").length;
  const active = rows.find(item => item.status === "uploading");
  const review = rows.some(item => item.status === "review" || item.status === "refresh");
  return <section className={styles.queue} aria-label="附件上传进度">
    <div className={styles.summary}>
      <span role="status">已上传 {complete} / {rows.length}
        {failed.length > 0 && " · 失败 " + failed.length}
        {active && " · 正在上传 " + active.name}
        {review && " · 请核对附件清单"}
      </span>
      {!active && !!waiting.length && <Button variant="secondary" size="compact" disabled={blocked}
        onClick={() => void send(waiting)}>继续上传未发送项</Button>}
      {retryable.length > 1 && <Button variant="secondary" size="compact" disabled={blocked}
        onClick={() => void send(retryable)}>重试失败项</Button>}
      {!active && !!complete && !review && <Button variant="text" size="compact"
        onClick={() => setRows(items => items.filter(item => item.status !== "done"))}>清除已完成</Button>}
    </div>
    <ul>
      {rows.map(item => <li key={item.token} data-state={item.status}>
        <div className={styles.file}><span>{item.name}</span>{item.message && <small>{item.message}</small>}</div>
        <span className={styles.state}>{stateLabels[item.status]}</span>
        {item.status === "failed" && <div className={styles.actions}>
          {item.file && <Button variant="text" size="compact" disabled={blocked}
            aria-label={"重试 " + item.name} onClick={() => void send([item])}>重试</Button>}
          <Button variant="text" size="compact" disabled={blocked} aria-label={"重新选择 " + item.name}
            onClick={() => {
              replace.current = item.token;
              if (input.current) {
                input.current.accept = item.kind === "image" ? "image/*" : "";
                input.current.click();
              }
            }}>重选</Button>
          <Button variant="text" size="compact" disabled={blocked} aria-label={"取消 " + item.name}
            onClick={() => setRows(items => items.filter(row => row.token !== item.token))}>取消</Button>
        </div>}
        {!active && (item.status === "waiting" || item.status === "review" || item.status === "refresh") &&
          <Button variant="text" size="compact" disabled={blocked}
            onClick={() => setRows(items => items.filter(row => row.token !== item.token))}>
            {item.status === "waiting" ? "取消" : "清除记录"}
          </Button>}
      </li>)}
    </ul>
    <input ref={input} type="file" hidden tabIndex={-1} onChange={event => {
      const previous = failed.find(row => row.token === replace.current);
      replace.current = null;
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (!file || blocked || !previous) return;
      const next = prepare(previous.kind, file);
      setRows(items => items.map(row => row.token === previous.token ? next : row));
      void send([next]);
    }} />
  </section>;
}
