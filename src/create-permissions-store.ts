import { type ReadonlySignal, batch, computed, effect, signal } from "@preact/signals-core";
import { builtInRequesters } from "./requesters";
import { resolvePermissionsStorage } from "./storage";
import type {
  BrowserPermissionName,
  CreatePermissionsStoreOptions,
  PermissionRequester,
  PermissionsSnapshot,
  PermissionsStore,
  WaitOptions,
} from "./types";

type Updates = Record<string, PermissionState>;

interface TrackedStatus {
  status: PermissionStatus;
  listener: () => void;
}

const hasOwn = (target: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(target, key);

const readState = (
  snapshot: PermissionsSnapshot,
  name: BrowserPermissionName,
): PermissionState | undefined => (hasOwn(snapshot, name) ? snapshot[name] : undefined);

const findRequester = (
  requesters: object | undefined,
  name: BrowserPermissionName,
): PermissionRequester | undefined =>
  requesters && hasOwn(requesters, name)
    ? (requesters as Record<string, PermissionRequester | undefined>)[name]
    : undefined;

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item, index) => item === b[index]);

const waitFor = (condition: () => boolean, options: WaitOptions = {}): Promise<void> => {
  const { signal: abortSignal } = options;
  if (abortSignal?.aborted) return Promise.reject(abortSignal.reason);
  if (condition()) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      stop();
      abortSignal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(abortSignal?.reason);
    };
    abortSignal?.addEventListener("abort", onAbort, { once: true });
    const stop = effect(() => {
      if (!condition()) return;
      cleanup();
      resolve();
    });
  });
};

/**
 * Creates a browser permissions store whose state lives in a Preact signal.
 *
 * The returned store IS a `ReadonlySignal<PermissionsSnapshot>`: bind it, or the
 * derived signals it exposes (`stateOf`, `grantedOf`, `notGranted$`, ...), directly
 * in JSX for zero re-render updates. `track` seeds the state from storage and then
 * queries the Permissions API, `request` asks the user through a requester, and the
 * `when*` methods wait for a condition.
 */
