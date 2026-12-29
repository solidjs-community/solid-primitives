export const devicePrefixes = ["create", "use"] as const;
export const devicePrimitives = ["Devices", "Microphones", "Speakers", "Cameras"] as const;
export const allDevicePrimitives: DevicePrefixedPrimitive[] = devicePrefixes.flatMap(prefix =>
  devicePrimitives.map(primitive => `${prefix}${primitive}` as const),
);

export type DevicePrefix = (typeof devicePrefixes)[number];
export type DevicePrimitive = (typeof devicePrimitives)[number];
export type DevicePrefixedPrimitive = `${DevicePrefix}${DevicePrimitive}`;
