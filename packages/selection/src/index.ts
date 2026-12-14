import {
  type Accessor,
  createEffect,
  createSignal,
  isHydrating,
  onCleanup,
  type Setter,
} from "solid-js";
import { isServer } from "@solidjs/web";
import {
  createHydrationEndTracker,
  createHydrationSettled,
  INTERNAL_OPTIONS,
} from "@solid-primitives/utils";

export type HTMLSelection = [node: HTMLElement | null, start: number, end: number];

export const getTextNodes = (startNode: Node): Node[] => {
  const textNodes: Node[] = [];
  const walkNodes = (node: Node) => {
    node instanceof Text && textNodes.push(node);
    node.firstChild && walkNodes(node.firstChild);
    node.nextSibling && walkNodes(node.nextSibling);
  };
  walkNodes(startNode);
  return textNodes;
};

const addNodeLength = (length: number, node: Node) => length + (node as Text).data.length;

const getRangePos = (container: Node, offset: number, texts: Node[]) => {
  const index = texts.findIndex(text => text === container || text.parentElement === container);
  return index === -1 ? NaN : texts.slice(0, index).reduce(addNodeLength, 0) + offset;
};

const getParent = (node: Node | null): Node | null =>
  node === null || (node as HTMLElement).contentEditable === "true"
    ? node
    : getParent(node.parentNode || null);

const getRangeArgs = (offset: number, texts: Node[]): [node: Node | null, offset: number] =>
  texts.reduce(
    ([node, pos], text) =>
      node
        ? [node, pos]
        : pos <= (text as Text).data.length
          ? [text, pos]
          : [null, pos - (text as Text).data.length],
    [null, offset] as [node: Node | null, pos: number],
  );

export const createSelection = (): [Accessor<HTMLSelection>, Setter<HTMLSelection>] => {
  if (isServer) {
    return [
      () => [null, NaN, NaN], // keep in sync with `selection` below
      sel => (typeof sel === "function" ? (sel as any)([null, NaN, NaN]) : sel),
    ];
  }
  const [getSelection, setSelection] = createSignal<HTMLSelection>(
    [null, NaN, NaN],
    INTERNAL_OPTIONS,
  );
  const [selected, setSelected] = createSignal<HTMLSelection>([null, NaN, NaN], INTERNAL_OPTIONS);
  const selectionHandler = () => {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      return setSelection([active, active.selectionStart ?? NaN, active.selectionEnd ?? NaN]);
    }
    const selection = window.getSelection();
    if (!selection?.rangeCount) {
      return setSelection([null, NaN, NaN]);
    }
    const range = selection.getRangeAt(0);
    const parent = getParent(range.commonAncestorContainer);
    if (!parent) {
      return setSelection([null, NaN, NaN]);
    }
    const texts = getTextNodes(parent);
    const startPosition = getRangePos(range.startContainer, range.startOffset, texts);
    const endPosition = range.collapsed
      ? startPosition
      : getRangePos(range.endContainer, range.endOffset, texts);
    setSelection([parent as HTMLElement, startPosition, endPosition]);
  };
  selectionHandler();
  document.addEventListener("selectionchange", selectionHandler);
  document.addEventListener("click", selectionHandler);
  document.addEventListener("keyup", selectionHandler);
  onCleanup(() => {
    document.removeEventListener("selectionchange", selectionHandler);
    document.removeEventListener("click", selectionHandler);
    document.removeEventListener("keyup", selectionHandler);
  });
  createEffect(
    () => selected(),
    ([node, start, end]) => {
      const selection = window.getSelection();
      if (node === null) {
        selection?.rangeCount && selection.removeAllRanges();
      } else if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
        document.activeElement !== node && node.focus();
        node.setSelectionRange(start, end);
      } else {
        selection?.removeAllRanges();
        const range = document.createRange();
        const texts = getTextNodes(node);
        const [startNode, startPos] = getRangeArgs(start, texts);
        const [endNode, endPos] = start === end ? [startNode, startPos] : getRangeArgs(end, texts);
        if (startNode && endNode && startPos !== -1 && endPos !== -1) {
          range.setStart(startNode, startPos);
          range.setEnd(endNode, endPos);
          selection?.addRange(range);
        }
      }
    },
    // Client-only: the server creates no nodes, so this effect must take no hydration id (#1181).
    { transparent: true },
  );
  // The server can't know the document's selection and renders [null, NaN, NaN]. A selection made
  // before hydration (an autofocused input, a user clicking into the server-rendered page) must
  // not be read while hydrating, or the claimed DOM keeps the server's text for good (#1181).
  // `settled()` is tracked, so readers re-run once hydration settles; `isHydrating()` covers a
  // selection created outside hydration (`settled()` is always true there), whose readers re-run
  // when hydration ends.
  const settled = createHydrationSettled();
  const trackHydrationEnd = createHydrationEndTracker();
  const selection: Accessor<HTMLSelection> = () => {
    const value = getSelection();
    if (settled() && !isHydrating()) return value;
    if (isHydrating()) trackHydrationEnd();
    return [null, NaN, NaN];
  };
  return [selection, setSelected];
};
