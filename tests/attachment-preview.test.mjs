import assert from "node:assert/strict";
import test from "node:test";
import {
  originalPreview,
  previewBounds,
  previewGesture,
  previewView,
  transformPreview,
} from "../features/quote-center/model/attachment-preview.ts";

const frame = { width: 900, height: 600 };
const photo = { width: 1800, height: 1200 };
const bounds = previewBounds(frame, photo);

test("适屏随预览区宽高重算，原尺寸始终按图片像素展示", () => {
  assert.deepEqual(previewView(bounds, null), { scale: 0.5, x: 0, y: 0 });
  const narrow = previewBounds({ width: 360, height: 620 }, photo);
  assert.equal(previewView(narrow, null).scale, 0.2);
  assert.deepEqual(previewView(narrow, originalPreview), originalPreview);
  const portrait = previewBounds(frame, { width: 900, height: 2400 });
  assert.equal(previewView(portrait, null).scale, 0.25);
  assert.deepEqual(transformPreview(portrait, null, 1.25), { x: 0, y: 0, scale: 0.3125 });
});

test("拖动仅移动超出适屏范围的方向，缩小时重新限制边界", () => {
  const gesture = previewGesture({ x: 0, y: 0 }, { x: 600, y: -700 });
  const edge = transformPreview(bounds, originalPreview, gesture.factor, gesture.from, gesture.to);
  assert.deepEqual(edge, { scale: 1, x: 450, y: -300 });
  assert.deepEqual(transformPreview(bounds, edge, 0.5), { scale: 0.5, x: 0, y: 0 });
  const narrow = previewBounds(frame, { width: 600, height: 2400 });
  assert.deepEqual(previewView(narrow, edge), { scale: 1, x: 0, y: -300 });
});

test("双指放大保留两指下的图像位置，抬起一指后继续平移", () => {
  const pinch = previewGesture({ x: 50, y: 0 }, { x: 150, y: 0 }, { x: -50, y: 0 });
  const zoom = transformPreview(bounds, null, pinch.factor, pinch.from, pinch.to);
  assert.deepEqual(zoom, { scale: 1, x: 50, y: 0 });
  const drag = previewGesture({ x: 150, y: 0 }, { x: 130, y: 80 });
  assert.deepEqual(transformPreview(bounds, zoom, drag.factor, drag.from, drag.to),
    { scale: 1, x: 30, y: 80 });
});

test("缩放边界防止重合触点或重复放大移走画面，超大原图仍可适屏", () => {
  const p = { x: 100, y: 80 };
  assert.equal(previewGesture(p, { x: 101, y: 80 }, p).factor, 1);
  const max = transformPreview(bounds, originalPreview, 100, p);
  assert.equal(max.scale, 8);
  assert.deepEqual(transformPreview(bounds, max, 2, p), max);
  assert.deepEqual(transformPreview(bounds, max, 0.001), { scale: 0.1, x: 0, y: 0 });
  assert.equal(previewView(previewBounds(frame, { width: 36000, height: 24000 }), null).scale, 0.025);
});
