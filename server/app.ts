import type { CostingRoute } from "./cost/routes.js";
import { routeToolbox, type ToolboxPolicy } from "./toolbox.js";
import { readReconciliationLedger } from "./cargo/reconciliation.js";
import { cargoRead, cargoWrite } from "./cargo/service.js";
import {fxEvent} from "./quotes/fx.js";
import {setTemplate,templateBytes} from "./quotes/customer-template.js";
import { filePersonalQuote } from "./quotes/personal-archive.js";
import { contractKeys } from "./cargo/next-materials.js";
import { routePersonalAccount } from "./personal-ainuoke/route.js";
import { routeGps, type LocalEdition } from "./cargo/gps-routes.js";
import { workbenchOrder } from "./local-edition/workbench.js";
import {routeSyncAudit} from './ainuoke-source/audit-routes.js';
import { routeSourceCatalog } from './ainuoke-source/catalog-routes.js';
import {previewProcessingQuotePush,pushProcessingQuotes,readProcessingPushReceipt} from './sales-orders/processing-quote-push.js';
import {previewColorSource,adoptColorSource} from './sales-orders/color-commercial.js';
import {previewSaleAdjustment,commitSaleAdjustment,listQuoteOrderPrices,readSaleAdjustmentHistory,readSaleAdjustmentReceipt,resumeSaleAdjustment} from './sales-orders/sale-adjustment-service.js';
import {listOrderSourceQuotes,readOrderSourceOptions} from './quotes/order-source-candidates.js';
import {supportsPreparationAdoption} from './sales-orders/preparation-source.js';
import {readOrderBusinessSource,previewOrderBusinessSource,adoptOrderBusinessSource} from './sales-orders/business-source-service.js';
import {adoptOrderPreparation,listPreparationCandidates,readPreparationAdoptions,readPreparationAdoptionReceipt,parsePreparationCandidateQuery,readPreparationsByReference,readOrderPreparationCreationReceipt} from './sales-orders/preparation-adoption.js';
import {readNormalizationReviewCapabilities,listNormalizationReviewInbox,parseReviewInboxQuery,readNormalizationProposalContext,readPublishedNormalizationProposal,listNormalizationReviewHistory,parseReviewHistoryQuery} from './sales-orders/normalization-review-workspace.js';
import {parseMaterialHistoryQuery,type MaterialHistoryReader} from './ainuoke-source/history.js';
import {parseOrderCommandMode,assertOrderCommandsAvailable,readOrderCommandState,orderCommandControlError,type OrderCommandMode} from './sales-orders/command-control.js';
import {previewAttributionExecution,publishAttributionProposal,recordAttributionReview,executeAttributionChange,readAttributionExecutionReceipt,readAttributionReviewSummary,type NormalizationExecutionOptions} from './sales-orders/normalization-execution-service.js';
import { openNormalizationCase, appendNormalizationCaseEvent, readNormalizationCase, listNormalizationCases, parseNormalizationCaseQuery } from "./sales-orders/normalization-case-service.js";
import { previewOrderNormalization } from "./sales-orders/normalization-preview.js";
import {createProcessingBatch,previewProcessingBatch,confirmProcessingBatch,cancelProcessingBatch,consumeProcessingBatches,listProcessingBatches,parseProcessingBatchQuery} from './sales-orders/processing-batch-service.js';
import {previewLegacyCommercialCutover} from './sales-orders/commercial-legacy-preview.js';
import {readOrderCommercialState,previewOrderCommercial,adoptOrderCommercial} from './sales-orders/commercial-version-service.js';
import {parseCommercialProvenance} from './sales-orders/commercial-source.js';
import {projectOrderCommercialState,projectOrderCommercialVersion,projectCommercialCandidate} from './sales-orders/commercial-projection.js';
import { readOrderIdentity, mutateOrderIdentity, createOrderPreparation, listOrderPreparations, listClaimants } from "./sales-orders/identity-service.js";
import { attachOrderAlerts } from "./sales-orders/order-alerts.js";
import { createOrderMaterialReader, type MaterialReadPorts } from '../features/ainuoke-material-progress/read-service.js';
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import type { Pool } from "pg";
import { isBoardTask } from "../features/quote-center/model/board-tasks.js";
import { listQuoteSummaries, type QuoteSummaryQuery } from "./quotes/list-summary.js";
import { parseBusinessColumns } from "./quotes/business-source.js";
import { exportPlanEstimate } from "./quotes/plan-estimate-export.js";
import { compareQuotes,createInternalSummaryService, parseInternalSummary } from "./quotes/internal-summary.js";
import { login, loginSessionSecurity, revokeSession, sessionCookie, type SessionSecurityConfig, type TrustedIdentity } from "./auth/session.js";
import { createIdentityAuthority, type IdentityAuthority } from "./auth/identity-authority.js";
import { requirePermission } from "./auth/permissions.js";
import { HttpError } from "./http/errors.js";
import { assertMutationBoundary, readJsonBody } from "./http/request.js";
import { requestId, sendError, sendJson } from "./http/responses.js";
import { queryOperationLogs } from "./operation-logs/repository.js";
import { parseOperationLogQuery } from "./operation-logs/query.js";
import type { UpdateConfirmedCommercialTermsInput, UpdateQuoteConfirmedCommercialTermsInput } from "../features/confirmed-commercial-terms/model.js";
import { projectCommercialTerms } from "./confirmed-commercial-terms/read-projection.js";
import {
  isConfirmedLaborCurrency,
  readConfirmedCommercialTermsByQuote,
  readConfirmedCommercialTermsBySalesOrder,
  updateQuoteTermsInTransaction,
  updateConfirmedCommercialTermsBySalesOrder,
} from "./confirmed-commercial-terms/service.js";
import { getSalesOrderById, listSalesOrders } from "./sales-orders/repository.js";
import type { SalesOrderCreationSource, SalesOrderLifecycleState } from "./sales-orders/model.js";
import { readDeliveryPlanSet } from "./sales-orders/delivery-plan-repository.js";
import { updateDeliveryPlans, readDeliveryPlanRequestReceipt } from "./sales-orders/delivery-plan-service.js";
import { UUID_PATTERN } from "./sales-orders/delivery-plan-model.js";
import { QuoteConflictError, QuoteInvariantError } from "./quotes/model.js";
import { createTrustedQuoteService } from "./quotes/service.js";
import { createQuoteCreationService } from "./quotes/creation-workflows.js";
import { creationId, parseCreationInput, parseCreationCommand } from "./quotes/creation-contract.js";
import { parseCreationOrderSelection } from "./quotes/creation-order-context.js";
import {priceRecords,recordConfirmation} from "./quotes/price-records.js";
import {transaction as quoteTransaction} from "./quotes/repository.js";
import { parseQuoteVersionCommand } from "./quotes/version-workflows.js";
import { parseQuoteConfirmationCommand } from "./quotes/confirmation-workflows.js";
import { createCustomerExportService, parseCustomerExport } from "./quotes/customer-export.js";
import { generateCustomerBatch, parseCustomerBatch } from "./quotes/customer-batch-export.js";
import { parseEstimateCommand } from "./quotes/estimate-workflows.js";
import { routeQuoteMasters } from "./quote-masters/routes.js";
import { routeQuoteAttachments } from "./attachments/routes.js";
import type { AttachmentStorage } from "./attachments/storage.js";
import { serveNextLogin, serveStatic } from "./static-files.js";
import { routeMaterialProgressSettings } from "./material-progress-settings/routes.js";
import { routeTeamAccess } from "./auth/team-access-routes.js";
import { routeManagedRoles } from "./auth/managed-role-routes.js";
import { routeProductionResources } from "./production-resources/routes.js";
import { routeProductionScheduling } from "./production-scheduling/routes.js";
import { routeMaterialArrivals } from "./material-arrivals/routes.js";
import { routeClosing } from "./closing/routes.js";
import { routeLaborAdoptions } from "./sales-orders/labor-adoption-routes.js";
import type { SourceReadConfig } from "./ainuoke-source/reader.js";
import type { PaymentSnapshotReader } from './ainuoke-source/payment-request-store.js';
import type { GarmentShipmentReader } from './ainuoke-source/garment-shipment-store.js';

export type ServerLogger = {
  error(event: Record<string, unknown>): void;
};

export type AppDependencies = {
  toolbox?: ToolboxPolicy;
  costing?: CostingRoute;
  localCargo?: boolean;
  localEdition?: LocalEdition;
  pool: Pool;
  logger?: ServerLogger;
  allowedOrigins?: readonly string[];
  security?: SessionSecurityConfig;
  staticDirectory?: string;
  identityAuthority?: IdentityAuthority;
  attachmentStorage?: AttachmentStorage;
  orderMaterialRead?: MaterialReadPorts;
  materialArrivalSource?: SourceReadConfig | null;
  orderMaterialHistory?: MaterialHistoryReader;
  orderPaymentRead?: PaymentSnapshotReader;
  orderGarmentShipmentRead?: GarmentShipmentReader;
  normalizationExecution?: NormalizationExecutionOptions;
  orderCommandMode?: OrderCommandMode;
};
type OptionalDependencies = "toolbox" | "costing" | "localEdition" | "attachmentStorage" | "orderMaterialRead" | "materialArrivalSource" | "orderMaterialHistory" | "orderPaymentRead" | "orderGarmentShipmentRead" | "normalizationExecution";
type ResolvedAppDependencies = Required<Omit<AppDependencies, OptionalDependencies>> & Pick<AppDependencies, OptionalDependencies>;

const defaultLogger: ServerLogger = {
  error(event) {
    process.stderr.write(`${JSON.stringify(event)}\n`);
  },
};

