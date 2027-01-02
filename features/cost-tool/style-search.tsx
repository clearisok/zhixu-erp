import { useEffect, useId, useRef, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import type { CostMatch } from "../../server/cost/model";
import "./style-search.css";

type Results = { query: string; rows: CostMatch[]; error?: boolean };
const field = "业务款号或工厂款号";
const key = (s: string) => s.normalize("NFKC").trim().toUpperCase();

// Only a deliberate selection maps a partial entry to a different whole style.
// The existing exact lookup stays usable before the catalog has been published.
export function StyleSearch({
  value,
  change,
  lookup,
  sync,
  disabled,
  syncing,
  retry,
  badRate,
  desk,
  picked,
}: {
  value: string;
  change: (text: string, match?: CostMatch) => void;
  lookup: (text: string, signal: AbortSignal) => Promise<CostMatch[]>;
  sync: () => void;
  disabled: boolean;
  syncing: boolean;
  retry?: boolean;
  badRate: boolean;
  desk: boolean;
  picked: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<Results>();
  const submission = useRef<AbortController | null>(null);
  const query = value.trim();
  const visible = open && !!query && !disabled;
  const current = result?.query === query ? result : undefined;
  const rows = current?.rows ?? [];
  const highlighted = visible && rows[active] ? id + "-" + active : undefined;
  useEffect(() => () => submission.current?.abort(), [value, disabled]);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const rows = await lookup(query, signal);
        if (!signal.aborted) setResult({ query, rows });
      } catch {
        if (!signal.aborted) setResult({ query, rows: [], error: true });
      }
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, lookup, visible]);

  useEffect(() => {
    if (highlighted)
      document
        .getElementById(highlighted)
        ?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  function close() {
    setOpen(false);
    setActive(-1);
  }
  function select(match: CostMatch) {
    change(match.factory ?? match.style, match);
    setResult(undefined);
    close();
  }
  return (
    <form
      className="cost-style-search"
      onSubmit={async (event) => {
        event.preventDefault();
        if (disabled || badRate || !query) return;
        // Enter or a fast click can arrive before the debounced suggestions.
        // Never submit a known fragment as if it were the full business key.
        let options = rows;
        if (!picked && !current) {
          submission.current?.abort();
          const controller = new AbortController();
          submission.current = controller;
          options = await lookup(query, controller.signal).catch(() => []);
          if (controller.signal.aborted) return;
          setResult({ query, rows: options });
        }
        if (
          !picked &&
          options.length &&
          !options.some((row) => key(row.factory ?? row.style) === key(query))
        ) {
          input.current?.focus();
          setOpen(true);
          setActive(0);
          return;
        }
        close();
        sync();
      }}
    >
      <label>
        <Search aria-hidden />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={field}
          aria-controls={visible ? id : undefined}
          aria-expanded={visible}
          aria-activedescendant={highlighted}
          aria-autocomplete="list"
          autoComplete="off"
          id="cost-query"
          placeholder={field}
          maxLength={100}
          required
          value={value}
          disabled={disabled}
          onBlur={close}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(event) => {
            change(event.target.value);
            setResult(undefined);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && visible) {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setOpen(true);
              if (rows.length)
                setActive(
                  event.key === "ArrowDown"
                    ? (active + 1) % rows.length
                    : active <= 0
                      ? rows.length - 1
                      : active - 1,
                );
            } else if (event.key === "Enter" && highlighted) {
              event.preventDefault();
              select(rows[active]);
            }
          }}
        />
      </label>
      {visible && (
        <div
          className="cost-style-results"
          id={id}
          role="listbox"
          aria-label="匹配款号"
          aria-busy={!current}
          onMouseDown={(event) => event.preventDefault()}
        >
          {!rows.length && (
            <div role="option" aria-disabled="true" aria-selected="false">
              {!current
                ? "正在查找款号…"
                : current.error
                  ? "暂时无法查询目录，可输入完整款号同步"
                  : "目录中未匹配，可输入完整款号同步"}
            </div>
          )}
          {rows.map((row, i) => (
            <div
              key={JSON.stringify([row.style, row.factory])}
              id={id + "-" + i}
              role="option"
              aria-selected={i === active}
              onClick={() => select(row)}
            >
              <div>
                <span>{row.factory ? "工厂款" : "业务款"}</span>
                <strong>{row.factory ?? row.style}</strong>
              </div>
              <small>
                {row.factory
                  ? "所属业务款 " + row.style
                  : row.factories + " 个工厂款"}
                {row.quantity !== undefined &&
                  " · " + row.quantity.toLocaleString("zh-CN") + " 件"}
              </small>
            </div>
          ))}
        </div>
      )}
      <button
        className={desk ? "wn-btn solid" : "qc-button qc-button-primary"}
        disabled={disabled || !query || badRate}
      >
        <RefreshCw />
        {syncing ? "同步中" : retry ? "重新同步" : "同步核算"}
      </button>
    </form>
  );
}
