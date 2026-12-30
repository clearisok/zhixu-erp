import type { QuoteRevision } from "./quote-view-model";
import { assertBrowserQuoteWrite, isBrowserQuoteFrozen } from "../authority/quote-writer-mode";
import {
  legacyAttachmentViewModel, removeAttachmentFromRevision, setRevisionStyleImage,
  type AttachmentKind, type AttachmentViewModel,
} from "./quote-attachments";
import { saveQuoteAttachments } from "./quote-attachment-upload";
import { indexedDbAttachmentRepository } from "../repository/indexeddb-attachment-repository";
import { quoteAttachmentClient, QuoteAttachmentServerError, type ServerAttachment } from "../server/quote-attachment-client";

export type AttachmentSnapshot = { revision: QuoteRevision; attachments: AttachmentViewModel[]; version?: number };
/** A Next batch may continue past a proven pre-write rejection. Other callers
 * retain the original fail-fast behavior. Unknown outcomes always stop the batch. */
export type AttachmentBatch = {
  tokens: readonly string[];
  onStart(index: number): void;
  onRejected(index: number, message: string): void;
};
export type QuoteAttachmentController = {
  readonly mode: "browser" | "server";
  load(revision: QuoteRevision): Promise<AttachmentViewModel[]>;
  get(attachmentId: string): Promise<AttachmentViewModel | null>;
  blob(attachmentId: string): Promise<Blob | null>;
  upload(revision: QuoteRevision, files: File[], kind: AttachmentKind, createdBy: string, onProgress: (snapshot: AttachmentSnapshot) => void, batch?: AttachmentBatch): Promise<number>;
  rename(revision: QuoteRevision, attachment: AttachmentViewModel, name: string): Promise<AttachmentSnapshot>;
  unlink(revision: QuoteRevision, attachmentId: string): Promise<AttachmentSnapshot>;
  style(revision: QuoteRevision, attachmentId: string | null): Promise<AttachmentSnapshot>;
  canRename(attachmentId: string): boolean;
};

/** Keep the old image as an attachment. The first upload normally sets the
 * style automatically, so issue a second command only when replacing it. */
export async function uploadStyleImage(
  controller: QuoteAttachmentController, revision: QuoteRevision, file: File, createdBy: string,
  onProgress: (snapshot: AttachmentSnapshot) => void,
) {
  let uploaded = revision;
  await controller.upload(revision, [file], "image", createdBy, snapshot => {
    uploaded = snapshot.revision;
    onProgress(snapshot);
  });
  const added = uploaded.imageAttachmentIds.filter(id => !revision.imageAttachmentIds.includes(id));
  if (added.length !== 1) throw new Error("图片已上传，无法识别新增图片，请核对附件。");
  if (uploaded.styleImageAttachmentId !== added[0]) {
    try {
      onProgress(await controller.style(uploaded, added[0]));
    } catch (error) {
      throw new Error("图片已上传，款式图设置结果待核对，请勿重复上传。", { cause: error });
    }
  }
}

export const browserQuoteAttachmentController: QuoteAttachmentController = {
  mode: "browser",
  async load(revision) {
    const ids = [...revision.imageAttachmentIds, ...revision.fileAttachmentIds];
    const stored = await indexedDbAttachmentRepository.list(ids);
    const byId = new Map(stored.map((item) => [item.id, item]));
    const legacyImages = new Map((revision.garmentMedia ?? []).map((item) => [item.id, legacyAttachmentViewModel(item, "image")]));
    const legacyFiles = new Map((revision.quoteDocuments ?? []).map((item) => [item.id, legacyAttachmentViewModel(item, "file")]));
    return ids.map((id) => byId.get(id) ?? legacyImages.get(id) ?? legacyFiles.get(id)).filter((item): item is AttachmentViewModel => Boolean(item));
  },
  blob: (id) => indexedDbAttachmentRepository.getBlob(id),
  get: (id) => indexedDbAttachmentRepository.get(id),
  async upload(revision, files, kind, createdBy, onProgress) {
    assertBrowserQuoteWrite();
    const saved = await saveQuoteAttachments({ revision, files, kind, repository: indexedDbAttachmentRepository, createdBy });
    onProgress({ revision: saved.revision, attachments: await this.load(saved.revision) });
    return saved.attachments.length;
  },
  async rename(revision, attachment, name) {
    assertBrowserQuoteWrite();
    await indexedDbAttachmentRepository.rename(attachment.id, name);
    return { revision, attachments: await this.load(revision) };
  },
  async unlink(revision, attachmentId) {
    assertBrowserQuoteWrite();
    const next = removeAttachmentFromRevision(revision, attachmentId);
    return { revision: next, attachments: await this.load(next) };
  },
  async style(revision, attachmentId) {
    assertBrowserQuoteWrite();
    const next = attachmentId === null ? { ...revision, styleImageAttachmentId: null } : setRevisionStyleImage(revision, attachmentId);
    return { revision: next, attachments: await this.load(next) };
  },
  canRename: () => !isBrowserQuoteFrozen(),
};

/** Quote-specific deletion boundary; other IndexedDB consumers retain their own authority. */
export async function deleteBrowserQuoteAttachment(id: string): Promise<void> {
  assertBrowserQuoteWrite();
  await indexedDbAttachmentRepository.delete(id);
}

function view(item: ServerAttachment): AttachmentViewModel {
  return { id: item.id, name: item.name, mimeType: item.mimeType, size: item.size,
    kind: item.kind, createdAt: item.createdAt, createdBy: item.createdBy };
}

