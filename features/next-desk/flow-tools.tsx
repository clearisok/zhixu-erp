"use client";
import { NextHeader } from "@/components/foundation/app-shell";
import type { ReactNode } from "react";
import { Search } from "lucide-react";
import type { Space } from "./flow-model";
import type { Workbook, Quote, FollowOrder } from "./model";
import type { Editor } from "./editor";
export type Context = {
  book: Workbook;
  now: string;
  go: (s: string) => void;
  open: (e: Editor) => void;
  cover: (q?: Quote) => ReactNode;
  saved: (s: string) => void;
  items: FollowOrder[];
  current?: FollowOrder;
  edit: boolean;
  read: boolean;
  schedule: boolean;
  finance: boolean;
  goStage: (s: Space, id?: string) => void;
};
export function Heading({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="v5-head">
      <h1>{title}</h1>
      {children && <NextHeader><div className="wn-flow-actions">{children}</div></NextHeader>}
    </div>
  );
}
export function Find({
  value,
  set,
  placeholder,
}: {
  value: string;
  set: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="v5-search">
      <Search />
      <input
        aria-label={placeholder}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
export function Options({
  items,
  value,
  set,
}: {
  items: string[];
  value: string;
  set: (v: string) => void;
}) {
  return (
    <div className="v5-tabs">
      {items.map((k) => (
        <button key={k} aria-pressed={k === value} onClick={() => set(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}
export function Tools({ children }: { children: ReactNode }) {
  return <div className="v5-tools">{children}</div>;
}
