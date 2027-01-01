"use client";
import { entryKey, entryReadiness, keepEntryCost, QuoteEntryFlow, QuoteEntryAmounts, type EntryStep } from "./quote-entry-flow";
import { useLedger } from "./fx-ledger/shared";
import { focusConfirmationField, useConfirmationReview, type ConfirmationFocus } from "./confirmation-readiness";
import type { RevisionOrderSelection } from "../model/fx-ledger";
import {useOutputPicker} from "./fx-ledger/outputs";
import { planEstimateMetrics, estimatedTotal, type PlanEstimateDetail } from "../model/plan-estimate";
import {CostTable as EntryCostTable, PlanEstimateDialog} from "@/features/next-desk/board/plan-estimate-dialog";
import {nextDeskEnabled} from "@/features/quote-center/authority/quote-authority";
import {Mix} from "@/features/next-desk/quote-studio";
import {QuoteRail} from "@/features/next-desk/boards";
import {ConfirmationHistory,EvidenceBox} from "./price-records";
import { isCorrectableDraftRejection, missingDraftTrim } from "../server/quote-draft-recovery";
import { DraftRecovery } from "./draft-recovery";
import { DraftRateReview } from "./draft-rate-review";
import {changeQuote, QuoteServerError} from "../server/quote-server-client";
import { quoteListReturn, resetQuotePriceFocus } from "../server/quote-board-return";
import {confirmationAggregateStatus} from "../model/quote-workflows";
import {EstimateCostPanel} from "./estimate-cost-panel";
import { normalizeShortLabel } from "../model/quote-short-label";
import { QuoteShortLabelInput } from "./quote-short-label-input";
import {QuoteOrderPriceEntry} from "./quote-order-pricing";
import {QuoteCreationOrigin} from "./quote-creation-origin";

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NumberPrecisionContext } from "@/components/foundation/nullable-number-input";
import { browserNumberFromExactDecimal } from "../server/quote-server-editor-adapter";
import type { QuoteEditorPersistence } from "../server/quote-editor-persistence";
import { readableEstimateQuote, type QuoteEditorData as Quote } from "../model/quote-editor-data";
import type { QuoteVersionAction } from "../server/quote-editor-persistence";
import { mergeAttachmentMirror } from "../server/quote-attachment-draft";
import { attachmentMutationNeedsReconciliation, createServerQuoteAttachmentController } from "../model/quote-attachment-controller";
import { useSearchParams } from "next/navigation";
import { useProtectedRouter as useRouter, useServerNavigationProtection } from "@/components/foundation/server-navigation-protection";
import {
  AppShell,
  AlertBanner,
  Button,
  Card,
  ErrorState,
  ContextSummary,
  Drawer,
  FormItem,
  FormSection,
  FormShell,
  Modal,
  NullableNumberInput,
  PageContainer,
  PageHeader,
  LoadingState,
  SaveBar,
  Toast,
} from "@/components/foundation";
import {
  createFabricCostLineFromLibrary,
  createTrimCostLineFromLibrary,
  defaultOtherCostLine,
  defaultBasicSettings,
  fabricLibraryItemFromCostLine,
  matchingFabricSource,
  resolveQuoteDefaults,
  supplierSuggestions,
  trimLibraryItemFromCostLine,
  upsertFabricLibraryItem,
  upsertTrimLibraryItem,
  customerSalespeopleForBrand,
  type ResolvedQuoteDefaults,
  type BasicSettingsState,
} from "../../basic-settings/model/basic-settings";
import {
  createMasterDataId,
  loadBasicSettings,
  saveBasicSettings,
} from "../../basic-settings/repository/basic-settings-repository";
import { masterSettingsAuthority } from "../../basic-settings/authority/master-settings-authority";
import { createServerQuoteMasterDependencies } from "../../basic-settings/server/quote-master-dependencies";
import type { BasicSettingsServerScope } from "../../basic-settings/server/server-basic-settings-adapter";
import { QuoteMasterServerError } from "../../basic-settings/server/quote-master-server-client";
import { calculatePriceVersionMetrics, copyPriceVersion, costLineAmount } from "../model/quote-calculations";
import {
  createEmptyOtherCostLine,
  createEmptyFabricCostLine,
  createEmptyTrimCostLine,
  createNavigationIntent,
  parseNumberDraft,
  patchStableRow,
} from "../model/quote-editor-state";
import { hasCustomerConfirmation, applyCustomerConfirmation, aggregateStatusAfterRevisionEdit, confirmationSummaryLabel, createRevisionFromSnapshot, isQuoteConfirmationComplete, removePriceVersion, summarizeRevisionConfirmations } from "../model/quote-workflows";
import { nullablePriceVersionMetrics } from "../model/quote-presentation";
import { formatFinalGarmentPrice } from "../model/final-quote-format";
import { quoteReferencesAttachment } from "../model/quote-attachments";
import { focusQuoteValidationIssue, validateCustomerConfirmation, validateQuoteCreation, validateRevisionUpdate, type QuoteValidationIssue } from "../model/quote-validation";
import { loadGlobalQuoteSettings, type GlobalQuoteSettings } from "../model/quote-settings";
import {
  applyCostSyncDecisions,
  createCostSyncCandidates,
  detectUnconfirmedCostDifferences,
  ensurePriceVersionLineGroups,
  type CostSyncCandidate,
  type CostSyncDecision,
} from "../model/price-version-cost-sync";
import {
  BASE_PRICE_VERSION_NAME,
  getDefaultRevision,
  normalizeSinglePriceVersionName,
  type FabricCostLine,
  type OtherCostLine,
  type PriceVersion,
  type QuoteRevision,
  type QuoteRevisionReason,
  type TrimCostLine,
} from "../model/quote-view-model";
import { mockQuoteRepository } from "../repository/mock-quote-repository";
import { assertBrowserQuoteWrite, isBrowserQuoteFrozen } from "../authority/quote-writer-mode";
import { deleteBrowserQuoteAttachment } from "../model/quote-attachment-controller";
import { indexedDbAttachmentRepository } from "../repository/indexeddb-attachment-repository";
import { CostTable, FabricCostTable, TrimCostTable } from "./cost-table";
import { NextPricePlanSaveModal } from "./next-price-plan-save-modal";
import { createNextCostSyncCandidates, applyNextCostSyncDecisions } from "../model/next-price-plan-sync";
import { PriceVersionSelector, pricePlanLabel } from "./price-version-selector";
import { QuoteBaseInfo } from "./quote-base-info";
import { QuoteCockpit } from "./quote-metrics";
import { QuotePricingSettings } from "./quote-pricing-settings";
import { QuoteExportModal, type QuoteExportGuardMode, type QuoteExportScope } from "./quote-export-modal";
import { RevisionManagerModal } from "./revision-manager-modal";
import { ValidationSummary } from "./validation-summary";
import { type StylePasteHandle, QuoteAttachmentPanel, revisionLegacyStyleReference, useAttachmentAsset } from "./attachment-panel";
import { QuoteQuickNavigation, type QuoteQuickNavigationItem } from "./quote-quick-navigation";
import { QuoteActionBar, QuotePageActions, type QuoteActionBarMode, type QuoteActionDescriptor } from "./quote-action-bar";
import { activateEstimateCost, createEstimateCostFromRevision, ignoreEstimateCostForCurrentRevision, restoreHistoricalEstimateCost } from "../model/estimate-cost";
import type { EstimateCost } from "../model/quote-view-model";
import type { EstimateAction } from "../server/quote-editor-persistence";
import { PermissionAuthorityProvider, usePermissions } from "@/features/permissions";
import { assignOperationMetadata, createOperationId, createOperationLogDraft, createQuoteDeletionLog, createQuoteOperationLogs, operationLogRepository, type OperationLogDraft } from "@/features/operation-logs";
import { OperationLogModal } from "@/features/operation-logs/components/operation-log-modal";
import { QuickMasterDataCreate, type QuickMasterDataRequest } from "@/features/basic-settings/components/quick-master-data-create";
import { PriceVersionCostSyncModal, PriceVersionDifferencesModal } from "./price-version-cost-sync-modal";
import { orderRepository } from "@/features/order-center";
import { QuoteToOrderModal } from "@/features/order-center/components/quote-to-order-modal";
import { ServerLoginCard, useServerSession } from "@/features/server-auth";
import {
  ConfirmedCommercialTermsServerError,
  confirmedCommercialTermsServerClient,
  commercialTermsSummary,
  isQuoteTermsServerLinkageActivated,
  resolveQuoteTermsConfirmationAuthority,
  type ConfirmedCommercialTermsClientDto as ConfirmedCommercialTermsDto,
} from "@/features/confirmed-commercial-terms";

type VersionModalState = { mode: "copy" | "edit"; sourceId: string } | null;
type MasterSwitchIntent = { kind: "brand" | "salesperson"; value: string; label: string } | null;
type PersistIntent = "save" | "navigate" | "export";
type PriceSyncRequest = { candidates: CostSyncCandidate[]; intent: PersistIntent; switchTo?: string; baseline?: QuoteRevision } | null;
type ServerTermsState = "idle" | "legacy_pre_activation" | "loading" | "ready" | "login_required" | "forbidden" | "error";
type ConfirmationTarget = { quoteId: string; revisionId: string; priceVersionId: string; expectedQuoteVersion: number; termsVersion: number; linked: boolean; laborCurrency: "CNY" | "USD"; previousCurrency: "CNY" | "USD" | null; quoteType: "processing" | "distribution"; label: string };

const quoteTermsServerLinkageActivated = isQuoteTermsServerLinkageActivated(
  process.env.NEXT_PUBLIC_ZHIXU_CONFIRMED_TERMS_QUOTE_LINKAGE,
);

