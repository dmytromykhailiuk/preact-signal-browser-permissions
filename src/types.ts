import type { ReadonlySignal } from "@preact/signals-core";

export type BrowserPermissionName =
  | PermissionName
  | "camera"
  | "microphone"
  | "geolocation"
  | "notifications"
  | (string & {});

export type PermissionsSnapshot = Readonly<Partial<Record<BrowserPermissionName, PermissionState>>>;

export type PermissionRequester = () => Promise<PermissionState | boolean>;

export type PermissionRequesters = Partial<Record<BrowserPermissionName, PermissionRequester>>;

export interface PermissionsStorage {
  get(): Record<string, PermissionState> | undefined;
  set(value: Record<string, PermissionState>): void;
}

export interface CreatePermissionsStoreOptions {
  /** Where the last known states are persisted; `false` disables persistence. */
  storage?: PermissionsStorage | false;
  /** Custom request functions per permission, used by `request(name)`. */
  requesters?: PermissionRequesters;
}

export interface WaitOptions {
  signal?: AbortSignal;
}

export interface PermissionsStore extends ReadonlySignal<PermissionsSnapshot> {
  /** Whether `navigator.permissions.query` was available at creation. */
  readonly isSupported: boolean;
  readonly initialized$: ReadonlySignal<boolean>;
  readonly tracked$: ReadonlySignal<readonly BrowserPermissionName[]>;
  readonly notGranted$: ReadonlySignal<readonly BrowserPermissionName[]>;
  readonly denied$: ReadonlySignal<readonly BrowserPermissionName[]>;
  stateOf(name: BrowserPermissionName): ReadonlySignal<PermissionState | undefined>;
  grantedOf(name: BrowserPermissionName): ReadonlySignal<boolean>;
  deniedOf(name: BrowserPermissionName): ReadonlySignal<boolean>;
  /** Current snapshot without subscribing. */
  getState(): PermissionsSnapshot;
  track(names: readonly BrowserPermissionName[]): Promise<void>;
  query(name: BrowserPermissionName): Promise<PermissionState>;
  request(name: BrowserPermissionName): Promise<boolean>;
  whenGranted(name: BrowserPermissionName, options?: WaitOptions): Promise<void>;
  whenDenied(name: BrowserPermissionName, options?: WaitOptions): Promise<void>;
  whenInitialized(options?: WaitOptions): Promise<void>;
  dispose(): void;
}
