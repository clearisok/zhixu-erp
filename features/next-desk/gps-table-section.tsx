import { useCallback, useState, type ReactNode } from "react";

type Listener = (entry: IntersectionObserverEntry) => void;

// One observer per scroll region, shared by the grouped tables and row blocks.
// Desktop scrolls inside the grid, while mobile cards scroll with the page.
function observeGrid(grid: Element) {
  const listeners = new Map<Element, Listener>();
  const create = () => new IntersectionObserver(entries => {
    for (const entry of entries) listeners.get(entry.target)?.(entry);
  }, {
    root: getComputedStyle(grid).overflowY === "auto" ? grid : null,
    // Horizontal scrolling must never evict the visible rows of a wide table.
    rootMargin: `720px ${grid.scrollWidth}px`,
  });
  let observer = create();
  const resize = new ResizeObserver(() => {
    observer.disconnect();
    observer = create();
    listeners.forEach((_, node) => observer.observe(node));
  });
  resize.observe(grid);
  return (node: Element, listener: Listener) => {
    listeners.set(node, listener);
    observer.observe(node);
    return () => {
      observer.unobserve(node);
      listeners.delete(node);
      if (!listeners.size) {
        observer.disconnect();
        resize.disconnect();
        grids.delete(grid);
      }
    };
  };
}
const grids = new WeakMap<Element, ReturnType<typeof observeGrid>>();

// Keep measured space instead of estimating row heights across zoom levels,
// wrapped text and mobile cards. Measurements survive an event detail visit.
export function GpsTableSection({
  body, id, heights, children,
}: {
  body?: boolean;
  id: string;
  heights: Map<string, number>;
  children: () => ReactNode;
}) {
  const [space, setSpace] = useState(() => heights.get(id));
  const watch = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const grid = node.closest(".wg-scroll")!;
    const observe = grids.get(grid) ?? observeGrid(grid);
    grids.set(grid, observe);
    return observe(node, entry => {
      if (entry.isIntersecting) {
        heights.delete(id);
        setSpace(undefined);
      } else if (!node.contains(document.activeElement) && entry.boundingClientRect.height > 0) {
        heights.set(id, entry.boundingClientRect.height);
        setSpace(entry.boundingClientRect.height);
      }
    });
  }, [heights, id]);

  return body ? (
    <tbody ref={watch}>
      {space ? <tr aria-hidden="true" style={{ height: space }} /> : children()}
    </tbody>
  ) : (
    <div ref={watch} style={{ display: "flow-root", height: space }}>
      {!space && children()}
    </div>
  );
}
