import type { QuoteEditorData as Quote } from "../model/quote-editor-data";
import type { QuoteAttachmentController, AttachmentSnapshot } from "../model/quote-attachment-controller";
import { attachmentMutationNeedsReconciliation } from "../model/quote-attachment-controller";
import { isCorrectableDraftRejection } from "./quote-draft-recovery";
import { advanceAttachmentRecord } from "./quote-attachment-draft";
import { quoteServerEditorAdapter, type EditableServerQuoteRecord, type QuoteServerEditorAdapter } from "./quote-server-editor-adapter";
import { editableRecord } from "./quote-server-editor-adapter";
import { quoteServerClient } from "./quote-server-client";
import type { QuoteVersionCommand } from "../../../server/quotes/version-workflows";
import type { EstimateCommand } from "../../../server/quotes/estimate-workflows";
import type { QuoteConfirmationCommand } from "../../../server/quotes/confirmation-workflows";
import { serverQuoteFromEditable } from "./quote-server-editor-adapter";
import { confirmedCommercialTermsServerClient } from "../../confirmed-commercial-terms/client";
import type { UpdateConfirmedCommercialTermsInput } from "../../confirmed-commercial-terms/model";
export type EstimateAction = EstimateCommand extends infer C ? C extends EstimateCommand ? Omit<C, "expectedVersion"> : never : never;
export type QuoteVersionAction = QuoteVersionCommand extends infer C ? C extends QuoteVersionCommand ? Omit<C, "expectedVersion"> : never : never;

