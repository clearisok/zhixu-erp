"use client";
import { useState } from "react";
import { LayoutDashboard, PanelsTopLeft, Table2 } from "lucide-react";
import { Button, Modal } from "@/components/foundation";

type DefaultView = "board" | "detail";
export function QuotePageSettings({ initial, save, close, columns }: {
  initial: DefaultView;
  save(view: DefaultView): void;
  close(): void;
  columns(): void;
}) {
  const [choice, set] = useState(initial);
  return (
    <Modal open className="wn-quote-settings" title="报价中心设置" onClose={close}
      footer={<><Button variant="secondary" onClick={close}>取消</Button>
        <Button onClick={() => save(choice)}>保存</Button></>}>
      <div className="wn-pref-grid">
        <nav aria-label="报价中心设置分类">
          <strong aria-current="page"><PanelsTopLeft size={17} />页面默认选项</strong>
          <Button variant="text" onClick={columns}><Table2 size={17} />明细表列设置</Button>
        </nav>
        <fieldset>
          <legend>进入报价中心时打开</legend>
          {(["board", "detail"] as const).map(mode => (
            <label key={mode}>
              {mode === "board" ? <LayoutDashboard size={18} /> : <Table2 size={18} />}
              {mode === "board" ? "方案工作台" : "明细表"}
              <input name="quote-default-view" type="radio" value={mode}
                checked={choice === mode} onChange={() => set(mode)} />
            </label>
          ))}
          <small>仅对当前账号和浏览器生效</small>
        </fieldset>
      </div>
    </Modal>
  );
}
