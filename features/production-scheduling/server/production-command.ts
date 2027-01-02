import { productionResourceUuid } from "../../../server/production-resources/contract";
import type { Action } from "../line-plan";
import { parsePlanCommand, type PlanCommand } from "../../../server/production-scheduling/contract";
import { parseExecutionCommand, type ExecutionCommand } from "../../../server/production-scheduling/execution-contract";
import { parseOrderTrackingCommand, type OrderTrackingCommand } from "../../../server/production-scheduling/tracking-contract";

// Keep the original JSON request alongside its id. Do not regenerate dates,
// version, source or recommendation parameters when recovering after a reload.
export type BoardBody = Action & { requestId: string; revision: number; source: string };
export type BoardCommand = { requestId: string; intent: { action: "board"; body: BoardBody } };
export const isBoardCommand = (value: ProductionCommand): value is BoardCommand => value.intent.action === "board";
export function boardCommand(input: BoardBody): BoardCommand {
  const body: BoardBody = JSON.parse(JSON.stringify(input));
  const requestId = productionResourceUuid(body.requestId);
  if (body.requestId !== requestId || !Number.isSafeInteger(body.revision) || body.revision < 1
    || typeof body.source !== "string" || !/^[0-9a-f]{64}$/.test(body.source)
    || !["start", "edit", "undo", "redo", "discard", "save", "link", "batch", "feedback"].includes(body.mode)
    || new TextEncoder().encode(JSON.stringify(body)).length > 65536) throw new Error("invalid_board_command");
  return { requestId, intent: { action: "board", body } };
}

/** One request identity/outbox for planning, execution and explicit order logistics. */
export type ProductionCommand = PlanCommand | ExecutionCommand | OrderTrackingCommand | BoardCommand;
export function parseProductionCommand(value: unknown): ProductionCommand {
  const raw = value as { intent?: { action?: unknown } } | null;
  if (raw?.intent?.action === "board") {
    const item = value as BoardCommand;
    const parsed = boardCommand(item.intent.body);
    if (parsed.requestId !== item.requestId) throw new Error("invalid_board_command");
    return parsed;
  }
  if (raw?.intent?.action === "set_order_tracking") return parseOrderTrackingCommand(value);
  return raw?.intent?.action === "record_execution" ? parseExecutionCommand(value) : parsePlanCommand(value);
}
