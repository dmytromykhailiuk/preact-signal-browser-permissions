import { afterEach, describe, expect, it, vi } from "vitest";
import {
  builtInRequesters,
  requestCamera,
  requestGeolocation,
  requestMicrophone,
  requestNotifications,
} from "../src";

const domError = (name: string) => new DOMException("blocked", name);

const stubMedia = (getUserMedia: (constraints: MediaStreamConstraints) => Promise<unknown>) => {
  const mock = vi.fn(getUserMedia);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: mock } });
  return mock;
};

const fakeStream = () => {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  return { tracks, stream: { getTracks: () => tracks } };
};

const stubGeolocation = (
  respond: (success: () => void, failure: (error: { code: number }) => void) => void,
) => {
  const getCurrentPosition = vi.fn(
    (success: () => void, failure: (error: { code: number }) => void, _options?: PositionOptions) =>
      respond(success, failure),
  );
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition } });
  return getCurrentPosition;
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each([
  ["requestCamera", requestCamera, { video: true }],
  ["requestMicrophone", requestMicrophone, { audio: true }],
] as const)("%s", (_, requester, constraints) => {
  it("asks getUserMedia, stops every track and returns granted", async () => {
    const { stream, tracks } = fakeStream();
    const getUserMedia = stubMedia(async () => stream);
    await expect(requester()).resolves.toBe("granted");
    expect(getUserMedia).toHaveBeenCalledWith(constraints);
    for (const track of tracks) expect(track.stop).toHaveBeenCalledTimes(1);
  });

  it.each(["NotAllowedError", "SecurityError"])("returns denied on %s", async (name) => {
    stubMedia(() => Promise.reject(domError(name)));
    await expect(requester()).resolves.toBe("denied");
  });

  it("rethrows any other error", async () => {
    const error = domError("NotReadableError");
    stubMedia(() => Promise.reject(error));
    await expect(requester()).rejects.toBe(error);
  });

  it("returns denied when mediaDevices.getUserMedia is missing", async () => {
    vi.stubGlobal("navigator", {});
    await expect(requester()).resolves.toBe("denied");
    vi.stubGlobal("navigator", { mediaDevices: {} });
    await expect(requester()).resolves.toBe("denied");
  });
});

describe("requestGeolocation", () => {
  it("returns granted on success and asks with maximumAge Infinity", async () => {
    const getCurrentPosition = stubGeolocation((success) => success());
    await expect(requestGeolocation()).resolves.toBe("granted");
    expect(getCurrentPosition.mock.calls[0]?.[2]).toEqual({
      maximumAge: Number.POSITIVE_INFINITY,
    });
  });

  it("returns denied on PERMISSION_DENIED (code 1)", async () => {
    stubGeolocation((_, failure) => failure({ code: 1 }));
    await expect(requestGeolocation()).resolves.toBe("denied");
  });

  it.each([2, 3])(
    "returns granted on error code %s (position unavailable or timeout)",
    async (code) => {
      stubGeolocation((_, failure) => failure({ code }));
      await expect(requestGeolocation()).resolves.toBe("granted");
    },
  );

  it("returns denied when navigator.geolocation is missing", async () => {
    vi.stubGlobal("navigator", {});
    await expect(requestGeolocation()).resolves.toBe("denied");
  });
});

describe("requestNotifications", () => {
  it.each([
    ["granted", "granted"],
    ["denied", "denied"],
    ["default", "prompt"],
  ])("maps %s to %s", async (result, state) => {
    const requestPermission = vi.fn(async () => result);
    vi.stubGlobal("Notification", { requestPermission });
    await expect(requestNotifications()).resolves.toBe(state);
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("returns denied when Notification is missing", async () => {
    vi.stubGlobal("Notification", undefined);
    await expect(requestNotifications()).resolves.toBe("denied");
  });
});

describe("builtInRequesters", () => {
  it("maps the four built-in names to their requesters", () => {
    expect(builtInRequesters).toEqual({
      camera: requestCamera,
      microphone: requestMicrophone,
      geolocation: requestGeolocation,
      notifications: requestNotifications,
    });
  });
});

describe("logging", () => {
  it("never writes to the console", async () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    stubMedia(() => Promise.reject(domError("NotAllowedError")));
    await requestCamera();
    vi.stubGlobal("navigator", {});
    await requestGeolocation();
    vi.stubGlobal("Notification", undefined);
    await requestNotifications();
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
