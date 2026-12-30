"use client";

import { Button, Modal, NullableNumberInput } from "@/components/foundation";
import { ManufacturingSchemeSelector } from "./manufacturing-scheme-selector";
import { applyManufacturingPresetToPriceVersion, loadGlobalQuoteSettings, type GlobalQuoteSettings } from "../model/quote-settings";
import type { PriceVersion } from "../model/quote-view-model";

export function QuotePricingSettings({
  open,
  laborOnly=false,
  quoteMarkup = false,
  title = "报价设置",
  priceVersion,
  readOnly = false,
  settings,
  onPriceVersionChange,
  onClose,
}: {
  open: boolean;
  laborOnly?:boolean;
  quoteMarkup?: boolean;
  title?: string;
  priceVersion: PriceVersion;
  readOnly?: boolean;
  settings?: GlobalQuoteSettings;
  onPriceVersionChange: (priceVersion: PriceVersion) => void;
  onClose: () => void;
}) {
  const pricing = priceVersion.pricingParameters;
  const presets = (settings ?? loadGlobalQuoteSettings()).manufacturingPresets;
  const selectedPresetExists = presets.some((preset) => preset.id === pricing.manufacturingPresetId);
  const selectPreset = (presetId: string) => {
    const preset = presets.find((item) => item.id === presetId && item.status !== "inactive");
    if (preset) {
      if(priceVersion.confirmation && preset.laborCurrency!==pricing.laborCurrency)return;
      const updated=applyManufacturingPresetToPriceVersion(priceVersion,preset);
      if(pricing.fxOffset!==undefined)updated.pricingParameters.fxOffset=pricing.fxOffset;
      onPriceVersionChange(updated);
    }
  };
  const patch=(fields:Partial<typeof pricing>)=>{
    if(readOnly)return;
    const next={...pricing,...fields};
    const changed=Object.keys(fields).some(key=>["includeFreight","freightAmount","freightName"].includes(key));
    const version=changed?applyManufacturingPresetToPriceVersion(priceVersion,{...next,id:next.manufacturingPresetId||"local",name:next.manufacturingPresetName||"当前方案",country:next.manufacturingCountry}):priceVersion;
    onPriceVersionChange({...version,pricingParameters:next});
  };

  return <Modal open={open} className="qc-pricing-settings-modal" title={title} description={readOnly ? `价格版本「${priceVersion.name}」的制作方案快照只读。` : `为当前价格版本「${priceVersion.name}」选择制作方案；全局标准在系统设置中维护。`} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>完成</Button>}>
    <section className="qc-pricing-setting-section">
      <header><div><strong>当前价格版本制作方案</strong><small>下方数值是本价格版本的独立快照；选择新方案后须保存报价，不会修改全局标准或其他版本。</small></div></header>
      <ManufacturingSchemeSelector presets={presets} value={pricing.manufacturingPresetId} disabled={readOnly} label="当前价格版本制作方案" onChange={id => { if (id) selectPreset(id); }} />
      {pricing.manufacturingPresetId && (!selectedPresetExists || presets.find(p => p.id === pricing.manufacturingPresetId)?.status === "inactive") && <p role="status">{pricing.manufacturingPresetName || "原制作方案"}（保留的历史快照，当前不可重新选择）</p>}
      <fieldset disabled={readOnly} className="qc-pricing-preset-summary">
        <label>制作国家<input className="qc-control" value={pricing.manufacturingCountry} onChange={e=>patch({manufacturingCountry:e.target.value})}/></label>
        <label>加工币种<select className="qc-control" disabled={!!priceVersion.confirmation} value={pricing.laborCurrency} onChange={e=>patch({laborCurrency:e.target.value==="USD"?"USD":"CNY"})}><option>USD</option><option>CNY</option></select></label>
        {!laborOnly&&<>
          <label>{quoteMarkup ? "报价加成率" : "成本加成率"} %
            <NullableNumberInput aria-label={quoteMarkup ? "报价加成率" : "成本加成率"} className="qc-control" min="0"
              value={pricing.markupRate} onValueChange={markupRate=>patch({markupRate})}/>
          </label>
          <div><label><input type="checkbox" checked={pricing.includeFreight} onChange={e=>patch({includeFreight:e.target.checked})}/> 计入运费</label>
          {pricing.includeFreight&&<><input aria-label="运费名称" className="qc-control" value={pricing.freightName} onChange={e=>patch({freightName:e.target.value})}/><label>运费（元 / 件）<NullableNumberInput className="qc-control" min="0" value={pricing.freightAmount} onValueChange={freightAmount=>patch({freightAmount})}/></label></>}</div>
          {pricing.laborCurrency==="USD"&&<label>USD/CNY 汇率<NullableNumberInput aria-label="USD/CNY 汇率" className="qc-control" min="0" value={pricing.usdCnyRate} onValueChange={usdCnyRate=>patch({usdCnyRate})}/></label>}
        </>}
      </fieldset>
      {pricing.configuration?.status === "incomplete" && <p role="status">制作参数待完善。{pricing.configuration.sources.some(item => item.field === "laborCurrency" && item.source === "technical_default") && "当前 CNY 为技术默认，不代表用户已确认币种。"}</p>}
      <p className="qc-pricing-preset-note">制作方案标准仅可在“系统设置 → 报价设置 → 制作方案管理”中新增、编辑或停用；本页调整只影响当前可编辑价格版本。</p>
    </section>
  </Modal>;
}
