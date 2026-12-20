"use client";
/* Client-only proof data URLs must stay local and never pass through an image proxy. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { Button, Modal } from "@/components/foundation";
import type { QuoteServerListItem } from "../server/quote-server-client";

type Entry = {
  id: string;
  actor: string;
  time: string;
  date: string | null;
  target: string | null;
  proof: string | null;
};
type Ref = { quoteId: string; revisionId: string; priceVersionId: string; kind: "confirmation" | "target" };
export async function workspaceRequest<T>(path: string, body: object): Promise<T> {
  const response = await fetch("/api/v1/quotes/" + path, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json", "X-Zhixu-Request": "1" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "操作未完成，请刷新核对");
  return result;
}
function records(ref: Ref, params: object) {
  return workspaceRequest<{ records: Entry[] }>(encodeURIComponent(ref.quoteId) + "/price-records", {
    ...ref,
    ...params,
  }).then((r) => r.records);
}
export function EvidenceBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (proof: string) => void;
  label: string;
}) {
  const [error, setError] = useState("");
  function load(file?: File) {
    if (!file) return;
    if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 1100000) {
      setError("请使用 1.1 MB 以内的 PNG 或 JPEG 图片");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setError("图片读取失败");
    reader.onload = () => {
      onChange(String(reader.result));
      setError("");
    };
    reader.readAsDataURL(file);
  }
  return (
    <div
      className="qc-proof"
      tabIndex={0}
      aria-label={label}
      onPaste={(e) => {
        const file = e.clipboardData.files[0];
        if (file) {
          e.preventDefault();
          load(file);
        }
      }}
    >
      <strong>{label}</strong> · 点此粘贴图片或选择文件
      <input type="file" accept="image/png,image/jpeg" onChange={(e) => load(e.target.files?.[0])} />
      {value && (
        <>
          <img src={value} alt={label} />
          <Button variant="text" onClick={() => onChange("")}>
            移除
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
function History({ entries }: { entries: Entry[] }) {
  return (
    <>
      {entries.map((row) => (
        <details key={row.id} className="qc-proof-history">
          <summary>
            {row.date || "¥" + row.target} · {row.actor} · {new Date(row.time).toLocaleString("zh-CN")}{" "}
            {row.proof ? " · 查看凭证" : ""}
          </summary>
          {row.proof && <img src={row.proof} alt="价格凭证" />}
        </details>
      ))}
    </>
  );
}
export function ConfirmationHistory({ source }: { source: Ref }) {
  const [items, setItems] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  return (
    <>
      {items ? (
        <History entries={items} />
      ) : (
        <Button
          variant="text"
          onClick={() =>
            records(source, { action: "history" })
              .then((rows) => {
                setItems(rows);
                setError(rows.length ? "" : "暂无凭证记录");
              })
              .catch(() => setError("没有权限或读取失败"))
          }
        >
          查看历次确认日期和凭证
        </Button>
      )}
      {error}
    </>
  );
}
export function TargetDialog({
  row,
  onClose,
  onSaved,
  editable,
}: {
  row: QuoteServerListItem;
  onClose: () => void;
  onSaved: () => void;
  editable: boolean;
}) {
  const [id, setId] = useState(row.plans?.[0]?.id ?? "");
  return (
    <Modal
      open
      title={"目标价 · " + row.summary?.quoteStyleNo}
      onClose={onClose}
      footer={
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      }
    >
      <select className="qc-control" aria-label="选择价格方案" value={id} onChange={(e) => setId(e.target.value)}>
        {row.plans?.map((p,i) => (
          <option key={p.id} value={p.id}>
            {i+1} · {p.name}
          </option>
        ))}
      </select>
      <TargetEditor
        key={id}
        quoteId={row.id}
        revisionId={row.defaultRevisionId}
        priceVersionId={id}
        kind="target"
        version={row.version}
        editable={editable}
        onSaved={onSaved}
      />
    </Modal>
  );
}
function TargetEditor({
  quoteId,
  revisionId,
  priceVersionId,
  kind,
  version,
  editable,
  onSaved,
}: Ref & { version: number; editable: boolean; onSaved: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [target, setTarget] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    records({ quoteId, revisionId, priceVersionId, kind }, { action: "history" })
      .then((rows) => {
        if (live) {
          setEntries(rows);
          setTarget(rows[0]?.target ?? "");
        }
      })
      .catch(() => {
        if (live) setError("目标价记录读取失败");
      });
    return () => {
      live = false;
    };
  }, [quoteId, revisionId, priceVersionId, kind]);
  async function save() {
    if (!entries || busy) return;
    setBusy(true);
    try {
      const rows = await records(
        { quoteId, revisionId, priceVersionId, kind },
        {
          action: "save",
          target,
          proof: proof || undefined,
          previousId: entries[0]?.id ?? null,
          expectedVersion: version,
        },
      );
      setEntries(rows);
      setProof("");
      setError("");
      onSaved();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="qc-modal-form">
      {editable && (
        <>
          <label>
            目标价（人民币 / 件）
            <input
              className="qc-control"
              value={target}
              inputMode="decimal"
              onChange={(e) => setTarget(e.target.value)}
            />
          </label>
          <EvidenceBox label="目标价凭证" value={proof} onChange={setProof} />
          <Button disabled={busy || !entries || !/^\d{1,12}(?:\.\d{1,2})?$/.test(target)} onClick={() => void save()}>
            保存目标价
          </Button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <History entries={entries ?? []} />
    </div>
  );
}