const SALES_ORDER_LIST_DEFAULT_LIMIT = 100;
const SALES_ORDER_LIST_MAX_LIMIT = 200;
const QUOTE_LIST_DEFAULT_LIMIT = 50;
const QUOTE_LIST_MAX_LIMIT = 100;
const QUOTE_AGGREGATE_MAX_BODY_BYTES = 2 * 1024 * 1024;
const salesOrderLifecycleStates = new Set<SalesOrderLifecycleState>(["draft", "confirmed", "active", "completed", "cancelled"]);
const salesOrderCreationSources = new Set<SalesOrderCreationSource>(["quote", "reorder", "manual", "ainuoke"]);
const salesOrderSortFields = new Set<string>(["orderNo", "updatedAt", "contractDate", "contractDeliveryDate", "salesContractNo"]);
const commercialTermsInputKeys = new Set([
  "expectedVersion",
  "customerConfirmedPrice",
  "confirmedLaborPrice",
  "laborCurrency",
]);
const quoteSaveInputKeys = new Set(["quote", "expectedVersion"]);

function commercialAmount(value: unknown, label: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 128 || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(value)) {
    throw new HttpError(400, "invalid_confirmed_commercial_terms", `${label} must be a non-negative decimal string or null`);
  }
  return value;
}

function confirmedCommercialTermsInput(body: Record<string, unknown>, quoteSurface = false): UpdateConfirmedCommercialTermsInput {
  if (Object.keys(body).some((key) => !commercialTermsInputKeys.has(key) && !(quoteSurface && key === "expectedQuoteVersion"))) {
    throw new HttpError(400, "invalid_confirmed_commercial_terms", "Request contains unsupported fields");
  }
  if (!Number.isSafeInteger(body.expectedVersion) || (body.expectedVersion as number) < 0) {
    throw new HttpError(400, "invalid_confirmed_commercial_terms", "expectedVersion must be a non-negative integer");
  }
  const customerConfirmedPrice = Object.hasOwn(body,"customerConfirmedPrice") ? commercialAmount(body.customerConfirmedPrice, "customerConfirmedPrice") : undefined;
  const confirmedLaborPrice = Object.hasOwn(body,"confirmedLaborPrice") ? commercialAmount(body.confirmedLaborPrice, "confirmedLaborPrice") : undefined;
  const laborCurrency = body.laborCurrency;
  if (Object.hasOwn(body,"laborCurrency") && laborCurrency !== null && !isConfirmedLaborCurrency(laborCurrency)) {
    throw new HttpError(400, "invalid_confirmed_commercial_terms", "laborCurrency must be CNY, USD, or null");
  }
  if (confirmedLaborPrice !== undefined && confirmedLaborPrice !== null && laborCurrency === null) {
    throw new HttpError(400, "invalid_confirmed_commercial_terms", "laborCurrency is required when confirmedLaborPrice is present");
  }
  return {
    ...(quoteSurface ? { expectedQuoteVersion: body.expectedQuoteVersion } : {}),
    expectedVersion: body.expectedVersion as number,
    ...(customerConfirmedPrice !== undefined ? {customerConfirmedPrice} : {}),
    ...(confirmedLaborPrice !== undefined ? {confirmedLaborPrice} : {}),
    ...(Object.hasOwn(body,"laborCurrency") ? {laborCurrency: laborCurrency as "CNY"|"USD"|null} : {}),
  };
}

function requiredPathIdentity(value: string, label: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value).normalize("NFKC").trim();
  } catch {
    throw new HttpError(400, "invalid_quote_provenance", `${label} is invalid`);
  }
  if (!decoded || decoded.length > 256) {
    throw new HttpError(400, "invalid_quote_provenance", `${label} is invalid`);
  }
  return decoded;
}

function integerQuery(value: string | null, fallback: number, label: string, minimum: number): number {
  if (value === null) return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum) {
    throw new HttpError(400, "invalid_sales_order_list_query", `${label} is invalid`);
  }
  return parsed;
}

function salesOrderListQuery(requestUrl: string | undefined) {
  const params = new URL(requestUrl ?? "/", "http://localhost").searchParams;
  const allowed=new Set(['limit','offset','search','lifecycleState','creationSource','sortBy','sortDirection','includeHistorical','followupMode']);
  if([...params.keys()].some(key=>!allowed.has(key)||params.getAll(key).length!==1))throw new HttpError(400,'invalid_sales_order_list_query','Unsupported or repeated list field');
  const followupMode=params.get('followupMode')??'all';
  if(!['active','history','all'].includes(followupMode))throw new HttpError(400,'invalid_sales_order_list_query','Invalid followup mode');
  const historical=params.get('includeHistorical');
  if(historical!==null&&!['true','false'].includes(historical))throw new HttpError(400,'invalid_sales_order_list_query','includeHistorical must be true or false');
  const limit = integerQuery(params.get("limit"), SALES_ORDER_LIST_DEFAULT_LIMIT, "limit", 1);
  if (limit > SALES_ORDER_LIST_MAX_LIMIT) {
    throw new HttpError(400, "invalid_sales_order_list_query", `limit cannot exceed ${SALES_ORDER_LIST_MAX_LIMIT}`);
  }
  const offset = integerQuery(params.get("offset"), 0, "offset", 0);
  const search = params.get("search")?.normalize("NFKC").trim() || undefined;
  if (search && search.length > 200) {
    throw new HttpError(400, "invalid_sales_order_list_query", "search cannot exceed 200 characters");
  }
  const lifecycleState = params.get("lifecycleState") || undefined;
  const creationSource = params.get("creationSource") || undefined;
  const sortBy = params.get("sortBy") || "orderNo";
  const sortDirection = params.get("sortDirection") || "asc";
  if (lifecycleState && !salesOrderLifecycleStates.has(lifecycleState as SalesOrderLifecycleState)) {
    throw new HttpError(400, "invalid_sales_order_list_query", "lifecycleState is invalid");
  }
  if (creationSource && !salesOrderCreationSources.has(creationSource as SalesOrderCreationSource)) {
    throw new HttpError(400, "invalid_sales_order_list_query", "creationSource is invalid");
  }
  if (!salesOrderSortFields.has(sortBy)
    || (sortDirection !== "asc" && sortDirection !== "desc")) {
    throw new HttpError(400, "invalid_sales_order_list_query", "sort is invalid");
  }
  return {
    limit,
    offset,
    search,
    includeHistorical:historical==='true',
    followupMode:followupMode as 'active'|'history'|'all',
    lifecycleState: lifecycleState as SalesOrderLifecycleState | undefined,
    creationSource: creationSource as SalesOrderCreationSource | undefined,
    sortBy: sortBy as "orderNo" | "updatedAt" | "contractDate" | "contractDeliveryDate" | "salesContractNo",
    sortDirection: sortDirection as "asc" | "desc",
  };
}

function quoteListQuery(requestUrl: string | undefined, next: boolean): QuoteSummaryQuery {
  const params = new URL(requestUrl ?? "/", "http://localhost").searchParams;
  if ([...params.keys()].some((key) => !["limit", "offset", "search", "type", "status", "columns", ...(next ? ["filing", "board", "task"] : [])].includes(key) || params.getAll(key).length !== 1)) {
    throw new HttpError(400, "invalid_quote_list_query", "Quote list query contains unsupported fields");
  }
  const parse = (key: "limit" | "offset", fallback: number, minimum: number) => {
    const value = params.get(key);
    if (value === null) return fallback;
    if (!/^\d+$/u.test(value)) throw new HttpError(400, "invalid_quote_list_query", `${key} is invalid`);
    const result = Number(value);
    if (!Number.isSafeInteger(result) || result < minimum) throw new HttpError(400, "invalid_quote_list_query", `${key} is invalid`);
    return result;
  };
  const limit = parse("limit", QUOTE_LIST_DEFAULT_LIMIT, 1);
  if (limit > QUOTE_LIST_MAX_LIMIT) throw new HttpError(400, "invalid_quote_list_query", `limit cannot exceed ${QUOTE_LIST_MAX_LIMIT}`);
  const search = params.get("search") ?? "";
  const type = params.get("type") ?? undefined;
  const status = params.get("status") ?? undefined;
  if (search.length > 200 || (type && !["processing", "distribution"].includes(type)) || (status && !["draft", "quoting", "partially_confirmed", "confirmed"].includes(status))) throw new HttpError(400, "invalid_quote_list_query", "Quote filters are invalid");
  const rawColumns = params.get("columns");
  if (rawColumns !== null && rawColumns.length > 400) throw new HttpError(400, "invalid_quote_columns", "Column selection is too long");
  const filing = params.get("filing");
  const board = params.get("board");
  const task = params.get("task");
  if (task !== null && (filing !== "active" || board !== "1" || (task !== "all" && !isBoardTask(task))))
    throw new HttpError(400, "invalid_quote_list_query", "Invalid board task");
  if ((filing !== null && filing !== "active" && filing !== "archived") ||
      (board !== null && (board !== "1" || !filing)))
    throw new HttpError(400, "invalid_quote_list_query", "Invalid workspace query");
  return {
    ...(task && { task }),
    ...(filing ? { archived: filing === "archived", board: board === "1" } : {}),
    limit, offset: parse("offset", 0, 0), search, type, status,
    ...(rawColumns !== null ? { columns: parseBusinessColumns(rawColumns.split(",")) } : {}),
  };
}

