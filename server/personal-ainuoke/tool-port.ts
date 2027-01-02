import { request, type IncomingMessage, type ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import type { Tool } from "../../features/toolbox/catalog.js";
import { readJsonBody } from "../http/request.js";
import { sendJson } from "../http/responses.js";
import { HttpError } from "../http/errors.js";
import { actorPattern } from "./contract.js";

export type EdgeToolUsers = {
  edgeUploadUsers?: ReadonlySet<string>;
  edgeAutoUploadUsers?: ReadonlySet<string>;
  edgeReviewUsers?: ReadonlySet<string>;
};

// The website and account process each read their own deployment grants.
// Omitted, malformed or general-write configurations grant no edge operation.
export function edgeToolUsers(env: NodeJS.ProcessEnv): EdgeToolUsers {
  if (env.WEAVEOPS_EDGE_ONLY !== "1" || env.WEAVEOPS_TOOLBOX_WRITES !== "0") return {};
  const users = (value?: string) =>
    new Set(value?.split(",").map((id) => id.trim()).filter((id) => actorPattern.test(id)));
  return {
    ...(env.WEAVEOPS_EDGE_UPLOADS === "1"
      ? {
          edgeUploadUsers: users(env.WEAVEOPS_EDGE_UPLOAD_USERS),
          edgeAutoUploadUsers: users(env.WEAVEOPS_EDGE_AUTO_UPLOAD_USERS),
        } : {}),
    ...(env.WEAVEOPS_EDGE_REVIEW_DRAFTS === "1"
      ? { edgeReviewUsers: users(env.WEAVEOPS_EDGE_REVIEW_USERS) } : {}),
  };
}

// Both the authenticated website and the private service use this same closed contract.
// There is no endpoint for managing the assistant's account, raw sessions or billing.
export const taskPrefix = "/api/v1/toolbox/tasks/";
export type Operation = {
  id: Tool["id"];
  fromUploads?: boolean;
  payment?: boolean;
  file?: boolean;
  needsAccount?: boolean;
  edgeWrite?: "upload" | "review";
};
const read = { id: "upload" } as const;
const file = { ...read, file: true };
const online = { ...read, needsAccount: true };

export function toolOperation(method: string | undefined, resource: string): Operation | undefined {
  const [path, query] = resource.split("?");
  if (
    resource.length > 4096 ||
    /[#\\\s\x00-\x1f\x7f]/.test(resource) ||
    resource.split("?").length > 2
  )
    return;
  if (query !== undefined && !/^[a-zA-Z0-9._+%=&~-]+$/.test(query)) return;
  if (method === "GET") {
    if (path === "review/uploaded" && (query === undefined || /^before=[1-9][0-9]{0,17}$/.test(query)))
      return { id: "review", fromUploads: true };
    if (/^(jobs|batches)(\/[a-f0-9]{32})?$/.test(path)) return read;
    if (/^batches\/[a-f0-9]{32}\/(invoice-review|selection)$/.test(path)) return read;
    if (/^batches\/[a-f0-9]{32}\/report\.(xlsx|json)$/.test(path)) return file;
    if (/^jobs\/[a-f0-9]{32}\/(original|part|page\/[0-9]{1,4})$/.test(path)) return file;
    return;
  }
  if (method !== "POST") return;
  if (
    /^batches\/[a-f0-9]{32}\/files\/[a-f0-9]{32}$/.test(path) &&
    /^offset=[0-9]{1,10}$/.test(query ?? "")
  )
    return read;
  if (query !== undefined) return;
  if (path === "payment/check" || path === "payment/download")
    return { id: "review", needsAccount: true, payment: true, file: path === "payment/download" };
  if (path === "review/uploaded") return { id: "review", fromUploads: true, needsAccount: true };
  if (path === "instructions") return { id: "plan" };
  if (path === "review/draft") return { id: "review", needsAccount: true, edgeWrite: "review" };
  if (path === "review" || path === "review/recalculate") return { id: "review", needsAccount: true };
  if (path === "pause" || /^batches\/[a-f0-9]{32}\/(abandon|stop)$/.test(path)) return read;
  // Review requires the same employee capability as submission, but grants no write.
  if (path === "batches" || /^batches\/[a-f0-9]{32}\/(contract-review|(?:invoice-review\/)?submit)$/.test(path))
    return { ...online, edgeWrite: "upload" };
  if (
    path === "lookup" ||
    /^jobs\/[a-f0-9]{32}$/.test(path) ||
    /^batches\/[a-f0-9]{32}\/(recheck|invoice-review\/check)$/.test(path)
  )
    return online;
}

export const toolLimit = 62 * 1024 * 1024;
export function checkToolBody(req: IncomingMessage) {
  if (req.method !== "POST") return;
  const length = Number(req.headers["content-length"]);
  if (
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > toolLimit ||
    req.headers["transfer-encoding"]
  )
    throw new HttpError(413, "tool_size", "请检查文件大小后重试");
  if (
    !/^(application\/(json|octet-stream)|multipart\/form-data)(;|$)/i.test(
      req.headers["content-type"] ?? "",
    )
  )
    throw new HttpError(415, "tool_format", "不支持的请求类型");
}

// Stream files, including downloads, without buffering them in the website. Never
// copy browser identification, cookies, authorization, origin or upstream redirects.
export async function sendTool(
  req: IncomingMessage,
  res: ServerResponse,
  socketPath: string,
  path: string,
  headers: Record<string, string>,
  download: boolean,
  transform?: (result: Record<string, unknown>) => Record<string, unknown>,
  stillAllowed?: () => Promise<boolean>,
) {
  checkToolBody(req);
  const body = req.method === "POST";
  const outgoing = request({
    socketPath,
    path,
    method: req.method,
    agent: false,
    headers: {
      Host: "localhost",
      Connection: "close",
      ...headers,
      ...(body
        ? {
            "Content-Type": req.headers["content-type"],
            "Content-Length": req.headers["content-length"],
          }
        : {}),
    },
  });
  outgoing.setTimeout(790000, () => outgoing.destroy(new Error("tool_timeout")));
  const cancel = () => outgoing.destroy();
  res.once("close", cancel);
  try {
    const upstream = await new Promise<IncomingMessage>((resolve, reject) => {
      outgoing.once("response", resolve);
      outgoing.on("error", reject);
      if (body) req.pipe(outgoing);
      else outgoing.end();
    });
    const status = upstream.statusCode ?? 502;
    const type = upstream.headers["content-type"] ?? "";
    if (
      (status !== 200 && (status < 400 || status > 599)) ||
      !(
        /^application\/json(;|$)/i.test(type) ||
        (download &&
          status === 200 &&
          /^(image\/(png|jpeg|webp)|application\/(pdf|octet-stream|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet))(;|$)/i.test(
            type,
          ))
      )
    ) {
      upstream.destroy();
      throw Error("invalid_tool_response");
    }
    if (status === 200 && stillAllowed && !(await stillAllowed())) {
      upstream.destroy();
      return sendJson(res, 409, { error: "账号或权限已变化，请重新核对。" });
    }
    res.statusCode = status;
    res.setHeader("Content-Type", type);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'; sandbox");
    if (transform && status === 200)
      return sendJson(res, status, transform(await readJsonBody(upstream, 12 * 1024 * 1024)));
    const disposition = upstream.headers["content-disposition"];
    if (download && status === 200 && !type.startsWith("image/"))
      res.setHeader(
        "Content-Disposition",
        disposition?.startsWith("attachment") ? disposition : "attachment",
      );
    await pipeline(upstream, res);
  } catch {
    throw new HttpError(503, "tool_unavailable", "工具服务暂不可用。若操作已提交，请先核对结果。");
  } finally {
    res.off("close", cancel);
    outgoing.destroy();
  }
}
