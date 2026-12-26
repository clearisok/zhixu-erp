export type PreviewSize = { width: number; height: number };
export type PreviewPoint = { x: number; y: number };
export type PreviewView = PreviewPoint & { scale: number };

// Coordinates are CSS pixels relative to the centre of the visible stage.
export const originalPreview: PreviewView = { scale: 1, x: 0, y: 0 };

export function previewBounds(frame: PreviewSize, image: PreviewSize) {
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  return { frame, image, fit, min: Math.min(0.1, fit), max: Math.max(8, fit * 2) };
}

type Bounds = ReturnType<typeof previewBounds>;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

function offset(value: number, image: number, frame: number) {
  const limit = (image - frame) / 2;
  return limit > 0 ? clamp(value, -limit, limit) : 0;
}

// A null view follows the available space, even after a screen rotation.
export function previewView(bounds: Bounds, view: PreviewView | null): PreviewView {
  if (!view) return { scale: bounds.fit, x: 0, y: 0 };
  const { image, frame } = bounds;
  const scale = clamp(view.scale, bounds.min, bounds.max);
  return {
    scale,
    x: offset(view.x, image.width * scale, frame.width),
    y: offset(view.y, image.height * scale, frame.height),
  };
}

export function transformPreview(
  bounds: Bounds,
  view: PreviewView | null,
  factor: number,
  from: PreviewPoint = { x: 0, y: 0 },
  to: PreviewPoint = from,
): PreviewView {
  const current = previewView(bounds, view);
  const scale = clamp(current.scale * factor, bounds.min, bounds.max);
  // Keep the same image point under the pinch centre, including at a zoom limit.
  const ratio = scale / current.scale;
  return previewView(bounds, {
    scale,
    x: to.x + (current.x - from.x) * ratio,
    y: to.y + (current.y - from.y) * ratio,
  });
}

export function previewGesture(start: PreviewPoint, end: PreviewPoint, other?: PreviewPoint) {
  if (!other) return { factor: 1, from: start, to: end };
  const distance = (p: PreviewPoint) => Math.hypot(p.x - other.x, p.y - other.y);
  const centre = (p: PreviewPoint) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 });
  const before = distance(start);
  const after = distance(end);
  return {
    factor: before > 0 && after > 0 ? after / before : 1,
    from: centre(start),
    to: centre(end),
  };
}
