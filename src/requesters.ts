import type { PermissionRequester } from "./types";

const DENIED_MEDIA_ERRORS = new Set(["NotAllowedError", "SecurityError"]);

const requestMedia = async (constraints: MediaStreamConstraints): Promise<PermissionState> => {
  const mediaDevices = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
  if (typeof mediaDevices?.getUserMedia !== "function") return "denied";
  try {
    const stream = await mediaDevices.getUserMedia(constraints);
    for (const track of stream.getTracks()) track.stop();
    return "granted";
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    if (typeof name === "string" && DENIED_MEDIA_ERRORS.has(name)) return "denied";
    throw error;
  }
};

/** Asks for camera access with `getUserMedia({ video: true })` and stops the stream right away. */
export const requestCamera: PermissionRequester = () => requestMedia({ video: true });

/** Asks for microphone access with `getUserMedia({ audio: true })` and stops the stream right away. */
export const requestMicrophone: PermissionRequester = () => requestMedia({ audio: true });

/**
 * Asks for geolocation access with `getCurrentPosition`. Only `PERMISSION_DENIED` gives
 * `"denied"`: an unavailable position or a timeout still means the permission was given.
 */
export const requestGeolocation: PermissionRequester = () =>
  new Promise<PermissionState>((resolve) => {
    const geolocation = typeof navigator === "undefined" ? undefined : navigator.geolocation;
    if (!geolocation) {
      resolve("denied");
      return;
    }
    geolocation.getCurrentPosition(
      () => resolve("granted"),
      (error) => resolve(error.code === 1 ? "denied" : "granted"),
      { maximumAge: Number.POSITIVE_INFINITY },
    );
  });

/** Asks for notifications with `Notification.requestPermission()`; `"default"` maps to `"prompt"`. */
export const requestNotifications: PermissionRequester = async () => {
  if (typeof Notification === "undefined") return "denied";
  const result = await Notification.requestPermission();
  return result === "default" ? "prompt" : result;
};

/** Requesters used by `request(name)` when no custom requester is given for the name. */
export const builtInRequesters: Readonly<
  Record<"camera" | "microphone" | "geolocation" | "notifications", PermissionRequester>
> = {
  camera: requestCamera,
  microphone: requestMicrophone,
  geolocation: requestGeolocation,
  notifications: requestNotifications,
};
