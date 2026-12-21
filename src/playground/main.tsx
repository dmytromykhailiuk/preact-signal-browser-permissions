import { createPermissionsStore } from "../index";
import { computed, signal, useComputed } from "@preact/signals";
import { For, Show } from "@preact/signals/utils";
import { render } from "preact";

interface LogEntry {
  id: number;
  text: string;
}

const store = createPermissionsStore({
  requesters: {
    "clipboard-read": async () => {
      try {
        await navigator.clipboard.readText();
        return "granted";
      } catch {
        return "denied";
      }
    },
  },
});

const log = signal<readonly LogEntry[]>([]);
let nextId = 0;
const addLog = (text: string) => {
  const time = new Date().toLocaleTimeString();
  log.value = [{ id: nextId++, text: `${time}  ${text}` }, ...log.peek()].slice(0, 50);
};

store.track(["camera", "microphone", "geolocation", "notifications"]);

const notGrantedText = computed(() => store.notGranted$.value.join(", ") || "none");
const deniedText = computed(() => store.denied$.value.join(", ") || "none");
const initializedText = computed(() => (store.initialized$.value ? "initialized" : "initializing…"));
const initializedClass = computed(() => (store.initialized$.value ? "badge ok" : "badge"));

const request = (name: string) => {
  store
    .request(name)
    .then((granted) => addLog(`request(${name}) -> ${granted ? "granted" : "not granted"}`))
    .catch((error: unknown) => addLog(`request(${name}) failed: ${String(error)}`));
};

const waitForCamera = () => {
  addLog("waiting for camera…");
  store
    .whenGranted("camera")
    .then(() => addLog("camera is granted"))
    .catch((error: unknown) => addLog(`whenGranted(camera) failed: ${String(error)}`));
};

const trackClipboard = () => {
  store.track(["clipboard-read"]).catch((error: unknown) => addLog(`track failed: ${String(error)}`));
};

function Row({ name }: { name: string }) {
  const state = useComputed(() => store.stateOf(name).value ?? "unknown");
  const stateClass = useComputed(() => `state ${store.stateOf(name).value ?? "unknown"}`);
  const denied = store.deniedOf(name);
  return (
    <li>
      <div class="row">
        <strong>{name}</strong>
        <span class={stateClass}>{state}</span>
        <button type="button" class="primary" onClick={() => request(name)}>
          Request
        </button>
      </div>
      <Show when={denied}>
        <p class="denied-hint">
          {name} is blocked: re-enable it in the browser's site settings, then reload.
        </p>
      </Show>
    </li>
  );
}

function App() {
  return (
    <div class="layout">
      <h1>preact-signal-browser-permissions playground</h1>
      <p class="hint">
        Every value below is bound to a signal; the components render once and never re-render.
      </p>

      <section class="card">
        <h2>
          Permissions <span class={initializedClass}>{initializedText}</span>
        </h2>
        <ul class="perms">
          <For each={store.tracked$} fallback={<li class="empty">nothing tracked</li>}>
            {(name) => <Row name={name} />}
          </For>
        </ul>
        <p>Not granted: {notGrantedText}</p>
        <p>Denied: {deniedText}</p>
      </section>

      <section class="card">
        <h2>Custom requester</h2>
        <p class="empty">
          <code>clipboard-read</code> uses a custom requester built on{" "}
          <code>navigator.clipboard.readText</code>.
        </p>
        <div class="actions">
          <button type="button" onClick={trackClipboard}>
            Track clipboard-read
          </button>
        </div>
      </section>

      <section class="card">
        <h2>Wait for camera</h2>
        <div class="actions">
          <button type="button" onClick={waitForCamera}>
            whenGranted("camera")
          </button>
        </div>
      </section>

      <section class="card log">
        <h2>Event log</h2>
        <ul class="events">
          <For each={log} fallback={<li class="empty">no events yet</li>}>
            {(entry) => <li>{entry.text}</li>}
          </For>
        </ul>
      </section>
    </div>
  );
}

const root = document.getElementById("app");
if (root) render(<App />, root);
