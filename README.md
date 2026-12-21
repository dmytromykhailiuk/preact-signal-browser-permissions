# @dmytromykhailiuk/preact-signal-browser-permissions

Browser permissions on [Preact signals](https://preactjs.com/guide/v10/signals/): a store that **is** a `ReadonlySignal` of permission states, which tracks, queries, requests and waits for camera, microphone, geolocation, notifications or any other permission, with the last known states persisted through [`@dmytromykhailiuk/typed-local-storage`](https://github.com/dmytromykhailiuk/typed-local-storage). Framework-agnostic, zero re-render.

> **Docs:** the full documentation lives in [`index.html`](https://dmytromykhailiuk.github.io/preact-signal-browser-permissions/). This README is the short form.

**Why this exists.** The Permissions API is asynchronous, event-based and unevenly supported, and asking for a permission goes through a different API for each kind (`getUserMedia`, `getCurrentPosition`, `Notification.requestPermission`). This package hides all of that behind one signal: every permission state lives in a snapshot you bind directly in JSX, `change` events update it in place, requesting is one call, and the last known states survive a reload, so the UI does not flash `"prompt"` before the browser answers.

- The store extends `ReadonlySignal<PermissionsSnapshot>`: bind it, or the derived signals it exposes (`stateOf`, `grantedOf`, `notGranted$`, ...), directly in JSX.
- `track(names)` seeds states from storage, then queries the Permissions API and follows its `change` events.
- `request(name)` asks the user through a built-in requester (camera, microphone, geolocation, notifications) or your own for any other permission.
- `whenGranted` / `whenDenied` / `whenInitialized` return promises, cancellable with an `AbortSignal`.
- Graceful where the Permissions API is missing or rejects a name: nothing throws, states fall back to the last known value or `"prompt"`.

## Install

```sh
npm install @dmytromykhailiuk/preact-signal-browser-permissions @preact/signals-core @dmytromykhailiuk/typed-local-storage
```

The peer dependencies are `@preact/signals-core` and `@dmytromykhailiuk/typed-local-storage`. In a Preact app you will normally have `@preact/signals` installed instead: it re-exports the same signal primitives from `@preact/signals-core`, so the store binds directly in Preact JSX. Outside Preact (vanilla TS, workers, tests) the package works with `@preact/signals-core` alone.

## Quick start

```tsx
import { Show } from "@preact/signals/utils";
import { createPermissionsStore } from "@dmytromykhailiuk/preact-signal-browser-permissions";

const permissions = createPermissionsStore();
permissions.track(["camera", "microphone"]);

const camera$ = permissions.stateOf("camera");
const cameraDenied$ = permissions.deniedOf("camera");

function CameraAccess() {
  return (
    <div>
      <p>Camera: {camera$}</p>
      <button onClick={() => permissions.request("camera")}>Allow camera</button>
      <Show when={cameraDenied$}>
        <p>The camera is blocked. Enable it in the browser's site settings.</p>
      </Show>
    </div>
  );
}
```

`track` seeds the states, the Permissions API answers, `request` asks the user, and every change flows through the signal to the bound DOM nodes. `CameraAccess` mounts once and never re-renders.

## The signal rules

1. **The store is a `ReadonlySignal<PermissionsSnapshot>`.** Read `store.value` only inside `computed`/`effect`/other reactive callbacks; bind the store or its derived signals directly to JSX.
2. **`getState()` (and `peek()`) are non-reactive.** Use them in event handlers and effects when you need the current states without subscribing.
3. **Derived signals are cached.** `stateOf(name)`, `grantedOf(name)` and `deniedOf(name)` return the same signal instance per name, so calling them in a component body is cheap and stable.
4. **Writes happen only on change.** An unchanged state keeps the same snapshot reference; `notGranted$` and `denied$` keep the same array reference while their contents are equal. Subscribers fire only when something really changed.

```ts
import { effect } from "@preact/signals-core";

const dispose = effect(() => {
  console.log("permissions changed:", permissions.value);
});
```

## `createPermissionsStore`

```ts
const permissions = createPermissionsStore({
  storage: myStorage,           // a PermissionsStorage, or false; default: the shared "__PERMISSIONS__" storage
  requesters: {                 // custom requesters, used by request(name) before the built-in ones
    "clipboard-read": async () => {
      await navigator.clipboard.readText();
      return true;
    },
  },
});
```

| Option | Meaning |
| --- | --- |
| `storage` | Where the last known states are persisted. Omit it for the shared default storage (key `__PERMISSIONS__`), pass your own `PermissionsStorage`, or `false` to disable persistence. |
| `requesters` | Per-permission request functions. They override the built-in ones and add requesting for any other permission. |

## Store API

| Member | Meaning |
| --- | --- |
| `store.value` | The `PermissionsSnapshot` (`{ [name]: PermissionState }`). Reactive: read it inside `computed`/`effect`. |
| `store.getState()` / `store.peek()` | The current snapshot without subscribing. |
| `isSupported: boolean` | Whether `navigator.permissions.query` was available when the store was created. |
| `initialized$: ReadonlySignal<boolean>` | `true` once the first `track` call has settled; stays `true`. |
| `tracked$: ReadonlySignal<readonly BrowserPermissionName[]>` | Every name passed to `track`, deduplicated, in first-tracked order. |
| `notGranted$: ReadonlySignal<readonly BrowserPermissionName[]>` | Names in the snapshot whose state is not `"granted"`. |
| `denied$: ReadonlySignal<readonly BrowserPermissionName[]>` | Names in the snapshot whose state is `"denied"`. |
| `stateOf(name): ReadonlySignal<PermissionState \| undefined>` | The state of one permission; `undefined` until it is known. |
| `grantedOf(name)` / `deniedOf(name): ReadonlySignal<boolean>` | Whether one permission is granted / denied. Cached per name. |
| `track(names): Promise<void>` | Starts tracking names (see below). |
| `query(name): Promise<PermissionState>` | Queries one permission and follows its `change` events. |
| `request(name): Promise<boolean>` | Asks the user; resolves to whether the permission is now granted. |
| `whenGranted(name, options?)` / `whenDenied(name, options?): Promise<void>` | Resolves when the permission becomes granted / denied. |
| `whenInitialized(options?): Promise<void>` | Resolves when `initialized$` becomes `true`. |
| `dispose(): void` | Removes every `change` listener and forgets the permission statuses. |

## `track` and `query`

```ts
await permissions.track(["camera", "microphone", "geolocation", "notifications"]);
permissions.getState(); // { camera: "granted", microphone: "prompt", ... }
```

`track(names)`:

- deduplicates the names and appends the new ones to `tracked$`;
- seeds every name missing from the snapshot with its stored value, or `"prompt"`, in one batched write;
- queries every name through the Permissions API (in parallel; a rejected name does not fail the others), then sets `initialized$` to `true`;
- when the Permissions API is not supported, only seeds and sets `initialized$`.

`query(name)` calls `navigator.permissions.query({ name })` and subscribes to the status's `change` event, so later changes (e.g. the user flips a setting) update the store in place. Concurrent calls share one request; once a live status exists, its state is returned without a new query. When the browser rejects the name, nothing is attached, the state is kept, and the call resolves to the current state or `"prompt"`; a later call retries. When the API is not supported, it resolves to the current state or `"prompt"` without writing.

## `request` and requesters

```ts
const granted = await permissions.request("camera"); // true | false
```

`request(name)` picks `options.requesters[name]`, then the built-in requester for the name. The result is written to the store: `true` becomes `"granted"`, `false` becomes `"denied"`, a `PermissionState` is used as is. Without any requester it falls back to `query(name)` and forces nothing. A requester that throws rejects `request()` and leaves the state unchanged.

Built-in requesters (also exported one by one, and together as `builtInRequesters`):

| Requester | How it asks | Result |
| --- | --- | --- |
| `requestCamera` | `getUserMedia({ video: true })`, tracks stopped right away | `"granted"`; `NotAllowedError`/`SecurityError` give `"denied"`; other errors are rethrown; no `getUserMedia` gives `"denied"` |
| `requestMicrophone` | `getUserMedia({ audio: true })`, tracks stopped right away | same as the camera |
| `requestGeolocation` | `getCurrentPosition(..., { maximumAge: Infinity })` | `"granted"`, also on an unavailable position or a timeout; `PERMISSION_DENIED` gives `"denied"`; no `navigator.geolocation` gives `"denied"` |
| `requestNotifications` | `Notification.requestPermission()` | the result, `"default"` mapped to `"prompt"`; no `Notification` gives `"denied"` |

A custom requester is any `() => Promise<PermissionState | boolean>`:

```ts
import type { PermissionRequester } from "@dmytromykhailiuk/preact-signal-browser-permissions";

const requestClipboardRead: PermissionRequester = async () => {
  try {
    await navigator.clipboard.readText();
    return true;
  } catch {
    return false;
  }
};

const permissions = createPermissionsStore({
  requesters: { "clipboard-read": requestClipboardRead },
});
```

## Waiting

```ts
const controller = new AbortController();

await permissions.whenInitialized();
await permissions.whenGranted("camera", { signal: controller.signal });
startVideoCall();
```

The `when*` methods resolve right away when the condition already holds, otherwise as soon as it does. Aborting the `signal`, before or during the wait, rejects with `signal.reason` and stops watching.

## Persistence

Every state change is written to storage, merged with what is already stored, so several stores sharing one storage never wipe each other's entries. Storage is read only by `track`, to seed names the snapshot does not know yet.

- **Default:** a store created without `storage` uses `getDefaultPermissionsStorage()`, one module-wide `typed-local-storage` instance under the `__PERMISSIONS__` key, shared by every such store.
- **Your own storage:** any `PermissionsStorage` (`get()` / `set(value)`). A `typed-local-storage` instance fits as is, so its groups work too:

  ```ts
  import { createLocalStorage, createLocalStoragesGroup } from "@dmytromykhailiuk/typed-local-storage";

  const userScoped = createLocalStoragesGroup("app:user-scoped");

  const permissionsStorage = createLocalStorage<Record<string, PermissionState>>("app:permissions", {
    initialValue: {},
    groups: [userScoped],
  });

  const permissions = createPermissionsStore({ storage: permissionsStorage });

  userScoped.clear(); // on logout: the stored permission states are reset to {}
  ```

- **No persistence:** `createPermissionsStore({ storage: false })`.

## Browser support

The Permissions API is not uniform across browsers, and the store is built to degrade quietly:

- **Firefox** rejects `navigator.permissions.query({ name: "camera" })` (and `"microphone"`) with a `TypeError`. `query` catches it, keeps the stored or `"prompt"` state, and `request("camera")` still works through `getUserMedia` and writes the real result.
- **Safari** supports only part of the Permissions API: some names reject, and `change` events are not fired for every permission. States obtained through `request` are always written.
- **No Permissions API** (older browsers, some webviews, SSR): `isSupported` is `false`, `track` only seeds from storage, `query` returns the known state or `"prompt"`, and `request` keeps working through requesters.
- Requesters need a secure context (HTTPS or localhost), and most browsers show a prompt only in response to a user gesture, so call `request` from an event handler.

## TypeScript

Permission names are typed as `BrowserPermissionName`: every DOM `PermissionName`, `"camera"`, `"microphone"`, `"geolocation"`, `"notifications"`, plus any string for names your TypeScript lib does not know yet. The package ships `.d.ts` for ESM and `.d.cts` for CJS. Requires TypeScript 5+.

```ts
import type {
  BrowserPermissionName, PermissionsSnapshot, PermissionsStore, CreatePermissionsStoreOptions,
  PermissionRequester, PermissionRequesters, PermissionsStorage, WaitOptions,
} from "@dmytromykhailiuk/preact-signal-browser-permissions";
```

## Exports

- Functions: `createPermissionsStore`, `getDefaultPermissionsStorage`, `requestCamera`, `requestMicrophone`, `requestGeolocation`, `requestNotifications`
- Constants: `builtInRequesters`
- Types: `BrowserPermissionName`, `PermissionsSnapshot`, `PermissionsStore`, `CreatePermissionsStoreOptions`, `PermissionRequester`, `PermissionRequesters`, `PermissionsStorage`, `WaitOptions`

## License

MIT © Dmytro Mykhailiuk
