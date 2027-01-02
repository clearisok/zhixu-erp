import { useLayoutEffect, useRef, useState } from "react";
import type { TrackingResult } from "../../server/cargo/tracking-page";
import { GpsPending, useGpsQuery } from "./gps-client";

type Batch = TrackingResult & { revision: string };
type Stream = {
  first?: Batch;
  data?: Batch;
  loading?: boolean;
  changed?: boolean;
};

function append(data: Batch, next: Batch): Batch | undefined {
  if (!data.revision || next.revision !== data.revision ||
      next.page !== data.page + 1 || next.size !== data.size ||
      next.total !== data.total || next.pending !== data.pending ||
      next.items.length !== Math.min(data.size, data.total - data.items.length))
    return;
  return {
    ...data,
    page: next.page,
    items: data.items.concat(next.items),
    contracts: { ...data.contracts, ...next.contracts },
    headings: { ...data.headings, ...next.headings },
    subtotals: { ...data.subtotals, ...next.subtotals },
  };
}

// The initial request owns polling, authorization and query invalidation.
// Only one continuation can be in flight. Never append an older search or
// discard the loaded range on a same-revision background refresh.
export function useMaterialScroll(path: string | null, searching: boolean) {
  const first = useGpsQuery<Batch>(path && path + "&scroll=1&page=0", searching ? 160 : 0);
  const [stream, set] = useState<Stream>({});
  const { data, loading, changed } = stream;
  const more = useGpsQuery<Batch>(
    path && data && loading ? path + "&scroll=1&page=" + (data.page + 1) : null,
  );
  if (stream.first !== first.data) {
    const keep = data && first.data && first.data.revision === data.revision;
    set(keep ? { ...stream, first: first.data } : { first: first.data, data: first.data });
  } else if (data && loading && more.data) {
    const joined = append(data, more.data);
    set({ first: first.data, data: joined ?? data, changed: !joined });
  }
  // Scope changes invalidate the full list and export. A transport error
  // only needs a retry at the tail, keeping the rows already on screen.
  if (changed || more.invalidated)
    return { ...first, data: undefined, error: "物料或订单组已变化，请重新加载", tail: null };
  return {
    ...first,
    data,
    tail: data && data.items.length < data.total ? (
      loading ? (
        <GpsPending error={more.error} retry={more.retry} />
      ) : (
        <NextBatch key={data.page} load={() => set(prev =>
          prev.data === data ? { ...prev, loading: true } : prev
        )} />
      )
    ) : null,
  };
}

function NextBatch({ load }: { load: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = end.current!;
    const grid = node.parentElement!;
    // On narrow screens the record cards scroll in the outer workspace.
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) load();
    }, {
      root: grid.scrollHeight > grid.clientHeight && getComputedStyle(grid).overflowY === "auto"
        ? grid : null,
      rootMargin: "480px 0px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [load]);
  return <div ref={end} className="mt-next-batch" aria-hidden="true" />;
}
