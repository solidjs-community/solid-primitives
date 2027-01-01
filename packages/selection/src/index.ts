import {
  type Accessor,
  createEffect,
  createSignal,
  isHydrating,
  onCleanup,
  onSettled,
  runWithOwner,
  type Setter,
} from "solid-js";
import { isServer } from "@solidjs/web";
import { INTERNAL_OPTIONS, noop } from "@solid-primitives/utils";

export type HTMLSelection = [node: HTMLElement | null, start: number, end: number];

export const getTextNodes = (startNode: Node): Node[] => {
  const textNodes: Node[] = [];
  const walkNodes = (node: Node) => {
    node instanceof Text && textNodes.push(node);
    node.childNodes.forEach(walkNodes);
  };
  walkNodes(startNode);
  return textNodes;
};

const getRangePos = (container: Node, offset: number, parent: Node, texts: Node[]) => {
  if (!texts[0]) return NaN;
  // On an element, offset counts child nodes, so let a range measure the text before it
  const range = document.createRange();
  range.setStart(parent, 0);
  range.setEnd(container, offset);
  return range.toString().length;
};

const EDITABLE = new Set<string | undefined>(["true", "plaintext-only"]);

const getParent = (node: Node | null): Node | null =>
  node === null || EDITABLE.has((node as HTMLElement).contentEditable)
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
  const [getSelection, setSelection] = createSignal<HTMLSelection>(
    [null, NaN, NaN],
    INTERNAL_OPTIONS,
  );
  if (isServer) {
    onSettled(noop);
    return [
      getSelection,
      sel => (typeof sel === "function" ? (sel as any)([null, NaN, NaN]) : sel),
    ];
  }
  const hydrating = isHydrating();
  const [selected, setSelected] = runWithOwner(null as any, () =>
    createSignal<HTMLSelection>([null, NaN, NaN], INTERNAL_OPTIONS),
  );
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
    const startPosition = getRangePos(range.startContainer, range.startOffset, parent, texts);
    const endPosition = range.collapsed
      ? startPosition
      : getRangePos(range.endContainer, range.endOffset, parent, texts);
    setSelection([parent as HTMLElement, startPosition, endPosition]);
  };
  if (!hydrating) selectionHandler();
  onSettled(() => {
    if (hydrating) selectionHandler();
  });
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
        // `null` for the types without a text selection, such as "number" or "email"
        if (node.selectionStart !== null) {
          node.setSelectionRange(start, end);
        } else if (document.activeElement === node) {
          selectionHandler();
        }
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
  return [getSelection, setSelected];
};
