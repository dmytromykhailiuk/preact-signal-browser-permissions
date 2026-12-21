import type { LocalStorage } from "@dmytromykhailiuk/typed-local-storage";
import type { ReadonlySignal } from "@preact/signals-core";
import { describe, expectTypeOf, it } from "vitest";
import {
  type BrowserPermissionName,
  type CreatePermissionsStoreOptions,
  type PermissionRequester,
  type PermissionRequesters,
  type PermissionsSnapshot,
  type PermissionsStorage,
  type PermissionsStore,
  type WaitOptions,
  builtInRequesters,
  createPermissionsStore,
  getDefaultPermissionsStorage,
  requestCamera,
} from "../src";

describe("type-level behavior", () => {
  it("the store is a readonly signal of the snapshot", () => {
    expectTypeOf(createPermissionsStore).returns.toEqualTypeOf<PermissionsStore>();
    expectTypeOf<PermissionsStore>().toMatchTypeOf<ReadonlySignal<PermissionsSnapshot>>();
    expectTypeOf<PermissionsStore["value"]>().toEqualTypeOf<PermissionsSnapshot>();
  });

  it("snapshot entries are optional permission states", () => {
    expectTypeOf<PermissionsSnapshot["camera"]>().toEqualTypeOf<PermissionState | undefined>();
    expectTypeOf<PermissionsSnapshot>().toEqualTypeOf<
      Readonly<Partial<Record<BrowserPermissionName, PermissionState>>>
    >();
  });

  it("permission names accept the known names and any string", () => {
    expectTypeOf<"camera">().toMatchTypeOf<BrowserPermissionName>();
    expectTypeOf<"notifications">().toMatchTypeOf<BrowserPermissionName>();
    expectTypeOf<PermissionName>().toMatchTypeOf<BrowserPermissionName>();
    expectTypeOf<"clipboard-read">().toMatchTypeOf<BrowserPermissionName>();
  });

  it("requesters resolve to a state or a boolean", () => {
    expectTypeOf<PermissionRequester>().returns.toEqualTypeOf<Promise<PermissionState | boolean>>();
    expectTypeOf(requestCamera).toEqualTypeOf<PermissionRequester>();
    expectTypeOf(builtInRequesters.geolocation).toEqualTypeOf<PermissionRequester>();
    expectTypeOf<PermissionRequesters["camera"]>().toEqualTypeOf<PermissionRequester | undefined>();
  });

  it("options accept a storage, false or a typed-local-storage instance", () => {
    expectTypeOf<CreatePermissionsStoreOptions["storage"]>().toEqualTypeOf<
      PermissionsStorage | false | undefined
    >();
    expectTypeOf<
      LocalStorage<Record<string, PermissionState>, Record<string, PermissionState>>
    >().toMatchTypeOf<PermissionsStorage>();
    expectTypeOf(getDefaultPermissionsStorage).returns.toEqualTypeOf<PermissionsStorage>();
    expectTypeOf<WaitOptions["signal"]>().toEqualTypeOf<AbortSignal | undefined>();
  });

  it("store members have the documented signatures", () => {
    expectTypeOf<PermissionsStore["isSupported"]>().toEqualTypeOf<boolean>();
    expectTypeOf<PermissionsStore["initialized$"]>().toEqualTypeOf<ReadonlySignal<boolean>>();
    expectTypeOf<PermissionsStore["tracked$"]>().toEqualTypeOf<
      ReadonlySignal<readonly BrowserPermissionName[]>
    >();
    expectTypeOf<PermissionsStore["notGranted$"]>().toEqualTypeOf<
      ReadonlySignal<readonly BrowserPermissionName[]>
    >();
    expectTypeOf<PermissionsStore["stateOf"]>().returns.toEqualTypeOf<
      ReadonlySignal<PermissionState | undefined>
    >();
    expectTypeOf<PermissionsStore["grantedOf"]>().returns.toEqualTypeOf<ReadonlySignal<boolean>>();
    expectTypeOf<PermissionsStore["deniedOf"]>().returns.toEqualTypeOf<ReadonlySignal<boolean>>();
    expectTypeOf<PermissionsStore["stateOf"]>().parameters.toEqualTypeOf<[BrowserPermissionName]>();
    expectTypeOf<PermissionsStore["grantedOf"]>().parameters.toEqualTypeOf<
      [BrowserPermissionName]
    >();
    expectTypeOf<PermissionsStore["deniedOf"]>().parameters.toEqualTypeOf<
      [BrowserPermissionName]
    >();
    expectTypeOf<PermissionsStore["getState"]>().returns.toEqualTypeOf<PermissionsSnapshot>();
    expectTypeOf<PermissionsStore["track"]>().parameters.toEqualTypeOf<
      [readonly BrowserPermissionName[]]
    >();
    expectTypeOf<PermissionsStore["query"]>().returns.toEqualTypeOf<Promise<PermissionState>>();
    expectTypeOf<PermissionsStore["request"]>().returns.toEqualTypeOf<Promise<boolean>>();
    expectTypeOf<PermissionsStore["whenGranted"]>().parameters.toEqualTypeOf<
      [BrowserPermissionName, WaitOptions?]
    >();
    expectTypeOf<PermissionsStore["whenInitialized"]>().returns.toEqualTypeOf<Promise<void>>();
    expectTypeOf<PermissionsStore["dispose"]>().toEqualTypeOf<() => void>();
  });

  it("readonly members cannot be reassigned", () => {
    const store = createPermissionsStore({ storage: false });
    // @ts-expect-error isSupported is readonly
    store.isSupported = false;
  });
});
