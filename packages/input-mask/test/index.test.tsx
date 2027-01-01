import { describe, expect, it } from "vitest";
import { createInputMask, createMaskPattern, type InputMask } from "../src/index.js";

const dispatchInputEvent = (node: HTMLElement) => {
  node.dispatchEvent(new Event("input", { bubbles: true, cancelable: false }));
};

describe("createInputMask", () => {
  it("adds placeholder (e.g. to an iso date)", () => {
    const input = document.createElement("input");
    const mask = createInputMask("9999-99-99");
    input.addEventListener("input", mask as EventListener);
    document.body.appendChild(input);

    input.value = "11111";
    dispatchInputEvent(input);
    expect(input.value).toBe("1111-1");
    input.value = "1111-11";
    dispatchInputEvent(input);
    expect(input.value).toBe("1111-11");
    input.value = "1111-111";
    dispatchInputEvent(input);
    expect(input.value).toBe("1111-11-1");
    input.value = "1111-11-11";
    dispatchInputEvent(input);
    expect(input.value).toBe("1111-11-11");
    input.value = "1111-11-111";
    dispatchInputEvent(input);
    expect(input.value).toBe("1111-11-11");

    input.remove();
  });

  it("removes wrongful input (e.g. from iso-date)", () => {
    const input = document.createElement("input");
    const mask = createInputMask("9999-99-99");
    input.addEventListener("input", mask as EventListener);
    document.body.appendChild(input);

    input.value = "a";
    dispatchInputEvent(input);
    expect(input.value).toBe("");
    input.value = "-";
    dispatchInputEvent(input);
    expect(input.value).toBe("");

    input.remove();
  });

  it("keeps the caret at the start of the input", () => {
    const input = document.createElement("input");
    const mask = createInputMask("9999-99-99");
    input.addEventListener("input", mask as EventListener);
    document.body.appendChild(input);

    input.value = "234-56-78";
    input.setSelectionRange(0, 0);
    dispatchInputEvent(input);
    expect(input.value).toBe("2345-67-8");
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(0);

    input.remove();
  });

  it("skips several wrongful characters in the middle of the input", () => {
    const input = document.createElement("input");
    const mask = createInputMask("9999-99-99");
    input.addEventListener("input", mask as EventListener);
    document.body.appendChild(input);

    input.value = "2026 / 12 / 26";
    dispatchInputEvent(input);
    expect(input.value).toBe("2026-12-26");
    expect(input.selectionStart).toBe(10);
    input.value = "20ab26";
    input.setSelectionRange(4, 4);
    dispatchInputEvent(input);
    expect(input.value).toBe("2026");
    expect(input.selectionStart).toBe(2);
    expect(input.selectionEnd).toBe(2);

    input.remove();
  });

  it("works with regex mask", () => {
    const input = document.createElement("input");
    const mask = createInputMask([
      /[^0-9a-zäöüß\-_/]|^(https?:\/\/|)(meet\.goto\.com|gotomeet\.me|)\/?/gi,
      () => "",
    ]);
    input.addEventListener("input", mask as EventListener);
    document.body.appendChild(input);

    input.value = "https://meet.goto.com/test";
    dispatchInputEvent(input);
    expect(input.value).toBe("test");

    input.remove();
  });

  it("keeps the caret in place with a regex mask", () => {
    const input = document.createElement("input");
    document.body.appendChild(input);
    const apply = (mask: InputMask, value: string, start: number, end = start) => {
      input.value = value;
      input.setSelectionRange(start, end);
      input.addEventListener("input", createInputMask(mask) as EventListener, { once: true });
      dispatchInputEvent(input);
      return [input.value, input.selectionStart, input.selectionEnd];
    };

    const groups: InputMask = [/\d{4}(?=\d)/g, s => s + " "];
    // typing at the end
    expect(apply(groups, "12345", 5)).toEqual(["1234 5", 6, 6]);
    // pasting: every match in front of the caret counts
    expect(apply(groups, "123456789", 9)).toEqual(["1234 5678 9", 11, 11]);
    // removing the space: the caret stays in front of the new one
    expect(apply(groups, "12345", 4)).toEqual(["1234 5", 4, 4]);
    // start and end of the selection move on their own
    expect(apply(groups, "123456789", 2, 6)).toEqual(["1234 5678 9", 2, 7]);

    // removed characters in front of the caret, inside of a match and behind the caret
    expect(apply([/\D/g, () => ""], "12a34b", 3)).toEqual(["1234", 2, 2]);
    expect(apply([/\D+/g, () => ""], "12abc34", 4)).toEqual(["1234", 2, 2]);
    expect(apply([/\D+/g, () => ""], "1abc2", 0)).toEqual(["12", 0, 0]);
    expect(apply([/\D+/g, () => ""], "aaa1b2", 5)).toEqual(["12", 1, 1]);
    expect(apply([/\D+/g, () => ""], "aaa1b2", 5, 6)).toEqual(["12", 1, 2]);
    // inside of a match that gets shorter
    expect(apply([/\D+/g, () => "-"], "12abc34", 4)).toEqual(["12-34", 3, 3]);
    // a match that is cut at its end
    const decimals: InputMask = [/\.\d+/g, s => s.slice(0, 3)];
    expect(apply(decimals, "1.23456789", 5)).toEqual(["1.23", 4, 4]);
    expect(apply(decimals, "1.23456789", 3)).toEqual(["1.23", 3, 3]);
    expect(apply(decimals, "1.23456789", 4, 5)).toEqual(["1.23", 4, 4]);
    expect(apply(decimals, "1.23456789", 2, 7)).toEqual(["1.23", 2, 4]);
    // empty matches
    expect(apply([/\B(?=(\d{3})+(?!\d))/g, () => ","], "1234567", 7)).toEqual(["1,234,567", 9, 9]);
    expect(apply([/\B(?=(\d{3})+(?!\d))/g, () => ","], "1234", 1)).toEqual(["1,234", 1, 1]);
    expect(apply([/$/, () => "%"], "", 0)).toEqual(["%", 0, 0]);
    // added prefix
    expect(apply([/^\d/, s => "+" + s], "1", 1)).toEqual(["+1", 2, 2]);
    expect(apply([/^\d/, s => "+" + s], "123", 0)).toEqual(["+123", 1, 1]);
    expect(apply([/^\d+/, s => "+++" + s], "123", 1)).toEqual(["+++123", 4, 4]);
    expect(apply([/^\d+/, s => "+++" + s], "123", 0, 1)).toEqual(["+++123", 3, 4]);
    expect(apply([/^\d+/, s => "111" + s], "123", 0, 1)).toEqual(["111123", 3, 4]);
    expect(apply([/^\d+/, s => "11" + s], "1", 0, 1)).toEqual(["111", 0, 1]);
    expect(apply([/\d{2}$/, s => "." + s], "1234", 0)).toEqual(["12.34", 0, 0]);
    expect(apply([/\d+$/, s => "+++" + s], "ab123", 2)).toEqual(["ab+++123", 2, 2]);
    expect(apply([/\d+$/, s => "+++" + s], "ab123", 3)).toEqual(["ab+++123", 6, 6]);
    // shortened match with changed tail & stripped prefix (monotonic selection)
    expect(apply([/\.\d+/g, () => ".24"], "1.2399999", 3, 4)).toEqual(["1.24", 3, 3]);
    expect(apply([/^0+(\d)/, (_, d) => d], "0005", 3)).toEqual(["5", 0, 0]);
    // named groups
    expect(apply([/(?<four>\d{4})(?=\d)/g, s => s + " "], "12345", 5)).toEqual(["1234 5", 6, 6]);

    input.remove();
  });
});

describe("createMaskPattern", () => {
  it("adds data-mask-value and data-mask-pattern to the previous element", () => {
    const div = document.createElement("div");
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.placeholder = "YYYY-MM-DD";
    const mask = createMaskPattern(createInputMask("9999-99-99"), () => "YYYY-MM-DD");
    input.addEventListener("input", mask as EventListener);
    div.appendChild(label);
    div.appendChild(input);
    document.body.appendChild(div);

    expect(label.hasAttribute("data-mask-value")).toBe(false);
    expect(label.hasAttribute("data-mask-pattern")).toBe(false);
    input.value = "1";
    dispatchInputEvent(input);
    expect(label.getAttribute("data-mask-value")).toBe("1");
    expect(label.getAttribute("data-mask-pattern")).toBe("YYY-MM-DD");
    input.value = "20771";
    dispatchInputEvent(input);
    expect(label.getAttribute("data-mask-value")).toBe("2077-1");
    expect(label.getAttribute("data-mask-pattern")).toBe("M-DD");

    div.remove();
  });
});
