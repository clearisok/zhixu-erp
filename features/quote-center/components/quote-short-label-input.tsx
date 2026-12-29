"use client";

import { useState } from "react";
import { FormItem } from "@/components/foundation";
import { normalizeShortLabel, shortLabelLength } from "../model/quote-short-label";

type ShortLabelProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  showError?: boolean;
  onComposingChange?: (composing: boolean) => void;
};

export function QuoteShortLabelInput({
  label, value, onChange, disabled, placeholder, showError, onComposingChange,
}: ShortLabelProps) {
  const [composing, setComposing] = useState(false);
  const [touched, setTouched] = useState(false);
  const count = shortLabelLength(value);
  const invalid = !composing && (showError || touched || value !== "") && !normalizeShortLabel(value);
  const message = !count ? `请填写${label}` : count > 5 ? "最多 5 字" : "请移除不可见字符";

  function compose(active: boolean) {
    setComposing(active);
    onComposingChange?.(active);
  }

  return <FormItem label={label} required hint={`${count} / 5`} error={invalid ? `${message} · ${count} / 5` : undefined}>
    {control => <input {...control} className="qc-control" value={value} disabled={disabled}
      aria-label={label} aria-required="true" placeholder={placeholder ?? "1–5 字"}
      onChange={event => onChange(event.target.value)}
      onBlur={() => setTouched(true)}
      onCompositionStart={() => compose(true)}
      onCompositionEnd={event => { onChange(event.currentTarget.value); compose(false); }}
      onKeyDown={event => { if (event.nativeEvent.isComposing || composing) event.stopPropagation(); }}
    />}
  </FormItem>;
}
