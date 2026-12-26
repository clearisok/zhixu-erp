"use client";

import {CalendarDays,Shirt} from "lucide-react";
import { Card, FormItem, NullableDateField, NullableNumberInput, SearchableSelect } from "@/components/foundation";
import Image from "next/image";
import { useState } from "react";
import {nextDeskEnabled} from "../authority/quote-authority";
import { nullableTotalPriceVersionQuantity } from "../model/quote-calculations";
import type { QuoteRevision, SelectOption } from "../model/quote-view-model";

// A private object URL already points at the authorized original. Responsive
// image candidates can round a one-pixel source down to zero intrinsic pixels.
function OriginalStyleImage({ url, name }: { url: string; name: string }) {
  const [notice, setNotice] = useState("");
  if (notice) return <div><strong>{notice}</strong></div>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={name || "款式图"} width={440} height={550}
      onLoad={({ currentTarget: img }) => {
        if (img.naturalWidth === 1 && img.naturalHeight === 1) setNotice("原图仅 1 × 1 像素");
      }}
      onError={() => setNotice("款式图预览失败，请核对原附件")} />
  );
}

type QuoteBaseInfoProps = {
  revision: QuoteRevision;
  brandOptions: SelectOption[];
  salespersonOptions: SelectOption[];
  onBrandChange: (value: string, option: SelectOption) => void;
  onSalespersonChange: (value: string, option: SelectOption) => void;
  onCreateBrand?: (query: string) => void;
  onCreateSalesperson?: (query: string) => void;
  canCreateBrand?: boolean;
  canCreateSalesperson?: boolean;
  onChange: (revision: QuoteRevision) => void;
  styleImage: { url: string; name: string } | null;
  onStyleImagePreview: () => void;
  stylePasting?: boolean;
  onStylePaste?: (items: DataTransferItemList) => boolean;
  readOnly?: boolean;
  readOnlyLabel?: string;
  pendingEdit?: boolean;
};