/** One per mounted editor, never a global expectedVersion or Browser writer. */
export function createQuoteEditorPersistence(initial: EditableServerQuoteRecord, adapter: QuoteServerEditorAdapter = quoteServerEditorAdapter, workflowClient = quoteServerClient, termsClient = confirmedCommercialTermsServerClient) {
  let record = structuredClone(initial);
  let busy = false;
  let blocked = false;
  let recoveryGeneration = 0;
  const exclusive = async <T>(action: () => Promise<T>, shouldBlock: (error: unknown) => boolean = () => true): Promise<T> => {
    if (busy || blocked) throw new Error("Server 写入正在进行或结果待核对，请显式重新读取");
    busy = true;
    try { return await action(); } catch (error) { if (shouldBlock(error)) blocked = true; throw error; } finally { busy = false; }
  };
  return {
    getVersion: () => record.expectedVersion,
    getBaseline: () => structuredClone(record.quote),
    canReadEstimate: () => record.estimateVisibility !== "restricted" && Array.isArray(record.quote.estimateCostHistory),
    // A read never unlocks the editor. Accept exactly the snapshot the user
    // reviewed. A later server write still fails the next PUT's version check.
    async readRecovery() {
      if (busy || !blocked) throw new Error("当前没有待核对的写入");
      const generation = ++recoveryGeneration;
      const baseline = record;
      const latest = structuredClone(await adapter.load(baseline.quote.id));
      const valid = () => !busy && blocked && generation === recoveryGeneration && baseline === record;
      if (!valid() || latest.quote.id !== baseline.quote.id ||
          !Number.isSafeInteger(latest.expectedVersion) || latest.expectedVersion < baseline.expectedVersion ||
          latest.estimateVisibility !== baseline.estimateVisibility) throw new Error("报价版本或可见范围已变化");
      return {
        base: structuredClone(baseline.quote),
        latest: structuredClone(latest),
        accept() {
          if (!valid()) throw new Error("核对结果已过期");
          record = latest;
          blocked = false;
        },
      };
    },
    save: (quote: Quote) => exclusive(async () => {
      if (record.estimateVisibility === "restricted") {
        if (Object.hasOwn(quote, "activeEstimateCost") || Object.hasOwn(quote, "estimateCostHistory")) throw new Error("Estimate content is restricted");
        record = structuredClone(await adapter.save(quote, record.expectedVersion));
        return structuredClone(record);
      }
      // Estimate lifecycle/value edits use their dedicated trusted boundary;
      // generic aggregate PUT carries the last confirmed Estimate snapshot.
      const target = { ...quote, activeEstimateCost: record.quote.activeEstimateCost, estimateCostHistory: record.quote.estimateCostHistory };
      const estimateChanged = JSON.stringify(quote.activeEstimateCost) !== JSON.stringify(target.activeEstimateCost);
      if (estimateChanged && (!quote.activeEstimateCost || quote.activeEstimateCost.id !== target.activeEstimateCost?.id)) throw new Error("Estimate identity changed in draft");
      let quoteSavedVersion: number | undefined;
      if (!estimateChanged || JSON.stringify(target) !== JSON.stringify(record.quote)) {
        const saved = await adapter.save(target, record.expectedVersion);
        record = structuredClone(saved);
        quoteSavedVersion = saved.expectedVersion;
      }
      if (estimateChanged) {
        try {
          const updated = await workflowClient.estimateWorkflow(quote.id, { action: "estimate.update", expectedVersion: record.expectedVersion, estimate: serverQuoteFromEditable(quote).activeEstimateCost! });
          record = editableRecord(updated);
        } catch (error) {
          if (quoteSavedVersion && error instanceof Error) Object.assign(error, { quoteSavedVersion });
          throw error;
        }
      }
      return structuredClone(record);
    }, error => !isCorrectableDraftRejection(error)),
    estimate: (command: EstimateAction) => exclusive(async () => {
      if (record.estimateVisibility === "restricted") throw new Error("Estimate content is restricted");
      const saved = await workflowClient.estimateWorkflow(record.quote.id, { ...command, expectedVersion: record.expectedVersion });
      record = editableRecord(saved);
      return structuredClone(record);
    }),
    workflow: (command: QuoteVersionAction) => exclusive(async () => {
      const saved = await workflowClient.versionWorkflow(record.quote.id, { ...command, expectedVersion: record.expectedVersion });
      record = editableRecord(saved);
      return structuredClone(record);
    }),
    confirmation: (command: Omit<QuoteConfirmationCommand, "expectedVersion">) => exclusive(async () => {
      record = editableRecord(await workflowClient.confirmationWorkflow(record.quote.id, { ...command, expectedVersion: record.expectedVersion }));
      return structuredClone(record);
    }),
    linkedConfirmation: (target: { revisionId: string; priceVersionId: string; expectedQuoteVersion: number }, input: UpdateConfirmedCommercialTermsInput & {businessDate?:string;proof?:string}) => exclusive(async () => {
      if (target.expectedQuoteVersion !== record.expectedVersion) throw new Error("确认来源版本已变化；请显式核对");
      const result = await termsClient.updateByQuote(record.quote.id, target.revisionId, target.priceVersionId, { ...input, expectedQuoteVersion: record.expectedVersion });
      const provenance = result.quoteProvenance;
      if (result.verifiedQuoteVersion !== record.expectedVersion || !provenance || provenance.quoteId !== record.quote.id || provenance.revisionId !== target.revisionId || provenance.priceVersionId !== target.priceVersionId) throw new Error("共享条款响应来源或版本不匹配；请显式核对");
      // Terms CAS is separate: no aggregate version/baseline or snapshot update.
      return result;
    }),
    acceptAttachment(snapshot: AttachmentSnapshot) {
      record = advanceAttachmentRecord(record, snapshot.revision.revisionId, snapshot);
    },
    coordinate(controller: QuoteAttachmentController): QuoteAttachmentController {
      return { ...controller,
        upload: (...args) => exclusive(() => controller.upload(...args), attachmentMutationNeedsReconciliation),
        rename: (...args) => exclusive(() => controller.rename(...args)),
        unlink: (...args) => exclusive(() => controller.unlink(...args)),
        style: (...args) => exclusive(() => controller.style(...args)),
      };
    },
  };
}
export type QuoteEditorPersistence = ReturnType<typeof createQuoteEditorPersistence>;