function quoteBody(body: Record<string, unknown>): { quote: import("./quotes/quote-response.js").QuoteSaveContent; expectedVersion: number } {
  if (Object.keys(body).some((key) => !quoteSaveInputKeys.has(key))) {
    throw new HttpError(400, "invalid_quote_request", "Request contains unsupported fields");
  }
  if (!body.quote || typeof body.quote !== "object" || Array.isArray(body.quote)) {
    throw new HttpError(400, "invalid_quote_request", "quote must be an object");
  }
  const authorityKeys = new Set(["actor", "actorUserId", "internalUserId", "userId", "role", "permissions", "estimateVisibility", "costVisibility", "creationOrderContext", "creationOrigin", "orderContext"]);
  const containsAuthorityField = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(containsAuthorityField);
    if (!value || typeof value !== "object") return false;
    return Object.entries(value).some(([key, nested]) => authorityKeys.has(key) || containsAuthorityField(nested));
  };
  if (containsAuthorityField(body.quote)) {
    throw new HttpError(400, "invalid_quote_request", "Quote aggregate contains unsupported authority fields");
  }
  if (!Number.isSafeInteger(body.expectedVersion) || (body.expectedVersion as number) < 1) {
    throw new HttpError(400, "invalid_quote_request", "expectedVersion must be a positive integer");
  }
  // Validation of the complete domain entity happens after the trusted service
  // merges the current protected Estimate slice. This input is not a DB row.
  return { quote: body.quote as import("./quotes/quote-response.js").QuoteSaveContent, expectedVersion: body.expectedVersion as number };
}

function asQuoteHttpError(error: unknown): never {
  if (error instanceof HttpError) throw error;
  if (error instanceof QuoteConflictError) throw new HttpError(409, "quote_version_conflict", "Quote version is stale");
  if (error instanceof QuoteInvariantError) {
    if (/Quote code immutable/i.test(error.message)) {
      throw new HttpError(409, "quote_code_immutable", "Quote business number is immutable");
    }
    const immutable = /immutable|Historical|removal\/reordering|Frozen|Previous estimate|structure/i.test(error.message);
    throw new HttpError(immutable ? 409 : 400, immutable ? "quote_immutable_history" : "invalid_quote", immutable ? "Quote history is immutable" : "Quote aggregate is invalid");
  }
  if ((error as { code?: string } | null)?.code === "23505") {
    throw new HttpError(409, "quote_already_exists", "Quote already exists");
  }
  if ((error as { code?: string; constraint?: string } | null)?.code === "23514"
      && (error as { constraint?: string }).constraint === "quote_center_quote_code_immutable") {
    throw new HttpError(409, "quote_code_immutable", "Quote business number is immutable");
  }
  throw error;
}

function publicIdentity(identity: TrustedIdentity): {
  id: string;
  username: string;
  name: string;
} {
  return { id: identity.userId, username: identity.username, name: identity.userName };
}

