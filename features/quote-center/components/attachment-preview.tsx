"use client";

import Image from "next/image";
import { Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Modal } from "@/components/foundation";
import {
  originalPreview, previewBounds, previewGesture, previewView, transformPreview,
  type PreviewPoint, type PreviewSize, type PreviewView,
} from "../model/attachment-preview";
import styles from "./attachment-preview.module.css";

type Props = {
  src?: string;
  title: string;
  description: string;
  onClose: () => void;
  footer: ReactNode;
  arrows: ReactNode;
};

function point(event: PointerEvent<HTMLDivElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
}

export function NextAttachmentPreview({ src, title, description, onClose, footer, arrows }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, PreviewPoint>());
  const [frame, setFrame] = useState<PreviewSize | null>(null);
  const [loaded, setLoaded] = useState<{ src: string; size: PreviewSize | null } | null>(null);
  const [position, setPosition] = useState<PreviewView | null>(null);
  const image = loaded && loaded.src === src ? loaded.size : undefined;
  const bounds = frame && image ? previewBounds(frame, image) : null;
  const view = bounds && previewView(bounds, position);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      pointers.current.clear();
      setFrame(width && height ? { width, height } : null);
    });
    if (stage.current) observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  function change(factor: number, from?: PreviewPoint, to?: PreviewPoint) {
    if (bounds) setPosition((old) => transformPreview(bounds, old, factor, from, to));
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!view || event.button !== 0 || pointers.current.size >= 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, point(event));
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const start = pointers.current.get(event.pointerId);
    if (!start) return;
    const end = point(event);
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, end);
    const { factor, from, to } = previewGesture(start, end, other);
    change(factor, from, to);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId);
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!view || event.ctrlKey || event.metaKey || event.altKey) return;
    switch (event.key) {
      case "+":
      case "=": change(1.25); break;
      case "-": change(0.8); break;
      case "Home": setPosition(null); break;
      case "0": setPosition(originalPreview); break;
      case "ArrowLeft": change(1, undefined, { x: 48, y: 0 }); break;
      case "ArrowRight": change(1, undefined, { x: -48, y: 0 }); break;
      case "ArrowUp": change(1, undefined, { x: 0, y: 48 }); break;
      case "ArrowDown": change(1, undefined, { x: 0, y: -48 }); break;
      default: return;
    }
    event.preventDefault();
  }

  return <Modal open className={`qc-attachment-preview-modal ${styles.modal}`} title={title}
    description={description} onClose={onClose} footer={<>
      <div className={styles.tools} role="group" aria-label="图片缩放">
        <Button variant="secondary" disabled={!view} onClick={() => setPosition(null)}>适屏</Button>
        <Button variant="secondary" disabled={!view} onClick={() => setPosition(originalPreview)}>原尺寸</Button>
        <Button variant="secondary" iconOnly aria-label="缩小" disabled={!view || view.scale <= bounds!.min}
          onClick={() => change(0.8)}><Minus size={16} aria-hidden /></Button>
        <output aria-label="缩放比例">{view ? `${Math.round(view.scale * 100)}%` : "—"}</output>
        <Button variant="secondary" iconOnly aria-label="放大" disabled={!view || view.scale >= bounds!.max}
          onClick={() => change(1.25)}><Plus size={16} aria-hidden /></Button>
      </div>
      {footer}
    </>}>
    <div className="qc-attachment-preview-stage">
      <div ref={stage} role="region" aria-label="图片缩放与平移" tabIndex={0} className={styles.surface}
        data-pan={Boolean(view && bounds && view.scale > bounds.fit)}
        onKeyDown={onKeyDown} onPointerDown={begin} onPointerMove={drag}
        onPointerCancel={finish} onPointerUp={finish} onLostPointerCapture={finish}>
        {src && image !== null && <div className={styles.picture} style={view && image ? {
          width: image.width, height: image.height,
          transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        } : { visibility: "hidden" }}>
          <Image key={src} src={src} alt={title} fill unoptimized loading="eager" draggable={false}
            onLoad={({ currentTarget }) => {
              if (!currentTarget.isConnected) return;
              pointers.current.clear();
              setPosition(null);
              setLoaded({ src, size: { width: currentTarget.naturalWidth, height: currentTarget.naturalHeight } });
            }} onError={() => setLoaded({ src, size: null })} />
        </div>}
        {!view && <span role="status">{image === null ? "图片载入失败" : "正在载入图片…"}</span>}
      </div>
      {arrows}
    </div>
  </Modal>;
}
