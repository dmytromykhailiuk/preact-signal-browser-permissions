import { afterEach, describe, expect, it, vi } from "vitest";
import { createPermissionsStore, getDefaultPermissionsStorage } from "../src";

class FakeStatus extends EventTarget {
  constructor(public state: PermissionState) {
    super();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("persistence", () => {
  it("uses the __PERMISSIONS__ localStorage key by default and seeds track from it", async () => {
    localStorage.setItem("__PERMISSIONS__", JSON.stringify({ camera: "granted" }));
    vi.stubGlobal("navigator", {});
    const store = createPermissionsStore();
    await store.track(["camera", "microphone"]);
    expect(store.value).toEqual({ camera: "granted", microphone: "prompt" });
    expect(JSON.parse(localStorage.getItem("__PERMISSIONS__")!)).toEqual({
      camera: "granted",
      microphone: "prompt",
    });
  });

  it("creates the default storage once per module and reuses it", () => {
    expect(getDefaultPermissionsStorage()).toBe(getDefaultPermissionsStorage());
    expect(() => {
      createPermissionsStore();
      createPermissionsStore();
    }).not.toThrow();
  });

  it("merges writes of stores sharing the default storage", async () => {
    vi.stubGlobal("navigator", {
      permissions: { query: async () => new FakeStatus("denied") },
    });
    localStorage.setItem("__PERMISSIONS__", JSON.stringify({ midi: "granted" }));
    const first = createPermissionsStore();
    const second = createPermissionsStore();
    await first.track(["geolocation"]);
    await second.track(["notifications"]);
    expect(getDefaultPermissionsStorage().get()).toEqual({
      midi: "granted",
      geolocation: "denied",
      notifications: "denied",
    });
  });

  it("storage: false neither reads nor writes localStorage", async () => {
    localStorage.setItem("__PERMISSIONS__", JSON.stringify({ camera: "granted" }));
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    vi.stubGlobal("navigator", {});
    const store = createPermissionsStore({ storage: false });
    await store.track(["camera"]);
    expect(store.value).toEqual({ camera: "prompt" });
    expect(getItem).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it("accepts a typed-local-storage instance with groups", async () => {
    const { createLocalStorage, createLocalStoragesGroup } = await import(
      "@dmytromykhailiuk/typed-local-storage"
    );
    const group = createLocalStoragesGroup("__TEST_GROUP__");
    const storage = createLocalStorage<Record<string, PermissionState>>("__TEST_PERMISSIONS__", {
      initialValue: {},
      groups: [group],
    });
    vi.stubGlobal("navigator", {});
    const store = createPermissionsStore({
      storage,
      requesters: { camera: async () => true },
    });
    await store.request("camera");
    expect(storage.get()).toEqual({ camera: "granted" });
    group.clear();
    expect(storage.get()).toEqual({});
  });
});