function versionId() {
  return `price-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function quoteRevisionId(quoteId: string) {
  return `${quoteId}-revision-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function costLineId(priceVersionId: string, category: string) {
  return `${priceVersionId}-${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function estimateId() {
  return `estimate-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function QuoteEditor({ initialQuote, isNew = false, persistence }: { initialQuote: Quote; isNew?: boolean; persistence?: QuoteEditorPersistence }) {
  const serverMode = Boolean(persistence);
  const nextPlans = serverMode && nextDeskEnabled();
  const [commandBusy, setServerBusy] = useState(false);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const serverBusy = commandBusy || savingDraft || attachmentBusy;
  // Ordinary saves and attachment writes advance the persisted version without
  // owning later edits. Structural commands still require an exclusive editor.
  const editGeneration = useRef(0);
  const pageGeneration = useRef(0);
  const [serverError, setServerError] = useState("");

  const versionActionPending = useRef(false);
  const [queuedPlan, setQueuedPlan] = useState<string | null>(null);
  const [recoverable, setRecoverable] = useState<"draft" | "attachment" | null>(null);
  const [attachmentReload, setAttachmentReload] = useState(0);
  const [rateIssue, setRateIssue] = useState("");
  useEffect(() => {
    if (nextPlans && (serverError || rateIssue)) {
      document.querySelector(".ops-workspace")?.scrollTo({ top: 0 });
    }
  }, [nextPlans, serverError, rateIssue]);
  const pendingDraftSave = useRef<{ quoteId: string; plan: string; version: number } | null>(null);
  const costSyncPending = useRef(false);
  const [unsafeNumbers, setUnsafeNumbers] = useState<Set<string>>(() => new Set());
  const precisionUnsafe = useCallback((id: string, unsafe: boolean) => setUnsafeNumbers((current) => {
    if (current.has(id) === unsafe) return current;
    const next = new Set(current); if (unsafe) next.add(id); else next.delete(id); return next;
  }), []);
  const [discardInvalid, setDiscardInvalid] = useState(0);
  const precision = useMemo(() => ({ discardInvalid, unsafe: precisionUnsafe, valid: (draft: string) => {
    if (!draft.trim()) return true;
    try { browserNumberFromExactDecimal(draft.endsWith(".") ? `${draft}0` : draft, "editor.input"); return true; } catch { return false; }
  } }), [discardInvalid, precisionUnsafe]);
  const quoteFrozen = isBrowserQuoteFrozen();
  const router = useRouter();
  const listParams = useSearchParams();
  const serverSession = useServerSession();
  const frozenPrice=serverMode&&nextDeskEnabled()&&!!listParams.get("frozen");
  const fromPrices=serverMode&&nextDeskEnabled()&&listParams.get("fromPrices")==="1";
  const [createdRevisionId, setCreatedRevisionId] = useState("");
  const returnParams=new URLSearchParams({id:initialQuote.id,prices:"1"});
  for(const k of ["view","filing","back","row","find","group"])if(listParams.get(k))returnParams.set(k,listParams.get(k)!);
  if (createdRevisionId) {
    returnParams.set("group", createdRevisionId);
    returnParams.delete("row");
  }
  const quoteListHref = fromPrices ? "/quote-center/detail?" + returnParams.toString() : nextDeskEnabled() ? quoteListReturn(serverSession, listParams, initialQuote.id) : "/quote-center";
  const q3Authority = masterSettingsAuthority();
  const { can: permissionCan, currentUser } = usePermissions();
  const can: typeof permissionCan = (permission) => !(serverMode && ["quote.revision.delete", "order.create"].includes(permission)) && permissionCan(permission);
  const serverMasters = useMemo(() => createServerQuoteMasterDependencies(serverSession.permissions), [serverSession.permissions]);
  // Removing a pinned revision/plan from the URL remounts the editor under the
  // same ServerSheet. Its persistence already holds the newly saved revision.
  const [openingQuote] = useState(() => fromPrices && persistence ? persistence.getBaseline() : initialQuote);
  const [quote, setQuote] = useState<Quote>(openingQuote);
  const initialRevision = (fromPrices&&serverSession.hasPermission("quote.revision.view")?openingQuote.revisions.find(r=>r.revisionId===listParams.get("revision")):null)??getDefaultRevision(openingQuote);
  const [viewedRevisionId, setViewedRevisionId] = useState(initialRevision.revisionId);
  const [activePriceId, setActivePriceId] = useState(((fromPrices || listParams.has("reviewPage"))?initialRevision.priceVersions.find(p=>p.id===listParams.get("plan"))?.id:null)??initialRevision.priceVersions[0]?.id??"");
  const [versionModal, setVersionModal] = useState<VersionModalState>(null);
  const [priceVersionDeleteTargetId, setPriceVersionDeleteTargetId] = useState<string | null>(null);
  const [versionDraft, setVersionDraft] = useState({ name: "", quantity: "", description: "" });
  const [planLabelDraft, setPlanLabelDraft] = useState<string | null>(null);
  const [planLabelRequired, setPlanLabelRequired] = useState(false);
  const [planLabelComposing, setPlanLabelComposing] = useState(false);
  const [versionError, setVersionError] = useState("");
  const [toast, setToast] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const [createAttempted, setCreateAttempted] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);
  const [pendingLogout, setPendingLogout] = useState(false);
  const [masterData, setMasterData] = useState<BasicSettingsState>(serverMode ? {systemDefaults:{usdCnyRate:null,markupRate:null,laborCurrency:"CNY",defaultOtherCost:null},brands:[],customerSalespeople:[],fabricLibrary:[],trimLibrary:[],brandAliases:[],purchasedTrimCostRules:[]} : defaultBasicSettings);
  const [serverSupplierOptions, setServerSupplierOptions] = useState<string[]>([]);
  const [masterSettings, setMasterSettings] = useState<GlobalQuoteSettings | null>(null);
  const [masterStatus, setMasterStatus] = useState<"loading" | "ready" | "error">("loading");
  const [masterError, setMasterError] = useState("");
  const [masterRetry, setMasterRetry] = useState(0);
  const [stickyVisible, setStickyVisible] = useState(false);
  const [headerActionMode, setHeaderActionMode] = useState<QuoteActionBarMode>("compact");
  const [pricingOpen, setPricingOpen] = useState(false);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [inlineCost,setInlineCost]=useState(false);
  const [checkFocus, setCheckFocus] = useState<ConfirmationFocus | null>(() => {
    const page = listParams.get("reviewPage");
    if (!nextPlans || listParams.get("revision") !== initialRevision.revisionId || listParams.get("plan") !== activePriceId ||
        (page !== "base" && page !== "cost" && page !== "price")) return null;
    return { page, planId: activePriceId, field: listParams.get("reviewField") ?? "" };
  });
  const [entrySteps, setEntrySteps] = useState<Record<string, EntryStep>>(() => checkFocus
    ? { [JSON.stringify([initialRevision.revisionId, activePriceId])]: checkFocus.page } : {});
  const [estimateField, setEstimateField] = useState<string>();
  const [entryIssue, setEntryIssue] = useState<{ key: string; message: string }>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const pricePicker=useOutputPicker(serverMode&&nextDeskEnabled()&&serverSession.hasPermission("commercial.sale.view"));
  const [exportPlans,setExportPlans]=useState<import("./quote-export-modal").ExportPlans>({});
  const [exportFields,setExportFields]=useState<import("../export/customer-fields").CustomerField[]>([]);
  const [exportScope, setExportScope] = useState<QuoteExportScope>("all");
  const [exporting, setExporting] = useState(false);
  const [quoteToOrderOpen, setQuoteToOrderOpen] = useState(false);
  const [masterSwitchIntent, setMasterSwitchIntent] = useState<MasterSwitchIntent>(null);
  const [quickMasterRequest, setQuickMasterRequest] = useState<QuickMasterDataRequest | null>(null);
  const masterSwitchSequenceRef = useRef(0);
  const titleSentinelRef = useRef<HTMLDivElement>(null);
  const pendingAttachmentDeletesRef = useRef<Set<string>>(new Set());
  const pendingAuditLogsRef = useRef<OperationLogDraft[]>([]);
  const defaultsStateRef = useRef({
    rateTouched: false,
    trimsTouched: false,
    otherTouched: false,
    rateAuto: isNew && initialRevision.priceVersions[0]?.pricingParameters.usdCnyRate !== null,
    trimsAuto: false,
    otherAuto: false,
  });
  const [businessDate,setBusinessDate]=useState("");
  const [proof,setProof]=useState("");
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [confirmationDraft, setConfirmationDraft] = useState({ labor: "", garment: "", note: "" });
  const [confirmationError, setConfirmationError] = useState("");
  const [confirmationTarget, setConfirmationTarget] = useState<ConfirmationTarget | null>(null);
  const [confirmationReview, setConfirmationReview] = useState<ConfirmedCommercialTermsDto | null>(null);
  const [currencyReviewed, setCurrencyReviewed] = useState(false);
  const [serverTerms, setServerTerms] = useState<ConfirmedCommercialTermsDto | null>(null);
  const [serverTermsState, setServerTermsState] = useState<ServerTermsState>("idle");
  const [revisionManagerOpen, setRevisionManagerOpen] = useState(false);
  const [operationLogOpen, setOperationLogOpen] = useState(false);
  const [priceSyncRequest, setSyncDialog] = useState<PriceSyncRequest>(null);
  const confirmedNavigation = useServerNavigationProtection({ dirty: isDirty, blocked: serverMode && (serverBusy || Boolean(serverError) || Boolean(priceSyncRequest)), message: "请先完成当前报价保存或核对原请求，再离开。" });
  const [priceDifferencesOpen, setPriceDifferencesOpen] = useState(false);
  const [exportDifferenceWarningOpen, setExportDifferenceWarningOpen] = useState(false);
  const [confirmationValidationIssues, setConfirmationValidationIssues] = useState<QuoteValidationIssue[]>([]);
  const stylePasteRef = useRef<StylePasteHandle>(null);
  const [stylePasting, setStylePasting] = useState(false);
  const [attachmentPreviewId, setAttachmentPreviewId] = useState<string | null>(null);
  const [pendingEstimateGeneration, setPendingEstimateGeneration] = useState<{ source: QuoteRevision; regenerate: boolean; sourcePriceVersionId?: string } | null>(null);
  const savedQuoteRef = useRef<Quote | null>(isNew ? null : structuredClone(openingQuote));

  const currentRevision = getDefaultRevision(quote);
  const revision = quote.revisions.find((item) => item.revisionId === viewedRevisionId) ?? currentRevision;
  const isHistorical = frozenPrice||revision.revisionId !== quote.defaultRevisionId;
  const activeVersion = revision.priceVersions.find((version) => version.id === activePriceId) ?? revision.priceVersions[0];
  const canViewCommercialSale = !serverMode || serverSession.hasPermission("commercial.sale.view");
  const canEditCommercialSale = !serverMode || serverSession.hasPermission("commercial.sale.view") && serverSession.hasPermission("commercial.sale.edit");
  const canEditCommercialLabor = !serverMode || serverSession.hasPermission("commercial.labor.view") && serverSession.hasPermission("commercial.labor.edit");
  const selectionKey = `${quote.id}/${revision.revisionId}/${activeVersion.id}`;
  const confirmationSelection = useRef(selectionKey);
  useEffect(() => { confirmationSelection.current = selectionKey; }, [selectionKey]);
  const activeServerTerms = serverTerms?.quoteProvenance?.quoteId === quote.id
    && serverTerms.quoteProvenance.revisionId === revision.revisionId
    && serverTerms.quoteProvenance.priceVersionId === activeVersion?.id
    ? serverTerms
    : null;
  const activeServerTermsState = serverTermsState === "ready" && !activeServerTerms ? "loading" : serverTermsState;
  const activeConfirmationAuthority = resolveQuoteTermsConfirmationAuthority({
    activated: serverMode || quoteTermsServerLinkageActivated,
    lookupReady: activeServerTermsState === "ready",
    linkage: activeServerTerms?.linkage ?? null,
  });
  const activePriceDisplayName = revision.priceVersions.length === 1 ? BASE_PRICE_VERSION_NAME : activeVersion?.name;
  const activeProductionLabel = activeVersion?.pricingParameters.manufacturingPresetName || activeVersion?.pricingParameters.manufacturingCountry || "未设置制作国家";
  const liveRevisionValidationIssues = validateRevisionUpdate(revision).issues;
  const metrics = activeVersion ? nullablePriceVersionMetrics(activeVersion) : null;
  const pageTitle = revision.baseInfo.quoteStyleNo.trim() || (isNew ? "新建报价" : "未填写款号");
  const pageSubtitle = revision.baseInfo.styleName.trim() || "未填写款式名称";
  const quoteStatusLabel = {
    draft: "草稿",
    quoting: "报价中",
    partially_confirmed: "部分确认",
    confirmed: "已确认",
  }[quote.aggregateStatus];
  const {confirmedCount, totalCount} = revision.confirmationSummary;
  const revisionStatus = confirmedCount === 0 ? "待客户确认"
    : confirmedCount === totalCount ? "客户已确认" : `部分确认 · ${confirmedCount}/${totalCount}`;
  const linkedCurrentConfirmationComplete = activeServerTerms?.linkage === "linked" && isQuoteConfirmationComplete(
    revision.baseInfo.quoteType,
    activeServerTerms.current?.confirmedLaborPrice,
    activeServerTerms.current?.customerConfirmedPrice,
  );
  const activeConfirmationLabel = !isHistorical && activeServerTerms?.linkage === "linked"
    ? activeServerTerms.current && (activeServerTerms.current.saleVisibility==="restricted" || activeServerTerms.current.laborVisibility==="restricted") ? "确认金额受限" : linkedCurrentConfirmationComplete
      ? "已确认（Server current）"
      : "未确认（Server current）"
    : !isHistorical && activeConfirmationAuthority === "unknown_blocked" ? "关联未核实" : confirmationSummaryLabel(revision.confirmationSummary);
  const brandOptions = masterData.brands.filter((brand) => brand.status === "active").map((brand) => ({ value: brand.id, label: brand.name }));
  const salespersonOptions = customerSalespeopleForBrand(masterData, revision.baseInfo.brandId).map((person) => ({ value: person.id, label: person.name }));
  const supplierOptions = q3Authority === "server" ? serverSupplierOptions : supplierSuggestions(masterData);
  const canQ3 = (permission: Parameters<typeof can>[0]) => q3Authority === "frozen" ? false : q3Authority === "server" ? serverSession.hasPermission(permission) : can(permission);
  const attachmentController = useMemo(() => persistence ? persistence.coordinate(createServerQuoteAttachmentController({
    quoteId: initialQuote.id, revisionId: viewedRevisionId, getVersion: persistence.getVersion,
    isSharedWithHistorical: (id) => persistence.getBaseline().revisions.some((item) => item.readOnly && [...item.imageAttachmentIds, ...item.fileAttachmentIds].includes(id)),
    onCommitted: (snapshot) => {
      persistence.acceptAttachment(snapshot);
      setQuote((current) => mergeAttachmentMirror(current, snapshot.revision.revisionId, snapshot));
    },
  })) : undefined, [persistence, initialQuote.id, viewedRevisionId]);
  const legacyStyleReference = serverMode ? undefined : revisionLegacyStyleReference(revision);
  const styleImageAsset = useAttachmentAsset(revision.styleImageAttachmentId, legacyStyleReference, attachmentController);
  const checkPricing = nextPlans && !isNew && !isHistorical && revision.baseInfo.quoteType === "distribution";
  const lock = useLedger<{ locked: boolean; enabled?: boolean }>("pricingLock", { quoteId: quote.id, revisionId: revision.revisionId }, checkPricing);
  const enforceLock = checkPricing && lock.value?.enabled !== false;
  const lockedRevision = enforceLock && (lock.value?.locked === true || linkedCurrentConfirmationComplete ||
    revision.confirmationSummary.confirmedCount > 0);
  const pricingReadOnly = checkPricing && (!lock.value || lockedRevision);
  const confirmedPlan = enforceLock && (activeServerTerms?.linkage === "linked"
    ? linkedCurrentConfirmationComplete : Boolean(activeVersion.confirmation));
  const canEditQuote = !frozenPrice && (!serverMode || masterStatus === "ready") && !quoteFrozen && can("quote.edit");
  const canEditCosts = canEditQuote && can("quote.cost.edit");
  const writeLocked = commandBusy || (!nextPlans && serverBusy) || Boolean(serverError);
  const pendingEdit = nextDeskEnabled() && !isHistorical && canEditQuote && writeLocked;
  const quoteReadOnly = isHistorical || !canEditQuote || writeLocked || pricingReadOnly;
  const entryPages = nextPlans && !isNew && !frozenPrice && revision.baseInfo.quoteType === "distribution"
    && (isHistorical || (enforceLock && !!lock.value));
  const canReadEstimate = can("estimate.view") && can("quote.cost.view") && serverSession.hasPermission("commercial.labor.view");
  const preparation = entryPages && !isHistorical && !lockedRevision && !quoteFrozen && canEditCosts
    && can("estimate.edit") && canReadEstimate;
  const workingKey = preparation ? entryKey(revision, activeVersion) : revision.revisionId;
  const oldRevision = initialQuote.revisions.find(r => r.revisionId === revision.revisionId);
  const oldPlan = oldRevision?.priceVersions.find(p => p.id === activeVersion.id);
  const oldReadiness = oldRevision && oldPlan ? entryReadiness(oldRevision, oldPlan) : null;
  const entryRef = { quoteId: quote.id, revisionId: revision.revisionId, priceVersionId: activeVersion.id };
  const quoteVersion = persistence?.getVersion();
  const reviewed = useLedger<PlanEstimateDetail>("planEstimate", entryRef, entryPages && canReadEstimate, quoteVersion);
  // Keep the same plan mounted while an acknowledged write refreshes its cost.
  // Only the fresh response may authorize a new cost review or confirmation.
  const displayedCost = reviewed.value ?? reviewed.refreshingValue;
  // A saved cost draft may already contain every line. Resume it until explicitly reviewed.
  const startStep = !oldReadiness || oldReadiness.base ? "base" : displayedCost?.manuallyReviewed ? "price" : "cost";
  const entryStep: EntryStep = entryPages ? (entrySteps[workingKey] ?? (preparation ? startStep : "price")) : "price";
  const baseOnly = entryPages && entryStep === "base";
  const costReady = reviewed.value && reviewed.value.version === quoteVersion;
  const workingCost = reviewed.value && !costReady ? undefined : displayedCost;
  const readiness = preparation ? entryReadiness(revision, activeVersion) : null;
  const preparing = preparation && (!workingCost?.manuallyReviewed || !!readiness?.base);
  const pricePreview = preparing && entryStep === "price";
  const costReadOnly = isHistorical || !canEditCosts || writeLocked || pricingReadOnly || pricePreview;
  const missingBase = preparation && entryStep === "cost" && !!readiness?.base;
  const costError = reviewed.error || (reviewed.value && !costReady ? "报价资料已变化，请重新核对成本。" : undefined);
  const offered = metrics?.finalGarmentPrice;
  // A draft FX edit reprices the independent USD labor only. A locked or historical
  // plan keeps the rate of the selected record, even if other form fields are dirty.
  const draftPricing = activeVersion.pricingParameters;
  const entryRate = entryPages && isDirty && !isHistorical && !pricingReadOnly && !quoteFrozen
    && draftPricing.laborCurrency === "USD"
    ? draftPricing.usdCnyRate == null ? null : String(draftPricing.usdCnyRate)
    : workingCost?.rate ?? null;
  const entryMetrics = workingCost ? planEstimateMetrics(workingCost.values, entryRate) : null;
  const reviewCost = entryStep === "cost" && (!preparation || !!workingCost?.manuallyReviewed);
  const hideBreakdown = baseOnly || reviewCost || missingBase || (entryStep === "cost" && !workingCost);
  const viewEntryPage = (step: EntryStep) => {
    pageGeneration.current++;
    setEntrySteps(steps => ({ ...steps, [workingKey]: step }));
    setEntryIssue(undefined);
    requestAnimationFrame(() => titleSentinelRef.current?.closest(".ops-workspace")?.scrollTo({ top: 0 }));
  };
  const changeStep = async (step: EntryStep) => {
    if (!preparation || serverBusy || writeLocked || unsafeNumbers.size || priceSyncRequest || step === entryStep) return;
    const { base, cost } = entryReadiness(revision, activeVersion);
    const issue = step === "base" ? undefined : base || (step === "price" && !reviewCost ? cost : undefined);
    if (issue) {
      setEntryIssue({ key: workingKey, message: issue });
      return;
    }
    setEntryIssue(undefined);
    if (step === "price" && (!costReady || !workingCost?.canEdit)) return;
    const page = pageGeneration.current;
    if (isDirty) {
      try { if (!await requestPersist("save", true) || page !== pageGeneration.current) return; }
      catch (error) { reportServerSaveFailure(error); return; }
    }
    if (step === "price" && persistence && workingCost) {
      setServerBusy(true);
      try {
        await keepEntryCost(entryRef, persistence.getVersion(), workingCost.estimateVersion);
      } catch (error) {
        setEntrySteps(steps => ({ ...steps, [workingKey]: "cost" }));
        setEntryIssue({ key: workingKey, message: error instanceof Error ? error.message : "请重新核对成本" });
        lock.reload();
        return;
      } finally {
        setServerBusy(false);
        reviewed.reload();
      }
    }
    viewEntryPage(step);
  };
  const unconfirmedCostDifferences = detectUnconfirmedCostDifferences(revision);

  const updateRevision = (next: QuoteRevision) => {
    if (quoteReadOnly || next.revisionId !== quote.defaultRevisionId) return;
    editGeneration.current++;
    if (entryIssue) setEntryIssue(undefined);
    const confirmationSummary = summarizeRevisionConfirmations(next);
    const normalized = { ...next, confirmationSummary };
    setQuote((current) => ({
      ...current,
      aggregateStatus: aggregateStatusAfterRevisionEdit(current.aggregateStatus, confirmationSummary),
      revisions: current.revisions.map((item) => {
        if (item.revisionId !== normalized.revisionId) return item;
        // Attachment results can arrive between the field render and this edit.
        return !persistence ? normalized : {
          ...normalized, imageAttachmentIds: item.imageAttachmentIds, fileAttachmentIds: item.fileAttachmentIds,
          styleImageAttachmentId: item.styleImageAttachmentId,
        };
      }),
    }));
    setIsDirty(true);
  };
  const updateActiveVersion = (updater: (version: PriceVersion) => PriceVersion) => updateRevision({ ...revision, priceVersions: revision.priceVersions.map((version) => version.id === activeVersion.id ? updater(version) : version) });
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(""), 2600); };
  const commitEstimateGeneration = async (source: QuoteRevision, sourcePriceVersionId?: string) => {
    if (quoteFrozen) return;
    if (serverMode) {
      if (await serverEstimateAction({ action: pendingEstimateGeneration?.regenerate ? "estimate.regenerate" : "estimate.generate", sourceRevisionId: source.revisionId, ...(sourcePriceVersionId ? { sourcePriceVersionId } : {}) })) setPendingEstimateGeneration(null);
      return;
    }
    const now = new Date().toISOString();
    const estimate = createEstimateCostFromRevision({
      quoteId: quote.id,
      revision: source,
      id: estimateId(),
      generatedAt: now,
      generatedBy: currentRevision.baseInfo.salespersonName || "当前用户",
    });
    setQuote((current) => activateEstimateCost(readableEstimateQuote(current), estimate));
    pendingAuditLogsRef.current.push(createOperationLogDraft({ actor: { userId: currentUser.id, userName: currentUser.name }, module: "报价中心", entityType: "EstimateCost", entityId: estimate.id, quoteId: quote.id, action: "生成估算成本", afterData: { quoteStyleNo: source.baseInfo.quoteStyleNo, styleName: source.baseInfo.styleName, revisionLabel: source.revisionLabel, laborCurrency: source.priceVersions[0]?.pricingParameters.laborCurrency, values: { "来源报价版本": source.revisionLabel } } }));
    setPendingEstimateGeneration(null);
    setIsDirty(true);
    notify(`已基于报价版本 ${source.revisionLabel} 生成估算成本`);
  };
  const requestEstimateGeneration = (source: QuoteRevision, regenerate: boolean, sourcePriceVersionId?: string) => {
    if (quoteFrozen) return;
    if (serverMode) { setPendingEstimateGeneration({ source, regenerate, sourcePriceVersionId }); return; }
    if (regenerate && quote.activeEstimateCost) { setRevisionManagerOpen(false); setPendingEstimateGeneration({ source, regenerate }); }
    else void commitEstimateGeneration(source);
  };
  const changeEstimate = (estimate: EstimateCost) => {
    if (quoteFrozen) return;
    editGeneration.current++;
    setQuote((current) => ({ ...current, activeEstimateCost: estimate }));
    setIsDirty(true);
  };
  const restoreEstimate = async (historyId: string) => {
    if (quoteFrozen) return;
    if (serverMode) {
      if (window.confirm("恢复将克隆历史估算为新的当前估算，并归档已有当前估算。继续？")) await serverEstimateAction({ action: "estimate.restore", estimateId: historyId });
      return;
    }
    const restoredId = estimateId();
    setQuote((current) => restoreHistoricalEstimateCost(readableEstimateQuote(current), historyId, { id: restoredId, generatedAt: new Date().toISOString(), generatedBy: currentRevision.baseInfo.salespersonName || "当前用户" }));
    pendingAuditLogsRef.current.push(createOperationLogDraft({ actor: { userId: currentUser.id, userName: currentUser.name }, module: "报价中心", entityType: "EstimateCost", entityId: restoredId, quoteId: quote.id, action: "恢复历史估算成本", beforeData: { quoteStyleNo: currentRevision.baseInfo.quoteStyleNo, styleName: currentRevision.baseInfo.styleName, revisionLabel: currentRevision.revisionLabel, values: { "历史估算成本": historyId } }, afterData: { quoteStyleNo: currentRevision.baseInfo.quoteStyleNo, styleName: currentRevision.baseInfo.styleName, revisionLabel: currentRevision.revisionLabel, values: { "新估算成本": restoredId } } }));
    setIsDirty(true);
    notify("已从历史记录克隆为新的当前估算成本");
  };

  useEffect(() => {
    if (!isDirty) return;
    const protect = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [isDirty]);

  useEffect(() => {
    let active = true;
    if (q3Authority === "server" && (serverSession.status !== "authenticated" || !serverSession.hasPermission("quote.view"))) return;
    void Promise.resolve().then(async () => {
      try {
        const loaded = q3Authority === "server"
          ? await serverMasters.load()
          : { state: loadBasicSettings(), settings: loadGlobalQuoteSettings() };
        if (!active) return;
        setMasterData(loaded.state);
        setMasterSettings(loaded.settings);
        if (q3Authority === "server" && "supplierOptions" in loaded) setServerSupplierOptions(loaded.supplierOptions);
        setMasterStatus("ready");
        setMasterError("");
      } catch (error) {
        if (!active) return;
        if (error instanceof QuoteMasterServerError && error.status === 401) serverSession.invalidate();
        setMasterError("基础资料或报价设置读取失败；未回退到 Browser 数据。");
        setMasterStatus("error");
      }
    });
    return () => { active = false; };
  }, [q3Authority, serverMasters, serverSession, masterRetry]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(async () => {
      if (!active) return;
      if (isNew || isHistorical || !activeVersion) {
        setServerTerms(null);
        setServerTermsState("idle");
        return;
      }
      if (!serverMode && !quoteTermsServerLinkageActivated) {
        setServerTerms(null);
        setServerTermsState("legacy_pre_activation");
        return;
      }
      if (serverSession.status === "checking") {
        setServerTermsState("loading");
        return;
      }
      if (serverSession.status !== "authenticated") {
        setServerTerms(null);
        setServerTermsState(serverSession.status === "anonymous" ? "login_required" : "error");
        return;
      }
      if (!serverSession.hasPermission("quote.view")) {
        setServerTerms(null);
        setServerTermsState("forbidden");
        return;
      }
      setServerTermsState("loading");
      try {
        const result = await confirmedCommercialTermsServerClient.getByQuote(quote.id, revision.revisionId, activeVersion.id);
        if (!active) return;
        // A lower/unchanged terms version may carry revoked grants. Never retain
        // an older, broader projection merely because its business CAS is newer.
        setServerTerms(result);
        setServerTermsState("ready");
      } catch (error) {
        if (!active) return;
        setServerTerms(null);
        if (error instanceof ConfirmedCommercialTermsServerError && error.status === 401) {
          serverSession.invalidate();
          setServerTermsState("login_required");
        } else if (error instanceof ConfirmedCommercialTermsServerError && error.status === 403) {
          setServerTermsState("forbidden");
        } else {
          setServerTermsState("error");
        }
      }
    });
    return () => { active = false; };
  }, [activeVersion, isHistorical, isNew, quote.id, revision.revisionId, serverSession, serverMode]);

  useEffect(() => {
    const target = titleSentinelRef.current;
    if (!target) return;
    const observer = new IntersectionObserver(([entry]) => setStickyVisible(!entry.isIntersecting), { root: target.closest(".ops-workspace"), rootMargin: "-68px 0px 0px", threshold: 0 });
    observer.observe(target);
    return () => observer.disconnect();
  }, [masterStatus, isNew]);

  const finishDeparture = async () => {
    if (pendingLogout) {
      try {
        await serverSession.logout();
        setIsDirty(false);
        setPendingLogout(false);
        setPendingNavigation(null);
      } catch { notify('退出未完成，当前草稿保留；请重试或继续编辑。'); }
      return;
    }
    const target = pendingNavigation;
    setIsDirty(false);
    setPendingNavigation(null);
    if (target) confirmedNavigation(() => router.push(target));
  };
  const cancelDeparture = () => { if (!serverBusy) { setPendingNavigation(null); setPendingLogout(false); } };
  const requestLogout = async () => {
    if (serverBusy || serverError || priceSyncRequest) { notify('请先完成当前报价保存或核对，再退出登录。'); return; }
    if (isDirty) { setPendingNavigation(null); setPendingLogout(true); return; }
    await serverSession.logout();
  };
  const requestNavigation = (target: string) => {
    if (serverMode && (serverBusy || serverError || priceSyncRequest)) { notify('请先完成当前报价保存或核对，再离开。'); return; }
    const intent = createNavigationIntent(isDirty, target);
    if (intent.pendingTarget) setPendingNavigation(intent.pendingTarget);
    if (intent.navigateTo) router.push(intent.navigateTo);
  };

  const openVersionModal = (mode: "copy" | "edit", source: PriceVersion) => {
    if (quoteFrozen) return;
    setVersionError("");
    setPlanLabelDraft(null);
    setPlanLabelRequired(false);
    setPlanLabelComposing(false);
    setVersionDraft({
      name: mode === "copy" ? "" : source.name,
      quantity: mode === "copy" || source.quantity === null ? "" : String(source.quantity),
      description: mode === "copy" ? "" : source.description,
    });
    setVersionModal({ mode, sourceId: source.id });
  };

  const needsPlanLabel = nextPlans && versionModal?.mode === "copy" && revision.baseInfo.quoteType === "distribution";
  const planLabel = planLabelDraft ?? (needsPlanLabel ? normalizeShortLabel(versionDraft.name) : "");
  const submitVersionModal = async () => {
    if (!versionModal || planLabelComposing) return;
    if (!versionDraft.name.trim()) { setVersionError("请填写价格版本名称"); return; }
    if (needsPlanLabel && !normalizeShortLabel(planLabel)) { setPlanLabelRequired(true); return; }
    const quantity = parseNumberDraft(versionDraft.quantity);
    if (quantity === null) { setVersionError("请填写价格版本数量"); return; }
    if (serverMode) {
      try { browserNumberFromExactDecimal(versionDraft.quantity, "priceVersion.quantity"); }
      catch { setVersionError("数量无法安全精确读写；草稿保留，未执行版本命令。"); return; }
    }
    const sourceVersions = normalizeSinglePriceVersionName(revision.priceVersions);
    const source = sourceVersions.find((version) => version.id === versionModal.sourceId);
    if (!source) return;
    if (serverMode) {
      const completed = await serverVersionAction({ action: versionModal.mode === "copy" ? "price.create" : "price.update", revisionId: revision.revisionId, priceVersionId: source.id, name: versionDraft.name.trim(), quantity: versionDraft.quantity, description: versionDraft.description,
        ...(needsPlanLabel && { shortName: normalizeShortLabel(planLabel) }) });
      if (completed) setVersionModal(null);
      return;
    }
    if (versionModal.mode === "edit") {
      updateRevision({ ...revision, priceVersions: revision.priceVersions.map((version) => version.id === source.id ? { ...version, name: versionDraft.name.trim(), quantity, description: versionDraft.description } : version) });
      notify("价格版本信息已更新");
    } else {
      const creatingSecondVersion = sourceVersions.length === 1;
      const id = versionId();
      // 旧数据只在用户明确执行复制时建立确定关系；绝不按名称猜测关联。
      const linkedSource = ensurePriceVersionLineGroups(source);
      const copied = copyPriceVersion(linkedSource, { id, name: versionDraft.name.trim(), quantity, description: versionDraft.description });
      const priceVersions = [...sourceVersions.map((version) => version.id === linkedSource.id ? linkedSource : version), copied];
      updateRevision({ ...revision, priceVersions, confirmationSummary: summarizeRevisionConfirmations({ priceVersions }) });
      setActivePriceId(id);
      notify(creatingSecondVersion ? "已创建价格版本，基础价格数量保持不变" : "已复制当前价格版本，客户确认结果未复制");
    }
    setVersionModal(null);
  };

  const updateFabricLine = (lineId: string, patch: Partial<FabricCostLine>) => updateActiveVersion((version) => ({ ...version, fabrics: patchStableRow(version.fabrics, lineId, patch) }));
  const changeFabricPurchaseUnit = (lineId: string, purchaseUnit: FabricCostLine["purchaseUnit"]) => {
    const line = activeVersion.fabrics.find((item) => item.id === lineId);
    if (!line || line.purchaseUnit === purchaseUnit) return;
    updateFabricLine(lineId, { purchaseUnit });
    notify("采购单位已改变，请确认对应单价；系统未进行 RMB/kg 与 RMB/m 换算。");
  };
  const updateTrimLine = (lineId: string, patch: Partial<TrimCostLine>) => {
    defaultsStateRef.current.trimsTouched = true;
    defaultsStateRef.current.trimsAuto = false;
    updateActiveVersion((version) => ({ ...version, trims: patchStableRow(version.trims, lineId, patch) }));
  };
  const updateOtherLine = (lineId: string, patch: Partial<OtherCostLine>) => {
    defaultsStateRef.current.otherTouched = true;
    defaultsStateRef.current.otherAuto = false;
    updateActiveVersion((version) => ({
      ...version,
      otherCosts: version.otherCosts.map((line) => {
        if (line.id !== lineId) return line;
        const next = {
          ...line,
          ...patch,
          id: line.id,
          source: line.source === "global" ? "global" as const : "manual" as const,
          overridden: line.source === "global" ? true : line.overridden,
        };
        return { ...next, amount: costLineAmount(next) };
      }),
    }));
  };

  const addFabricLine = () => updateActiveVersion((version) => ({ ...version, fabrics: [...version.fabrics, createEmptyFabricCostLine(costLineId(version.id, "fabric"))] }));
  const addTrimLine = () => {
    defaultsStateRef.current.trimsTouched = true;
    defaultsStateRef.current.trimsAuto = false;
    updateActiveVersion((version) => ({ ...version, trims: [...version.trims, createEmptyTrimCostLine(costLineId(version.id, "trim"))] }));
  };
  const addOtherLine = () => {
    defaultsStateRef.current.otherTouched = true;
    defaultsStateRef.current.otherAuto = false;
    updateActiveVersion((version) => ({ ...version, otherCosts: [...version.otherCosts, createEmptyOtherCostLine(costLineId(version.id, "other"))] }));
  };

  const persistMaster = async (scope: BasicSettingsServerScope, next: BasicSettingsState) => {
    if (q3Authority === "frozen") throw new Error("迁移维护中，基础资料只读");
    if (q3Authority === "server") {
      if (serverSession.status !== "authenticated") throw new Error("Server 会话未就绪");
      try {
        const result = await serverMasters.persist(scope, masterData, next);
        if (result.supplierOptions) setServerSupplierOptions(result.supplierOptions);
        return result;
      } catch (error) {
        if (error instanceof QuoteMasterServerError && error.status === 401) serverSession.invalidate();
        throw error;
      }
    }
    return { state: saveBasicSettings(next) };
  };

  const masterSaveError = (error: unknown, kind: string) => {
    if (error instanceof QuoteMasterServerError) {
      if (error.status === 401) return `Server 会话失效；${kind}未保存，报价草稿保留。`;
      if (error.status === 403) return `Server 权限不足；${kind}未保存，报价草稿保留。`;
      if (error.status === 409) return `Server 资料已变更；${kind}未保存，请核对最新版本。`;
    }
    return `${kind}保存失败；未写入 Browser 基础资料，报价草稿保留。`;
  };

  const saveFabricToLibrary = async (line: FabricCostLine) => {
    if (!line.name.trim()) { notify("请先填写面料名称"); return; }
    const existing = matchingFabricSource(masterData.fabricLibrary, line);
    const id = existing?.id ?? createMasterDataId("fabric");
    try {
      const saved = await persistMaster("fabrics", upsertFabricLibraryItem(masterData, fabricLibraryItemFromCostLine(line, id, existing)));
      setMasterData(saved.state);
      updateFabricLine(line.id, { sourceLibraryItemId: saved.createdId ?? id });
      notify(existing ? `已更新面料库中的“${line.name.trim()}”` : `“${line.name.trim()}”已存入面料库`);
    } catch (error) { notify(masterSaveError(error, "面料库")); }
  };

  const saveTrimToLibrary = async (line: TrimCostLine) => {
    if (!line.name.trim()) { notify("请先填写辅料名称"); return; }
    if (line.usage === null) { notify("请补齐辅料用量后再入库"); return; }
    const existing = masterData.trimLibrary.find((item) => item.id === line.sourceLibraryItemId);
    const id = existing?.id ?? createMasterDataId("trim");
    try {
      const saved = await persistMaster("trims", upsertTrimLibraryItem(masterData, trimLibraryItemFromCostLine(line, id, existing)));
      setMasterData(saved.state);
      updateTrimLine(line.id, { sourceLibraryItemId: saved.createdId ?? id });
      notify(existing ? `已更新辅料库中的“${line.name.trim()}”` : `“${line.name.trim()}”已存入辅料库`);
    } catch (error) { notify(masterSaveError(error, "辅料库")); }
  };

  const flushPendingAttachmentDeletes = async () => {
    assertBrowserQuoteWrite();
    const pendingDeletes = [...pendingAttachmentDeletesRef.current];
    await Promise.all(pendingDeletes.map(async (attachmentId) => {
      if (await orderRepository.isAttachmentReferenced(attachmentId)) return;
      await deleteBrowserQuoteAttachment(attachmentId);
    }));
    pendingAttachmentDeletesRef.current.clear();
  };

  const appendSavedOperationLogs = async (savedQuote: Quote, additionalLogs: OperationLogDraft[] = []) => {
    const operationId = createOperationId();
    const createdAt = new Date().toISOString();
    const logs = assignOperationMetadata([
      ...createQuoteOperationLogs(savedQuoteRef.current ? readableEstimateQuote(savedQuoteRef.current) : null, readableEstimateQuote(savedQuote), { userId: currentUser.id, userName: currentUser.name }, createdAt, operationId),
      ...pendingAuditLogsRef.current,
      ...additionalLogs,
    ], operationId, createdAt);
    await operationLogRepository.appendMany(logs);
    pendingAuditLogsRef.current = [];
    savedQuoteRef.current = structuredClone(savedQuote);
  };

  // Validation and failed draft saves stop the original intent. In particular
  // an unrelated later upload must never resume a cancelled plan change.
  const stopDraftIntent = () => {
    if (!nextPlans) return;
    cancelMasterSwitch();
    setToast("");
    setQueuedPlan(null);
    pendingDraftSave.current = null;
    setPendingNavigation(null);
    setPendingLogout(false);
    setPriceSyncRequest(null);
    setExportOpen(false);
    setVersionModal(null);
    setRevisionManagerOpen(false);
    setPriceVersionDeleteTargetId(null);
    setPendingEstimateGeneration(null);
  };

  const handleMissingTrim = (target: Quote) => {
    const current = getDefaultRevision(target);
    const issue = missingDraftTrim(current, activePriceId, can("quote.cost.view"));
    if (!issue) return false;
    stopDraftIntent();
    notify(issue.message);
    const plan = current.priceVersions.find(item => item.id === issue.priceVersionId);
    if (plan) {
      setActivePriceId(plan.id);
      if (entryPages && plan.id === activePriceId) {
        viewEntryPage(preparation && !workingCost?.manuallyReviewed ? "cost" : "price");
      }
    }
    requestAnimationFrame(() => focusQuoteValidationIssue(issue));
    return true;
  };

  const persistQuote = async (targetQuote: Quote, additionalLogs: OperationLogDraft[] = [], background = false) => {
    if (handleMissingTrim(targetQuote)) return false;
    if (nextPlans) setRateIssue("");
    if (persistence) {
      if (serverBusy || serverError || unsafeNumbers.size) throw new Error("Server 保存被阻止：写入进行中、精度不足或待核对");
      const submitted = editGeneration.current;
      const pendingLogs = pendingAuditLogsRef.current.length;
      const setBusy = background && nextPlans ? setSavingDraft : setServerBusy;
      setBusy(true);
      try {
        const saved = await persistence.save(targetQuote);
        savedQuoteRef.current = structuredClone(saved.quote);
        pendingAuditLogsRef.current.splice(0, pendingLogs);
        if (submitted !== editGeneration.current) {
          // The next render owns the newest input. Only a successful draft
          // write schedules another pass, never a failure or an upload.
          if (background && nextPlans) {
            pendingDraftSave.current = {
              quoteId: targetQuote.id, plan: entryKey(revision, activeVersion), version: saved.expectedVersion,
            };
          }
          // The old handler must not advance the page or approve newer costs.
          return false;
        }
        setQuote(saved.quote);
        setIsDirty(false);
        notify(`报价已保存到 Server · v${saved.expectedVersion}`);
      } finally { setBusy(false); }
      return true;
    }
    await mockQuoteRepository.save(readableEstimateQuote(targetQuote));
    await appendSavedOperationLogs(targetQuote, additionalLogs);
    await flushPendingAttachmentDeletes();
    setIsDirty(false);
    notify("报价草稿已保存");
  };

  const setPriceSyncRequest = (request: PriceSyncRequest) => {
    if (!request || !nextPlans) return setSyncDialog(request);
    // Capture the same persisted snapshot as the choices, before opening the modal.
    const baseline = (persistence?.getBaseline() ?? savedQuoteRef.current)?.revisions.find(item => item.revisionId === revision.revisionId);
    setSyncDialog({ ...request, baseline });
  };

  const syncCandidates = () => {
    if (isHistorical || preparing) return [];
    const savedRevision = (persistence?.getBaseline() ?? savedQuoteRef.current)?.revisions.find(item => item.revisionId === revision.revisionId);
    return nextPlans
      ? createNextCostSyncCandidates(savedRevision, revision, activeVersion.id)
      : createCostSyncCandidates(savedRevision, revision, activeVersion.id);
  };

  const serverVersionAction = async (command?: QuoteVersionAction, view?: () => void, switchTo?: string) => {
    if (!persistence || versionActionPending.current || serverBusy || serverError || unsafeNumbers.size) return false;
    versionActionPending.current = true;
    let savedFirst = false;
    try {
      if (isDirty) {
        if (handleMissingTrim(quote)) return false;
        const target = nextPlans && revision.priceVersions.find(plan => plan.id === switchTo);
        const candidates = syncCandidates();
        if (target && candidates.length) {
          setPriceSyncRequest({ candidates, intent: "save", switchTo: target.id });
          return false;
        }
        const prompt = target ? `保存草稿并切换到${pricePlanLabel(revision.priceVersions, target)}？` : "有未保存修改。保存成功后继续版本操作？取消会保留草稿。";
        if (!window.confirm(prompt)) return false;
        if (candidates.length) {
          setPriceSyncRequest({ candidates, intent: "save" });
          notify(nextPlans ? "保存后请重新打开方案操作。" : "先完成显式成本同步选择并保存，再继续版本操作；尚未执行版本命令。");
          return false;
        }
        if (await persistQuote(quote) === false) return false;
        savedFirst = true;
      }
      if (!command) { view?.(); return true; }
      setServerBusy(true);
      const result = await persistence.workflow(command);
      setQuote(result.quote); savedQuoteRef.current = structuredClone(result.quote); setIsDirty(false);
      const current = getDefaultRevision(result.quote);
      setViewedRevisionId(current.revisionId);
      setActivePriceId(command.action === "price.create" ? current.priceVersions.at(-1)!.id : current.priceVersions.some(p => p.id === activePriceId) ? activePriceId : current.priceVersions[0].id);
      setAttachmentPreviewId(null); setPricingOpen(false);
      if (nextPlans && command.action === "revision.create" && current.baseInfo.quoteType === "distribution") {
        resetQuotePriceFocus(serverSession, listParams, result.quote.id);
        if (fromPrices) {
          setCreatedRevisionId(current.revisionId);
          // Refresh and the in-app back button must both open the new, unconfirmed revision.
          const url = new URL(window.location.href);
          for (const key of ["row", "revision", "plan"]) url.searchParams.delete(key);
          url.searchParams.set("group", current.revisionId);
          window.history.replaceState(window.history.state, "", url);
        }
        notify(`已创建 ${current.revisionLabel}，待客户确认`);
      } else notify(`版本操作已保存到 Server · v${result.expectedVersion}`);
      return true;
    } catch (cause) {
      if (nextPlans && !savedFirst && isDirty) { reportServerSaveFailure(cause); return false; }
      const status = cause && typeof cause === "object" && "status" in cause ? `HTTP ${String(cause.status)}` : "结果不确定";
      if (command?.action === "revision.create" && command.followOrders && cause instanceof QuoteServerError &&
          cause.code === "fx_basis_changed") {
        notify("关联订单已变化，未创建新版。请取消并重新选择跟进订单。");
        return false;
      }
      setServerError(`${savedFirst ? "前一步草稿已保存；" : "草稿保留；"}版本操作未确认（${status}），请核对 Server，不自动重复创建。`);
      return false;
    } finally { versionActionPending.current = false; setServerBusy(false); }
  };

  const serverEstimateAction = async (command: EstimateAction) => {
    if (!persistence || versionActionPending.current || serverBusy || serverError || unsafeNumbers.size) return false;
    versionActionPending.current = true;
    let savedFirst = false;
    try {
      if (isDirty) {
        if (handleMissingTrim(quote)) return false;
        if (!window.confirm("有未保存修改。保存成功后继续估算操作？取消会保留草稿。")) return false;
        const candidates = syncCandidates();
        if (candidates.length) {
          setPriceSyncRequest({ candidates, intent: "save" });
          notify("先完成显式成本同步选择并保存，再继续估算操作；尚未执行估算命令。");
          return false;
        }
        if (await persistQuote(quote) === false) return false;
        savedFirst = true;
      }
      setServerBusy(true);
      const saved = await persistence.estimate(command);
      setQuote(saved.quote); savedQuoteRef.current = structuredClone(saved.quote); setIsDirty(false);
      notify(`估算操作已保存到 Server · v${saved.expectedVersion}`);
      return true;
    } catch (error) {
      if (nextPlans && !savedFirst && isDirty) { reportServerSaveFailure(error); return false; }
      const status = error && typeof error === "object" && "status" in error ? `HTTP ${String(error.status)}` : "结果不确定";
      const partiallySaved = savedFirst || (error && typeof error === "object" && "quoteSavedVersion" in error);
      setServerError(`${partiallySaved ? "前一步报价草稿已保存；" : "草稿与选择保留；"}估算操作未确认（${status}），请显式核对 Server，不自动再次生成或恢复。`);
      return false;
    } finally { versionActionPending.current = false; setServerBusy(false); }
  };

  const runExcelExport = async (targetQuote: Quote, targetRevision: QuoteRevision) => {
    if (persistence) {
      const { customerExport, downloadCustomerFile } = await import("../server/customer-export-client");
      const files=[];
      const expectedVersion=persistence.getVersion();
      const chosen=await pricePicker.choose([{quoteId:targetQuote.id,expectedVersion}],exportPlans);
      if(!chosen)return false;
      if(chosen.size&&exportFields.length){notify("汇率调价报价仅导出对客信息，请取消内部成本字段。");return false;}
      for(const [revisionId,priceVersionIds] of Object.entries(exportPlans)){
        if(!priceVersionIds.length)continue;
        files.push(await customerExport(targetQuote.id,{expectedVersion,revisionId,priceVersionIds,output:chosen.get(revisionId),fields:exportFields}));
      }
      if(!files.length)throw new Error("请至少选择一个价格方案");
      if(files.length===1)downloadCustomerFile(files[0]);
      else {
        const {default:JSZip}=await import("jszip");
        const zip=new JSZip();
        files.forEach((file,i)=>zip.file((i+1)+"-"+file.fileName.replace(/[\\/]/g,"_"),file.blob));
        downloadCustomerFile({fileName:targetQuote.quoteCode+".zip",blob:await zip.generateAsync({type:"blob"}),sha256:"",warnings:[]});
      }
      notify(`已导出 ${files.length} 个报价版本 ${files.flatMap(f=>f.warnings).join("；")}`);
      return;
    }
    const selectedPriceVersion = targetRevision.priceVersions.find((version) => version.id === activePriceId) ?? targetRevision.priceVersions[0];
    const priceVersions = exportScope === "all" ? targetRevision.priceVersions : selectedPriceVersion ? [selectedPriceVersion] : [];
    const { exportQuoteRevisionExcel } = await import("../export/quote-excel-exporter");
    const result = await exportQuoteRevisionExcel({
      quote: targetQuote,
      revision: targetRevision,
      priceVersions,
      attachmentRepository: indexedDbAttachmentRepository,
    });
    await operationLogRepository.append(createOperationLogDraft({ actor: { userId: currentUser.id, userName: currentUser.name }, module: "报价中心", entityType: "Export", entityId: `${targetQuote.id}:${targetRevision.revisionId}:${result.fileName}`, quoteId: targetQuote.id, action: "导出报价单", afterData: { quoteStyleNo: targetRevision.baseInfo.quoteStyleNo, styleName: targetRevision.baseInfo.styleName, revisionLabel: targetRevision.revisionLabel, laborCurrency: priceVersions[0]?.pricingParameters.laborCurrency, values: { "文件": result.fileName, "价格版本数量": priceVersions.length } } }));
    notify(result.warnings.length ? `${result.fileName} 已导出；${result.warnings.join("；")}` : `${result.fileName} 已导出`);
  };

  const executeExport = async (resolveTarget: () => Promise<{ targetQuote: Quote; targetRevision: QuoteRevision }>) => {
    if (exporting) return false;
    setExporting(true);
    try {
      const { targetQuote, targetRevision } = await resolveTarget();
      if(await runExcelExport(targetQuote, targetRevision)===false)return false;
      setExportOpen(false);
      return true;
    } catch (error) {
      console.error("Quote Excel export failed", error);
      notify("报价导出失败，请重试。");
      return false;
    } finally {
      setExporting(false);
    }
  };

  const finishPersistIntent = async (intent: PersistIntent, targetQuote: Quote) => {
    if (intent === "navigate") {
      await finishDeparture();
      return;
    }
    if (intent === "export") {
      const targetRevision = targetQuote.revisions.find((item) => item.revisionId === revision.revisionId) ?? getDefaultRevision(targetQuote);
      await executeExport(async () => ({ targetQuote, targetRevision }));
      if (isNew) router.replace(`/quote-center/detail?id=${encodeURIComponent(targetQuote.id)}`);
      return;
    }
    if (isNew) window.setTimeout(() => router.replace(`/quote-center/detail?id=${encodeURIComponent(targetQuote.id)}`), 350);
  };

  const requestPersist = async (intent: PersistIntent, background = false) => {
    if (serverMode && (serverBusy || serverError || unsafeNumbers.size)) return false;
    if (quoteFrozen) return false;
    if (isNew) {
      const creationValidation = validateQuoteCreation(revision);
      if (!creationValidation.valid) {
        setCreateAttempted(true);
        notify(`还有 ${creationValidation.issues.length} 项创建资料未完成`);
        const first = creationValidation.issues[0];
        if (first?.priceVersionId) setActivePriceId(first.priceVersionId);
        if (first) focusQuoteValidationIssue(first);
        return false;
      }
    }
    if (!isHistorical && isDirty && handleMissingTrim(quote)) return false;
    const candidates = syncCandidates();
    if (candidates.length) {
      if (intent === "export") setExportOpen(false);
      const switchTo = background && nextPlans ? queuedPlan ?? undefined : undefined;
      if (switchTo) setQueuedPlan(null);
      setPriceSyncRequest({ candidates, intent, switchTo });
      return false;
    }
    if (await persistQuote(quote, [], background) === false) return false;
    await finishPersistIntent(intent, quote);
    return true;
  };

  const reportServerSaveFailure = (error: unknown) => {
    stopDraftIntent();
    if (isCorrectableDraftRejection(error)) {
      if (nextPlans && error.code === "fx_default_changed") setRateIssue(error.message);
      else notify(error.message);
      return;
    }
    const status = error && typeof error === "object" && "status" in error ? `HTTP ${String(error.status)}` : "网络/精度";
    const prefix = error && typeof error === "object" && "quoteSavedVersion" in error ? "前一步报价已保存；估算保存未确认。" : "";
    if (nextPlans && !prefix) {
      setRecoverable("draft");
      setServerError((status === "HTTP 409" ? "报价已更新（HTTP 409）" : "保存结果待核对（" + status + "）") +
        "。当前输入保留在本页，请核对后再保存。");
      return;
    }
    setServerError(`${prefix}Server 保存未完成（${status}）；未保存草稿保留。请显式重新读取并核对，不自动重试、不保存至 Browser。`);
  };

  const commitPriceVersionSync = async (decisions: Record<string, CostSyncDecision>) => {
    if (!priceSyncRequest || costSyncPending.current || (persistence && (serverBusy || serverError || unsafeNumbers.size))) return;
    costSyncPending.current = true;
    try {
    const applyDecisions = nextPlans ? applyNextCostSyncDecisions : applyCostSyncDecisions;
    const applied = applyDecisions(revision, priceSyncRequest.candidates, decisions);
    const finalQuote: Quote = {
      ...quote,
      revisions: quote.revisions.map((item) => item.revisionId === applied.revision.revisionId ? applied.revision : item),
    };
    const affectedNames = applied.revision.priceVersions.filter((version) => applied.affectedPriceVersionIds.includes(version.id)).map((version) => version.name);
    const syncLog = createOperationLogDraft({
      actor: { userId: currentUser.id, userName: currentUser.name },
      module: "报价中心",
      entityType: "PriceVersion",
      entityId: `${applied.revision.revisionId}:cost-sync`,
      quoteId: quote.id,
      action: "同步价格版本成本",
      afterData: {
        quoteStyleNo: applied.revision.baseInfo.quoteStyleNo,
        styleName: applied.revision.baseInfo.styleName,
        revisionLabel: applied.revision.revisionLabel,
        values: { "同步字段": priceSyncRequest.candidates.length, "影响价格版本": affectedNames.join("、") },
      },
    });
    const intent = priceSyncRequest.intent;
    setQuote(finalQuote);
    setIsDirty(true);
    const background = nextPlans && intent === "save" && !priceSyncRequest.switchTo;
    if (background) setPriceSyncRequest(null);
    if (await persistQuote(finalQuote, [syncLog], background) === false) return;
    const targetId = priceSyncRequest.switchTo;
    if (targetId && savedQuoteRef.current?.revisions.some(item =>
      item.revisionId === revision.revisionId && item.priceVersions.some(plan => plan.id === targetId)
    )) setActivePriceId(targetId);
    setPriceSyncRequest(null);
    await finishPersistIntent(intent, finalQuote);
    } catch (error) {
      if (!persistence) throw error;
      // The chosen scope is already reflected in finalQuote, including independent
      // flags. Keep that dirty draft; close the overlay to expose reconciliation.
      setPriceSyncRequest(null);
      reportServerSaveFailure(error);
    } finally { costSyncPending.current = false; }
  };

  const saveCurrentPriceVersionOnly = () => {
    if (!priceSyncRequest) return;
    const decisions = Object.fromEntries(priceSyncRequest.candidates.map((candidate) => [candidate.id, { scope: "current" as const, selectedVersionIds: [candidate.sourcePriceVersionId] }]));
    return commitPriceVersionSync(decisions);
  };

  const save = async () => {
    if (persistence && (serverBusy || serverError || unsafeNumbers.size)) return;
    try { await requestPersist("save", true); } catch (error) {
      if (!persistence) throw error;
      reportServerSaveFailure(error);
    }
  };

  const exportCurrentRevision = () => executeExport(async () => ({ targetQuote: quote, targetRevision: revision }));

  const exportSavedRevision = () => executeExport(async () => {
    if (persistence) {
      const baseline = persistence.getBaseline();
      const saved = baseline.revisions.find(r => r.revisionId === revision.revisionId);
      if (!saved) throw new Error("Selected saved Revision does not exist");
      return { targetQuote: baseline, targetRevision: saved };
    }
    const savedQuote = await mockQuoteRepository.getById(quote.id);
    if (!savedQuote) throw new Error("没有找到已保存报价");
    const savedRevision = savedQuote.revisions.find((item) => item.revisionId === revision.revisionId) ?? getDefaultRevision(savedQuote);
    return { targetQuote: savedQuote, targetRevision: savedRevision };
  });

  const saveAndExportRevision = async () => {
    try { await requestPersist("export"); } catch (error) { if (persistence) reportServerSaveFailure(error); else throw error; }
  };

  const saveAndNavigate = async () => {
    // A confirmed save survives a failed logout. Retry only the departure until
    // a later edit makes this draft dirty again.
    if (serverMode && pendingLogout && !isDirty) {
      if (serverBusy || serverError || priceSyncRequest || unsafeNumbers.size) return;
      await finishDeparture();
      return;
    }
    try { await requestPersist("navigate"); } catch (error) {
      if (!serverMode) throw error;
      // The original Server editor reconciles in its departure dialog.
      // Only Next can cancel departure and review the draft on the page.
      if (nextPlans) reportServerSaveFailure(error);
      else if (isCorrectableDraftRejection(error)) notify(error.message);
      else setServerError("Server 保存未确认，未保存草稿保留；请显式核对。未离开页面、未写 Browser。");
    }
  };

  const discardAndNavigate = () => {
    if (serverBusy) return;
    if (serverMode && (serverError || priceSyncRequest)) {
      notify("请先核对当前保存结果，再退出或离开页面。");
      return;
    }
    void finishDeparture();
  };

  const deleteQuote = async () => {
    if (isNew || quoteFrozen || !can("quote.delete") || hasCustomerConfirmation(quote)) return;
    if(persistence&&serverBusy)return;
    try {
      if(persistence) await changeQuote(quote.id,persistence.getVersion(),{action:"delete"});
      else {
        if((await orderRepository.list()).some(o=>o.sourceQuoteId===quote.id)) throw new Error("已有订单引用，不能删除");
        await mockQuoteRepository.delete(quote.id,{mode:"soft"});
      }
    } catch (error) {
      setDeleteOpen(false);
      notify(error instanceof Error ? error.message : "报价删除失败，请核对后重试。");
      return;
    }
    if(!persistence) await operationLogRepository.append(createQuoteDeletionLog(readableEstimateQuote(quote), { userId: currentUser.id, userName: currentUser.name }));
    setDeleteOpen(false);
    setIsDirty(false);
    router.replace("/quote-center");
  };

  const confirmationCheck = useConfirmationReview(entryRef, quoteVersion ?? 0,
    confirmationOpen && enforceLock, serverBusy, issue => {
      const plan = revision.priceVersions.find(p => p.id === issue.planId);
      if (!plan || serverBusy) return;
      setConfirmationOpen(false);
      setActivePriceId(plan.id);
      setEntrySteps(steps => ({...steps, [entryKey(revision, plan)]: issue.page}));
      setCheckFocus(issue);
    });
  // A link can point to another plan. Wait for its own estimate and permissions
  // before focusing a field, never the last plan's controls or a stale modal.
  const locateCheck = useEffectEvent((target: ConfirmationFocus) => {
    setCheckFocus(null);
    if (target.field.startsWith("priceVersion.") && !quoteReadOnly) {
      openVersionModal("edit", activeVersion);
    } else if (target.field === "rate" && activeVersion.pricingParameters.laborCurrency === "USD" &&
        !costReadOnly && can("quote.settings.edit")) {
      setPricingOpen(true);
    } else if (target.page === "cost" && workingCost?.manuallyReviewed && workingCost.canEdit && !isDirty) {
      setEstimateField(target.field);
      setInlineCost(true);
    } else {
      requestAnimationFrame(() => focusConfirmationField(target.field));
    }
  });
  useEffect(() => {
    if (checkFocus && !confirmationOpen && entryPages && costReady && activePriceId === checkFocus.planId &&
        entryStep === checkFocus.page && masterStatus === "ready") {
      const frame = requestAnimationFrame(() => locateCheck(checkFocus));
      return () => cancelAnimationFrame(frame);
    }
  }, [activePriceId, checkFocus, confirmationOpen, costReady, entryPages, entryStep, masterStatus]);

  const openConfirmation = async () => {
    if (quoteFrozen || confirmedPlan || preparing) return;
    let lookup = activeServerTerms;
    if (persistence) {
      if (isHistorical || serverBusy || serverError || !can("quote.confirm")) return;
      if (!canEditCommercialSale && !canEditCommercialLabor) { notify("确认金额修改需要对应商业金额查看与修改权限"); return; }
      if (isDirty) {
        if (!window.confirm("客户确认只使用已保存来源。先保存当前草稿再填写确认？取消保留草稿。")) return;
        try { if (!await requestPersist("save")) return; }
        catch (error) { reportServerSaveFailure(error); return; }
      }
      // Recheck after a possible draft save, pinning the exact selected target.
      setServerBusy(true);
      try {
        lookup = await confirmedCommercialTermsServerClient.getByQuote(quote.id, revision.revisionId, activeVersion.id);
        if (confirmationSelection.current !== selectionKey) return;
        setServerTerms(lookup); setServerTermsState("ready");
      } catch { notify("共享条款读取失败；未开启确认，不回退快照。"); return; }
      finally { setServerBusy(false); }
    }
    if (!persistence && !isHistorical && !isNew && activeConfirmationAuthority === "unknown_blocked") {
      notify(activeServerTermsState === "login_required"
        ? "请先登录可信 Server 会话，再确认当前价格方案是否已关联正式订单。"
        : activeServerTermsState === "forbidden"
          ? "当前 Server 账号没有 quote.view 权限，不能安全解析共享确认条款。"
          : "共享确认条款状态尚不可用；未写入本地确认值。");
      return;
    }
    const linked = !isHistorical && lookup?.linkage === "linked";
    if (serverMode && !linked && (!canEditCommercialLabor || revision.baseInfo.quoteType === "distribution" && !canEditCommercialSale)) { notify(revision.baseInfo.quoteType === "processing" ? "加工确认需要工价的查看与修改权限" : "报价确认需要售价和工价的查看与修改权限"); return; }
    if (linked && !persistence) { notify("旧 Browser 来源没有可核验的 Server 报价版本；共享 current 只读，禁止写入。"); return; }
    const savedRevision = persistence?.getBaseline().revisions.find(item => item.revisionId === revision.revisionId) ?? revision;
    const savedVersion = savedRevision.priceVersions.find(item => item.id === activeVersion.id)!;
    const confirmation = linked ? lookup!.current : savedVersion.confirmation;
    const preflight = validateCustomerConfirmation(revision, activeVersion, {
      labor: 0,
      garment: revision.baseInfo.quoteType === "distribution"
        ? confirmation && "confirmedGarmentPrice" in confirmation
          ? confirmation.confirmedGarmentPrice ?? 0
          : confirmation?.customerConfirmedPrice === null || confirmation?.customerConfirmedPrice === undefined
            ? 0
            : 0
        : null,
    });
    if (!preflight.valid && !enforceLock) {
      setConfirmationValidationIssues(preflight.issues.filter((issue) => !issue.code.startsWith("confirmation.")));
      notify("客户确认前请先完成关键报价资料");
      return;
    }
    setConfirmationValidationIssues([]);
    setConfirmationDraft({
      labor: confirmation?.confirmedLaborPrice === null || confirmation?.confirmedLaborPrice === undefined ? "" : String(confirmation.confirmedLaborPrice),
      garment: confirmation && "confirmedGarmentPrice" in confirmation
        ? confirmation.confirmedGarmentPrice === null ? "" : String(confirmation.confirmedGarmentPrice)
        : confirmation?.customerConfirmedPrice ?? "",
      note: confirmation && "note" in confirmation ? confirmation.note : "",
    });
    setConfirmationError("");
    setConfirmationReview(null); setCurrencyReviewed(false);
    setConfirmationTarget({ quoteId: quote.id, revisionId: revision.revisionId, priceVersionId: activeVersion.id, expectedQuoteVersion: persistence?.getVersion() ?? 0, termsVersion: lookup?.current?.version ?? 0, linked, laborCurrency: savedVersion.pricingParameters.laborCurrency, previousCurrency: linked ? lookup!.current?.laborCurrency ?? null : null, quoteType: savedRevision.baseInfo.quoteType, label: `${revision.revisionLabel} / ${activePriceDisplayName}` });
    setProof("");
    setBusinessDate(new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai"}).format(new Date()));
    confirmationCheck.reset();
    setConfirmationOpen(true);
  };

  const saveConfirmation = async () => {
    if(!businessDate){setConfirmationError("请选择确认日期");return;}
    if (!confirmationCheck.ready) return;
    const evidence={businessDate,proof:proof||undefined,...confirmationCheck.fields};
    if (persistence) {
      if (serverBusy || serverError || isHistorical || !can("quote.confirm")) return;
      const target = confirmationTarget;
      if (!target || `${target.quoteId}/${target.revisionId}/${target.priceVersionId}` !== selectionKey || target.expectedQuoteVersion !== persistence.getVersion()) { setConfirmationError("确认来源已变化；输入保留，请显式核对原目标。"); return; }
      if (target.linked && canEditCommercialLabor && target.previousCurrency && target.previousCurrency !== target.laborCurrency && !currencyReviewed) { setConfirmationError("请明确核对已保存来源币种；不会自动换汇。"); return; }
      setServerBusy(true);
      try {
        if (target.linked) {
          const terms = await persistence.linkedConfirmation(target, { ...evidence,expectedVersion: target.termsVersion,
            ...(canEditCommercialSale&&target.quoteType!=="processing"?{customerConfirmedPrice:confirmationDraft.garment}:{}),
            ...(canEditCommercialLabor?{confirmedLaborPrice:confirmationDraft.labor,laborCurrency:target.laborCurrency}:{}) });
          if (confirmationSelection.current === `${target.quoteId}/${target.revisionId}/${target.priceVersionId}`) setServerTerms(terms);
        } else {
          const saved = await persistence.confirmation({ ...evidence,action: "confirmation.save", revisionId: target.revisionId, priceVersionId: target.priceVersionId,
            confirmedLaborPrice: confirmationDraft.labor, confirmedGarmentPrice: target.quoteType === "processing" ? null : confirmationDraft.garment, note: confirmationDraft.note });
          setQuote(saved.quote); savedQuoteRef.current = structuredClone(saved.quote); setIsDirty(false);
        }
        if (checkPricing) lock.reload();
        setConfirmationOpen(false);
        notify(nextPlans ? "已保存客户确认" : "已保存 Server 客户确认");
      } catch (error) {
        const status = error && typeof error === "object" && "status" in error ? `HTTP ${String(error.status)}` : "网络/精度";
        setConfirmationError(`确认未完成（${status}）；确认输入保留，前一步已保存的报价不回滚。请关闭弹窗后显式核对 Server，不自动重试。`);
        setServerError("客户确认结果待核对；输入保留，不自动重试或回退 Browser。");
      } finally { setServerBusy(false); }
      return;
    }
    assertBrowserQuoteWrite();
    const labor = parseNumberDraft(confirmationDraft.labor);
    const garment = parseNumberDraft(confirmationDraft.garment);
    if (activeConfirmationAuthority === "unknown_blocked") {
      setConfirmationError("Server 关联状态未知；未写入本地确认值。");
      return;
    }
    const validation = validateCustomerConfirmation(revision, activeVersion, { labor, garment });
    if (!validation.valid) {
      setConfirmationError(validation.issues.map((issue) => issue.message).join("；"));
      return;
    }
    if (labor === null) return;
    if (activeConfirmationAuthority === "linked_server" && activeServerTerms?.linkage === "linked") {
      setConfirmationError("旧 Browser 报价没有可核验的 Server 来源版本；共享 current 只读，禁止写入或回退本地快照。");
      return;
    }
    const next = applyCustomerConfirmation(readableEstimateQuote(quote), activeVersion.id, labor, revision.baseInfo.quoteType === "distribution" ? garment : null, confirmationDraft.note);
    await mockQuoteRepository.save(next);
    await appendSavedOperationLogs(next);
    await flushPendingAttachmentDeletes();
    setQuote(next);
    setIsDirty(false);
    setConfirmationOpen(false);
    notify(`已保存 ${activePriceDisplayName} 的客户确认`);
  };

  const reviewSharedConfirmation = async () => {
    if (!confirmationTarget?.linked || serverBusy) return;
    setServerBusy(true);
    try {
      const target = confirmationTarget;
      const current = await confirmedCommercialTermsServerClient.getByQuote(target.quoteId, target.revisionId, target.priceVersionId);
      setConfirmationReview(current);
      // Read evidence only. Never replace input, CAS target or auto-resubmit.
    } catch { setConfirmationError("读取核对失败；原输入与目标保留，不自动重试。"); }
    finally { setServerBusy(false); }
  };

  const canUpdateRevision = (source: QuoteRevision) => {
    if (quoteFrozen) return false;
    const validation = validateRevisionUpdate(source);
    if (!validation.valid) {
      notify("更新报价版本前请先完成关键资料");
      return false;
    }
    return true;
  };

  const createRevision = async (source: QuoteRevision, reason: QuoteRevisionReason, note: string,
    shortName?: string, followOrders?: RevisionOrderSelection) => {
    if (serverMode) {
      if (await serverVersionAction({ action: "revision.create", sourceRevisionId: source.revisionId, reason, note,
        ...(shortName && { shortName }), ...(followOrders && { followOrders }) })) setRevisionManagerOpen(false);
      return;
    }
    assertBrowserQuoteWrite();
    const next = createRevisionFromSnapshot(readableEstimateQuote(quote), {
      sourceRevisionId: source.revisionId,
      reason,
      note,
      createdBy: source.baseInfo.salespersonName || "当前用户",
      nowIso: new Date().toISOString(),
      revisionId: quoteRevisionId(quote.id),
    });
    await mockQuoteRepository.save(next);
    await appendSavedOperationLogs(next);
    await flushPendingAttachmentDeletes();
    setQuote(next);
    const newCurrent = getDefaultRevision(next);
    setViewedRevisionId(newCurrent.revisionId);
    setActivePriceId(newCurrent.priceVersions[0]?.id ?? "");
    setIsDirty(false);
    setRevisionManagerOpen(false);
    notify(`已创建 ${newCurrent.revisionLabel} 完整报价快照，客户确认已重置`);
  };

  const requestDeletePriceVersion = (priceVersionId: string) => {
    if (revision.priceVersions.length <= 1) {
      notify("当前报价至少需要保留一个价格版本，不能删除最后一个价格版本。");
      return;
    }
    setPriceVersionDeleteTargetId(priceVersionId);
  };

  const confirmDeletePriceVersion = async () => {
    if (!priceVersionDeleteTargetId) return;
    if (serverMode) {
      if (await serverVersionAction({ action: "price.delete", revisionId: revision.revisionId, priceVersionId: priceVersionDeleteTargetId })) { setPriceVersionDeleteTargetId(null); setVersionModal(null); }
      return;
    }
    const remaining = revision.priceVersions.filter((version) => version.id !== priceVersionDeleteTargetId);
    const nextRevision = removePriceVersion(revision, priceVersionDeleteTargetId);
    updateRevision(nextRevision);
    if (activePriceId === priceVersionDeleteTargetId) setActivePriceId(remaining[0]?.id ?? "");
    setPriceVersionDeleteTargetId(null);
    setVersionModal(null);
    notify("价格版本已删除，总数量与客户确认汇总已同步更新");
  };

  const hasUserDefaultData = () => Boolean(
    (activeVersion.trims.length && !defaultsStateRef.current.trimsAuto)
    || (activeVersion.otherCosts.some((line) => line.source !== "global" || line.overridden) && !defaultsStateRef.current.otherAuto),
  );

  const performMasterSwitch = async (intent: Exclude<MasterSwitchIntent, null>, mode: "keep" | "apply", sourceState = masterData) => {
    const sequence = ++masterSwitchSequenceRef.current;
    const generation = editGeneration.current;
    const version = persistence?.getVersion();
    const brandId = intent.kind === "brand" ? intent.value : revision.baseInfo.brandId;
    const salespersonId = intent.kind === "brand" ? "" : intent.value;
    const baseInfo = intent.kind === "brand"
      ? { ...revision.baseInfo, brandId, brandName: intent.label, salespersonId: "", salespersonName: "" }
      : { ...revision.baseInfo, salespersonId, salespersonName: intent.label };
    let next: QuoteRevision = { ...revision, baseInfo };

    if (mode === "apply") {
      let defaults: ResolvedQuoteDefaults;
      try {
        if (q3Authority === "server") defaults = await serverMasters.resolveDefaults(brandId, salespersonId, nextDeskEnabled() ? baseInfo.quoteDate || undefined : undefined);
        else {
          const systemSettings = masterSettings ?? loadGlobalQuoteSettings();
          defaults = resolveQuoteDefaults(sourceState, brandId, salespersonId, {
            usdCnyRate: systemSettings.defaultUsdCnyRate,
            defaultOtherCost: systemSettings.defaultOtherCost,
          });
        }
        if (sequence !== masterSwitchSequenceRef.current) return;
        if (generation !== editGeneration.current || version !== persistence?.getVersion()) {
          cancelMasterSwitch();
          notify("报价已变化，请重新选择品牌或业务员。");
          return;
        }
      } catch (error) {
        if (sequence !== masterSwitchSequenceRef.current) return;
        if (error instanceof QuoteMasterServerError && error.status === 401) serverSession.invalidate();
        if(error instanceof QuoteMasterServerError && error.code==="fx_missing_policy"){
          setMasterSwitchIntent(intent);
          notify("该报价日缺少历史汇率，请保留原资料并在备注补充核实依据。");
          return;
        }
        setMasterError("Server 默认资料读取失败；当前报价草稿未改变，也未回退 Browser。");
        setMasterSwitchIntent(intent);
        notify("Server 默认资料读取失败；当前报价草稿已保留。");
        return;
      }
      next = {
        ...next,
        priceVersions: next.priceVersions.map((version) => version.id !== activeVersion.id ? version : ({
          ...version,
          pricingParameters: { ...version.pricingParameters, usdCnyRate: defaults.usdCnyRate },
          trims: defaults.trims.map((line) => ({ ...line, id: createMasterDataId(`${version.id}-default-trim`) })),
          otherCosts: defaults.otherCost ? [defaultOtherCostLine(createMasterDataId(`${version.id}-default-other`), defaults.otherCost)] : [],
        })),
      };
      defaultsStateRef.current = { rateTouched: false, trimsTouched: false, otherTouched: false, rateAuto: defaults.usdCnyRate !== null, trimsAuto: defaults.trims.length > 0, otherAuto: defaults.otherCost !== null };
      const rateText = defaults.usdCnyRate === null ? "汇率未设置" : `汇率 ${defaults.usdCnyRate}`;
      const otherText = defaults.otherCost?.amount === null || defaults.otherCost?.amount === undefined ? "无默认其他费用" : `${defaults.otherCost.name} ¥${defaults.otherCost.amount.toFixed(2)}`;
      notify(`已应用 ${defaults.sourceLabel} 的默认报价资料：${defaults.trims.length} 条辅料 · ${rateText} · ${otherText}`);
    } else {
      notify(`已切换${intent.kind === "brand" ? "品牌" : "客户业务员"}，当前报价资料已保留`);
    }

    updateRevision(next);
    setMasterError("");
    setMasterSwitchIntent(null);
  };

  const requestBrandChange = (value: string, option: { label: string }, sourceState = masterData) => {
    if (value === revision.baseInfo.brandId) return;
    const intent: Exclude<MasterSwitchIntent, null> = { kind: "brand", value, label: option.label };
    if (hasUserDefaultData() || defaultsStateRef.current.rateTouched || defaultsStateRef.current.trimsTouched || defaultsStateRef.current.otherTouched) setMasterSwitchIntent(intent);
    else void performMasterSwitch(intent, "apply", sourceState);
  };

  const requestSalespersonChange = (value: string, option: { label: string }, sourceState = masterData) => {
    if (value === revision.baseInfo.salespersonId) return;
    const intent: Exclude<MasterSwitchIntent, null> = { kind: "salesperson", value, label: option.label };
    if (hasUserDefaultData() || defaultsStateRef.current.rateTouched || defaultsStateRef.current.trimsTouched || defaultsStateRef.current.otherTouched) setMasterSwitchIntent(intent);
    else void performMasterSwitch(intent, "apply", sourceState);
  };

  // Consume the acknowledgement once, before the next paint. Re-enter the
  // normal save path with the latest render so validation and cost scope are
  // checked against the new server baseline. A queued plan change waits.
  const resumeAfterWrite = useEffectEvent(() => {
    const pending = pendingDraftSave.current;
    pendingDraftSave.current = null;
    if (pending) {
      if (quoteReadOnly || !isDirty || unsafeNumbers.size || priceSyncRequest ||
          quote.id !== pending.quoteId || !activeVersion || entryKey(revision, activeVersion) !== pending.plan ||
          persistence?.getVersion() !== pending.version) {
        setQueuedPlan(null);
        if (isDirty) notify("自动保存已暂停，请检查当前方案和输入");
        return;
      }
      void save();
      return;
    }
    const id = queuedPlan;
    setQueuedPlan(null);
    if (!id || id === activePriceId || !revision.priceVersions.some(plan => plan.id === id)) return;
    if (serverError || priceSyncRequest || unsafeNumbers.size) return;
    void serverVersionAction(undefined, () => setActivePriceId(id), id);
  });
  useLayoutEffect(() => {
    if (!serverBusy && (pendingDraftSave.current || queuedPlan)) resumeAfterWrite();
  }, [serverBusy, queuedPlan]);

  if (!activeVersion) return null;
  const breakdownMetrics = calculatePriceVersionMetrics(activeVersion);

  const selectViewedRevision = (nextRevision: QuoteRevision) => {
    if (serverMode && !can("quote.revision.view")) return;
    setViewedRevisionId(nextRevision.revisionId);
    setActivePriceId(nextRevision.priceVersions[0]?.id ?? "");
    setConfirmationValidationIssues([]);
    setPricingOpen(false);
    setAttachmentPreviewId(null);
  };

  const switchDefault = async (target:QuoteRevision) => {
    if (serverBusy || serverError) return;
    if(isDirty){ notify("请先保存当前修改，再切换默认报价版本"); setRevisionManagerOpen(false); return; }
    if(!window.confirm("将 "+target.revisionLabel+" 设为默认报价版本？其他版本保留为历史。"))return;
    try {
      if(persistence){
        await changeQuote(quote.id,persistence.getVersion(),{action:"default",revisionId:target.revisionId});
        window.location.reload();
        return;
      }
      const next=readableEstimateQuote(structuredClone(quote));
      next.defaultRevisionId=next.currentRevisionId=target.revisionId;
      next.aggregateStatus=confirmationAggregateStatus(target.confirmationSummary);
      for(const r of next.revisions)r.readOnly=r.revisionId!==target.revisionId;
      if (await persistQuote(next) === false) return;
      setQuote(next);selectViewedRevision(target);setRevisionManagerOpen(false);
    }catch{setRevisionManagerOpen(false);notify("切换失败，请刷新核对最新版本");}
  };
  const viewRevision = (next: QuoteRevision) => serverMode ? void serverVersionAction(undefined, () => selectViewedRevision(next)) : selectViewedRevision(next);
  const returnToDefaultRevision = () => viewRevision(currentRevision);
  const creatingSecondPriceVersion = versionModal?.mode === "copy" && revision.priceVersions.length === 1;
  const creationValidationIssues = isNew ? validateQuoteCreation(revision).issues : [];
  const cancelMasterSwitch = () => { masterSwitchSequenceRef.current += 1; setMasterSwitchIntent(null); };
  const masterSwitchModal = <Modal open={Boolean(masterSwitchIntent)} title="更换默认资料来源" description="更换品牌 / 客户业务员可能会重新应用默认报价资料。" onClose={cancelMasterSwitch} onSubmit={() => { if (masterSwitchIntent) void performMasterSwitch(masterSwitchIntent, "apply"); }} footer={<><Button variant="secondary" onClick={cancelMasterSwitch}>取消切换</Button><Button variant="secondary" onClick={() => masterSwitchIntent && void performMasterSwitch(masterSwitchIntent, "keep")}>保留当前报价资料</Button><Button type="submit">应用新的默认资料</Button></>}><p className="qc-unsaved-message">应用新的默认资料会替换当前价格版本的默认辅料、汇率和默认其他费用；面料与工价不会被改写。</p>{masterError && <p className="qc-form-alert">{masterError}</p>}</Modal>;
  const q3AuthorityNotice = q3Authority === "browser" ? null : <AlertBanner tone="warning" title={q3Authority === "frozen" ? "基础资料迁移维护中" : "基础资料来自 PostgreSQL"}>{serverMode ? "报价与基础资料保存至 Server；暂无资料或设置时保持未配置，不补 Browser 数据。" : q3Authority === "frozen" ? "Browser 基础资料只读；报价聚合仍保存在 Browser。" : "品牌、业务员、面辅料库和报价默认值来自可信 Server；报价聚合仍保存在 Browser。"}</AlertBanner>;

  if (q3Authority === "server" && serverSession.status === "anonymous") return <AppShell title="Server 基础资料登录"><PageContainer><ServerLoginCard description="登录后读取 PostgreSQL 基础资料；不会回退到 Browser 设置。" /></PageContainer></AppShell>;
  if (q3Authority === "server" && serverSession.status === "error") return <AppShell title="Server 基础资料不可用"><PageContainer><ErrorState title="无法确认 Server 身份" description={serverSession.error} onRetry={() => void serverSession.refresh()} /></PageContainer></AppShell>;
  if (q3Authority === "server" && serverSession.status !== "authenticated") return <AppShell title="Server 基础资料"><PageContainer><LoadingState label="确认 Server 会话" /></PageContainer></AppShell>;
  if (q3Authority === "server" && !serverSession.hasPermission("quote.view")) return <AppShell title="Server 基础资料"><PageContainer><ErrorState permission title="Server 权限不足" description="需要 quote.view 才能读取报价基础资料。" /></PageContainer></AppShell>;
  if (!serverMode && masterStatus === "error") return <AppShell title="基础资料不可用"><PageContainer><ErrorState title="基础资料读取失败" description={masterError} /></PageContainer></AppShell>;
  if (masterStatus === "loading") return <AppShell title="载入基础资料"><PageContainer><LoadingState label="读取报价基础资料" /></PageContainer></AppShell>;

  if (isNew) return <AppShell title="新建报价" backTarget={{ href: "/quote-center", label: "返回报价中心" }} onRequestNavigation={requestNavigation} onRequestLogout={requestLogout}><PageContainer className="qc-create-page qc-quote-create-page">
    {quoteFrozen && <div role="status" className="qc-form-alert">报价迁移冻结 · 只读。现有报价与附件可查看、下载和导出。</div>}
    {q3AuthorityNotice}
    <FormShell className="qc-create-form" submitOnEnter={false} onSubmit={save}>
      <PageHeader
        variant="object"
        eyebrow="CREATE QUOTE"
        title={revision.baseInfo.quoteStyleNo.trim() || "新建报价"}
        description={<><strong>{revision.baseInfo.styleName.trim() || "先建立款式与客户上下文"}</strong><span>创建后进入报价详情继续维护成本、附件与客户确认。</span></>}
        status={<span className="qc-create-state" data-dirty={isDirty || undefined}>{isDirty ? "有未保存修改" : "尚未保存"}</span>}
        primaryAction={<Button type="submit" permission="quote.edit">创建报价</Button>}
      />

      <ContextSummary title="创建摘要" items={[
        { key: "style", label: "款号", value: revision.baseInfo.quoteStyleNo || "待填写" },
        { key: "customer", label: "品牌 / 客户", value: revision.baseInfo.brandName ? `${revision.baseInfo.brandName} · ${revision.baseInfo.salespersonName || "待选择"}` : "待选择" },
        { key: "type", label: "报价类型", value: revision.baseInfo.quoteType === "distribution" ? "经销" : "加工" },
        { key: "price", label: "初始 PriceVersion", value: `${activePriceDisplayName} · ${activeVersion.quantity === null ? "数量待填写" : `${activeVersion.quantity.toLocaleString("zh-CN")} 件`}` },
      ]} />

      <ValidationSummary key={createAttempted ? "creation-attempted" : "creation-initial"} initiallyExpanded={createAttempted} issues={creationValidationIssues} title={creationValidationIssues.length ? `创建报价前还需完成 ${creationValidationIssues.length} 项` : "创建资料已完整"} onSelect={(issue) => { if (issue.priceVersionId) setActivePriceId(issue.priceVersionId); focusQuoteValidationIssue(issue); }} />

      <div data-validation-anchor="base-info">{serverMode && masterStatus === "error" && <ErrorState title="品牌与报价设置读取失败" description={masterError} onRetry={() => setMasterRetry(current => current + 1)} />}<QuoteBaseInfo revision={revision} readOnly={quoteReadOnly} brandOptions={brandOptions} salespersonOptions={salespersonOptions} onBrandChange={requestBrandChange} onSalespersonChange={requestSalespersonChange} onCreateBrand={(query) => setQuickMasterRequest({ kind: "brand", query })} onCreateSalesperson={(query) => setQuickMasterRequest({ kind: "salesperson", query, brandId: revision.baseInfo.brandId })} canCreateBrand={canQ3("settings.brand.edit")} canCreateSalesperson={canQ3("settings.salesperson.edit")} onChange={updateRevision} styleImage={styleImageAsset ? { url: styleImageAsset.url, name: styleImageAsset.attachment.name } : null} onStyleImagePreview={() => revision.styleImageAttachmentId && setAttachmentPreviewId(revision.styleImageAttachmentId)} /></div>

      <FormSection title="初始价格方案" description={revision.baseInfo.quoteType === "processing" ? "当前价格方案记录加工数量与工价。" : "PriceVersion 是当前报价快照内的价格方案；成本明细将在创建后继续维护。"} columns={2} className="qc-create-pricing-section">
        <FormItem label="报价类型" required><select className="qc-control" value={revision.baseInfo.quoteType} onChange={(event) => updateRevision({ ...revision, baseInfo: { ...revision.baseInfo, quoteType: event.target.value as QuoteRevision["baseInfo"]["quoteType"] } })}><option value="processing">加工报价</option><option value="distribution">经销报价</option></select></FormItem>
        <FormItem label="价格方案名称" required><input className="qc-control" value={activeVersion.name} onChange={(event) => updateActiveVersion((version) => ({ ...version, name: event.target.value }))} /></FormItem>
        <div className="qc-create-readonly"><span>制作口径</span><strong>{activeProductionLabel}</strong><small>当前为报价快照；系统预设后续变化不会回写。</small></div>
        <div className="qc-create-readonly"><span>{revision.baseInfo.quoteType === "processing" ? "工价币种" : "工价币种 / 成本加成"}</span><strong>{activeVersion.pricingParameters.laborCurrency}{revision.baseInfo.quoteType !== "processing" && <> · {activeVersion.pricingParameters.markupRate === null ? "未设置" : `${activeVersion.pricingParameters.markupRate}%`}</>}</strong><Button variant="text" permission="quote.settings.edit" onClick={() => setPricingOpen(true)}>调整报价设置</Button></div>
      </FormSection>

      <section className="qc-create-next-step"><div><strong>创建后继续</strong><span>{revision.baseInfo.quoteType === "processing" ? "创建后继续填写工价、附件与客户确认。" : "面料、辅料、工价、其他费用、附件和客户确认仍使用报价详情的正式数据通道。"}</span></div><small>本页不会预生成 EstimateCost，也不会创建第二套计算逻辑。</small></section>
      {isDirty && <SaveBar state="dirty" message="新建报价有未保存修改" saveLabel="创建报价" onSave={() => void save()} />}
    </FormShell>
    <QuickMasterDataCreate request={quickMasterRequest} state={masterData} authority={q3Authority} canMaster={canQ3} persistMaster={persistMaster} onStateChange={setMasterData} onClose={() => setQuickMasterRequest(null)} onBrandCreated={(brand, nextState) => { setMasterData(nextState); requestBrandChange(brand.id, { label: brand.name }, nextState); }} onSalespersonCreated={(salesperson, nextState) => { setMasterData(nextState); requestSalespersonChange(salesperson.id, { label: salesperson.name }, nextState); }} notify={notify} />
    {masterSwitchModal}
    {(!serverMode || masterStatus === "ready") && <QuotePricingSettings laborOnly={revision.baseInfo.quoteType==='processing'} open={pricingOpen} priceVersion={activeVersion} settings={masterSettings ?? undefined} readOnly={!can("quote.settings.edit")} onPriceVersionChange={(priceVersion) => { defaultsStateRef.current.rateTouched = true; defaultsStateRef.current.rateAuto = false; updateActiveVersion(() => priceVersion); }} onClose={() => setPricingOpen(false)} />}
    <Modal open={Boolean(pendingNavigation) || pendingLogout} title="新建报价有未保存修改" description="离开后当前内存草稿将被丢弃，不会创建报价记录。" onClose={cancelDeparture} onSubmit={saveAndNavigate} footer={<><Button variant="danger" disabled={serverBusy} onClick={discardAndNavigate}>{pendingLogout ? "放弃并退出" : "放弃并返回"}</Button><Button variant="secondary" disabled={serverBusy} onClick={cancelDeparture}>继续编辑</Button><Button type="submit" disabled={serverBusy}>{pendingLogout ? "创建并退出" : "创建并返回"}</Button></>}><p className="qc-unsaved-message">只有成功创建后才会写入 Quote Repository。</p></Modal>
    <Toast message={toast} />
  </PageContainer></AppShell>;

  const exportGuardMode: QuoteExportGuardMode = isNew ? "new" : isDirty && !isHistorical ? "dirty" : "clean";
  const openExport = () => {
    setExportScope("all");
    setExportPlans({[revision.revisionId]:revision.priceVersions.map(p=>p.id)});
    setExportFields([]);
    if (revision.baseInfo.quoteType!=='processing'&&unconfirmedCostDifferences.length) setExportDifferenceWarningOpen(true);
    else setExportOpen(true);
  };
  const allSections: QuoteQuickNavigationItem[] = [
    { id: "quote-section-base-info", label: "基本信息" },
    ...(!nextPlans && revision.priceVersions.length >= 2 ? [{ id: "quote-section-price-versions", label: "价格版本" }] : []),
    ...(revision.baseInfo.quoteType !== "processing" ? [{ id: "quote-section-fabrics", label: "面料" }, { id: "quote-section-trims", label: "辅料" }] : []),
    { id: "quote-section-labor", label: "加工费" },
    ...(revision.baseInfo.quoteType!=='processing'?[{ id: "quote-section-other-costs", label: "其他费用" }]:[]),
    { id: "quote-section-confirmation", label: "客户确认" },
    { id: "quote-section-attachments", label: "附件" },
    ...(!isNew ? [{ id: "quote-section-history", label: "报价历史" }] : []),
  ];

  const quickNavigationItems = allSections.filter(({id}) => {
    if (preparation && !baseOnly && id === "quote-section-base-info") return false;
    if (reviewCost) return ["quote-section-attachments", "quote-section-history"].includes(id);
    if (!preparing) return true;
    if (id === "quote-section-confirmation") return false;
    return !baseOnly || ["quote-section-base-info","quote-section-attachments","quote-section-history"].includes(id);
  });

  const contextualActions: QuoteActionDescriptor[] = isHistorical ? [
    { id: "revisions", label: "报价版本", permission: "quote.revision.view", variant: "secondary", onClick: () => setRevisionManagerOpen(true) },
    { id: "operation-log", label: "操作记录", permission: "quote.view", variant: "secondary", onClick: () => setOperationLogOpen(true) },
    { id: "export", label: "导出报价", permission: "quote.export", variant: "secondary", onClick: openExport },
    { id: "create-order", label: "生成订单", permission: "order.create", variant: "secondary", onClick: () => setQuoteToOrderOpen(true) },
    { id: "current-revision", label: "返回当前版本", variant: "secondary", onClick: returnToDefaultRevision },
  ] : [
    ...(!isNew ? [
      { id: "revisions", label: "报价版本", permission: "quote.revision.view" as const, variant: "secondary" as const, onClick: () => setRevisionManagerOpen(true) },
      { id: "operation-log", label: "操作记录", permission: "quote.view" as const, variant: "secondary" as const, onClick: () => setOperationLogOpen(true) },
    ] : []),
    { id:"settings",label:"报价设置",permission:"quote.settings.edit",disabled:serverMode&&masterStatus!=="ready",onClick:()=>setPricingOpen(true) },
    { id: "create-price-version", label: "创建价格版本", permission: "quote.price_version.create", variant: "secondary", onClick: () => openVersionModal("copy", activeVersion) },
    ...(serverMode ? [{ id: "edit-price-version", label: "编辑价格版本", permission: "quote.edit" as const, variant: "secondary" as const, onClick: () => openVersionModal("edit", activeVersion) }] : []),
    ...(!isNew ? [{ id: "confirmation", label: "客户确认", permission: "quote.confirm" as const, variant: "secondary" as const, onClick: () => { void openConfirmation(); } }] : []),
    { id: "export", label: "导出报价", permission: "quote.export", variant: "secondary", onClick: openExport },
    ...(!isNew ? [{ id: "create-order", label: "生成订单", permission: "order.create" as const, variant: "secondary" as const, onClick: () => setQuoteToOrderOpen(true) }] : []),
    ...(!isNew ? [{ id: "delete", label: "删除报价", permission: "quote.delete" as const, disabled: hasCustomerConfirmation(quote), variant: "danger" as const, menuVariant: "danger" as const, onClick: () => setDeleteOpen(true) }] : []),
  ];
  const showLaborConversion = revision.baseInfo.quoteType !== "processing" && activeVersion.pricingParameters.laborCurrency === "USD";
  const showRateField = nextDeskEnabled() && showLaborConversion;
  const saveBlocked = serverBusy || quoteReadOnly || unsafeNumbers.size > 0 || Boolean(priceSyncRequest);
  const saveLabel = serverError ? "待核对" : serverBusy ? "处理中…" : unsafeNumbers.size ? "请检查输入"
    : isDirty ? "保存草稿" : "已最新";
  const primaryAction: QuoteActionDescriptor | undefined = lockedRevision
    ? { id: "update-revision", label: "更新报价版本", permission: "quote.revision.update", variant: "primary", onClick: () => setRevisionManagerOpen(true) }
    : isHistorical
    ? { id: "update-revision", label: "更新此报价版本", permission: "quote.revision.update", variant: "primary", onClick: () => setRevisionManagerOpen(true) }
    : { id: "save", label: saveLabel, disabled: !isDirty || saveBlocked, permission: "quote.edit", variant: "primary", onClick: save };
  const visibleActions: QuoteActionDescriptor[] = [];
  // These descriptors store event callbacks; iterating them does not invoke a
  // persistence callback or read its saved baseline ref during render.
  // eslint-disable-next-line react-hooks/refs
  for (const action of contextualActions) {
    if(frozenPrice)continue;
    if (preparing && (action.id === "confirmation" || action.id === "export")) {
      visibleActions.push({ ...action, disabled: true });
      continue;
    }
    if (preparation && action.id === "settings") continue;
    if (readiness?.base && action.id === "create-price-version") {
      visibleActions.push({ ...action, disabled: true });
      continue;
    }
    if (pricingReadOnly && ["settings", "create-price-version", "edit-price-version", "delete"].includes(action.id)) continue;
    if (action.id === "confirmation" && (confirmedPlan || (checkPricing && !lock.value))) continue;
    if (serverMode && !["revisions", "current-revision", "create-price-version", "edit-price-version", "confirmation", "export", "operation-log", "settings", "delete"].includes(action.id)) continue;
    if (serverMode && action.id === "operation-log" && !can("audit_log.view")) continue;
    if (!serverMode && quoteFrozen && !["revisions", "operation-log", "export", "current-revision"].includes(action.id)) continue;
    const needsIdle = ["revisions", "create-price-version", "edit-price-version", "confirmation", "export", "delete"].includes(action.id);
    visibleActions.push(serverBusy && needsIdle ? { ...action, disabled: true } : action);
  }
  const quoteActionBarProps = { leadingAction:visibleActions.find(a=>a.id==="confirmation"), actions: visibleActions.filter(a=>a.id!=="confirmation"),
    primaryAction: frozenPrice||quoteFrozen ? undefined : primaryAction, quickNavigationItems };

  const showPlanEstimate=nextPlans && !quoteFrozen && !!persistence && !isNew && !frozenPrice && revision.baseInfo.quoteType==="distribution" && can("estimate.view") && can("quote.cost.view") && serverSession.hasPermission("commercial.labor.view");
  const canConfigurePlan = showPlanEstimate && !isHistorical && !pricingReadOnly && canEditQuote && can("estimate.edit");
  const allowEstimate=!isHistorical && revision.baseInfo.quoteType!=="processing" && can("estimate.view") && (!persistence || persistence.canReadEstimate());
  const enteringCost = preparation && entryStep === "cost" && !hideBreakdown;
  const enteringPrice = preparation && entryStep === "price";
  const planCostAction = showPlanEstimate && !pricePreview && <Button size="compact" variant={enteringPrice ? "text" : "secondary"}
    aria-expanded={inlineCost} disabled={serverBusy || writeLocked || (checkPricing && !lock.value) || (reviewCost && preparation && !workingCost?.canEdit)}
    onClick={() => {
      if (isDirty || pendingEdit) { notify("请先保存报价修改，再核对本方案成本。"); return; }
      setInlineCost(true);
    }}>{canConfigurePlan ? "配置成本" : "成本明细"}</Button>;
  const entrySettings = (enteringCost || enteringPrice) && !costReadOnly && can("quote.settings.edit") &&
    <Button variant="secondary" size="compact" onClick={() => setPricingOpen(true)}>{enteringCost ? "成本设置" : "报价设置"}</Button>;
  // Read-only revisions don't render the editable price summary.
  const entryTools = entryPages && entryStep === "price" && !enteringPrice ? planCostAction : entrySettings;
  const planSelector = revision.priceVersions.length >= 2 && <PriceVersionSelector
    savedComparison={entryPages && quoteVersion != null ? { quoteId: quote.id, version: quoteVersion, dirty: isDirty } : undefined}
    beforeEdit={entryTools} queuedId={queuedPlan} nextPlans={nextPlans} canViewCost={can("quote.cost.view")} canViewSale={canViewCommercialSale} sectionId="quote-section-price-versions" revision={revision} activeId={activeVersion.id} readOnly={isHistorical || pricingReadOnly} canEdit={!quoteReadOnly} snapshotLabels={serverMode || quoteTermsServerLinkageActivated} activeConfirmation={!isHistorical && (activeConfirmationAuthority === "linked_server" || activeConfirmationAuthority === "unknown_blocked") ? { label: activeConfirmationLabel, detail: activeServerTerms?.current ? commercialTermsSummary(activeServerTerms,revision.baseInfo.quoteType === "processing") : undefined } : undefined} onSelect={(id) => {
      if (nextPlans && id === activeVersion.id) {
        setQueuedPlan(null);
        if (queuedPlan) notify("已取消切换");
        return;
      }
      if (nextPlans && priceSyncRequest) return;
      if (nextPlans && (savingDraft || attachmentBusy)) {
        setQueuedPlan(id);
        notify("写入完成后切换价格方案");
        return;
      }
      if (serverMode) void serverVersionAction(undefined, () => setActivePriceId(id), id);
      else setActivePriceId(id);
    }} onEdit={(version) => openVersionModal("edit", version)} />;
  const discardAndReload = () => {
    if (window.confirm("放弃当前未保存草稿并重新读取 Server？")) {
      setIsDirty(false);
      window.setTimeout(() => window.location.reload(), 100);
    }
  };
  const orderEntry = serverMode&&!isNew&&!frozenPrice&&<QuoteOrderPriceEntry key={quote.id+serverSession.user?.id} quoteId={quote.id} disabled={serverBusy||isDirty} laborOnly={revision.baseInfo.quoteType==='processing'}/>;
  const headerActions = <div className="qc-quote-header-controls">
    {frozenPrice&&<div className="qc-workspace-metadata" role="status"><b>已生效价格 · 只读</b><span>汇率 {activeVersion.pricingParameters.usdCnyRate}</span>{canViewCommercialSale&&<b>客人确认价 ¥{activeVersion.confirmation?.confirmedGarmentPrice??'—'}</b>}</div>}
    {entryPages ? <QuotePageActions {...quoteActionBarProps} orders={orderEntry} /> : <>{orderEntry}
    <QuoteActionBar {...quoteActionBarProps} keepPrimaryVisible onModeChange={setHeaderActionMode} /></>}
  </div>;

  return <PermissionAuthorityProvider can={can}><NumberPrecisionContext.Provider value={serverMode ? precision : null}><AppShell headerActions={headerActions} title={entryPages ? pageTitle + "　" + pageSubtitle : isNew ? "新建报价" : "款式报价明细"} backTarget={{ href: quoteListHref, label: fromPrices?"返回报价版本与价格":"返回报价中心" }} onRequestNavigation={requestNavigation} onRequestLogout={requestLogout}><PageContainer className={entryPages ? "qc-server-quote-detail qe-editor" : serverMode ? "qc-server-quote-detail" : undefined}>
    {quoteFrozen && <div role="status" className="qc-form-alert">报价迁移冻结 · 只读。现有报价与附件可查看、下载和导出。</div>}
    {lockedRevision && <div role="status" className="qc-pricing-lock">
      <b>本版明细已锁定</b>
      <span>已有方案确认价格。修改明细请更新报价版本，改汇或议价请在工作台发起调价。</span>
    </div>}
    {checkPricing && lock.error && <ErrorState title="暂时无法核对确认状态" description="明细已设为只读。" onRetry={lock.reload} />}
    {(!serverMode || q3Authority === "frozen") && q3AuthorityNotice}
    {unsafeNumbers.size > 0 && <ErrorState title="数值无法安全精确读写，保存已阻止" description="请修正输入；系统不会舍入后保存。" />}
    {rateIssue && persistence && !serverError && <DraftRateReview message={rateIssue} revision={revision}
      baseline={getDefaultRevision(persistence.getBaseline())} canEditRate={can("quote.settings.edit") && !quoteReadOnly}
      disabled={serverBusy || !!priceSyncRequest || unsafeNumbers.size > 0} onClose={() => setRateIssue("")}
      onChange={next => {
        defaultsStateRef.current.rateTouched = true;
        defaultsStateRef.current.rateAuto = false;
        updateRevision(next);
      }} />}
    {serverError && (recoverable && persistence && !isHistorical && canEditQuote && can("quote.cost.view")
      ? <DraftRecovery persistence={persistence} message={serverError} draft={quote} planId={activeVersion.id}
          busy={serverBusy} unsafe={unsafeNumbers.size > 0} onDiscardInvalid={() => {
            if (!window.confirm("仅放弃无法精确保存的数值，恢复为上一次有效值？其他草稿会保留。")) return;
            setDiscardInvalid(value => value + 1);
            setUnsafeNumbers(new Set());
          }} attachments={recoverable === "attachment" ? attachmentController : undefined}
          onDiscard={discardAndReload} onApply={(snapshot, result) => {
            snapshot.accept();
            cancelMasterSwitch();
            savedQuoteRef.current = structuredClone(snapshot.latest.quote);
            setQuote(result.merged);
            setIsDirty(result.changed);
            ++editGeneration.current;
            ++pageGeneration.current;
            setEntryIssue(undefined);
            setServerError("");
            setRecoverable(null);
            setAttachmentReload(value => value + 1);
            setRateIssue("");
            setConfirmationValidationIssues([]);
            setAttachmentPreviewId(null);
            if (checkPricing) lock.reload();
            if (entryPages && canReadEstimate) reviewed.reload();
            notify(result.changed ? "已恢复到草稿，请核对后保存" : "已同步最新报价");
          }} />
      : <ErrorState title="Server 写入需核对" description={serverError} onRetry={discardAndReload} />)}
    {serverMode && <div className="qc-workspace-metadata"><QuoteCreationOrigin quoteId={quote.id}/></div>}
    <FormShell className="qc-page-form-shell" submitOnEnter={false} onSubmit={() => { if (!quoteReadOnly) return save(); }}>
    <div ref={titleSentinelRef} className="qc-title-sentinel">{!entryPages && <PageHeader className="qc-quote-object-header" variant="object" title={pageTitle} description={<span className="qc-quote-object-description"><strong>{pageSubtitle}</strong><span className="qc-workspace-metadata"><b>{revision.baseInfo.brandName || "未填写品牌"}</b><span>{revision.baseInfo.salespersonName || "未填写客户业务员"}</span><span>{revision.baseInfo.quoteType === "distribution" ? "经销报价" : "加工报价"}{activeVersion.pricingParameters.configuration?.sources.some(item => item.field === "quoteType" && item.source === "technical_default") && "（未配置，技术回退）"}</span><span>{quoteStatusLabel}</span><span>报价编号 {quote.quoteCode}</span><span>{quoteFrozen ? "迁移冻结 · 只读" : isHistorical ? "历史只读" : lockedRevision ? "确认后只读" : serverMode && quote.aggregateStatus === "draft" ? `${isDirty ? "有未保存修改" : "已保存"}` : "当前编辑"}</span></span></span>} />}{!preparation && entryStep === "price" && <QuoteCockpit version={activeVersion} processing={revision.baseInfo.quoteType==='processing'} canViewSale={canViewCommercialSale} revisionLabel={revision.revisionLabel} priceVersionLabel={activePriceDisplayName} productionLabel={activeProductionLabel} confirmationLabel={activeConfirmationLabel} differenceCount={unconfirmedCostDifferences.length} historical={isHistorical} onDifferenceClick={() => setPriceDifferencesOpen(true)} onFinalQuoteClick={() => setBreakdownOpen(true)} settingsAction={null} />}</div>
    {!entryPages && <div className={`qc-sticky-header ${stickyVisible ? "is-visible" : ""}`} aria-hidden={!stickyVisible}><div className="qc-sticky-summary"><strong>{pageTitle}</strong><small>{pageSubtitle} · {revision.baseInfo.brandName || "未填写品牌"} · {revision.baseInfo.salespersonName || "未填写业务员"}</small></div><div className="qc-sticky-state"><span>{revision.revisionLabel} · {activePriceDisplayName}</span><span>{activeProductionLabel} · {revision.baseInfo.quoteType === "distribution" ? "经销" : "加工"}</span><span>{activeVersion.quantity === null ? "数量未填写" : `${activeVersion.quantity.toLocaleString("zh-CN")} 件`}{revision.baseInfo.quoteType!=='processing'&&<> · 成衣 {canViewCommercialSale ? formatFinalGarmentPrice(metrics?.finalGarmentPrice ?? null,"¥",activeVersion.pricingParameters.fxOffset===undefined?1:2) : '无权查看'}</>}</span><span>工价 {activeVersion.labor.value === null ? "—" : activeVersion.labor.value.toFixed(2)} {activeVersion.pricingParameters.laborCurrency} · {activeConfirmationLabel}</span><b>{isDirty ? "有未保存修改" : "已保存"}</b></div><div className="qc-sticky-actions">{!quoteReadOnly && <Button permission="quote.edit" disabled={!isDirty || saveBlocked} onClick={save}>{saveLabel}</Button>}{!serverMode && !isNew && !quoteFrozen && <Button permission="order.create" disabled={serverMode} title={serverMode ? "转订单尚未接通" : undefined} variant="secondary" onClick={() => setQuoteToOrderOpen(true)}>生成订单</Button>}</div></div>}
    {entryPages && <>
      <div className="qe-context">
        {planSelector || <div className="qe-plan-name"><strong>{revision.revisionLabel} · {activePriceDisplayName}</strong>
          {activeVersion.quantity !== null && <span>{activeVersion.quantity.toLocaleString("zh-CN")} 件</span>}</div>}
        {!planSelector && entryTools}
        <QuoteEntryFlow name={activeVersion.shortName || activePriceDisplayName} step={entryStep}
          busy={commandBusy || !!priceSyncRequest} canAdvance={!serverBusy && !writeLocked && !unsafeNumbers.size && (entryStep !== "cost" || (!!costReady && !!workingCost?.canEdit))}
          editable={preparation && !missingBase} issue={entryIssue?.key === workingKey ? entryIssue.message : undefined}
          onPage={viewEntryPage} onAdvance={step => void changeStep(step)} />
      </div>
      {baseOnly && <div className="qe-facts">
        <b>{revision.baseInfo.brandName}</b><span>{revision.baseInfo.salespersonName}</span>
        <span>经销报价 · {revision.revisionLabel}</span><span>{revisionStatus}</span><span>{quote.quoteCode}</span>
      </div>}
      {(missingBase || pricePreview) && <div className="qe-required" role="status">
        {readiness?.base ? "请先补全基础资料" : "保存本方案成本后可编辑报价和确认价格"}
        <Button variant="text" onClick={() => viewEntryPage(readiness?.base ? "base" : "cost")}>
          {readiness?.base ? "填写基础资料" : "前往成本"}
        </Button>
      </div>}
    </>}
    {entryPages && !baseOnly && costError && <ErrorState title="无法读取本方案成本" description={costError} onRetry={reviewed.reload} />}
    {reviewCost && !canReadEstimate && <Card className="qc-editor-surface qc-permission-cost-hidden" role="status">暂无本方案成本查看权限。</Card>}
    {reviewCost && workingCost && entryMetrics && <section className="pe-view qe-cost-review">
      <header><b>成本价（含加成）　{entryMetrics.total == null ? "—" : "¥" + entryMetrics.total.toFixed(2)}</b>
        {planCostAction}
      </header>
      <EntryCostTable values={workingCost.values} rate={entryRate} metrics={entryMetrics}/>
    </section>}
    <div className="qc-quote-functional-stack">
      {!entryPages && <div className={`qc-quick-navigation-normal ${headerActionMode === "full" ? "" : "is-collapsed"}`}><QuoteQuickNavigation items={quickNavigationItems} /></div>}
      <ValidationSummary issues={preparing ? [] : liveRevisionValidationIssues} title={isNew ? "完成新建报价前请完成以下内容" : isHistorical ? "当前报价版本尚有以下资料未完成" : "更新报价版本前请完成以下内容"} onSelect={isHistorical ? undefined : (issue) => { if (issue.priceVersionId) setActivePriceId(issue.priceVersionId); focusQuoteValidationIssue(issue); }} />
      <ValidationSummary issues={confirmationValidationIssues} title="客户确认前请完成以下内容" onSelect={(issue) => { if (issue.priceVersionId) setActivePriceId(issue.priceVersionId); focusQuoteValidationIssue(issue); }} />
    </div>
    {nextDeskEnabled() && !entryPages && <QuoteRail extra={planCostAction || (allowEstimate&&!nextPlans?<Button variant="secondary" aria-expanded={inlineCost} onClick={()=>{setInlineCost(value=>!value);if(!inlineCost)requestAnimationFrame(()=>document.querySelector(".qc-inline-estimate")?.scrollIntoView({block:"start"}));}}>{inlineCost?"收起成本版本":"成本版本"}</Button>:null)} sections={quickNavigationItems.filter(x=>can("quote.cost.view")||!["quote-section-fabrics","quote-section-trims","quote-section-labor","quote-section-other-costs"].includes(x.id))} hasPlanBar={nextPlans && revision.priceVersions.length >= 2}/>}
    {(!entryPages || baseOnly) && <div id="quote-section-base-info" className="qc-editor-surface qc-page-section-anchor" data-validation-anchor="base-info">{serverMode && masterStatus === "error" && <ErrorState title="品牌与报价设置读取失败" description={masterError} onRetry={() => setMasterRetry(current => current + 1)} />}<QuoteBaseInfo revision={revision} stylePasting={stylePasting} onStylePaste={items => stylePasteRef.current?.paste(items) ?? false} readOnly={quoteReadOnly} pendingEdit={pendingEdit} readOnlyLabel={pendingEdit ? saveLabel : quoteFrozen ? "迁移冻结" : isHistorical ? "历史只读" : lockedRevision ? "确认后只读" : pricingReadOnly ? "核对中" : "权限只读"} brandOptions={brandOptions} salespersonOptions={salespersonOptions} onBrandChange={requestBrandChange} onSalespersonChange={requestSalespersonChange} onCreateBrand={(query) => setQuickMasterRequest({ kind: "brand", query })} onCreateSalesperson={(query) => setQuickMasterRequest({ kind: "salesperson", query, brandId: revision.baseInfo.brandId })} canCreateBrand={canQ3("settings.brand.edit")} canCreateSalesperson={canQ3("settings.salesperson.edit")} onChange={updateRevision} styleImage={styleImageAsset ? { url: styleImageAsset.url, name: styleImageAsset.attachment.name } : null} onStyleImagePreview={() => revision.styleImageAttachmentId && setAttachmentPreviewId(revision.styleImageAttachmentId)} /></div>
    }
    {showPlanEstimate && inlineCost && persistence && <PlanEstimateDialog edit={canConfigurePlan}
      group={{quoteId:quote.id,revisionId:revision.revisionId,priceVersionId:activeVersion.id,revision:revision.revisionLabel,
        revisionShortName:revision.shortName??"",shortName:activeVersion.shortName||activeVersion.name}}
      focusField={estimateField} version={persistence.getVersion()} onClose={()=>{setEstimateField(undefined);setInlineCost(false);}}
      onSaved={()=>{ reviewed.reload();setEstimateField(undefined);setInlineCost(false);notify("本方案成本已复核"); }}/> }
    {!nextPlans && allowEstimate && (!nextDeskEnabled()||inlineCost) && <section className="qc-inline-estimate">
      {!nextDeskEnabled()&&<Button variant="secondary" onClick={()=>setInlineCost(value=>!value)}>{inlineCost?"收起成本版本":"成本版本"}</Button>}
      {inlineCost && <EstimateCostPanel key={quote.activeEstimateCost?.id??"empty"} quote={readableEstimateQuote(quote)} readOnly={quoteReadOnly||!can("estimate.edit")} onSave={save} onChange={changeEstimate} onGenerate={regenerate=>requestEstimateGeneration(currentRevision,regenerate,activeVersion.id)} onRestore={restoreEstimate} onIgnoreStale={()=>{
        if(persistence && quote.activeEstimateCost) void serverEstimateAction({action:"estimate.ignore",estimateId:quote.activeEstimateCost.id});
        else {setQuote(current=>ignoreEstimateCostForCurrentRevision(readableEstimateQuote(current)));setIsDirty(true);}
      }}/>}
    </section>}
    {!entryPages && planSelector}
    {!hideBreakdown && <>
    {nextDeskEnabled()&&can("quote.cost.view")&&revision.baseInfo.quoteType!=="processing"&&metrics ? <Mix
      name={activePriceDisplayName} metrics={metrics}
      quoteAmounts={enteringPrice && <QuoteEntryAmounts
        cost={entryMetrics?.total} costAction={planCostAction} price={offered} preMarkup={metrics.preMarkupTotal}
        canSeePrice={canViewCommercialSale} onBreakdown={() => setBreakdownOpen(true)} />}
      estimate={enteringCost ? estimatedTotal(readiness?.cost ? null : metrics.preMarkupTotal, activeVersion.pricingParameters.markupRate) : undefined}
    /> : <section id="quote-section-costs" className="qc-cost-heading qc-page-section-anchor"><div><span className="qc-section-index">02</span><div><h2>{activePriceDisplayName} · {revision.baseInfo.quoteType==='processing'?'工价明细':'成本明细'}</h2></div></div></section>}
    {can("quote.cost.view") ? <fieldset disabled={costReadOnly} className="qc-editor-surface"
      data-cost-picker={nextDeskEnabled() && !pricePreview && !isHistorical && !pricingReadOnly && canEditCosts ? "interactive" : undefined}><div className="qc-cost-stack">
      {(revision.baseInfo.quoteType !== "processing") && <>
      <div id="quote-section-fabrics" className="qc-page-section-anchor" data-validation-anchor="fabric-costs"><FabricCostTable lines={activeVersion.fabrics} library={masterData.fabricLibrary} supplierOptions={supplierOptions} readOnly={costReadOnly} onChange={updateFabricLine} onPurchaseUnitChange={changeFabricPurchaseUnit} onSelectLibrary={(lineId, item) => updateActiveVersion((version) => ({ ...version, fabrics: patchStableRow(version.fabrics, lineId, createFabricCostLineFromLibrary(item, lineId, version.fabrics.find((line) => line.id === lineId)?.lineGroupId)) }))} onSaveToLibrary={saveFabricToLibrary} onAdd={addFabricLine} onDelete={(lineId) => updateActiveVersion((version) => ({ ...version, fabrics: version.fabrics.filter((line) => line.id !== lineId) }))} /></div>
      <div id="quote-section-trims" className="qc-page-section-anchor" data-validation-anchor="trim-costs"><TrimCostTable lines={activeVersion.trims} library={masterData.trimLibrary} supplierOptions={supplierOptions} onChange={updateTrimLine} onSelectLibrary={(lineId, item) => { defaultsStateRef.current.trimsTouched = true; defaultsStateRef.current.trimsAuto = false; updateActiveVersion((version) => ({ ...version, trims: patchStableRow(version.trims, lineId, createTrimCostLineFromLibrary(item, lineId, undefined, version.trims.find((line) => line.id === lineId)?.lineGroupId)) })); }} onSaveToLibrary={saveTrimToLibrary} onAdd={addTrimLine} onDelete={(lineId) => { defaultsStateRef.current.trimsTouched = true; defaultsStateRef.current.trimsAuto = false; updateActiveVersion((version) => ({ ...version, trims: version.trims.filter((line) => line.id !== lineId) })); }} /></div>
      </>}
      <span data-validation-anchor="labor-cost" />
      <div id="quote-section-labor" className="qc-page-section-anchor qc-cost-section"><Card className="qc-labor-card">
        <header><div><h3>工价</h3><p>{revision.baseInfo.quoteType==='processing'?'当前加工报价只记录工价和客户确认工价。':activeVersion.pricingParameters.laborCurrency === 'USD' ? '保留原始 USD 工价，并按当前汇率与固定折算系数换算为 RMB。' : '当前价格版本直接按人民币录入工价。'}</p></div>{!showRateField && <div className="qc-labor-header-result"><span>{activeVersion.pricingParameters.laborCurrency === "USD" ? "USD" : "RMB"} / 件</span><strong>{revision.baseInfo.quoteType==='processing'?activeVersion.labor.value??'—':metrics?.laborRmb === null || metrics?.laborRmb === undefined ? '—' : `¥${metrics.laborRmb.toFixed(2)}`}<small>{revision.baseInfo.quoteType==='processing'?activeVersion.pricingParameters.laborCurrency:'RMB'} / 件</small></strong></div>}</header>
        <div className={showRateField ? "qc-labor-fields ws-labor-converted" : "qc-labor-fields"}>
          <FormItem label={`原始工价（${activeVersion.pricingParameters.laborCurrency === "USD" ? "USD" : "RMB"} / 件）`}><NullableNumberInput className="qc-control" min="0" placeholder="请输入工价" value={activeVersion.labor.value} onValueChange={(value) => updateActiveVersion((version) => ({ ...version, labor: { ...version.labor, value } }))} /></FormItem>
          {showRateField && <>
            <FormItem label="USD/CNY 汇率">
              <output>{activeVersion.pricingParameters.usdCnyRate?.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 12 }) ?? "—"}</output>
            </FormItem>
            <FormItem label="折合工价（RMB / 件）">
              <output>{metrics?.laborRmb == null ? "—" : `¥${metrics.laborRmb.toFixed(2)}`}</output>
            </FormItem>
          </>}
          <FormItem label="工价说明"><input className="qc-control" value={activeVersion.labor.description} onChange={(event) => updateActiveVersion((version) => ({ ...version, labor: { ...version.labor, description: event.target.value } }))} /></FormItem>
          {showLaborConversion && !showRateField && <div className="qc-labor-conversion"><span>USD/CNY 汇率 {activeVersion.pricingParameters.usdCnyRate === null ? "—" : activeVersion.pricingParameters.usdCnyRate.toFixed(2)}</span><strong>折合 {metrics?.laborRmb === null || metrics?.laborRmb === undefined ? "—" : `¥${metrics.laborRmb.toFixed(2)}`} RMB / 件</strong><small>USD 工价按当前汇率及固定折算系数换算为 RMB。</small></div>}
        </div>
      </Card></div>
      {revision.baseInfo.quoteType!=='processing'&&<div id="quote-section-other-costs" className="qc-page-section-anchor"><CostTable title="其他费用" description="包装、运输、管理分摊等费用" namePlaceholder="请输入费用名称" lines={activeVersion.otherCosts} onChange={updateOtherLine} onAdd={addOtherLine} onDelete={(lineId) => { defaultsStateRef.current.otherTouched = true; defaultsStateRef.current.otherAuto = false; updateActiveVersion((version) => ({ ...version, otherCosts: version.otherCosts.filter((line) => line.id !== lineId) })); }} /></div>}
    </div></fieldset> : <Card className="qc-editor-surface qc-permission-cost-hidden"><strong>成本信息不可见</strong><p>暂无成本查看权限，请联系管理员。</p></Card>}
    </>}
    {!preparing && entryStep === "price" && <section id="quote-section-confirmation" className="qc-workspace-reference qc-page-section-anchor"><div><span>客户确认</span><strong>{isHistorical ? (activeVersion.confirmation ? "历史价格方案已确认" : "历史价格方案未确认") : activeServerTerms?.linkage === "linked" ? (linkedCurrentConfirmationComplete ? "Server 共享条款已确认" : "Server 共享条款未确认") : activeConfirmationAuthority === "unknown_blocked" ? "关联未核实" : activeVersion.confirmation ? "当前价格方案已确认" : "当前价格方案未确认"}</strong><small>{frozenPrice && canViewCommercialSale ? `客人确认价 ¥${activeVersion.confirmation?.confirmedGarmentPrice??'—'} · 汇率 ${activeVersion.pricingParameters.usdCnyRate}` : isHistorical ? "历史快照只读" : activeServerTerms?.linkage === "linked" ? `Server current · v${activeServerTerms.current?.version ?? 0} · ${commercialTermsSummary(activeServerTerms,revision.baseInfo.quoteType === "processing")}` : activeServerTermsState === "ready" ? (serverMode ? "使用已保存的 Server 报价确认快照" : "已证明未关联正式订单 · 保留本地确认流程") : activeServerTermsState === "legacy_pre_activation" ? "Server linkage 未激活 · 保留现有本地确认流程" : "关联状态未知 · 禁止本地确认"} · {revision.revisionLabel} · {activePriceDisplayName}</small></div>{!isNew && !quoteFrozen && !confirmedPlan && (!checkPricing || !!lock.value) && <Button permission="quote.confirm" variant="secondary" disabled={serverMode && (isHistorical || serverBusy || Boolean(serverError))} onClick={openConfirmation}>{activeServerTerms?.linkage === "linked" ? "查看 / 更新共享条款" : activeVersion.confirmation ? "查看 / 更新确认" : "客户确认"}</Button>}</section>
    }
    <div id="quote-section-attachments" className="qc-page-section-anchor"><QuoteAttachmentPanel reloadId={attachmentReload} stylePasteRef={stylePasteRef} onStylePasting={nextDeskEnabled() ? setStylePasting : undefined} revision={revision} readOnly={quoteReadOnly || savingDraft} pendingEdit={pendingEdit || savingDraft} createdBy={revision.baseInfo.salespersonName || currentUser.name} previewAttachmentId={attachmentPreviewId} onPreviewAttachmentIdChange={setAttachmentPreviewId} controller={attachmentController} onBusyChange={serverMode ? setAttachmentBusy : undefined} onMutationError={serverMode ? (error) => { if (attachmentMutationNeedsReconciliation(error)) {
        stopDraftIntent();
        if (nextPlans) setRecoverable("attachment");
        setServerError(nextPlans ? "请核对服务器上的文件和本页草稿，避免重复上传。" :
          error instanceof Error ? error.message : "附件命令未确认，请核对服务器上的文件。");
      } } : undefined} onChange={serverMode ? () => undefined : updateRevision} onAttachmentRemoved={(attachmentId) => { if (!serverMode && !quoteReferencesAttachment(readableEstimateQuote(quote), attachmentId, revision.revisionId)) pendingAttachmentDeletesRef.current.add(attachmentId); }} notify={notify} /></div>
    {!isNew && !frozenPrice && <section id="quote-section-history" className="qc-workspace-reference qc-page-section-anchor"><div><span>报价历史</span><strong>{revision.revisionLabel} · {revision.reason}</strong></div><Button permission="quote.revision.view" variant="secondary" onClick={() => setRevisionManagerOpen(true)}>查看报价历史</Button></section>}
    </FormShell>
    <QuickMasterDataCreate request={quickMasterRequest} state={masterData} authority={q3Authority} canMaster={canQ3} persistMaster={persistMaster} onStateChange={setMasterData} onClose={() => setQuickMasterRequest(null)} onBrandCreated={(brand, nextState) => { setMasterData(nextState); requestBrandChange(brand.id, { label: brand.name }, nextState); }} onSalespersonCreated={(salesperson, nextState) => { setMasterData(nextState); requestSalespersonChange(salesperson.id, { label: salesperson.name }, nextState); }} notify={notify} />

    {(!serverMode || masterStatus === "ready") && <QuotePricingSettings title={enteringCost ? "成本设置" : "报价设置"}
      quoteMarkup={entryPages && !enteringCost} laborOnly={revision.baseInfo.quoteType==='processing'} open={pricingOpen}
      priceVersion={activeVersion} settings={masterSettings ?? undefined}
      readOnly={quoteFrozen || isHistorical || pricingReadOnly || !can("quote.settings.edit") || (preparation && costReadOnly)}
      onPriceVersionChange={(priceVersion) => { defaultsStateRef.current.rateTouched = true; defaultsStateRef.current.rateAuto = false; updateActiveVersion(() => priceVersion); }} onClose={() => setPricingOpen(false)} />}
    {priceSyncRequest && nextPlans && <NextPricePlanSaveModal
      revision={revision}
      baseline={priceSyncRequest.baseline}
      saving={serverBusy}
      switchTo={priceSyncRequest.switchTo}
      candidates={priceSyncRequest.candidates}
      onClose={() => { if (!costSyncPending.current) setPriceSyncRequest(null); }}
      onConfirm={commitPriceVersionSync}
    />}
    {priceSyncRequest && !nextPlans && <PriceVersionCostSyncModal open candidates={priceSyncRequest.candidates} onClose={() => setPriceSyncRequest(null)} onConfirm={commitPriceVersionSync} onCurrentOnly={saveCurrentPriceVersionOnly} />}
    <PriceVersionDifferencesModal open={priceDifferencesOpen} differences={unconfirmedCostDifferences} onClose={() => setPriceDifferencesOpen(false)} />
    <Modal open={exportDifferenceWarningOpen} title="发现未确认的价格版本差异" description="建议确认后再导出；该提醒不会阻止你继续导出。" onClose={() => setExportDifferenceWarningOpen(false)} className="qc-export-difference-modal" footer={<><Button variant="secondary" onClick={() => { setExportDifferenceWarningOpen(false); setPriceDifferencesOpen(true); }}>查看差异</Button><Button onClick={() => { setExportDifferenceWarningOpen(false); setExportOpen(true); }}>仍然导出</Button></>}><div className="qc-export-difference-warning"><strong>{unconfirmedCostDifferences.length} 项未确认差异</strong><p>已明确标记为独立调整的版本差异不会出现在这里。</p></div></Modal>
    {pricePicker.modal}
    <QuoteExportModal plans={exportPlans} fields={exportFields} onPlans={setExportPlans} onFields={setExportFields} revisions={quote.revisions.filter(r=>!r.readOnly||can("quote.revision.view"))} editTemplate={can("settings.template.edit")} serverMode={serverMode} open={exportOpen&&!pricePicker.modal} revisionLabel={revision.revisionLabel} scope={exportScope} guardMode={exportGuardMode} loading={exporting} onScopeChange={setExportScope} onClose={() => setExportOpen(false)} onExport={async () => { await exportCurrentRevision(); }} onExportSaved={async () => { await exportSavedRevision(); }} onSaveAndExport={saveAndExportRevision} />
    <Modal open={Boolean(versionModal)} title={creatingSecondPriceVersion ? "创建价格版本" : versionModal?.mode === "copy" ? "复制价格版本" : "编辑价格版本"} description={versionModal?.mode === "copy" ? `基于当前${creatingSecondPriceVersion ? "基础价格" : "查看的价格版本"}复制面料、辅料、工价和其他费用；不会复制数量与客户确认结果。` : "修改名称、数量和说明，不改变该版本成本。"} onClose={() => setVersionModal(null)} onSubmit={submitVersionModal} footer={versionModal?.mode === "edit" ? <div className="qc-modal-footer-split"><Button permission="quote.price_version.delete" variant="danger" onClick={() => requestDeletePriceVersion(versionModal.sourceId)}>删除价格版本</Button><div><Button variant="secondary" onClick={() => setVersionModal(null)}>取消</Button><Button type="submit">保存修改</Button></div></div> : <><Button variant="secondary" onClick={() => setVersionModal(null)}>取消</Button><Button type="submit">{creatingSecondPriceVersion ? "确认创建" : "确认复制"}</Button></>}>
      <div className="qc-modal-form">
        <FormItem label="价格版本名称" required><input className={`qc-control ${versionError ? "qc-control-error" : ""}`} autoFocus value={versionDraft.name} placeholder="请填写价格版本名称" onChange={(event) => { setVersionDraft({ ...versionDraft, name: event.target.value }); if (versionError) setVersionError(""); }} /></FormItem>
        {versionError && <p className="qc-form-alert">{versionError}</p>}
        {needsPlanLabel && <QuoteShortLabelInput label="方案简称" value={planLabel} onChange={setPlanLabelDraft}
          placeholder="例如加绣花" showError={planLabelRequired} onComposingChange={setPlanLabelComposing} />}
        <FormItem label="数量" required><input className="qc-control" inputMode="decimal" placeholder="请输入数量" value={versionDraft.quantity} onChange={(event) => { if (/^\d*(?:\.\d*)?$/.test(event.target.value)) setVersionDraft({ ...versionDraft, quantity: event.target.value }); }} /></FormItem>
        <FormItem label="说明"><textarea className="qc-control" value={versionDraft.description} onChange={(event) => setVersionDraft({ ...versionDraft, description: event.target.value })} /></FormItem>
      </div>
    </Modal>
    <Modal open={Boolean(priceVersionDeleteTargetId)} title="删除价格版本？" description="删除后，此价格版本将从当前报价中移除，操作不可撤销。" onClose={() => setPriceVersionDeleteTargetId(null)} onSubmit={confirmDeletePriceVersion} footer={<><Button variant="secondary" onClick={() => setPriceVersionDeleteTargetId(null)}>取消</Button><Button type="submit" variant="danger">确认删除</Button></>}>
      <div className="qc-delete-price-version-message"><p>确认删除“{revision.priceVersions.find((version) => version.id === priceVersionDeleteTargetId)?.name ?? "当前价格版本"}”吗？</p>{revision.priceVersions.find((version) => version.id === priceVersionDeleteTargetId)?.confirmation && <strong>该价格版本已有客户确认信息，请确认是否删除。</strong>}</div>
    </Modal>
    <Modal open={Boolean(pendingNavigation) || pendingLogout} title="有未保存的修改" description="当前报价还有尚未保存的修改。离开后这些修改将丢失。" onClose={cancelDeparture} onSubmit={saveAndNavigate} footer={<><Button variant="danger" disabled={serverBusy} onClick={discardAndNavigate}>{pendingLogout ? "放弃并退出" : "放弃修改"}</Button><Button variant="secondary" disabled={serverBusy} onClick={cancelDeparture}>继续编辑</Button><Button type="submit" disabled={serverBusy}>{pendingLogout ? "保存并退出" : "保存并返回"}</Button></>}><p className="qc-unsaved-message">你可以保存当前报价后返回，也可以放弃本次修改。</p></Modal>
    <Modal open={deleteOpen} title="删除报价" description="删除后报价将移出列表。有客户确认或关联订单时不能删除。" onClose={() => setDeleteOpen(false)} onSubmit={deleteQuote} footer={<><Button variant="secondary" onClick={() => setDeleteOpen(false)}>取消</Button><Button type="submit" variant="danger">确认删除</Button></>}><p className="qc-unsaved-message">确定删除“{pageTitle}”吗？此操作需要再次确认。</p></Modal>
    {masterSwitchModal}
    <Modal open={confirmationOpen} title={`客户确认 · ${confirmationTarget?.label ?? activePriceDisplayName}`} description={confirmationTarget?.linked ? "当前数值写入 PostgreSQL 共享商业条款；不会改写 Quote 历史快照。" : `确认结果归属于报价版本 ${revision.revisionLabel} + 当前价格版本，不会覆盖系统测算值。`} onClose={() => { if (!serverBusy) setConfirmationOpen(false); }} onSubmit={saveConfirmation} footer={<><Button variant="secondary" disabled={serverBusy} onClick={() => setConfirmationOpen(false)}>取消</Button><Button type="submit" disabled={serverMode && (serverBusy || Boolean(serverError) || !confirmationCheck.ready)}>保存确认</Button></>}>
      <div className="qc-confirmation-quoted">{revision.baseInfo.quoteType === "distribution" && <span><small>系统报价成衣销售单价</small><strong>{!canViewCommercialSale ? "无权查看" : metrics?.finalGarmentPrice === null || metrics?.finalGarmentPrice === undefined ? "—" : `${formatFinalGarmentPrice(metrics.finalGarmentPrice,"¥",activeVersion.pricingParameters.fxOffset===undefined?1:2)} RMB / 件`}</strong></span>}<span><small>系统报价工价</small><strong>{activeVersion.labor.value === null ? "—" : activeVersion.labor.value.toFixed(2)} {activeVersion.pricingParameters.laborCurrency} / 件</strong></span></div>
      {!confirmationTarget?.linked && activeVersion.confirmation?.confirmedAt && <p>上次确认时间 <time dateTime={activeVersion.confirmation.confirmedAt}>{new Date(activeVersion.confirmation.confirmedAt).toLocaleString("zh-CN", { hour12: false })}</time></p>}
      {confirmationCheck.panel}
      <div className="qc-modal-form" data-validation-anchor="confirmation-fields">
        {(confirmationTarget?.quoteType ?? revision.baseInfo.quoteType) === "distribution" && <FormItem label="客户确认成衣价格（RMB / 件）" required><input className="qc-control" inputMode="decimal" disabled={!canEditCommercialSale} value={confirmationDraft.garment} onChange={(event) => { if (/^\d*(?:\.\d*)?$/.test(event.target.value)) setConfirmationDraft({ ...confirmationDraft, garment: event.target.value }); }} placeholder="请输入客户确认成衣价格" /></FormItem>}
        <FormItem label={`客户确认工价（${confirmationTarget?.laborCurrency ?? activeVersion.pricingParameters.laborCurrency} / 件）`} required><input className="qc-control" inputMode="decimal" disabled={!canEditCommercialLabor} value={confirmationDraft.labor} onChange={(event) => { if (/^\d*(?:\.\d*)?$/.test(event.target.value)) setConfirmationDraft({ ...confirmationDraft, labor: event.target.value }); }} placeholder="请输入客户确认工价" /></FormItem>
        {serverMode&&<>
          <FormItem label="客户确认日期" required><input type="date" className="qc-control" value={businessDate} onChange={e=>setBusinessDate(e.target.value)}/></FormItem>
          <EvidenceBox label="客户价格确认凭证" value={proof} onChange={setProof}/>
          {confirmationOpen&&<ConfirmationHistory key={selectionKey} source={{kind:"confirmation",quoteId:quote.id,revisionId:revision.revisionId,priceVersionId:activeVersion.id}}/>}
        </>}
        {confirmationTarget?.linked ? <p>确认备注仍属于 Quote 快照，不作为共享 current 条款写入；{confirmationTarget.quoteType === "processing" ? "本次仅保存确认工价及币种。" : "本次保存两个确认金额及工价币种。"}</p> : <FormItem label="确认备注"><textarea className="qc-control" value={confirmationDraft.note} onChange={(event) => setConfirmationDraft({ ...confirmationDraft, note: event.target.value })} placeholder="可选" /></FormItem>}{confirmationTarget?.linked && confirmationTarget.previousCurrency && confirmationTarget.previousCurrency !== confirmationTarget.laborCurrency && <label><input type="checkbox" checked={currencyReviewed} onChange={event => setCurrencyReviewed(event.target.checked)} />原共享币种 {confirmationTarget.previousCurrency}；已保存 PV 币种 {confirmationTarget.laborCurrency}。我已核对新金额，不自动换汇。</label>}{confirmationError && <p role="alert" className="qc-form-alert">{confirmationError}{confirmationTarget?.linked && <Button disabled={serverBusy} onClick={() => void reviewSharedConfirmation()}>读取共享 current 核对</Button>}</p>}{confirmationReview && <p data-shared-review>读取核对 · v{confirmationReview.current?.version ?? 0} · {commercialTermsSummary(confirmationReview,confirmationTarget?.quoteType === "processing")}。原输入未替换；需显式重新载入后开启新的确认。</p>}</div>
    </Modal>
{!isNew && <RevisionManagerModal serverMode={serverMode}
      selectOrders={entryPages && serverSession.hasPermission("order.view") &&
        (canViewCommercialSale || serverSession.hasPermission("order.commercial.adopt"))} canViewSale={canViewCommercialSale} serverError={pendingEstimateGeneration ? undefined : serverError} open={revisionManagerOpen} quote={quote} viewedRevisionId={revision.revisionId} onClose={() => setRevisionManagerOpen(false)} canUpdate={!quoteFrozen && !serverBusy && !serverError && can("quote.revision.update")} canViewEstimate={(!nextPlans || !!quote.activeEstimateCost) && revision.baseInfo.quoteType!=='processing'&&can("estimate.view") && (!persistence || persistence.canReadEstimate())} canEditEstimate={!quoteFrozen&&!nextPlans&&revision.baseInfo.quoteType!=='processing' && !serverBusy && !serverError && (!serverMode || can("quote.edit")) && can("estimate.edit")} onEstimateSave={serverMode ? save : undefined} onSetDefault={switchDefault} onView={viewRevision} onCanUpdate={canUpdateRevision} onCreate={createRevision} onEstimateChange={changeEstimate} onEstimateGenerate={requestEstimateGeneration} onEstimateIgnoreStale={() => { if (quoteFrozen) return; if (serverMode) { if (quote.activeEstimateCost) void serverEstimateAction({ action: "estimate.ignore", estimateId: quote.activeEstimateCost.id }); return; } setQuote((current) => ignoreEstimateCostForCurrentRevision(readableEstimateQuote(current))); setIsDirty(true); }} onEstimateRestore={restoreEstimate} />}
    {!isNew && <OperationLogModal serverMode={serverMode} open={operationLogOpen} quoteId={quote.id} onClose={() => setOperationLogOpen(false)} />}
    {!serverMode && !isNew && !quoteFrozen && quoteToOrderOpen && <QuoteToOrderModal open quote={readableEstimateQuote(quote)} defaultRevisionId={revision.revisionId} defaultPriceVersionId={activeVersion.id} onClose={() => setQuoteToOrderOpen(false)} />}
    <Modal open={Boolean(pendingEstimateGeneration)} title={pendingEstimateGeneration?.regenerate ? "重新生成估算成本？" : "生成估算成本？"} description="从明确选中的已保存来源形成独立估算快照；已有估算仅经明确重新生成才归档。" onClose={() => { if (!serverBusy) setPendingEstimateGeneration(null); }} onSubmit={async () => { if (pendingEstimateGeneration) await commitEstimateGeneration(pendingEstimateGeneration.source, pendingEstimateGeneration.sourcePriceVersionId); }} footer={<><Button variant="secondary" disabled={serverBusy} onClick={() => setPendingEstimateGeneration(null)}>取消</Button><Button type="submit" disabled={serverBusy || Boolean(serverError) || Boolean(unsafeNumbers.size)}>确认{pendingEstimateGeneration?.regenerate ? "重新生成" : "生成"}</Button></>}>{serverError && <p role="alert">{serverError}<Button onClick={() => { setPendingEstimateGeneration(null); setRevisionManagerOpen(false); }}>关闭并核对</Button></p>}<p>来源：{pendingEstimateGeneration?.source.revisionLabel} / {pendingEstimateGeneration?.source.priceVersions.find(p => p.id === pendingEstimateGeneration.sourcePriceVersionId)?.name ?? pendingEstimateGeneration?.source.priceVersions.find(p => p.name === "基础价格")?.name ?? pendingEstimateGeneration?.source.priceVersions[0]?.name}</p><p className="qc-unsaved-message">已有估算成本不会丢失，可从历史恢复并克隆为新的当前估算。</p></Modal>
    <Drawer open={breakdownOpen} title="最终报价构成" eyebrow="PRICE BREAKDOWN" description={`${activePriceDisplayName} · 所有金额来自正式 PriceVersion Calculator`} onClose={() => setBreakdownOpen(false)}>
      <dl className="qc-price-breakdown">
        <div><dt>面料（加成前）</dt><dd>¥{breakdownMetrics.fabricCost.toFixed(2)}</dd></div>
        <div><dt>辅料（加成前）</dt><dd>¥{breakdownMetrics.trimCost.toFixed(2)}</dd></div>
        <div><dt>工价原币</dt><dd>{activeVersion.pricingParameters.laborCurrency === "USD" ? "$" : "¥"}{breakdownMetrics.laborInput.toFixed(2)} {activeVersion.pricingParameters.laborCurrency}</dd></div>
        <div><dt>工价 RMB 折合</dt><dd>¥{breakdownMetrics.laborRmb.toFixed(2)}</dd></div>
        <div><dt>其他费用</dt><dd>¥{breakdownMetrics.otherCost.toFixed(2)}</dd></div>
        <div><dt>加成前合计</dt><dd>¥{breakdownMetrics.preMarkupTotal.toFixed(2)}</dd></div>
        <div><dt>{entryPages ? "报价加成率" : "成本加成率"}</dt><dd>{activeVersion.pricingParameters.markupRate === null ? "未设置" : `${activeVersion.pricingParameters.markupRate}%`}</dd></div>
        <div className="is-total"><dt>最终报价</dt><dd>{canViewCommercialSale ? formatFinalGarmentPrice(breakdownMetrics.finalGarmentPrice,"¥",activeVersion.pricingParameters.fxOffset===undefined?1:2) : "无权查看"} RMB / 件</dd></div>
      </dl>
      <div className="qc-price-breakdown-context"><span>制作国家 <b>{activeVersion.pricingParameters.manufacturingCountry || "未设置"}</b></span><span>加工币种 <b>{activeVersion.pricingParameters.laborCurrency}</b></span>{activeVersion.pricingParameters.laborCurrency === "USD" && <span>USD/CNY 汇率 <b>{activeVersion.pricingParameters.usdCnyRate ?? "未设置"}</b></span>}</div>
    </Drawer>
    <Toast message={toast} />
  </PageContainer></AppShell></NumberPrecisionContext.Provider></PermissionAuthorityProvider>;
}

