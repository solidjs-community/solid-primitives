import { describe, it, expect, vi } from "vitest";
import { existsSync } from "node:fs";
import * as source from "../src/index.js";

// The built output must keep `@solidjs/web` external so `isServer` resolves through the server
// export condition. When it was bundled, the browser build's `isServer = false` was inlined and
// the client transition path (memos, signals, transition callbacks) ran on the server. `dist`
// only exists after `pnpm build` (CI builds before testing), so it is checked when present.
const distEntry = new URL("../dist/index.js", import.meta.url);
const builds: [string, () => Promise<typeof source>][] = [["src", async () => source]];
if (existsSync(distEntry)) builds.push(["dist", () => import(/* @vite-ignore */ distEntry.href)]);

const el1 = { t: "<div>1</div>" };
const el2 = { t: "<div>2</div>" };

describe.each(builds)("SSR (%s)", (_, load) => {
  describe("createSwitchTransition", () => {
    it("returns initial elements", async () => {
      const { createSwitchTransition } = await load();
      const result = createSwitchTransition(() => el1, {});
      expect(result()).toHaveLength(1);
      expect(result()[0]).toBe(el1);
    });

    it("returns initial elements if appear is enabled", async () => {
      const { createSwitchTransition } = await load();
      const onEnter = vi.fn();
      const onExit = vi.fn();
      const result = createSwitchTransition(() => el1, { appear: true, onEnter, onExit });
      expect(result()).toHaveLength(1);
      expect(result()[0]).toBe(el1);
      expect(onEnter).not.toHaveBeenCalled();
      expect(onExit).not.toHaveBeenCalled();
    });
  });

  describe("createListTransition", () => {
    it("returns initial elements", async () => {
      const { createListTransition } = await load();
      const result = createListTransition(() => [el1, el2], {
        onChange: () => {},
      });
      expect(result()).toHaveLength(2);
      expect(result()[0]).toBe(el1);
      expect(result()[1]).toBe(el2);
    });

    it("returns initial elements if appear is enabled", async () => {
      const { createListTransition } = await load();
      const onChange = vi.fn();
      const result = createListTransition(() => [el1, el2], { onChange, appear: true });
      expect(result()).toHaveLength(2);
      expect(result()[0]).toBe(el1);
      expect(result()[1]).toBe(el2);
      expect(onChange).not.toHaveBeenCalled();
    });
  });
});
