import { createSignal } from "solid-js";

export type HTMLEventName = keyof HTMLElementEventMap;
export type EventNames = [name: HTMLEventName, ...moreNames: HTMLEventName[]];
export type EventStore<Names extends HTMLEventName[]> = {
  [name in Names[number]]?: HTMLElementEventMap[name];
};
/**
 * Event handler props for the given event names. Solid 2.0 only treats `on` + uppercase letter as
 * an event handler (lowercase `onclick` is a plain attribute), so each name is capitalized:
 * `click` → `onClick`, `mousedown` → `onMousedown`.
 */
export type EventProps<Names extends EventNames> = {
  // The handler is the store's setter, so it accepts any event. Typing the parameter as `Event`
  // keeps the props assignable to Solid's JSX handlers when spread, even where those use a
  // different event type than `HTMLElementEventMap` (e.g. `onClick` gets a `MouseEvent`, while
  // `HTMLElementEventMap["click"]` is `PointerEvent`).
  [name in Names[number] as `on${Capitalize<name>}`]: (ev: Event) => void;
};

/**
 * Creates the props for certain events for an intrinsic JSX element and a store with the received events
 * @param names of the events that should be available in props and store
 * @returns [eventStore, eventProps]
 * @example
 * ```ts
 * const [events, eventProps] = createEventProps('mousedown', 'mousemove', 'mouseup');
 *
 * const isMouseDown = createMemo(() => (events.mousedown?.ts ?? 0) > (events.mouseup?.ts ?? 1));
 *
 * createEffect(
 *   () => (isMouseDown() ? events.mousemove : undefined),
 *   e => e && console.log(e.clientX, e.clientY),
 * );
 *
 * <div {...eventProps}>Click and drag on me</div>
 * ```
 */
export const createEventProps = <Names extends EventNames>(
  ...names: Names
): [EventStore<Names>, EventProps<Names>] => {
  const store: EventStore<Names> = {};
  const eventProps: Record<string, (ev: Event) => void> = {};
  names.forEach(name => {
    const [accessor, setter] = createSignal<HTMLElementEventMap[typeof name]>();
    Object.defineProperty(store, name, { get: accessor, set: setter, enumerable: true });
    // `on` + uppercase letter is an event handler in Solid 2.0; `onclick` would be an attribute
    eventProps[`on${name.charAt(0).toUpperCase()}${name.slice(1)}`] = setter;
  });
  return [store, eventProps as unknown as EventProps<Names>];
};