export function QuoteDetailLoader() {
  const searchParams = useSearchParams();
  const quoteId = searchParams.get("id") || "quote-001";
  const [quote, setQuote] = useState<Quote | null | undefined>(undefined);
  const [loadError, setLoadError] = useState("");
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => setQuote(undefined));
    mockQuoteRepository.getById(quoteId).then((next) => { if (active) { setQuote(next); setLoadError(""); } })
      .catch((error: unknown) => { if (active) setLoadError(error instanceof Error ? error.message : "报价读取失败"); });
    return () => { active = false; };
  }, [quoteId]);
  if (loadError) return <AppShell title="报价不可用" backTarget={{ href: "/quote-center", label: "返回报价中心" }}><PageContainer><ErrorState title={loadError} description="已保留原始数据；请在可写版本中确认 canonical source 后再进入冻结窗口。" /></PageContainer></AppShell>;
  if (quote === undefined) return <AppShell title="载入报价" backTarget={{ href: "/quote-center", label: "返回报价中心" }}><PageContainer><div className="loading-screen qc-inline-loading"><div className="loading-mark">纫</div><strong>正在载入报价</strong><span /></div></PageContainer></AppShell>;
  if (!quote) return <AppShell title="报价不存在" backTarget={{ href: "/quote-center", label: "返回报价中心" }}><PageContainer><Card className="qc-not-found"><strong>没有找到这张报价</strong><p>该报价不存在或当前数据源无法读取。</p></Card></PageContainer></AppShell>;
  return <QuoteEditor key={quote.id} initialQuote={quote} />;
}