export function QuoteBaseInfo({ revision, brandOptions, salespersonOptions, onBrandChange, onSalespersonChange, onCreateBrand, onCreateSalesperson, canCreateBrand = false, canCreateSalesperson = false, onChange, styleImage, onStyleImagePreview, onStylePaste, stylePasting = false, pendingEdit = false, readOnly = false, readOnlyLabel = "历史只读" }: QuoteBaseInfoProps) {
  const canPaste = !readOnly && Boolean(onStylePaste);
  const base = revision.baseInfo;
  const setBase = (patch: Partial<typeof base>) => onChange({ ...revision, baseInfo: { ...base, ...patch } });
  const singlePriceVersion = revision.priceVersions.length === 1 ? revision.priceVersions[0] : null;
  const totalQuantity = nullableTotalPriceVersionQuantity(revision.priceVersions);
  const setSingleQuantity = (quantity: number | null) => {
    if (!singlePriceVersion) return;
    onChange({ ...revision, priceVersions: [{ ...singlePriceVersion, quantity }] });
  };

  const brandField = (<FormItem label="品牌" required><SearchableSelect value={base.brandId} options={brandOptions} onChange={onBrandChange} createAction={!readOnly && onCreateBrand ? { label: (query) => `＋ 新建品牌「${query}」`, onCreate: onCreateBrand, disabled: !canCreateBrand, disabledLabel: "暂无创建品牌权限" } : undefined} /></FormItem>);
  const salesField = (<FormItem label="客户业务员" required><SearchableSelect value={base.salespersonId} options={salespersonOptions} onChange={onSalespersonChange} placeholder={base.brandId ? "请选择客户业务员" : "请先选择品牌"} disabled={readOnly || !base.brandId} createAction={!readOnly && base.brandId && onCreateSalesperson ? { label: (query) => `＋ 新建客户业务员「${query}」`, onCreate: onCreateSalesperson, disabled: !canCreateSalesperson, disabledLabel: "暂无创建客户业务员权限" } : undefined} /></FormItem>);
  const numberField = (<FormItem label="报价款号" required><input className="qc-control" value={base.quoteStyleNo} onChange={(event) => setBase({ quoteStyleNo: event.target.value })} placeholder="例如 ZRM-26AW-0418" /></FormItem>);
  const styleField = (<FormItem label="款式名称" required><input className="qc-control" value={base.styleName} onChange={(event) => setBase({ styleName: event.target.value })} placeholder="请输入款式名称" /></FormItem>);
  const quantityField = (singlePriceVersion ? <FormItem label="数量"><NullableNumberInput className="qc-control" min="0" aria-label="数量" placeholder="请输入数量" value={singlePriceVersion.quantity} onValueChange={setSingleQuantity} /></FormItem> : nextDeskEnabled()?<FormItem label="方案数量"><div className="wn-quantities">{revision.priceVersions.map(p=><span key={p.id}>{p.name}　{p.quantity===null?"—":p.quantity.toLocaleString("zh-CN")} 件</span>)}</div></FormItem> : <FormItem label="总数量" hint="由各价格版本数量自动汇总">{field => <div {...field} role="group" className="qc-control qc-readonly-value qc-quantity-summary" aria-label="总数量"><strong>{totalQuantity === null ? "—" : totalQuantity.toLocaleString()}</strong><span>件</span></div>}</FormItem>);
  const quoteDateField = (<FormItem label="报价日期"><NullableDateField value={base.quoteDate} onChange={(value) => setBase({ quoteDate: value })} /></FormItem>);
  const fabricDateField = (<FormItem label="面料交期"><NullableDateField value={base.fabricLeadDate} onChange={(value) => setBase({ fabricLeadDate: value })} placeholder="默认为空" /></FormItem>);
  const deliveryField = (<FormItem label="成衣交期"><NullableDateField value={base.garmentLeadDate} onChange={(value) => setBase({ garmentLeadDate: value })} placeholder="默认为空" /></FormItem>);
  const noteField = (<FormItem label="备注" className="qc-note-field"><input className="qc-control" value={base.note} onChange={(event) => setBase({ note: event.target.value })} placeholder="请输入简短报价说明" /></FormItem>);
  const picture=(<div className="qc-style-image-field" aria-busy={stylePasting || undefined}
    onPaste={event => {
      if (canPaste && onStylePaste?.(event.clipboardData.items)) event.preventDefault();
    }}>
    <span>款式图</span>
    <button type="button" className="qc-style-image"
      onClick={event => { if (styleImage) onStyleImagePreview(); else event.currentTarget.focus(); }}
      disabled={!styleImage && !canPaste}
      aria-label={styleImage ? `预览款式图 ${styleImage.name}` : canPaste ? "粘贴款式图" : "暂无款式图"}>
      {styleImage && nextDeskEnabled() && styleImage.url.startsWith("blob:") ? <OriginalStyleImage key={styleImage.url} {...styleImage} />
        : styleImage ? <Image src={styleImage.url} alt={styleImage.name || "款式图"} width={440} height={550} unoptimized />
        : <div><b>◇</b><strong>暂无款式图</strong><small>{canPaste ? "点击后按 Ctrl / ⌘ + V 粘贴" : "上传第一张图片后自动设为款式图"}</small></div>}
    </button>
    {stylePasting ? <output className="qc-style-paste-target">正在保存款式图…</output> : (canPaste || pendingEdit) && styleImage && <button type="button" disabled={!canPaste} className="qc-style-paste-target"
      onClick={event => event.currentTarget.focus()}>粘贴新款式图（Ctrl / ⌘ + V）</button>}
  </div>);

  if(nextDeskEnabled())return <section className="ws-profile" aria-label="报价基础信息">
    {picture}
    <fieldset className="ws-main" disabled={readOnly}>
     <div className="ws-label"><Shirt size={17}/>款式与客户<span>{revision.revisionLabel} · {readOnly?readOnlyLabel:"当前编辑"}</span></div>
     <div className="ws-facts">{numberField}{styleField}{brandField}{salesField}{quantityField}{noteField}</div>
    </fieldset>
    <fieldset disabled={readOnly} className="ws-dates">
      <div className="ws-label"><CalendarDays size={17}/>交期计划</div>
      {quoteDateField}{fabricDateField}{deliveryField}
    </fieldset>
  </section>;
  return <Card className="qc-base-card"><header><div><span className="qc-section-index">01</span><div><h2>报价基础信息</h2></div></div><span className="qc-revision-chip">{revision.revisionLabel} · {readOnly ? readOnlyLabel : "当前编辑"}</span></header><div className="qc-base-layout"><fieldset disabled={readOnly} className="qc-base-fields qc-readonly-fieldset"><div className="qc-form-grid">
{brandField}{salesField}{numberField}{styleField}{quantityField}{quoteDateField}{fabricDateField}{deliveryField}{noteField}  </div></fieldset>{picture}</div></Card>;
}