async function route(
  request: IncomingMessage,
  response: ServerResponse,
  dependencies: ResolvedAppDependencies,
  correlationId: string,
): Promise<void> {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const junto = dependencies.security.cookieScope === "junto-next";
  if (request.method === "GET" && path === "/api/v1/health") {
    if (junto && !await dependencies.identityAuthority.resolve(request)) {
      throw new HttpError(401, "authentication_required", "Authentication is required");
    }
    try {
      await dependencies.pool.query("SELECT 1");
      sendJson(response, 200, { status: "ok", database: "ready" });
    } catch {
      dependencies.logger.error({
        event: "database_healthcheck_failed",
        requestId: correlationId,
      });
      sendError(response, 503, "database_unavailable", "Database is unavailable", correlationId);
    }
    return;
  }

  if (request.method === "POST" && path === "/api/v1/auth/login") {
    if (dependencies.identityAuthority.mode === "local-single-user") throw new HttpError(404, "not_found", "Route not found");
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const body = await readJsonBody(request);
    const security = loginSessionSecurity(dependencies.security, body.rememberMe);
    const result = await login(dependencies.pool, body.username, body.password, security);
    response.setHeader("Set-Cookie", sessionCookie(result.token, security));
    sendJson(response, 200, {
      user: publicIdentity(result.identity),
      permissions: result.identity.permissions,
    });
    // Explicit sign-in is independent of restart recovery and toolbox demand.
    // Never couple the response or WeaveOps session to upstream availability.
    const personal = dependencies.localEdition?.personalAccount;
    if (personal) void Promise.resolve().then(() => personal(result.identity.userId, {action:"auto"})).catch(() => {});
    return;
  }

  if (request.method === "POST" && path === "/api/v1/auth/logout") {
    if (dependencies.identityAuthority.mode === "local-single-user") throw new HttpError(404, "not_found", "Route not found");
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    await revokeSession(dependencies.pool, request, dependencies.security);
    response.setHeader("Set-Cookie", sessionCookie(null, dependencies.security));
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === "GET" && (path === "/api/v1/auth/me" || path === "/api/v1/auth/permissions")) {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) {
      if (dependencies.identityAuthority.mode === "session") response.setHeader("Set-Cookie", sessionCookie(null, dependencies.security));
      throw new HttpError(401, "authentication_required", "Authentication is required");
    }
    sendJson(
      response,
      200,
      path.endsWith("/permissions")
        ? { permissions: identity.permissions }
        : { user: publicIdentity(identity) },
    );
    return;
  }

  if (path === "/api/v1/toolbox" || path.startsWith("/api/v1/toolbox/") ||
      (dependencies.toolbox?.site !== undefined && path.startsWith("/toolbox/")))
    return routeToolbox(request, response, dependencies, junto && dependencies.staticDirectory
      ? () => serveNextLogin(request, response, dependencies.staticDirectory) : undefined);
  if (path === "/api/v1/me/ainuoke-account" && await routePersonalAccount(request,response,dependencies)) return;
  if (await routeSyncAudit(request,response,dependencies)) return;

  if (request.method === "GET" && path === "/api/v1/operation-logs") {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "audit_log.view");
    const query = parseOperationLogQuery(new URL(request.url ?? "/", "http://localhost").searchParams);
    if (query.quoteId) {
      requirePermission(identity.permissions,"quote.view");
      if (!await createTrustedQuoteService(dependencies.pool).getById(query.quoteId)) throw new HttpError(404,"quote_not_found","Quote not found");
    }
    const result=await queryOperationLogs(dependencies.pool,query,identity);
    sendJson(response, 200, {...result,operationLogs:result.logs});
    return;
  }

  if (await routeQuoteMasters(request, response, dependencies, correlationId)) return;
  if (await routeTeamAccess(request, response, dependencies)) return;
  if (await routeManagedRoles(request, response, dependencies)) return;
  if (await routeMaterialProgressSettings(request, response, dependencies)) return;
  if (await routeProductionResources(request, response, dependencies)) return;
  if (await routeProductionScheduling(request, response, dependencies)) return;
  if (await routeMaterialArrivals(request, response, dependencies)) return;
  if (await routeClosing(request, response, dependencies)) return;
  if (await routeLaborAdoptions(request, response, dependencies)) return;
  const creationReceipt = /^\/api\/v1\/quotes\/creation-receipts\/([^/]+)$/.exec(path);
  const creationOrder = /^\/api\/v1\/quotes\/creation-order-context\/([^/]+)$/.exec(path);
  const creationOrigin = /^\/api\/v1\/quotes\/([^/]+)\/creation-origin$/.exec(path);
  if ((request.method === "GET" && (path === "/api/v1/quotes/creation-options" || creationReceipt || creationOrder || creationOrigin))
    || (request.method === "POST" && ["/api/v1/quotes/creation-preview", "/api/v1/quotes/creation-workflows", "/api/v1/quotes/creation-defaults"].includes(path))) {
    if (request.method === "POST") assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const creation = createQuoteCreationService(dependencies.pool, dependencies.identityAuthority.mode);
    if (creationReceipt) sendJson(response, 200, await creation.receipt(identity, creationId(creationReceipt[1])));
    else if (creationOrder) sendJson(response, 200, await creation.orderContext(identity, creationId(creationOrder[1])));
    else if (creationOrigin) sendJson(response, 200, await creation.origin(identity, decodeURIComponent(creationOrigin[1])));
    else if (path === "/api/v1/quotes/creation-defaults") {
      const body = await readJsonBody(request, 1024);
      if(Object.keys(body).some(key => !["clientRequestId", "orderContext"].includes(key)) || !("clientRequestId" in body)) throw new HttpError(400,"invalid_creation_input","Invalid creation command");
      const id=creationId(body.clientRequestId);
      const orderContext = Object.hasOwn(body, "orderContext") ? parseCreationOrderSelection(body.orderContext) : undefined;
      const result=await creation.executeDefaults(identity,id,{requestId:correlationId,method:request.method,path},orderContext);
      sendJson(response,result.replayed?200:201,{receiptId:id,...result.receipt});
    }
    else if (request.method === "GET") {
      const search = new URL(request.url!, "http://local").searchParams.get("search") ?? "";
      if (search.length > 200) throw new HttpError(400, "invalid_creation_input", "Search is too long");
      sendJson(response, 200, await creation.options(identity, search));
    } else if (path.endsWith("creation-preview")) sendJson(response, 200, await creation.preview(identity, parseCreationInput(await readJsonBody(request, 16_384))));
    else {
      const command = parseCreationCommand(await readJsonBody(request, 16_384));
      const result = await creation.execute(identity, command, { requestId: correlationId, method: request.method, path });
      sendJson(response, result.replayed ? 200 : 201, { receiptId: command.clientRequestId, ...result.receipt });
    }
    return;
  }
  if (path.startsWith("/api/v1/costing/")) {
    if (!dependencies.costing) throw new HttpError(503, "costing_unavailable", "此环境尚未配置成本核算只读连接");
    return dependencies.costing(request, response, dependencies);
  }
  if (await routeQuoteAttachments(request, response, dependencies)) return;

  if (dependencies.localEdition && dependencies.localCargo &&
      await routeGps(request, response, dependencies, dependencies.localEdition)) return;
  if (await routeSourceCatalog(request,response,dependencies)) return;

  const ledgerMatch = /^\/api\/v1\/cargo\/orders\/([^/]+)\/reconciliation$/.exec(path);
  if (dependencies.localCargo && ledgerMatch) {
    response.setHeader("Cache-Control", "no-store");
    if (request.method !== "GET") throw new HttpError(405, "method_not_allowed", "仅支持读取");
    const actor = await dependencies.identityAuthority.resolve(request);
    if (!actor) throw new HttpError(401, "authentication_required", "需要登录");
    if (new URL(request.url ?? "", "http://localhost").search)
      throw new HttpError(400, "invalid_order_request", "仅接受订单 ID");
    sendJson(response, 200, await readReconciliationLedger(dependencies.pool, actor, ledgerMatch[1]));
    return;
  }
  if (dependencies.localCargo && path === "/api/v1/cargo" && (request.method === "GET" || request.method === "POST")) {
    if (request.method === "POST") assertMutationBoundary(request, dependencies.allowedOrigins);
    const actor = await dependencies.identityAuthority.resolve(request);
    if (!actor) throw new HttpError(401, "authentication_required", "需要登录");
    if (request.method === "GET") {
      const local = dependencies.localEdition;
      const live = actor.permissions.includes("style_progress.read") && actor.permissions.includes("order.view")
        ? local?.materialSync : undefined;
      const index = live ? await live().catch(() => undefined) : undefined;
      const range = live ? (index ? contractKeys(index) : []) : local?.materialTrial;
      const { trialOrders, ...journal } = await cargoRead(dependencies.pool, actor, range);
      sendJson(response, 200, local ? {
        ...journal,
        edition: {
          weaveopsAt: local.weaveopsAt,
          ...(trialOrders ? { trialOrders } : {}),
          ...(live ? { materialSync: true } : {}),
          ...(index?.continuity ? { continuity:index.continuity } : {}),
          ...(actor.permissions.includes("style_progress.read") ? { gpsAt: local.gps.capturedAt, ...(local.gps.direct?{direct:true}:{}), ...(local.gps.tracking?{tracking:true}:{}) } : {}),
        },
      } : journal);
    } else {
      sendJson(response, 200, await cargoWrite(dependencies.pool, actor, dependencies.orderCommandMode, await readJsonBody(request)));
    }
    return;
  }

  if (request.method === "GET" && path === "/api/v1/sales-orders") {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "order.view");
    const query = salesOrderListQuery(request.url);
    const result = await listSalesOrders(dependencies.pool, query);
    const indexOnly = dependencies.localCargo && request.headers["x-weaveops-view"] === "workbench";
    sendJson(response, 200, {
      salesOrders: indexOnly ? result.items.map(workbenchOrder)
        : await attachOrderAlerts(result.items, identity, dependencies.orderMaterialRead),
      page: {
        limit: query.limit,
        offset: query.offset,
        total: result.total,
        hasMore: query.offset + result.items.length < result.total,
      },
    });
    return;
  }

  if (request.method === "GET" && path === "/api/v1/quotes") {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "quote.view");
    const query = quoteListQuery(request.url, dependencies.localCargo);
    sendJson(response, 200, await listQuoteSummaries(dependencies.pool, query, identity));
    return;
  }

  if (request.method === "POST" && path === "/api/v1/quotes") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "quote.create");
    const input = await readJsonBody(request, QUOTE_AGGREGATE_MAX_BODY_BYTES);
    if (Object.keys(input).length > 0) {
      throw new HttpError(400, "invalid_quote_create_request", "Runtime Quote creation accepts an empty object only");
    }
    try {
      const quote = await createTrustedQuoteService(dependencies.pool).createRuntimeDraft(identity, {
        requestId: correlationId,
        method: request.method,
        path,
      });
      sendJson(response, 201, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }

  const materialHistoryMatch=/^\/api\/v1\/sales-orders\/([^/]+)\/material-history(?:\/([^/]+))?$/.exec(path);
  if(materialHistoryMatch){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'material_history_requires_session','Trusted session authority required');
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');
    if(!dependencies.orderMaterialHistory)throw new HttpError(503,'material_history_not_connected','Historical material reader is not connected');
    const query=new URL(request.url??'/','http://local').searchParams;response.setHeader('Cache-Control','no-store');
    if(materialHistoryMatch[2]){if(query.size)throw new HttpError(400,'invalid_material_history_query','Query selectors not accepted');sendJson(response,200,await dependencies.orderMaterialHistory.read(identity,materialHistoryMatch[1],materialHistoryMatch[2]));}
    else sendJson(response,200,await dependencies.orderMaterialHistory.list(identity,materialHistoryMatch[1],parseMaterialHistoryQuery(query)));
    return;
  }

  const garmentMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/garment-shipments(?:\/(history|[^/]+))?$/.exec(path);
  if (garmentMatch) {
    response.setHeader('Cache-Control', 'no-store');
    if (dependencies.identityAuthority.mode !== 'session') throw new HttpError(503, 'garment_read_requires_session', '需要可信会话。');
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, 'authentication_required', '需要登录。');
    if (request.method !== 'GET') throw new HttpError(405, 'method_not_allowed', '仅支持读取。');
    if (!dependencies.orderGarmentShipmentRead) throw new HttpError(503, 'garment_read_not_connected', '成衣出货来源尚未接通。');
    const query = new URL(request.url ?? '/', 'http://local').searchParams;
    if (garmentMatch[2] === 'history') {
      const raw = query.get('beforeGeneration');
      if ([...query.keys()].some(key => key !== 'beforeGeneration') || query.getAll('beforeGeneration').length > 1 || raw !== null && !/^[1-9]\d{0,9}$/.test(raw))
        throw new HttpError(400, 'invalid_garment_history_query', '历史分页参数无效。');
      sendJson(response, 200, await dependencies.orderGarmentShipmentRead.history(identity, garmentMatch[1], raw === null ? undefined : Number(raw)));
    } else {
      if (query.size) throw new HttpError(400, 'invalid_garment_source_request', '仅接受正式订单UUID。');
      sendJson(response, 200, await dependencies.orderGarmentShipmentRead.read(identity, garmentMatch[1], garmentMatch[2]));
    }
    return;
  }

  const paymentMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/payment-requests$/.exec(path);
  if (paymentMatch) {
    response.setHeader('Cache-Control', 'no-store');
    if (dependencies.identityAuthority.mode !== 'session') throw new HttpError(503, 'payment_read_requires_session', '需要可信会话。');
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, 'authentication_required', '需要登录。');
    if (request.method !== 'GET') throw new HttpError(405, 'method_not_allowed', '仅支持读取。');
    if (new URL(request.url ?? '/', 'http://local').search) throw new HttpError(400, 'invalid_payment_source_request', '仅接受正式订单UUID。');
    if (!dependencies.orderPaymentRead) throw new HttpError(503, 'payment_read_not_connected', '货款申请来源尚未接通。');
    sendJson(response, 200, await dependencies.orderPaymentRead(identity, paymentMatch[1]));
    return;
  }

  const materialProgressMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/material-progress$/.exec(path);
  if (materialProgressMatch && request.method === 'GET') {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, 'authentication_required', 'Authentication is required');
    requirePermission(identity.permissions, 'order.view');
    requirePermission(identity.permissions, 'style_progress.read');
    if (new URL(request.url ?? '', 'http://localhost').search) throw new HttpError(400, 'invalid_order_request', 'Only SalesOrder UUID is accepted');
    if (!dependencies.orderMaterialRead) throw new HttpError(503, 'material_read_not_connected', 'Trusted material read capability is not connected');
    const result = await createOrderMaterialReader(dependencies.orderMaterialRead)(identity, { salesOrderId: materialProgressMatch[1] });
    response.setHeader('Cache-Control', 'no-store');
    if (result.status !== 200) throw new HttpError(result.status, result.error.code, result.error.message);
    sendJson(response, 200, result.body);
    return;
  }

  const deliveryPlanReceiptMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/delivery-plans\/receipt$/.exec(path);
  if (deliveryPlanReceiptMatch && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "order.view");
    requirePermission(identity.permissions, "order.edit");
    const salesOrderId = requiredPathIdentity(deliveryPlanReceiptMatch[1], "salesOrderId");
    if (new URL(request.url ?? '/', 'http://local').search) throw new HttpError(400, 'invalid_delivery_plan_receipt_query', 'No query selectors are accepted');
    const receipt = await readDeliveryPlanRequestReceipt(dependencies.pool, identity, salesOrderId, await readJsonBody(request));
    sendJson(response, 200, { receipt });
    return;
  }

  const deliveryPlansMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/delivery-plans$/.exec(path);
  if (deliveryPlansMatch && (request.method === "GET" || request.method === "PATCH")) {
    if (request.method === "PATCH") assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "order.view");
    if (request.method === "PATCH") requirePermission(identity.permissions, "order.edit");
    const salesOrderId = requiredPathIdentity(deliveryPlansMatch[1], "salesOrderId");
    if (!UUID_PATTERN.test(salesOrderId)) throw new HttpError(400, "invalid_sales_order_id", "SalesOrder ID must be a UUID");
    const deliveryPlanSet = request.method === "GET"
      ? await readDeliveryPlanSet(dependencies.pool, salesOrderId)
      : await updateDeliveryPlans(dependencies.pool, identity, salesOrderId, await readJsonBody(request));
    sendJson(response, 200, { deliveryPlanSet });
    return;
  }

  const salesOrderTermsMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/confirmed-commercial-terms$/.exec(path);
  if (salesOrderTermsMatch && (request.method === "GET" || request.method === "PATCH")) {
    if (request.method === "PATCH") assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, request.method === "GET" ? "order.view" : "order.edit");
    const salesOrderId = requiredPathIdentity(salesOrderTermsMatch[1], "salesOrderId");
    const terms = request.method === "GET"
      ? await readConfirmedCommercialTermsBySalesOrder(dependencies.pool, salesOrderId)
      : await updateConfirmedCommercialTermsBySalesOrder(
        dependencies.pool,
        identity,
        salesOrderId,
        confirmedCommercialTermsInput(await readJsonBody(request)),
      );
    sendJson(response, 200, { confirmedCommercialTerms: projectCommercialTerms(identity, terms) });
    return;
  }

  const estimateMatch = /^\/api\/v1\/quotes\/([^/]+)\/estimate-workflows$/.exec(path);
  if (estimateMatch && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const command = parseEstimateCommand(await readJsonBody(request, QUOTE_AGGREGATE_MAX_BODY_BYTES));
    try {
      const quote = await createTrustedQuoteService(dependencies.pool).estimateWorkflow(identity, requiredPathIdentity(estimateMatch[1], "quoteId"), command, { requestId: correlationId, method: request.method, path });
      sendJson(response, 200, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }
  if (request.method === "POST" && (path === "/api/v1/quotes/internal-summary" || path === "/api/v1/quotes/plan-estimate-export")) {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const body = await readJsonBody(request);
    const file = path === "/api/v1/quotes/plan-estimate-export"
      ? await exportPlanEstimate(dependencies.pool, identity, body)
      : await createInternalSummaryService(dependencies.pool).generate(identity, parseInternalSummary(body));
    response.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Length": file.bytes.length, "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`, "X-Zhixu-File-Name": encodeURIComponent(file.fileName), "X-Zhixu-File-Sha256": file.sha256,
      "X-Zhixu-Export-Warnings": "%5B%5D", "X-Zhixu-Summary-Rows": String(file.rowCount) });
    response.end(file.bytes); return;
  }
  if (request.method === "POST" && path === "/api/v1/quotes/customer-batch-export") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const items = parseCustomerBatch(await readJsonBody(request));
    const result = await generateCustomerBatch(dependencies.pool, dependencies.attachmentStorage, identity, items, junto);
    if (!result.bytes) { sendJson(response, 200, {report:result.report});return; }
    response.writeHead(200,{"Content-Type":"application/zip","Content-Length":result.bytes.length,"Cache-Control":"no-store",
      "X-Zhixu-File-Name":encodeURIComponent(result.fileName!),"X-Zhixu-File-Sha256":result.sha256!,
      "X-Zhixu-Export-Warnings":encodeURIComponent(JSON.stringify(result.report.warnings.length?["部分文件有警告，详见 ZIP export-results.json。"]:[])),"X-Zhixu-Batch-Report":encodeURIComponent(JSON.stringify(result.report))});
    response.end(result.bytes);return;
  }
  if(path==="/api/v1/quotes/customer-template"&&(request.method==="GET"||request.method==="POST")){
    if(request.method==="POST")assertMutationBoundary(request,dependencies.allowedOrigins);
    const actor=await dependencies.identityAuthority.resolve(request);
    if(!actor)throw new HttpError(401,"authentication_required","Authentication is required");
    requirePermission(actor.permissions,"settings.template.edit");
    if(request.method==="POST"){
      await setTemplate(dependencies.pool,actor,(await readJsonBody(request,QUOTE_AGGREGATE_MAX_BODY_BYTES)).content);
      sendJson(response,200,{saved:true});
    }else{
      const data=await templateBytes(dependencies.pool, junto);
      response.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=quote-template.xlsx","Cache-Control":"no-store"});
      response.end(data);
    }
    return;
  }
  const exportMatch = /^\/api\/v1\/quotes\/([^/]+)\/customer-export$/.exec(path);
  if (request.method === "POST" && exportMatch) {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const selection = parseCustomerExport(await readJsonBody(request));
    const file = await createCustomerExportService(dependencies.pool, dependencies.attachmentStorage, junto).generate(identity, requiredPathIdentity(exportMatch[1], "quoteId"), selection);
    response.writeHead(200, { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Length": file.bytes.length,
      "Cache-Control": "no-store", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      "X-Zhixu-File-Name": encodeURIComponent(file.fileName), "X-Zhixu-File-Sha256": file.sha256,
      "X-Zhixu-Export-Warnings": encodeURIComponent(JSON.stringify(file.warnings)) });
    response.end(file.bytes); return;
  }

  if(request.method==="POST"&&["/api/v1/quotes/compare","/api/v1/quotes/fx-event"].includes(path)){
    assertMutationBoundary(request,dependencies.allowedOrigins);
    const actor=await dependencies.identityAuthority.resolve(request);
    if(!actor)throw new HttpError(401,"authentication_required","Authentication is required");
    const isFx = path.endsWith("fx-event");
    const body = await readJsonBody(request, isFx ? QUOTE_AGGREGATE_MAX_BODY_BYTES : undefined);
    if (isFx && (body.action === "v5.decide" || body.action === "v5.remember" ||
        (body.action === "v5.publish" && Array.isArray(body.selected) && body.selected.length))) {
      await assertOrderCommandsAvailable(dependencies.pool, actor, dependencies.orderCommandMode);
    }
    sendJson(response,200,await (isFx?fxEvent:compareQuotes)(dependencies.pool,actor,body));return;
  }
  const priceRecordsMatch=/^\/api\/v1\/quotes\/([^/]+)\/price-records$/.exec(path);
  if(priceRecordsMatch && request.method==="POST"){
    assertMutationBoundary(request,dependencies.allowedOrigins);
    const actor=await dependencies.identityAuthority.resolve(request);
    if(!actor)throw new HttpError(401,"authentication_required","Authentication is required");
    const records=await priceRecords(dependencies.pool,actor,requiredPathIdentity(priceRecordsMatch[1],"quoteId"),await readJsonBody(request,QUOTE_AGGREGATE_MAX_BODY_BYTES));
    sendJson(response,200,{records});return;
  }
  const archive = dependencies.localCargo && /^\/api\/v1\/quotes\/([^/]+)\/personal-archive$/.exec(path);
  if (archive && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const actor = await dependencies.identityAuthority.resolve(request);
    if (!actor) throw new HttpError(401, "authentication_required", "Authentication is required");
    sendJson(response, 200, await filePersonalQuote(dependencies.pool, actor, requiredPathIdentity(archive[1], "quoteId"), await readJsonBody(request)));
    return;
  }
  const lifecycleMatch = /^\/api\/v1\/quotes\/([^/]+)\/lifecycle$/.exec(path);
  if (lifecycleMatch && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const command = await readJsonBody(request);
    try {
      const quote = await createTrustedQuoteService(dependencies.pool).lifecycle(identity, requiredPathIdentity(lifecycleMatch[1], "quoteId"), command, { requestId: correlationId, method: request.method, path });
      sendJson(response, 200, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }
  const confirmationMatch = /^\/api\/v1\/quotes\/([^/]+)\/confirmation-workflows$/.exec(path);
  if (confirmationMatch && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const command = parseQuoteConfirmationCommand(await readJsonBody(request, QUOTE_AGGREGATE_MAX_BODY_BYTES));
    try {
      const quote = await createTrustedQuoteService(dependencies.pool).confirmationWorkflow(identity, requiredPathIdentity(confirmationMatch[1], "quoteId"), command, { requestId: correlationId, method: request.method, path });
      sendJson(response, 200, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }
  const workflowMatch = /^\/api\/v1\/quotes\/([^/]+)\/version-workflows$/.exec(path);
  if (workflowMatch && request.method === "POST") {
    assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const command = parseQuoteVersionCommand(await readJsonBody(request, QUOTE_AGGREGATE_MAX_BODY_BYTES));
    try {
      const quote = await createTrustedQuoteService(dependencies.pool).versionWorkflow(identity, requiredPathIdentity(workflowMatch[1], "quoteId"), command, { requestId: correlationId, method: request.method, path });
      sendJson(response, 200, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }
  const quoteTermsMatch = /^\/api\/v1\/quotes\/([^/]+)\/revisions\/([^/]+)\/price-versions\/([^/]+)\/confirmed-commercial-terms$/.exec(path);
  if (quoteTermsMatch && (request.method === "GET" || request.method === "PATCH")) {
    if (request.method === "PATCH") assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, request.method === "GET" ? "quote.view" : "quote.confirm");
    const provenance = {
      quoteId: requiredPathIdentity(quoteTermsMatch[1], "quoteId"),
      revisionId: requiredPathIdentity(quoteTermsMatch[2], "revisionId"),
      priceVersionId: requiredPathIdentity(quoteTermsMatch[3], "priceVersionId"),
    };
    const terms = request.method === "GET"
      ? await readConfirmedCommercialTermsByQuote(dependencies.pool, provenance)
      : await (async()=>{
        const {businessDate,proof,estimateVersion,confirmationEvidence,lockExceptionReason,...input}=await readJsonBody(request,QUOTE_AGGREGATE_MAX_BODY_BYTES);
        const values=confirmedCommercialTermsInput(input,true) as UpdateQuoteConfirmedCommercialTermsInput;
        if (lockExceptionReason !== undefined) {
          if (typeof lockExceptionReason !== "string") throw new HttpError(400, "invalid_exception", "请填写有效的例外原因");
          values.lockExceptionReason = lockExceptionReason;
        }
        return quoteTransaction(dependencies.pool,false,async client=>{
          const result=await updateQuoteTermsInTransaction(client,identity,provenance,values);
          await recordConfirmation(client,identity,provenance,{businessDate,proof,estimateVersion,confirmationEvidence} as {businessDate?:string;proof?:string;estimateVersion?:number;confirmationEvidence?:string});
          return result;
        });
      })();
    sendJson(response, 200, { confirmedCommercialTerms: projectCommercialTerms(identity, terms) });
    return;
  }

  const quoteMatch = /^\/api\/v1\/quotes\/([^/]+)$/.exec(path);
  if (quoteMatch && (request.method === "GET" || request.method === "PUT")) {
    if (request.method === "PUT") assertMutationBoundary(request, dependencies.allowedOrigins);
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    const service = createTrustedQuoteService(dependencies.pool);
    const quoteId = requiredPathIdentity(quoteMatch[1], "quoteId");
    if (request.method === "GET") {
      requirePermission(identity.permissions, "quote.view");
      const quote = await service.getForActor(identity, quoteId);
      if (!quote) throw new HttpError(404, "quote_not_found", "Quote was not found");
      sendJson(response, 200, { quote });
      return;
    }
    requirePermission(identity.permissions, "quote.edit");
    const input = quoteBody(await readJsonBody(request, QUOTE_AGGREGATE_MAX_BODY_BYTES));
    if (input.quote.id !== quoteId) throw new HttpError(400, "quote_identity_mismatch", "Path and aggregate Quote IDs must match");
    try {
      const quote = await service.saveAggregate(identity, input.quote, input.expectedVersion, {
        requestId: correlationId,
        method: request.method,
        path,
      });
      sendJson(response, 200, { quote });
    } catch (error) { asQuoteHttpError(error); }
    return;
  }

  // Retired user workflows remain readable for history; callers cannot revive them
  // through an old page or direct HTTP request. No stored history is deleted.
  const retiredOrderWrite=!['GET','HEAD','OPTIONS'].includes(request.method??'')&&(
    /^\/api\/v1\/sales-orders\/[^/]+\/(identity|preparation-adoptions)$/.test(path)
    ||path==='/api/v1/order-preparations'
    // Match the downstream legacy dispatch policy, including mixed-case URLs.
    ||/^\/api\/v1\/order-normalization-cases(?:\/.*)?$/iu.test(path)
    ||/^\/api\/v1\/order-normalization-workspace(?:\/.*)?$/iu.test(path)
    ||/^\/api\/v1\/sales-orders\/[^/]+\/commercial-versions(?:\/preview)?$/.test(path));
  if(retiredOrderWrite||path==='/api/v1/order-claimants'){
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    requirePermission(identity.permissions,'order.view');
    if(retiredOrderWrite)assertMutationBoundary(request,dependencies.allowedOrigins);
    throw new HttpError(410,'order_workflow_retired','Use order business source maintenance; ownership, preparations and normalization operations are retired');
  }
  const quoteOrderSource=/^\/api\/v1\/quotes\/([^/]+)\/orders\/([^/]+)\/business-source(?:\/(preview))?$/.exec(path);
  if(quoteOrderSource){
    const actor=await dependencies.identityAuthority.resolve(request);if(!actor)throw new HttpError(401,'authentication_required','Authentication required');requirePermission(actor.permissions,'order.view');requirePermission(actor.permissions,'quote.view');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');response.setHeader('Cache-Control','no-store');if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_source_query','No query selectors');
    const quoteId=requiredPathIdentity(quoteOrderSource[1],'quoteId'),orderId=requiredPathIdentity(quoteOrderSource[2],'salesOrderId');
    if(request.method==='GET'&&!quoteOrderSource[3]){const linked=(await dependencies.pool.query('SELECT v.quote_id FROM sales_order_commercial_heads h JOIN sales_order_commercial_versions v ON v.id=h.current_version_id WHERE h.sales_order_id=$1',[orderId])).rows[0];if(linked?.quote_id!==quoteId)throw new HttpError(409,'quote_order_context_changed','Quote association changed');sendJson(response,200,await readOrderBusinessSource(dependencies.pool,actor,orderId));}
    else if(request.method==='POST'){assertMutationBoundary(request,dependencies.allowedOrigins);const body=await readJsonBody(request,262144);if(quoteOrderSource[3])sendJson(response,200,await previewColorSource(dependencies.pool,actor,orderId,body,quoteId));else{await assertOrderCommandsAvailable(dependencies.pool,actor,dependencies.orderCommandMode);sendJson(response,200,await adoptColorSource(dependencies.pool,actor,orderId,body,quoteId));}}
    else throw new HttpError(405,'method_not_allowed','Method not allowed');return;
  }
  const adjustmentReceipt=/^\/api\/v1\/order-price-adjustments\/requests\/([0-9a-f-]+)(?:\/(resume))?$/iu.exec(path);
  if(adjustmentReceipt){
    const actor=await dependencies.identityAuthority.resolve(request);if(!actor)throw new HttpError(401,'authentication_required','Authentication required');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_price_query','No query selectors');response.setHeader('Cache-Control','no-store');
    if(request.method==='GET'&&!adjustmentReceipt[2])sendJson(response,200,await readSaleAdjustmentReceipt(dependencies.pool,actor,adjustmentReceipt[1]));
    else if(request.method==='POST'&&adjustmentReceipt[2]){assertMutationBoundary(request,dependencies.allowedOrigins);const body=await readJsonBody(request,1024);if(Object.keys(body).length)throw new HttpError(400,'invalid_resume','No replacement payload');await assertOrderCommandsAvailable(dependencies.pool,actor,dependencies.orderCommandMode);sendJson(response,200,await resumeSaleAdjustment(dependencies.pool,actor,adjustmentReceipt[1]));}
    else throw new HttpError(405,'method_not_allowed','Method not allowed');return;
  }
  if(path==='/api/v1/quote-order-prices'||path==='/api/v1/order-price-adjustments'||path==='/api/v1/order-price-adjustments/preview'){
    const actor=await dependencies.identityAuthority.resolve(request);if(!actor)throw new HttpError(401,'authentication_required','Authentication required');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    response.setHeader('Cache-Control','no-store');const params=new URL(request.url??'/','http://local').searchParams;
    if(request.method==='GET'&&path!=='/api/v1/order-price-adjustments/preview')sendJson(response,200,path==='/api/v1/quote-order-prices'?await listQuoteOrderPrices(dependencies.pool,actor,params):await readSaleAdjustmentHistory(dependencies.pool,actor,params));
    else if(request.method==='POST'&&path!=='/api/v1/quote-order-prices'){
      if(params.size)throw new HttpError(400,'invalid_price_query','No query selectors');assertMutationBoundary(request,dependencies.allowedOrigins);const body=await readJsonBody(request,262144);
      if(path.endsWith('/preview'))sendJson(response,200,await previewSaleAdjustment(dependencies.pool,actor,body));else{await assertOrderCommandsAvailable(dependencies.pool,actor,dependencies.orderCommandMode);sendJson(response,200,await commitSaleAdjustment(dependencies.pool,actor,body));}
    }else throw new HttpError(405,'method_not_allowed','Method not allowed');return;
  }
  const orderSourceOptions=/^\/api\/v1\/quotes\/([^/]+)\/order-source-options$/.exec(path);
  if(path==='/api/v1/order-source-quotes'||orderSourceOptions){
    const actor=await dependencies.identityAuthority.resolve(request);if(!actor)throw new HttpError(401,'authentication_required','Authentication required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');
    response.setHeader('Cache-Control','no-store');
    sendJson(response,200,orderSourceOptions?await readOrderSourceOptions(dependencies.pool,actor,requiredPathIdentity(orderSourceOptions[1],'quoteId')):await listOrderSourceQuotes(dependencies.pool,actor,new URL(request.url??'/','http://local').searchParams));return;
  }
  const businessSourceMatch=/^\/api\/v1\/sales-orders\/([^/]+)\/business-source(?:\/(preview))?$/.exec(path);
  if(businessSourceMatch){
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    requirePermission(identity.permissions,'order.view');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_business_source_query','No query selectors');
    response.setHeader('Cache-Control','no-store');
    const id=requiredPathIdentity(businessSourceMatch[1],'salesOrderId');
    if(request.method==='GET'&&!businessSourceMatch[2])sendJson(response,200,await readOrderBusinessSource(dependencies.pool,identity,id));
    else if(request.method==='POST'){
      assertMutationBoundary(request,dependencies.allowedOrigins);
      const body=await readJsonBody(request,262144);
      if(businessSourceMatch[2])sendJson(response,200,await previewOrderBusinessSource(dependencies.pool,identity,id,body));
      else {await assertOrderCommandsAvailable(dependencies.pool,identity,dependencies.orderCommandMode);sendJson(response,200,await adoptOrderBusinessSource(dependencies.pool,identity,id,body));}
    }else throw new HttpError(405,'method_not_allowed','Method not allowed');
    return;
  }

  if(path==='/api/v1/order-command-state'){
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');
    if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_command_state_query','Query selectors not accepted');
    response.setHeader('Cache-Control','no-store');sendJson(response,200,await readOrderCommandState(dependencies.pool,identity,dependencies.orderCommandMode));return;
  }

  const reviewWorkspace=/^\/api\/v1\/order-normalization-workspace\/(access|proposals)(?:\/([0-9a-f-]+)(?:\/(reviews))?)?$/iu.exec(path);
  const proposalContext=/^\/api\/v1\/order-normalization-cases\/([0-9a-f-]+)\/proposal-context$/iu.exec(path);
  if(reviewWorkspace||proposalContext){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'normalization_requires_session_authority','Trusted session authority required');
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');
    response.setHeader('Cache-Control','no-store');const query=new URL(request.url??'/','http://local').searchParams;
    if(proposalContext){if(query.size)throw new HttpError(400,'invalid_attribution_query','Query selectors not accepted');sendJson(response,200,await readNormalizationProposalContext(dependencies.pool,identity,proposalContext[1]));}
    else if(reviewWorkspace![1]==='access'){if(query.size||reviewWorkspace![2])throw new HttpError(400,'invalid_attribution_query','Query selectors not accepted');sendJson(response,200,await readNormalizationReviewCapabilities(dependencies.pool,identity));}
    else if(reviewWorkspace![3])sendJson(response,200,await listNormalizationReviewHistory(dependencies.pool,identity,reviewWorkspace![2],parseReviewHistoryQuery(query)));
    else if(reviewWorkspace![2]){if(query.size)throw new HttpError(400,'invalid_attribution_query','Query selectors not accepted');sendJson(response,200,await readPublishedNormalizationProposal(dependencies.pool,identity,reviewWorkspace![2],dependencies.normalizationExecution??{},dependencies.orderCommandMode));}
    else sendJson(response,200,await listNormalizationReviewInbox(dependencies.pool,identity,parseReviewInboxQuery(query)));
    return;
  }

  const attributionMatch=/^\/api\/v1\/order-normalization-cases\/([0-9a-f-]+)\/(attribution-preview|review-proposals|reviews|execute)$/iu.exec(path);
  if(attributionMatch){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'normalization_requires_session_authority','Trusted session authority required');
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    const query=new URL(request.url??'/','http://local').searchParams;
    if(attributionMatch[2]==='reviews'&&request.method==='GET'){
      if(query.size!==2||!query.has('evidenceHash')||!query.has('proposalHash')||[...query.keys()].some(key=>query.getAll(key).length!==1||!['evidenceHash','proposalHash'].includes(key)))throw new HttpError(400,'invalid_attribution_query','Invalid review query');
      sendJson(response,200,await readAttributionReviewSummary(dependencies.pool,identity,attributionMatch[1],query.get('evidenceHash')!,query.get('proposalHash')!));return;
    }
    if(request.method!=='POST')throw new HttpError(405,'method_not_allowed','Method not allowed');
    assertMutationBoundary(request,dependencies.allowedOrigins);if(query.size)throw new HttpError(400,'invalid_attribution_query','Query selectors not allowed');
    const body=await readJsonBody(request,65536);const options=dependencies.normalizationExecution??{};
    if(attributionMatch[2]==='attribution-preview'){
      if(Object.keys(body).length!==1||!Object.hasOwn(body,'proposal'))throw new HttpError(400,'invalid_attribution_command','Only proposal accepted');
      sendJson(response,200,await previewAttributionExecution(dependencies.pool,identity,attributionMatch[1],body.proposal,options));
    }else if(attributionMatch[2]==='review-proposals')sendJson(response,200,await publishAttributionProposal(dependencies.pool,identity,attributionMatch[1],body,options));
    else if(attributionMatch[2]==='reviews')sendJson(response,200,await recordAttributionReview(dependencies.pool,identity,attributionMatch[1],body,options));
    else {await assertOrderCommandsAvailable(dependencies.pool,identity,dependencies.orderCommandMode);sendJson(response,200,await executeAttributionChange(dependencies.pool,identity,attributionMatch[1],body,options));}
    return;
  }
  const attributionReceipt=/^\/api\/v1\/order-attribution-receipts\/([0-9a-f-]+)$/iu.exec(path);
  if(attributionReceipt){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'normalization_requires_session_authority','Trusted session authority required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_attribution_query','Query selectors not allowed');
    sendJson(response,200,await readAttributionExecutionReceipt(dependencies.pool,identity,attributionReceipt[1]));return;
  }
  const normalizationCaseMatch=/^\/api\/v1\/order-normalization-cases(?:\/([0-9a-f-]+)(?:\/(events))?)?$/iu.exec(path);
  if(normalizationCaseMatch){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'normalization_requires_session_authority','Trusted session authority required');
    response.setHeader('Cache-Control','no-store');
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    const query=new URL(request.url??'/','http://localhost').searchParams;
    if(request.method==='GET'&&!normalizationCaseMatch[2]){
      const options=parseNormalizationCaseQuery(query,Boolean(normalizationCaseMatch[1]));
      sendJson(response,200,normalizationCaseMatch[1]?await readNormalizationCase(dependencies.pool,identity,normalizationCaseMatch[1],options.offset):await listNormalizationCases(dependencies.pool,identity,options));return;
    }
    if(request.method!=='POST'||(normalizationCaseMatch[1]&&!normalizationCaseMatch[2]))throw new HttpError(405,'method_not_allowed','Method not allowed');
    assertMutationBoundary(request,dependencies.allowedOrigins);
    if(query.size)throw new HttpError(400,'invalid_case_query','Query selectors not accepted');
    const body=await readJsonBody(request,8192);
    sendJson(response,200,normalizationCaseMatch[1]?await appendNormalizationCaseEvent(dependencies.pool,identity,normalizationCaseMatch[1],body):await openNormalizationCase(dependencies.pool,identity,body));return;
  }

  if(path==='/api/v1/order-normalization-preview'){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'normalization_requires_session_authority','Trusted session authority required');
    response.setHeader('Cache-Control','no-store');
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    if(request.method!=='POST')throw new HttpError(405,'method_not_allowed','Method not allowed');
    assertMutationBoundary(request,dependencies.allowedOrigins);
    if(new URL(request.url??'/','http://localhost').searchParams.size)throw new HttpError(400,'invalid_normalization_query','Query selectors not accepted');
    const body=await readJsonBody(request,2048);
    if(Object.keys(body).length!==1 || !Array.isArray(body.orderIds) || body.orderIds.some(id=>typeof id!=='string'))throw new HttpError(400,'invalid_normalization_pair','Only orderIds accepted');
    sendJson(response,200,await previewOrderNormalization(dependencies.pool,identity,body.orderIds));return;
  }

  const processingPush=/^\/api\/v1\/processing-quote-push(?:\/(preview|requests\/([0-9a-f-]+)))?$/iu.exec(path);
  if(processingPush){
    const actor=await dependencies.identityAuthority.resolve(request);if(!actor)throw new HttpError(401,'authentication_required','Authentication required');if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');response.setHeader('Cache-Control','no-store');
    if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_processing_push_query','No query selectors');
    if(request.method==='GET'&&processingPush[2])sendJson(response,200,await readProcessingPushReceipt(dependencies.pool,actor,processingPush[2]));
    else if(request.method==='POST'&&!processingPush[2]){assertMutationBoundary(request,dependencies.allowedOrigins);const body=await readJsonBody(request,262144);if(processingPush[1]==='preview')sendJson(response,200,await previewProcessingQuotePush(dependencies.pool,actor,body));else{await assertOrderCommandsAvailable(dependencies.pool,actor,dependencies.orderCommandMode);sendJson(response,200,await pushProcessingQuotes(dependencies.pool,actor,body));}}
    else throw new HttpError(405,'method_not_allowed','Method not allowed');return;
  }
  const processingMatch=/^\/api\/v1\/processing-order-batches(?:\/(consume|[0-9a-f-]+)(?:\/(preview|confirm|cancel))?)?$/iu.exec(path);
  if(processingMatch){
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(403,'trusted_session_required','Trusted session required');
    response.setHeader('Cache-Control','no-store');
    const query=new URL(request.url??'/','http://localhost').searchParams;
    if(request.method==='GET'&&!processingMatch[1]){sendJson(response,200,await listProcessingBatches(dependencies.pool,identity,parseProcessingBatchQuery(query)));return;}
    if(query.size)throw new HttpError(400,'invalid_processing_query','Query selectors not accepted');
    if(request.method!=='POST')throw new HttpError(405,'method_not_allowed','Method not allowed');
    assertMutationBoundary(request,dependencies.allowedOrigins);
    const body=await readJsonBody(request,16384);
    if(!processingMatch[1])sendJson(response,200,await createProcessingBatch(dependencies.pool,identity,body));
    else if(processingMatch[1]==='consume'&&!processingMatch[2]){requirePermission(identity.permissions,'order.processing.consume');await assertOrderCommandsAvailable(dependencies.pool,identity,dependencies.orderCommandMode);sendJson(response,200,await consumeProcessingBatches(dependencies.pool,identity,body));}
    else if(processingMatch[2]==='preview'){
      if(Object.keys(body).length)throw new HttpError(400,'invalid_processing_preview','Preview does not accept overrides');
      sendJson(response,200,await previewProcessingBatch(dependencies.pool,identity,processingMatch[1]));
    }else if(processingMatch[2]==='confirm')sendJson(response,200,await confirmProcessingBatch(dependencies.pool,identity,processingMatch[1],body));
    else if(processingMatch[2]==='cancel')sendJson(response,200,await cancelProcessingBatch(dependencies.pool,identity,processingMatch[1],body));
    else throw new HttpError(405,'method_not_allowed','Method not allowed');
    return;
  }

  if(path==="/api/v1/order-commercial-cutover-preview"){
    const identity=await dependencies.identityAuthority.resolve(request);
    if(!identity)throw new HttpError(401,"authentication_required","Authentication required");
    if(request.method!=="POST")throw new HttpError(405,"method_not_allowed","Method not allowed");
    if(dependencies.identityAuthority.mode!=="session")throw new HttpError(403,"trusted_session_required","Trusted session required");
    assertMutationBoundary(request,dependencies.allowedOrigins);
    if(new URL(request.url??"/","http://localhost").searchParams.size)throw new HttpError(400,"invalid_legacy_preview_scope","Query selectors not accepted");
    response.setHeader("Cache-Control","no-store");
    sendJson(response,200,await previewLegacyCommercialCutover(dependencies.pool,identity,await readJsonBody(request,8192)));return;
  }

  const commercialMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/commercial-versions(?:\/(preview))?$/.exec(path);
  if (commercialMatch) {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401,"authentication_required","Authentication is required");
    requirePermission(identity.permissions,"order.view");
    if (new URL(request.url??"/","http://localhost").searchParams.size) throw new HttpError(400,"invalid_commercial_query","Query selectors are not accepted");
    const id=requiredPathIdentity(commercialMatch[1],"salesOrderId");
    response.setHeader("Cache-Control","no-store");
    if(request.method==="GET"&&!commercialMatch[2]){
      sendJson(response,200,projectOrderCommercialState(identity,await readOrderCommercialState(dependencies.pool,id)));return;
    }
    if(request.method!=="POST")throw new HttpError(405,"method_not_allowed","Method not allowed");
    if(dependencies.identityAuthority.mode!=="session")throw new HttpError(403,"trusted_session_required","A trusted session is required");
    assertMutationBoundary(request,dependencies.allowedOrigins);
    requirePermission(identity.permissions,"order.commercial.adopt");
    const body=await readJsonBody(request,8192);
    if(commercialMatch[2]){
      const preview=await previewOrderCommercial(dependencies.pool,identity,id,parseCommercialProvenance(body));
      sendJson(response,200,{current:projectOrderCommercialState(identity,preview.current),candidate:projectCommercialCandidate(identity,preview.candidate)});
    }else{
      await assertOrderCommandsAvailable(dependencies.pool,identity,dependencies.orderCommandMode);
      const result=await adoptOrderCommercial(dependencies.pool,identity,id,body);
      sendJson(response,200,{adopted:projectOrderCommercialVersion(identity,result.adopted),replayed:result.replayed});
    }
    return;
  }

  const preparationCreationReceipt=/^\/api\/v1\/order-preparation-receipts\/([^/]+)$/.exec(path);
  if(preparationCreationReceipt){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'preparation_requires_session_authority','Trusted session authority required');
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');if(new URL(request.url??'/','http://local').searchParams.size)throw new HttpError(400,'invalid_preparation_query','No selectors accepted');
    response.setHeader('Cache-Control','no-store');sendJson(response,200,await readOrderPreparationCreationReceipt(dependencies.pool,identity,preparationCreationReceipt[1]));return;
  }

  const preparationMatch=/^\/api\/v1\/sales-orders\/([^/]+)\/(preparation-candidates|preparation-adoptions)$/.exec(path);
  const preparationReceipt=/^\/api\/v1\/order-preparation-adoption-receipts\/([^/]+)$/.exec(path);
  if(preparationMatch||preparationReceipt){
    if(dependencies.identityAuthority.mode!=='session')throw new HttpError(503,'preparation_requires_session_authority','Trusted session authority required');
    const identity=await dependencies.identityAuthority.resolve(request);if(!identity)throw new HttpError(401,'authentication_required','Authentication required');
    const params=new URL(request.url??'/','http://local').searchParams;response.setHeader('Cache-Control','no-store');
    if(preparationReceipt){if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');if(params.size)throw new HttpError(400,'invalid_preparation_adoption_query','No selectors accepted');sendJson(response,200,await readPreparationAdoptionReceipt(dependencies.pool,identity,preparationReceipt[1]));}
    else if(preparationMatch![2]==='preparation-candidates'){if(request.method!=='GET')throw new HttpError(405,'method_not_allowed','Method not allowed');sendJson(response,200,await listPreparationCandidates(dependencies.pool,identity,preparationMatch![1],parsePreparationCandidateQuery(params)));}
    else if(request.method==='GET'){
      if([...params.keys()].some(k=>k!=='offset'||params.getAll(k).length!==1)||!/^\d{1,6}$/.test(params.get('offset')??'0'))throw new HttpError(400,'invalid_preparation_adoption_query','Invalid history query');
      sendJson(response,200,await readPreparationAdoptions(dependencies.pool,identity,preparationMatch![1],Number(params.get('offset')??0)));
    }else if(request.method==='POST'){
      if(params.size)throw new HttpError(400,'invalid_preparation_adoption_query','No selectors accepted');assertMutationBoundary(request,dependencies.allowedOrigins);
      await assertOrderCommandsAvailable(dependencies.pool,identity,dependencies.orderCommandMode);
      sendJson(response,200,await adoptOrderPreparation(dependencies.pool,identity,preparationMatch![1],await readJsonBody(request,8192)));
    }else throw new HttpError(405,'method_not_allowed','Method not allowed');return;
  }

  const identityMatch = /^\/api\/v1\/sales-orders\/([^/]+)\/identity$/.exec(path);
  if (identityMatch || path === "/api/v1/order-preparations" || path === "/api/v1/order-claimants") {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "order.view");
    const identityQuery = new URL(request.url ?? "/", "http://localhost").searchParams;
    if (path === "/api/v1/order-preparations" && request.method === "GET") {
      requirePermission(identity.permissions, "order.preparation.create");
      if ([...identityQuery.keys()].some(key => !["referenceOrderId", "offset"].includes(key)) || [...new Set(identityQuery.keys())].some(key=>identityQuery.getAll(key).length!==1) || !/^\d+$/u.test(identityQuery.get("offset")??"0")) throw new HttpError(400,"invalid_preparation_query","Invalid query");
      response.setHeader("Cache-Control", "no-store");
      const ref=identityQuery.get("referenceOrderId")??"",offset=Number(identityQuery.get("offset")??0);
      const result=dependencies.identityAuthority.mode==='session'&&await supportsPreparationAdoption(dependencies.pool)?await readPreparationsByReference(dependencies.pool,identity,ref,offset):await listOrderPreparations(dependencies.pool,ref,offset);
      sendJson(response,200,result);return;
    }
    if (identityQuery.size) throw new HttpError(400, "invalid_identity_query", "Query selectors are not accepted");
    if (path === "/api/v1/order-claimants") {
      requirePermission(identity.permissions,"order.transfer");
      if(request.method!=="GET") throw new HttpError(405,"method_not_allowed","Method not allowed");
      response.setHeader("Cache-Control","no-store");sendJson(response,200,await listClaimants(dependencies.pool));return;
    }
    response.setHeader("Cache-Control", "no-store");
    if (identityMatch && request.method === "GET") sendJson(response, 200, {identity: await readOrderIdentity(dependencies.pool, identityMatch[1])});
    else if ((identityMatch && request.method === "PATCH") || (!identityMatch && request.method === "POST")) {
      if (dependencies.identityAuthority.mode !== "session") throw new HttpError(403, "trusted_session_required", "A trusted session is required");
      assertMutationBoundary(request, dependencies.allowedOrigins);
      const body = await readJsonBody(request, 8192);
      const result = identityMatch ? await mutateOrderIdentity(dependencies.pool, identity, identityMatch[1], body) : await createOrderPreparation(dependencies.pool, identity, body);
      sendJson(response, 200, result);
    } else throw new HttpError(405, "method_not_allowed", "Method not allowed");
    return;
  }

  const salesOrderMatch = /^\/api\/v1\/sales-orders\/([^/]+)$/.exec(path);
  if (request.method === "GET" && salesOrderMatch) {
    const identity = await dependencies.identityAuthority.resolve(request);
    if (!identity) throw new HttpError(401, "authentication_required", "Authentication is required");
    requirePermission(identity.permissions, "order.view");
    const salesOrder = await getSalesOrderById(dependencies.pool, decodeURIComponent(salesOrderMatch[1]));
    if (!salesOrder) throw new HttpError(404, "sales_order_not_found", "SalesOrder was not found");
    sendJson(response, 200, { salesOrder });
    return;
  }

  if (!path.startsWith("/api/") && dependencies.staticDirectory) {
    if (junto && path === "/" && (request.method === "GET" || request.method === "HEAD")) {
      response.setHeader("Cache-Control", "private, no-store");
      const actor = await dependencies.identityAuthority.resolve(request).catch(() => {
        // The login page can retry session restoration without exposing the workspace.
        dependencies.logger.error({ event: "next_entry_identity_unavailable", requestId: correlationId });
        return null;
      });
      response.writeHead(302, { Location: actor ? "/workbench" : "/login" });
      response.end();
      return;
    }
    const nextIdentity = junto || dependencies.localCargo ? dependencies.identityAuthority : undefined;
    if (await serveStatic(request, response, dependencies.staticDirectory, nextIdentity, junto)) return;
  }

  sendError(response, 404, "not_found", "Route not found", correlationId);
}

export function createApp(dependencies: AppDependencies): RequestListener {
  const resolved: ResolvedAppDependencies = {
    ...dependencies,
    localCargo: dependencies.localCargo === true,
    logger: dependencies.logger ?? defaultLogger,
    allowedOrigins: dependencies.allowedOrigins ?? ["http://127.0.0.1:3001"],
    security: dependencies.security ?? { secureCookies: false, sessionTtlSeconds: 43_200 },
    staticDirectory: dependencies.staticDirectory ?? "",
    identityAuthority: dependencies.identityAuthority ?? createIdentityAuthority(dependencies.pool, "session", dependencies.security),
    orderCommandMode: parseOrderCommandMode(dependencies.orderCommandMode),
  };
  return (request, response) => {
    const correlationId = requestId();
    response.setHeader("X-Request-Id", correlationId);
    void route(request, response, resolved, correlationId).catch((failure: unknown) => {
      const error=orderCommandControlError(failure);
      if (error instanceof HttpError) {
        sendError(response, error.status, error.code, error.message, correlationId);
        return;
      }
      resolved.logger.error({
        event: "unhandled_request_error",
        requestId: correlationId,
        errorType: error instanceof Error ? error.name : "unknown",
      });
      if (!response.headersSent) {
        sendError(response, 500, "internal_error", "Internal server error", correlationId);
      } else {
        response.destroy();
      }
    });
  };
}
