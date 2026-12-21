import { type LocalStorage, createLocalStorage } from "@dmytromykhailiuk/typed-local-storage";
import type { PermissionsStorage } from "./types";

export const DEFAULT_PERMISSIONS_STORAGE_KEY = "__PERMISSIONS__";

let defaultStorage: LocalStorage<Record<string, PermissionState>, Record<string, PermissionState>>;

/**
 * Returns the module-wide storage under the `__PERMISSIONS__` key, creating it on first use.
 * Every store created without a `storage` option shares this instance.
 */
export const getDefaultPermissionsStorage = (): PermissionsStorage => {
  defaultStorage ??= createLocalStorage<Record<string, PermissionState>>(
    DEFAULT_PERMISSIONS_STORAGE_KEY,
    { initialValue: {} },
  );
  return defaultStorage;
};

export const resolvePermissionsStorage = (
  storage: PermissionsStorage | false | undefined,
): PermissionsStorage | null => {
  if (storage === false) return null;
  return storage ?? getDefaultPermissionsStorage();
};