export const createPermissionsStore = (
  options: CreatePermissionsStoreOptions = {},
): PermissionsStore => {
  const storage = resolvePermissionsStorage(options.storage);
  const isSupported =
    typeof navigator !== "undefined" && typeof navigator.permissions?.query === "function";

  const state = signal<PermissionsSnapshot>({});
  const initialized = signal(false);
  const tracked = signal<readonly BrowserPermissionName[]>([]);

  const statuses = new Map<BrowserPermissionName, TrackedStatus>();
  const inFlight = new Map<BrowserPermissionName, Promise<PermissionState>>();
  let generation = 0;

  const write = (updates: Updates): void => {
    const prev = state.peek();
    const changed = Object.keys(updates).filter((name) => readState(prev, name) !== updates[name]);
    if (changed.length === 0) return;
    const next: Updates = { ...(prev as Updates) };
    for (const name of changed) next[name] = updates[name]!;
    state.value = next;
    storage?.set({ ...(storage.get() ?? {}), ...next });
  };

  const stableList = (
    predicate: (permission: PermissionState) => boolean,
  ): ReadonlySignal<readonly BrowserPermissionName[]> => {
    let previous: readonly BrowserPermissionName[] = [];
    return computed(() => {
      const snapshot = state.value;
      const next = Object.keys(snapshot).filter((name) => predicate(snapshot[name]!));
      if (!sameList(previous, next)) previous = next;
      return previous;
    });
  };

  const notGranted$ = stableList((permission) => permission !== "granted");
  const denied$ = stableList((permission) => permission === "denied");

  const cached = <T>(
    cache: Map<BrowserPermissionName, T>,
    name: BrowserPermissionName,
    create: () => T,
  ): T => {
    let value = cache.get(name);
    if (value === undefined) {
      value = create();
      cache.set(name, value);
    }
    return value;
  };

  const stateCache = new Map<BrowserPermissionName, ReadonlySignal<PermissionState | undefined>>();
  const grantedCache = new Map<BrowserPermissionName, ReadonlySignal<boolean>>();
  const deniedCache = new Map<BrowserPermissionName, ReadonlySignal<boolean>>();

  const stateOf = (name: BrowserPermissionName) =>
    cached(stateCache, name, () => computed(() => readState(state.value, name)));
  const grantedOf = (name: BrowserPermissionName) =>
    cached(grantedCache, name, () => computed(() => stateOf(name).value === "granted"));
  const deniedOf = (name: BrowserPermissionName) =>
    cached(deniedCache, name, () => computed(() => stateOf(name).value === "denied"));

  const currentOrPrompt = (name: BrowserPermissionName): PermissionState =>
    readState(state.peek(), name) ?? "prompt";

  const query = (name: BrowserPermissionName): Promise<PermissionState> => {
    if (!isSupported) return Promise.resolve(currentOrPrompt(name));
    const live = statuses.get(name);
    if (live) return Promise.resolve(live.status.state);
    const pending = inFlight.get(name);
    if (pending) return pending;

    const startedAt = generation;
    const settle = () => {
      if (inFlight.get(name) === promise) inFlight.delete(name);
    };
    const promise: Promise<PermissionState> = navigator.permissions
      .query({ name: name as PermissionName })
      .then(
        (status) => {
          settle();
          if (startedAt === generation) {
            const listener = () => write({ [name]: status.state });
            status.addEventListener("change", listener);
            statuses.set(name, { status, listener });
          }
          write({ [name]: status.state });
          return status.state;
        },
        () => {
          settle();
          return currentOrPrompt(name);
        },
      );
    inFlight.set(name, promise);
    return promise;
  };

  const track = async (names: readonly BrowserPermissionName[]): Promise<void> => {
    const unique = [...new Set(names)];
    const stored = storage?.get() ?? {};
    batch(() => {
      const known = tracked.peek();
      const added = unique.filter((name) => !known.includes(name));
      if (added.length > 0) tracked.value = [...known, ...added];
      const snapshot = state.peek();
      const seeds: Updates = {};
      for (const name of unique) {
        if (!hasOwn(snapshot, name)) {
          seeds[name] = (hasOwn(stored, name) ? stored[name] : undefined) ?? "prompt";
        }
      }
      write(seeds);
    });
    if (isSupported) await Promise.allSettled(unique.map(query));
    initialized.value = true;
  };

  const request = async (name: BrowserPermissionName): Promise<boolean> => {
    const requester =
      findRequester(options.requesters, name) ?? findRequester(builtInRequesters, name);
    if (!requester) return (await query(name)) === "granted";
    const result = await requester();
    const permission: PermissionState =
      result === true ? "granted" : result === false ? "denied" : result;
    write({ [name]: permission });
    return permission === "granted";
  };

  const dispose = (): void => {
    generation++;
    for (const { status, listener } of statuses.values()) {
      status.removeEventListener("change", listener);
    }
    statuses.clear();
    inFlight.clear();
  };

  return Object.assign(state, {
    isSupported,
    initialized$: computed(() => initialized.value),
    tracked$: computed(() => tracked.value),
    notGranted$,
    denied$,
    stateOf,
    grantedOf,
    deniedOf,
    getState: () => state.peek(),
    track,
    query,
    request,
    whenGranted: (name: BrowserPermissionName, waitOptions?: WaitOptions) =>
      waitFor(() => grantedOf(name).value, waitOptions),
    whenDenied: (name: BrowserPermissionName, waitOptions?: WaitOptions) =>
      waitFor(() => deniedOf(name).value, waitOptions),
    whenInitialized: (waitOptions?: WaitOptions) => waitFor(() => initialized.value, waitOptions),
    dispose,
  }) as PermissionsStore;
};