export function QuoteNewLoader() {
  const quoteFrozen = isBrowserQuoteFrozen();
  const authority = masterSettingsAuthority();
  const session = useServerSession();
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState("");
  const started = useRef(false);
  useEffect(() => {
    if (quoteFrozen) return;
    if (started.current) return;
    if (authority === "server" && session.status !== "authenticated") return;
    if (authority === "server" && !session.hasPermission("quote.view")) return;
    started.current = true;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    void Promise.resolve().then(async () => {
      let settings: GlobalQuoteSettings | undefined;
      if (authority === "server") {
        const dependencies = createServerQuoteMasterDependencies(session.permissions);
        const loaded = await dependencies.load();
        const defaults = await dependencies.resolveDefaults();
        settings = {
          ...loaded.settings,
          defaultUsdCnyRate: defaults.usdCnyRate,
          defaultOtherCost: defaults.otherCost,
        };
      }
      return mockQuoteRepository.createDraft(today, settings);
    }).then(setQuote).catch((cause) => {
      if (cause instanceof QuoteMasterServerError && cause.status === 401) session.invalidate();
      setError("新报价默认资料不可用；未读取 Browser 基础资料。");
    });
  }, [authority, session, quoteFrozen]);
  if (quoteFrozen) return <AppShell title="报价迁移冻结 · 只读" backTarget={{ href: "/quote-center", label: "返回报价中心" }}><PageContainer><Card><p>报价数据已进入迁移冻结，只能查看和导出，暂时不能新建报价。</p></Card></PageContainer></AppShell>;
  if (authority === "server" && session.status === "anonymous") return <AppShell title="Server 基础资料登录"><PageContainer><ServerLoginCard description="登录后从 PostgreSQL 读取新报价默认资料。" /></PageContainer></AppShell>;
  if (authority === "server" && session.status === "error") return <AppShell title="Server 基础资料不可用"><PageContainer><ErrorState title="无法确认 Server 身份" description={session.error} onRetry={() => void session.refresh()} /></PageContainer></AppShell>;
  if (authority === "server" && session.status === "authenticated" && !session.hasPermission("quote.view")) return <AppShell title="Server 基础资料"><PageContainer><ErrorState permission title="Server 权限不足" description="读取新报价默认资料需要 quote.view。" /></PageContainer></AppShell>;
  if (error) return <AppShell title="新建报价不可用"><PageContainer><ErrorState title="Server 默认资料读取失败" description={error} /></PageContainer></AppShell>;
  if (!quote) return <AppShell title="新建报价" backTarget={{ href: "/quote-center", label: "返回报价中心" }}><PageContainer><div className="loading-screen qc-inline-loading"><div className="loading-mark">纫</div><strong>正在准备报价草稿</strong><span /></div></PageContainer></AppShell>;
  return <QuoteEditor initialQuote={quote} isNew />;
}
