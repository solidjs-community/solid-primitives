import { createMemo, createSignal, isHydrating, onCleanup, type Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import { createHydrationEndTracker } from "@solid-primitives/utils";

/**
 * Serves the server's empty list to readers claiming server DOM (#1181). The server can't know
 * the device list, and Solid doesn't patch values that differ while hydrating, so a list read
 * while claiming (e.g. inside a streamed boundary resuming after `enumerateDevices()` resolved)
 * would leave the DOM showing what the server never rendered.
 *
 * The gate is the reader's own `isHydrating()`, not the end of the page's hydration: a reader
 * that is already interactive (or a boundary that finished its claim) sees the live list while
 * other boundaries are still streaming. The live list is read before the branch, so a reader
 * served the empty list still re-runs when the devices change; `trackHydrationEnd()` also
 * re-runs it once hydration ends, for a list enumerated before hydration (e.g. created in a
 * module-level root) that never changes again.
 */
const createHydratedList = (list: Accessor<MediaDeviceInfo[]>): Accessor<MediaDeviceInfo[]> => {
  const trackHydrationEnd = createHydrationEndTracker();
  const read = () => {
    const live = list();
    if (!isHydrating()) return live;
    trackHydrationEnd();
    return [];
  };
  // Copy the source accessor's own properties (Solid's refresh symbol), so `refresh()` and
  // `affects()` still reach it through the gate.
  // Interim: during hydration Solid may refresh a value the gate doesn't report yet. To be
  // replaced by returning a real source (#1199).
  return Object.assign(read, list);
};

/** The live device list, client-only. */
const createLiveDevices = (): Accessor<MediaDeviceInfo[]> => {
  const [devices, setDevices] = createSignal<MediaDeviceInfo[]>([]);
  const enumerate = () => {
    navigator.mediaDevices.enumerateDevices().then(d => setDevices(d as MediaDeviceInfo[]));
  };
  enumerate();
  navigator.mediaDevices.addEventListener("devicechange", enumerate);
  onCleanup(() => navigator.mediaDevices.removeEventListener("devicechange", enumerate));
  return devices;
};

/**
 * Creates a list of all media devices
 *
 * @returns () => MediaDeviceInfo[]
 *
 * If the permissions to use the media devices are not granted, you'll get a single device of that kind with empty ids and label to show that devices are available at all.
 *
 * If the array does not contain a device of a certain kind, you cannot get permissions, as requesting permissions requires requesting a stream on any device of the kind.
 */
export const createDevices = (): Accessor<MediaDeviceInfo[]> => {
  if (isServer) {
    return () => [] as MediaDeviceInfo[];
  }
  return createHydratedList(createLiveDevices());
};

// The memos below are client-only (the server returns before creating them), so they are
// `transparent`: they take no hydration id, or every later sibling misses its server-rendered
// twin (#1181). They filter the live list and are served through `createHydratedList`, like
// `createDevices`: a memo isn't returned directly, since it may hold the live list while hydrating.
const equalDeviceLists = (prev: MediaDeviceInfo[], next: MediaDeviceInfo[]) =>
  prev.length === next.length && prev.every(device => next.includes(device));

/**
 * Creates a list of all media devices that are microphones
 *
 * @returns () => MediaDeviceInfo[]
 *
 * If the microphone permissions are not granted, you'll get a single device with empty ids and label to show that devices are available at all.
 *
 * Without a device, you cannot get permissions, as requesting permissions requires requesting a stream on any device of the kind.
 */
export const createMicrophones = (): Accessor<MediaDeviceInfo[]> => {
  if (isServer) {
    return () => [] as MediaDeviceInfo[];
  }
  const devices = createLiveDevices();
  return createHydratedList(
    createMemo(() => devices().filter(device => device.kind === "audioinput"), {
      name: "microphones",
      equals: equalDeviceLists,
      transparent: true,
    }),
  );
};

/**
 * Creates a list of all media devices that are speakers
 *
 * @returns () => MediaDeviceInfo[]
 *
 * If the speaker permissions are not granted, you'll get a single device with empty ids and label to show that devices are available at all.
 *
 * Microphone permissions automatically include speaker permissions. You can use the device id of the speaker to use the setSinkId-API of any audio tag.
 */
export const createSpeakers = (): Accessor<MediaDeviceInfo[]> => {
  if (isServer) {
    return () => [] as MediaDeviceInfo[];
  }
  const devices = createLiveDevices();
  return createHydratedList(
    createMemo(() => devices().filter(device => device.kind === "audiooutput"), {
      name: "speakers",
      equals: equalDeviceLists,
      transparent: true,
    }),
  );
};

/**
 * Creates a list of all media devices that are cameras
 *
 * @returns () => MediaDeviceInfo[]
 *
 * If the camera permissions are not granted, you'll get a single device with empty ids and label to show that devices are available at all.
 *
 * Without a device, you cannot get permissions, as requesting permissions requires requesting a stream on any device of the kind.
 */
export const createCameras = (): Accessor<MediaDeviceInfo[]> => {
  if (isServer) {
    return () => [] as MediaDeviceInfo[];
  }
  const devices = createLiveDevices();
  return createHydratedList(
    createMemo(() => devices().filter(device => device.kind === "videoinput"), {
      name: "cameras",
      equals: equalDeviceLists,
      transparent: true,
    }),
  );
};
