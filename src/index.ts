/**
 * @packageDocumentation
 * Browser permissions on Preact signals: a signal-backed store that tracks,
 * queries, requests and waits for camera, microphone, geolocation,
 * notifications or any other permission, with the last known states persisted
 * through typed-local-storage. Zero re-render.
 */
export { createPermissionsStore } from "./create-permissions-store";
export {
  builtInRequesters,
  requestCamera,
  requestGeolocation,
  requestMicrophone,
  requestNotifications,
} from "./requesters";
export { getDefaultPermissionsStorage } from "./storage";
export type {
  BrowserPermissionName,
  CreatePermissionsStoreOptions,
  PermissionRequester,
  PermissionRequesters,
  PermissionsSnapshot,
  PermissionsStorage,
  PermissionsStore,
  WaitOptions,
} from "./types";