// Only these exact errors are proven to precede any upload metadata/object write
// by routes.ts/readBinaryBody/validateUpload. Auth, conflict and 5xx stay blocked.
const uploadRejections: Record<string, { status: number; message: string }> = {
  unsupported_attachment_type: { status: 415, message: "文件类型不受支持，请检查文件后重新选择" },
  invalid_image_signature: { status: 415, message: "图片内容与格式不符，请检查图片" },
  attachment_size_out_of_bounds: { status: 413, message: "文件为空或超过上传大小限制" },
  payload_too_large: { status: 413, message: "文件超过上传大小限制" },
  invalid_attachment_name: { status: 400, message: "文件名无效，请修改文件名后重新选择" },
  invalid_attachment_kind: { status: 400, message: "附件分类无效，请核对上传入口" },
  invalid_upload_token: { status: 400, message: "上传请求无效，请核对后重新选择文件" },
};

export class PartialAttachmentBatchError extends Error {
  readonly needsReconciliation: boolean;
  readonly rejectionMessage?: string;
  constructor(readonly completed: number, cause: unknown, readonly phase: "upload" | "refresh" = "upload") {
    const rejection = phase === "upload" && cause instanceof QuoteAttachmentServerError
      && Object.hasOwn(uploadRejections, cause.code) && uploadRejections[cause.code].status === cause.status
      ? uploadRejections[cause.code] : undefined;
    const diagnostic = cause instanceof QuoteAttachmentServerError ? `（${cause.code}，HTTP ${cause.status}）` : "";
    super(rejection
      ? `${completed ? `已上传 ${completed} 个附件；当前文件未上传` : "附件未上传"}：${rejection.message}${diagnostic}。`
      : phase === "refresh"
        ? `已确认上传 ${completed + 1} 个附件，但附件列表读取未完成${diagnostic}；已停止后续上传，请核对 Server 当前状态。`
        : `已确认完成 ${completed} 个附件；后续操作结果可能已提交${diagnostic}，批次不具备原子回滚。请核对 Server 当前状态。`);
    this.name = "PartialAttachmentBatchError";
    this.cause = cause;
    this.needsReconciliation = !rejection;
    this.rejectionMessage = rejection?.message;
  }
}

export function attachmentMutationNeedsReconciliation(error: unknown): boolean {
  return !(error instanceof PartialAttachmentBatchError) || error.needsReconciliation;
}

export function createServerQuoteAttachmentController(options: {
  quoteId: string; revisionId: string;
  getVersion(): number;
  onCommitted(snapshot: AttachmentSnapshot): void;
  isSharedWithHistorical(attachmentId: string): boolean;
  client?: typeof quoteAttachmentClient;
  token?: () => string;
}): QuoteAttachmentController {
  const client = options.client ?? quoteAttachmentClient;
  const token = options.token ?? (() => crypto.randomUUID());
  let latestVersion = options.getVersion();
  const list = () => client.list(options.quoteId, options.revisionId);
  const commit = async (revision: QuoteRevision, version: number): Promise<AttachmentSnapshot> => {
    const rows = await list();
    latestVersion = version;
    const next = { ...revision,
      imageAttachmentIds: rows.filter((item) => item.kind === "image").map((item) => item.id),
      fileAttachmentIds: rows.filter((item) => item.kind === "file").map((item) => item.id),
      styleImageAttachmentId: rows.find((item) => item.isStyleImage)?.id ?? null };
    const snapshot = { revision: next, attachments: rows.map(view), version };
    options.onCommitted(snapshot);
    return snapshot;
  };
  return {
    mode: "server",
    async load() { return (await list()).map(view); },
    async get(id) { return view(await client.read(options.quoteId, options.revisionId, id)); },
    blob: (id) => client.download(options.quoteId, options.revisionId, id),
    async upload(revision, files, kind, _createdBy, onProgress, batch) {
      latestVersion = Math.max(latestVersion, options.getVersion());
      let current = revision;
      let completed = 0;
      if (batch && (batch.tokens.length !== files.length || new Set(batch.tokens).size !== files.length))
        throw new Error("请重新核对附件列表。");
      // Each File receives one token before its request. Never mint another token for a network retry.
      for (const [index, file] of files.entries()) {
        const uploadToken = batch?.tokens[index] ?? token();
        batch?.onStart(index);
        let phase: "upload" | "refresh" = "upload";
        try {
          const result = await client.upload(options.quoteId, options.revisionId, latestVersion, file, kind, uploadToken);
          phase = "refresh";
          const snapshot = await commit(current, result.version);
          current = snapshot.revision;
          onProgress(snapshot);
          completed += 1;
        } catch (error) {
          const failed = new PartialAttachmentBatchError(completed, error, phase);
          if (!batch || failed.needsReconciliation || !failed.rejectionMessage) throw failed;
          batch.onRejected(index, failed.rejectionMessage);
        }
      }
      return completed;
    },
    async rename(revision, attachment, name) {
      latestVersion = Math.max(latestVersion, options.getVersion());
      if (options.isSharedWithHistorical(attachment.id)) throw new Error("附件被历史 Revision 共享；名称快照规则待确认，Server candidate 暂不允许重命名。");
      const result = await client.rename(options.quoteId, options.revisionId, attachment.id, latestVersion, name);
      return commit(revision, result.version);
    },
    async unlink(revision, attachmentId) {
      latestVersion = Math.max(latestVersion, options.getVersion());
      const result = await client.unlink(options.quoteId, options.revisionId, attachmentId, latestVersion);
      return commit(revision, result.version);
    },
    async style(revision, attachmentId) {
      latestVersion = Math.max(latestVersion, options.getVersion());
      const result = await client.style(options.quoteId, options.revisionId, latestVersion, attachmentId);
      return commit(revision, result.version);
    },
    canRename: (id) => !options.isSharedWithHistorical(id),
  };
}
