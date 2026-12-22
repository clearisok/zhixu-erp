/** Browser-memory reads only. No persistence, shared-server cache or credentials.
 * A session change invalidates in-flight consumers as well as settled entries.
 */
export function createSessionReadCache(now: () => number = Date.now) {
  let scope: string | null = null;
  let epoch = 0;
  let navigation = 0;
  type Entry = { promise: Promise<unknown>; expires: number; once: boolean; controller: AbortController; readers: number };
  const entries = new Map<string, Entry>();
  // Consumed preloads have already left entries but may still be in flight.
  let lifetime = new AbortController();
  const clear = () => {
    epoch++;
    entries.clear();
    lifetime.abort();
    lifetime = new AbortController();
  };
  // Navigation intent can be superseded before React unmounts the current
  // page. Signalled readers belong to that page until cleanup. Session
  // changes and explicit invalidations still abort every request via clear().
  const beginNavigation = () => {
    navigation++;
    for (const entry of entries.values()) {
      if (entry.once && !entry.readers) entry.controller.abort();
    }
    entries.clear();
  };
  const read = <T>(key: string, load: (signal?: AbortSignal) => Promise<T>, ttl = 0, preload = false, signal?: AbortSignal): Promise<T> => {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (scope === null) return load(signal);
    const consumerEpoch = epoch, route = navigation;
    const consume = (value: unknown): T => {
      if (consumerEpoch !== epoch || (!signal && route !== navigation)) throw new Error("Read scope changed; discard obsolete response");
      return structuredClone(value) as T;
    };
    // A page can take ownership of a pending preload. Drop an abandoned
    // request synchronously so A → B → A cannot rejoin the first A.
    const subscribe = (entry: Entry) => {
      if (preload) return entry.promise.then(consume);
      entry.readers++;
      if (!signal) return entry.promise.then(consume).finally(() => { entry.readers--; });
      return new Promise<T>((resolve, reject) => {
        const abort = () => {
          if (--entry.readers === 0) {
            if (entries.get(key) === entry) entries.delete(key);
            entry.controller.abort();
          }
          reject(signal.reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        entry.promise.then(consume).then(resolve, reject).finally(() => {
          signal.removeEventListener("abort", abort);
          if (!signal.aborted) entry.readers--;
        });
      });
    };
    const old = entries.get(key);
    if (old && old.expires > now()) {
      if (old.once && !preload) entries.delete(key);
      return subscribe(old);
    }
    entries.delete(key);
    const generation = epoch;
    const entry: Entry = { controller: new AbortController(), readers: 0, promise: Promise.resolve() as Promise<unknown>, expires: now() + 30_000, once: preload };
    const requestSignal = AbortSignal.any([lifetime.signal, entry.controller.signal]);
    entry.promise = Promise.resolve().then(() => load(requestSignal)).then(value => {
      if (generation !== epoch) throw new Error("Read scope changed; discard obsolete response");
      entry.expires = now() + (preload ? 5_000 : ttl);
      if (!ttl && !preload && entries.get(key) === entry) entries.delete(key);
      return value;
    }).catch(error => {
      if (entries.get(key) === entry) entries.delete(key);
      if (generation === epoch && route === navigation && error && typeof error === "object" && "status" in error && (error.status === 401 || error.status === 403)) clear();
      throw error;
    });
    if (entries.size >= 64) entries.delete(entries.keys().next().value!);
    entries.set(key, entry);
    return subscribe(entry);
  };
  return {
    read,
    preload: <T>(key: string, load: (signal?: AbortSignal) => Promise<T>) => read(key, load, 0, true),
    clear,
    beginNavigation,
    setScope(next: string | null) { if (next !== scope) { clear(); scope = next; } },
  };
}

export const masterReadCache = createSessionReadCache();
export const navigationReadCache = createSessionReadCache();
export function clearSessionReads() { masterReadCache.clear(); navigationReadCache.clear(); }
export function setSessionReadScope(scope: string | null) { masterReadCache.setScope(scope); navigationReadCache.setScope(scope); }
