import { nextDeskEnabled } from "../authority/quote-authority";
import type { QuoteServerListItem } from "../server/quote-server-client";
import { businessColumns, type BusinessColumn } from "../model/quote-business-view";
import { ServerListThumbnail } from "./server-list-thumbnail";
import type { ListImageLoader } from "../server/list-image-loader";

const labels = (fields: BusinessColumn[]) => fields.map(key => businessColumns.find(item => item.key === key)!.label).join(" / ");
export function serverListHeader(fields: BusinessColumn[]) {
  if(nextDeskEnabled() && fields.length===1 && fields[0]==="quantity") return "方案数量";
  if (fields.length === 1) return fields[0] === "styleIdentity" ? "款号 / 款式名称" : fields[0] === "garmentPrice" ? "成衣价格" : fields[0] === "confirmedGarment" ? "客户确认价格" : labels(fields);
  if (fields.every(key => ["fabricCost", "trimCost", "labor"].includes(key))) return "成本摘要";
  if (fields.every(key => ["revision", "versions"].includes(key))) return "版本 / 方案";
  if (fields.every(key => ["confirmedGarment", "confirmationStatus"].includes(key))) return "客户确认";
  if (fields.every(key => ["brand", "salesperson"].includes(key))) return "品牌 / 业务员";
  if (fields.every(key => ["type", "status"].includes(key))) return "类型 / 状态";
  return labels(fields);
}
export function ServerListCell({ fields:requestedFields, row, imageLoader }: { fields: BusinessColumn[]; row: QuoteServerListItem; imageLoader?: ListImageLoader }) {
  const fields=row.summary?.quoteType==='processing'?requestedFields.filter(key=>!['fabricCost','trimCost','garmentPrice','confirmedGarment'].includes(key)):requestedFields;

  if (fields.length === 1 && fields[0] === "styleImage") return <ServerListThumbnail row={row} loader={imageLoader} />;
  if (fields.length === 1 && fields[0] === "styleIdentity") return <div className="qc-primary-cell"><strong title={row.summary?.quoteStyleNo}>{row.summary?.quoteStyleNo || "—"}</strong><small title={row.summary?.styleName}>{row.summary?.styleName || "未填写款式名称"}</small></div>;
  if(!fields.length)return <span>不适用</span>;
  if(fields.length===1&&fields[0]==="quantity"){
    if(nextDeskEnabled() && row.schemeQuantities && row.schemeQuantities.length>1) return <span className="wn-quantities">{row.schemeQuantities.map((v,i)=><span key={i}>{v===null?"—":Number(v).toLocaleString("zh-CN",{maximumFractionDigits:12})}</span>)}</span>;
    const qty=row.business?.quantity?.value;
    return <span className="qc-list-quantity">{typeof qty==="number"?qty.toLocaleString("zh-CN",{maximumFractionDigits:12}):qty??"—"}</span>;
  }
  const sourceTitle = fields.includes("confirmationStatus") ? row.confirmationSources?.map(source => `${source.priceVersionId}: ${source.linkage}${source.termsVersion === null ? "" : ` / CCT v${source.termsVersion}`}`).join("；") : undefined;
  if (fields.includes("confirmedGarment")) {
    if(nextDeskEnabled()&&row.fxCount)return <div className="qc-primary-cell"><strong>{row.fxCount} 条调价</strong><small>按版本与交期查看</small></div>;
    const price = row.business?.confirmedGarment;
    const status = fields.includes("confirmationStatus") ? row.business?.confirmationStatus?.display : undefined;
    const unknown = price?.display === "关联未核实";
    const display = unknown ? "—" : price?.display ?? "—";
    const compactDisplay = display.replace(/^(¥[\d,.]+) – ¥([\d,.]+)$/u, "$1–$2");
    return <div className="qc-primary-cell qc-confirmation-cell" title={sourceTitle}>
      <strong className="qc-list-price-value" title={display}>{row.summary && row.summary.priceVersionCount > 1 && price?.value !== null && price?.value !== undefined && !unknown ? <a href={`/quote-center/detail?id=${encodeURIComponent(row.id)}${nextDeskEnabled()?"&prices=1&view=detail":""}`} aria-label={`查看价格方案：${display}`} onClick={event => event.stopPropagation()}>{compactDisplay}</a> : compactDisplay}</strong>
      {status && <small title={status}>{status.replace(/（.*）$/u, "")}</small>}
    </div>;
  }
  const compactRange = (text:string) => text.replace(/([¥$][\d,.]+) – ([¥$])([\d,.]+)/gu, (all,first,sign,last) => first.startsWith(sign) ? first + "–" + last : all);
  const prefix: Partial<Record<BusinessColumn, string>> = { fabricCost: "面 ", trimCost: "辅 ", labor: "工 " };
  if (fields.length > 1 && fields.every(key => key in prefix)) {
    const values = fields.map(key => `${prefix[key]}${row.business?.[key]?.display ?? "—"}`);
    return <div className="qc-list-breakdown">{values.map((text,i)=><span key={fields[i]}>{compactRange(text)}</span>)}</div>;
  }
  return <div className="qc-primary-cell" title={sourceTitle}>{fields.map((key, index) => {
    const display = row.business?.[key]?.display ?? "—";
    const value = key === "garmentPrice" ? compactRange(display) : display;
    const content = <>{fields.length > 1 ? prefix[key] : ""}{value}{key === "versions" ? " 个" : ""}</>;
    return index === 0 ? <strong key={key} className={key === "revision" ? "qc-revision-chip" : key === "garmentPrice" ? "qc-list-price-value" : undefined}>{content}</strong> : <small key={key}>{content}</small>;
  })}</div>;
}
