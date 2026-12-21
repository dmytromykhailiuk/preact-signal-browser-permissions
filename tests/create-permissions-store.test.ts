import { afterEach, describe, expect, it, vi } from "vitest";
import { type PermissionsStorage, createPermissionsStore } from "../src";

const effectDisposers = vi.hoisted(() => [] as Array<ReturnType<typeof vi.fn>>);

vi.mock("@preact/signals-core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@preact/signals-core")>();
  return {
    ...actual,
    effect: (fn: Parameters<typeof actual.effect>[0]) => {
      const dispose = vi.fn(actual.effect(fn));
      effectDisposers.push(dispose);
      return dispose;
    },
  };
});

class FakeStatus extends EventTarget {
  constructor(public state: PermissionState) {
    super();
  }

  change(state: PermissionState) {
    this.state = state;
    this.dispatchEvent(new Event("change"));
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const stubPermissions = (query: (descriptor: { name: string }) => Promise<FakeStatus>) => {
  const mock = vi.fn(query);
  vi.stubGlobal("navigator", { permissions: { query: mock } });
  return mock;
};

const stubStatuses = (states: Record<string, PermissionState>) => {
  const statuses: Record<string, FakeStatus> = {};
  const query = stubPermissions(async ({ name }) => {
    if (!Object.prototype.hasOwnProperty.call(states, name))
      throw new TypeError(`'${name}' is not a valid permission name`);
    statuses[name] ??= new FakeStatus(states[name]!);
    return statuses[name]!;
  });
  return { query, statuses };
};

const memoryStorage = (initial?: Record<string, PermissionState>) => {
  let value = initial;
  const storage = {
    get: vi.fn(() => value),
    set: vi.fn((next: Record<string, PermissionState>) => {
      value = next;
    }),
  } satisfies PermissionsStorage;
  return storage;
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  effectDisposers.length = 0;
});

describe("createPermissionsStore", () => {
  it("is a signal holding an empty snapshot before tracking", () => {
    stubStatuses({});
    const store = createPermissionsStore({ storage: false });
    expect(store.value).toEqual({});
    expect(store.peek()).toBe(store.getState());
    expect(store.isSupported).toBe(true);
    expect(store.initialized$.value).toBe(false);
    expect(store.tracked$.value).toEqual([]);
  });

  it("reports isSupported false when navigator.permissions.query is missing", () => {
    vi.stubGlobal("navigator", {});
    expect(createPermissionsStore({ storage: false }).isSupported).toBe(false);
    vi.stubGlobal("navigator", { permissions: {} });
    expect(createPermissionsStore({ storage: false }).isSupported).toBe(false);
  });
});

describe("track", () => {
  it("seeds missing names from storage or prompt in one write, then the query result overrides them", async () => {
    const gate = deferred<FakeStatus>();
    stubPermissions(({ name }) =>
      name === "camera" ? gate.promise : Promise.resolve(new FakeStatus("prompt")),
    );
    const storage = memoryStorage({ camera: "granted" });
    const store = createPermissionsStore({ storage });
    const listener = vi.fn();
    store.subscribe(listener);
    listener.mockClear();

    const tracking = store.track(["camera", "microphone"]);
    expect(store.value).toEqual({ camera: "granted", microphone: "prompt" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.set).toHaveBeenCalledTimes(1);

    gate.resolve(new FakeStatus("denied"));
    await tracking;
    expect(store.value).toEqual({ camera: "denied", microphone: "prompt" });
    expect(storage.get()).toEqual({ camera: "denied", microphone: "prompt" });
  });

  it("does not reseed names that already have a state", async () => {
    stubStatuses({ camera: "granted" });
    const storage = memoryStorage();
    const store = createPermissionsStore({ storage });
    await store.track(["camera"]);
    expect(store.value.camera).toBe("granted");

    storage.set({ camera: "denied" });
    const writes = storage.set.mock.calls.length;
    await store.track(["camera"]);
    expect(store.value.camera).toBe("granted");
    expect(storage.set).toHaveBeenCalledTimes(writes);
  });

  it("dedupes names in one call and across calls", async () => {
    const { query } = stubStatuses({ camera: "prompt", microphone: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera", "camera", "microphone"]);
    expect(query).toHaveBeenCalledTimes(2);
    await store.track(["microphone", "camera"]);
    expect(store.tracked$.value).toEqual(["camera", "microphone"]);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("appends new names to tracked$ in call order", async () => {
    stubStatuses({ camera: "prompt", geolocation: "prompt", notifications: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    await store.track(["notifications", "camera", "geolocation"]);
    expect(store.tracked$.value).toEqual(["camera", "notifications", "geolocation"]);
  });

  it("sets initialized$ only after every query settles, including rejected ones", async () => {
    const camera = deferred<FakeStatus>();
    const microphone = deferred<FakeStatus>();
    stubPermissions(({ name }) => (name === "camera" ? camera.promise : microphone.promise));
    const store = createPermissionsStore({ storage: false });
    const tracking = store.track(["camera", "microphone"]);

    camera.resolve(new FakeStatus("granted"));
    await flush();
    expect(store.initialized$.value).toBe(false);

    microphone.reject(new TypeError("unsupported"));
    await tracking;
    expect(store.initialized$.value).toBe(true);
    expect(store.value).toEqual({ camera: "granted", microphone: "prompt" });
  });

  it("keeps initialized$ true after the first track settles", async () => {
    const gate = deferred<FakeStatus>();
    stubPermissions(({ name }) =>
      name === "camera" ? Promise.resolve(new FakeStatus("prompt")) : gate.promise,
    );
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    const tracking = store.track(["microphone"]);
    expect(store.initialized$.value).toBe(true);
    gate.resolve(new FakeStatus("prompt"));
    await tracking;
    expect(store.initialized$.value).toBe(true);
  });

  it("without the Permissions API seeds the state and initializes without querying", async () => {
    vi.stubGlobal("navigator", {});
    const store = createPermissionsStore({ storage: memoryStorage({ camera: "granted" }) });
    await store.track(["camera", "microphone"]);
    expect(store.value).toEqual({ camera: "granted", microphone: "prompt" });
    expect(store.initialized$.value).toBe(true);
  });
});

describe("query", () => {
  it("updates the state on change events of the PermissionStatus", async () => {
    const { statuses } = stubStatuses({ camera: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);

    statuses.camera!.change("granted");
    expect(store.value.camera).toBe("granted");
    statuses.camera!.change("denied");
    expect(store.stateOf("camera").value).toBe("denied");
  });

  it("subscribes with addEventListener, not onchange", async () => {
    const { statuses } = stubStatuses({ camera: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.query("camera");
    const status = statuses.camera!;
    expect((status as unknown as { onchange?: unknown }).onchange).toBeUndefined();
  });

  it("returns the state of a live status without querying again", async () => {
    const { query, statuses } = stubStatuses({ camera: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.query("camera");
    statuses.camera!.state = "granted";
    await expect(store.query("camera")).resolves.toBe("granted");
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("shares one in-flight promise between concurrent calls", async () => {
    const gate = deferred<FakeStatus>();
    const query = stubPermissions(() => gate.promise);
    const store = createPermissionsStore({ storage: false });
    const first = store.query("camera");
    const second = store.query("camera");
    expect(second).toBe(first);
    gate.resolve(new FakeStatus("granted"));
    await expect(first).resolves.toBe("granted");
    expect(query).toHaveBeenCalledTimes(1);
  });

  it("on rejection keeps the state, returns it or prompt, and lets a later call retry", async () => {
    let fail = true;
    const status = new FakeStatus("granted");
    const query = stubPermissions(async () => {
      if (fail) throw new TypeError("'camera' is not a valid permission name");
      return status;
    });
    const store = createPermissionsStore({
      storage: false,
      requesters: { camera: async () => "denied" },
    });

    await expect(store.query("camera")).resolves.toBe("prompt");
    expect(store.value).toEqual({});

    await store.request("camera");
    await expect(store.query("camera")).resolves.toBe("denied");
    expect(store.value.camera).toBe("denied");

    fail = false;
    await expect(store.query("camera")).resolves.toBe("granted");
    expect(query).toHaveBeenCalledTimes(3);
    status.change("denied");
    expect(store.value.camera).toBe("denied");
  });

  it("attaches exactly one listener when a query succeeds after a rejected one", async () => {
    const status = new FakeStatus("granted");
    const add = vi.spyOn(status, "addEventListener");
    let fail = true;
    stubPermissions(async () => {
      if (fail) throw new TypeError("nope");
      return status;
    });
    const store = createPermissionsStore({ storage: false });
    await store.query("camera");
    expect(add).not.toHaveBeenCalled();
    fail = false;
    await store.query("camera");
    await store.query("camera");
    expect(add).toHaveBeenCalledTimes(1);
    expect(add).toHaveBeenCalledWith("change", expect.any(Function));
  });

  it("without the Permissions API returns the current state or prompt and writes nothing", async () => {
    vi.stubGlobal("navigator", {});
    const storage = memoryStorage();
    const store = createPermissionsStore({ storage, requesters: { camera: async () => true } });
    await expect(store.query("camera")).resolves.toBe("prompt");
    expect(store.value).toEqual({});
    expect(storage.set).not.toHaveBeenCalled();
    await store.request("camera");
    await expect(store.query("camera")).resolves.toBe("granted");
  });
});

describe("request", () => {
  it.each([
    [true, "granted", true],
    [false, "denied", false],
    ["granted", "granted", true],
    ["denied", "denied", false],
    ["prompt", "prompt", false],
  ] as const)("maps a requester result %s to %s", async (result, state, granted) => {
    stubStatuses({});
    const store = createPermissionsStore({
      storage: false,
      requesters: { camera: async () => result },
    });
    await expect(store.request("camera")).resolves.toBe(granted);
    expect(store.value.camera).toBe(state);
  });

  it("prefers a custom requester over the built-in one", async () => {
    stubStatuses({});
    const getUserMedia = vi.fn();
    vi.stubGlobal("navigator", { permissions: { query: vi.fn() }, mediaDevices: { getUserMedia } });
    const custom = vi.fn(async () => true);
    const store = createPermissionsStore({ storage: false, requesters: { camera: custom } });
    await store.request("camera");
    expect(custom).toHaveBeenCalledTimes(1);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("supports a custom requester for any permission name", async () => {
    stubStatuses({});
    const store = createPermissionsStore({
      storage: false,
      requesters: { "clipboard-read": async () => "granted" },
    });
    await expect(store.request("clipboard-read")).resolves.toBe(true);
    expect(store.grantedOf("clipboard-read").value).toBe(true);
  });

  it("falls back to the built-in requester", async () => {
    vi.stubGlobal("Notification", { requestPermission: async () => "granted" });
    stubStatuses({});
    const store = createPermissionsStore({ storage: false });
    await expect(store.request("notifications")).resolves.toBe(true);
    expect(store.value.notifications).toBe("granted");
  });

  it("rejects and leaves the state unchanged when the requester throws", async () => {
    stubStatuses({ camera: "prompt" });
    const error = new Error("device busy");
    const store = createPermissionsStore({
      storage: false,
      requesters: {
        camera: async () => {
          throw error;
        },
      },
    });
    await store.track(["camera"]);
    const before = store.value;
    await expect(store.request("camera")).rejects.toBe(error);
    expect(store.value).toBe(before);
  });

  it("without a requester queries and returns whether the state is granted, forcing nothing", async () => {
    const { query } = stubStatuses({ "persistent-storage": "granted", midi: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await expect(store.request("persistent-storage")).resolves.toBe(true);
    await expect(store.request("midi")).resolves.toBe(false);
    expect(query).toHaveBeenCalledTimes(2);
    expect(store.value).toEqual({ "persistent-storage": "granted", midi: "prompt" });
  });

  it("does not treat Object.prototype members as requesters", async () => {
    stubStatuses({});
    const store = createPermissionsStore({ storage: false });
    await expect(store.request("toString")).resolves.toBe(false);
    expect(store.value).toEqual({});
  });
});

describe("logging", () => {
  it("never writes to the console from the store", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    vi.stubGlobal("navigator", {});
    const unsupported = createPermissionsStore({ storage: false });
    await unsupported.track(["camera"]);
    await unsupported.query("camera");

    stubPermissions(() => Promise.reject(new TypeError("nope")));
    const rejecting = createPermissionsStore({
      storage: false,
      requesters: {
        camera: async () => {
          throw new Error("device busy");
        },
      },
    });
    await rejecting.track(["microphone"]);
    await expect(rejecting.request("camera")).rejects.toThrow("device busy");
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});

describe("writes", () => {
  it("does not write or notify when the value is unchanged", async () => {
    const { statuses } = stubStatuses({ camera: "granted" });
    const storage = memoryStorage();
    const store = createPermissionsStore({ storage, requesters: { camera: async () => true } });
    await store.track(["camera"]);
    const snapshot = store.value;
    const writes = storage.set.mock.calls.length;
    const listener = vi.fn();
    const granted = vi.fn();
    store.subscribe(listener);
    store.grantedOf("camera").subscribe(granted);
    listener.mockClear();
    granted.mockClear();

    await store.request("camera");
    statuses.camera!.change("granted");
    await store.track(["camera"]);

    expect(store.value).toBe(snapshot);
    expect(listener).not.toHaveBeenCalled();
    expect(granted).not.toHaveBeenCalled();
    expect(storage.set).toHaveBeenCalledTimes(writes);
  });

  it("merges each write into the stored value, so two stores do not erase each other", async () => {
    stubStatuses({ camera: "granted", microphone: "denied" });
    const storage = memoryStorage({ geolocation: "granted" });
    const first = createPermissionsStore({ storage });
    const second = createPermissionsStore({ storage });
    await first.track(["camera"]);
    await second.track(["microphone"]);
    expect(storage.get()).toEqual({
      geolocation: "granted",
      camera: "granted",
      microphone: "denied",
    });
    expect(first.value).toEqual({ camera: "granted" });
  });

  it("reads storage only in track", async () => {
    stubStatuses({ camera: "prompt" });
    const storage = memoryStorage();
    const store = createPermissionsStore({ storage, requesters: { camera: async () => true } });
    expect(storage.get).not.toHaveBeenCalled();
    await store.track(["camera"]);
    const reads = storage.get.mock.calls.length;
    await store.query("camera");
    await store.request("camera");
    expect(storage.get.mock.calls.length - reads).toBe(1);
  });
});

describe("derived signals", () => {
  it("returns cached instances per name", () => {
    stubStatuses({});
    const store = createPermissionsStore({ storage: false });
    expect(store.stateOf("camera")).toBe(store.stateOf("camera"));
    expect(store.grantedOf("camera")).toBe(store.grantedOf("camera"));
    expect(store.deniedOf("camera")).toBe(store.deniedOf("camera"));
    expect(store.stateOf("camera")).not.toBe(store.stateOf("microphone"));
  });

  it("stateOf, grantedOf and deniedOf follow the state", async () => {
    stubStatuses({});
    let result: PermissionState = "granted";
    const store = createPermissionsStore({
      storage: false,
      requesters: { camera: async () => result },
    });
    expect(store.stateOf("camera").value).toBeUndefined();
    await store.request("camera");
    expect(store.grantedOf("camera").value).toBe(true);
    expect(store.deniedOf("camera").value).toBe(false);
    result = "denied";
    await store.request("camera");
    expect(store.grantedOf("camera").value).toBe(false);
    expect(store.deniedOf("camera").value).toBe(true);
  });

  it("notGranted$ and denied$ follow insertion order and keep the reference while contents are equal", async () => {
    stubStatuses({ camera: "prompt", microphone: "denied", geolocation: "granted" });
    const store = createPermissionsStore({
      storage: false,
      requesters: { "clipboard-read": async () => "granted" },
    });
    await store.track(["microphone", "camera", "geolocation"]);
    const notGranted = store.notGranted$.value;
    const denied = store.denied$.value;
    expect(notGranted).toEqual(["microphone", "camera"]);
    expect(denied).toEqual(["microphone"]);

    await store.request("clipboard-read");
    expect(store.notGranted$.value).toBe(notGranted);
    expect(store.denied$.value).toBe(denied);
  });

  it("notGranted$ gets a new array when the contents change", async () => {
    const { statuses } = stubStatuses({ camera: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    const before = store.notGranted$.value;
    statuses.camera!.change("granted");
    expect(store.notGranted$.value).not.toBe(before);
    expect(store.notGranted$.value).toEqual([]);
  });
});

describe("waiting", () => {
  it("whenGranted resolves right away when already granted, without an effect", async () => {
    stubStatuses({ camera: "granted" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    effectDisposers.length = 0;
    await expect(store.whenGranted("camera")).resolves.toBeUndefined();
    expect(effectDisposers).toHaveLength(0);
  });

  it("whenGranted resolves later and disposes its effect", async () => {
    const { statuses } = stubStatuses({ camera: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    const resolved = vi.fn();
    void store.whenGranted("camera").then(resolved);
    await flush();
    expect(resolved).not.toHaveBeenCalled();
    expect(effectDisposers).toHaveLength(1);

    statuses.camera!.change("granted");
    await flush();
    expect(resolved).toHaveBeenCalledTimes(1);
    expect(effectDisposers[0]).toHaveBeenCalled();
  });

  it("whenDenied resolves right away and later", async () => {
    const { statuses } = stubStatuses({ camera: "denied", microphone: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera", "microphone"]);
    await expect(store.whenDenied("camera")).resolves.toBeUndefined();
    const waiting = store.whenDenied("microphone");
    statuses.microphone!.change("denied");
    await expect(waiting).resolves.toBeUndefined();
    expect(effectDisposers.at(-1)).toHaveBeenCalled();
  });

  it("whenInitialized resolves after the first track and right away afterwards", async () => {
    const gate = deferred<FakeStatus>();
    stubPermissions(() => gate.promise);
    const store = createPermissionsStore({ storage: false });
    const resolved = vi.fn();
    void store.whenInitialized().then(resolved);
    const tracking = store.track(["camera"]);
    await flush();
    expect(resolved).not.toHaveBeenCalled();
    gate.resolve(new FakeStatus("prompt"));
    await tracking;
    await flush();
    expect(resolved).toHaveBeenCalledTimes(1);
    await expect(store.whenInitialized()).resolves.toBeUndefined();
  });

  it.each(["whenGranted", "whenDenied", "whenInitialized"] as const)(
    "%s rejects with the reason of an already aborted signal",
    async (method) => {
      stubStatuses({});
      const store = createPermissionsStore({ storage: false });
      const controller = new AbortController();
      const reason = new Error("stop");
      controller.abort(reason);
      const wait =
        method === "whenInitialized"
          ? store.whenInitialized({ signal: controller.signal })
          : store[method]("camera", { signal: controller.signal });
      await expect(wait).rejects.toBe(reason);
      expect(effectDisposers).toHaveLength(0);
    },
  );

  it("rejects with the reason when aborted during the wait and disposes the effect", async () => {
    stubStatuses({});
    const store = createPermissionsStore({
      storage: false,
      requesters: { camera: async () => true },
    });
    const controller = new AbortController();
    const reason = new Error("left the page");
    const waiting = store.whenGranted("camera", { signal: controller.signal });
    expect(effectDisposers).toHaveLength(1);
    controller.abort(reason);
    await expect(waiting).rejects.toBe(reason);
    expect(effectDisposers[0]).toHaveBeenCalled();
    await store.request("camera");
  });

  it("removes the abort listener once resolved", async () => {
    stubStatuses({});
    const store = createPermissionsStore({
      storage: false,
      requesters: { camera: async () => true },
    });
    const controller = new AbortController();
    const remove = vi.spyOn(controller.signal, "removeEventListener");
    const waiting = store.whenGranted("camera", { signal: controller.signal });
    await store.request("camera");
    await expect(waiting).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});

describe("dispose", () => {
  it("removes every change listener and forgets the statuses", async () => {
    const { query, statuses } = stubStatuses({ camera: "prompt", microphone: "prompt" });
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera", "microphone"]);
    const removeCamera = vi.spyOn(statuses.camera!, "removeEventListener");
    const removeMicrophone = vi.spyOn(statuses.microphone!, "removeEventListener");

    store.dispose();
    expect(removeCamera).toHaveBeenCalledWith("change", expect.any(Function));
    expect(removeMicrophone).toHaveBeenCalledWith("change", expect.any(Function));

    statuses.camera!.change("granted");
    expect(store.value.camera).toBe("prompt");

    await store.query("camera");
    expect(query).toHaveBeenCalledTimes(3);
    expect(store.value.camera).toBe("granted");
  });

  it("does not attach a listener for a query that settles after dispose", async () => {
    const gate = deferred<FakeStatus>();
    stubPermissions(() => gate.promise);
    const store = createPermissionsStore({ storage: false });
    const pending = store.query("camera");
    store.dispose();
    const status = new FakeStatus("prompt");
    const add = vi.spyOn(status, "addEventListener");
    gate.resolve(status);
    await pending;
    expect(add).not.toHaveBeenCalled();
  });
});
