import { describe, expect, test } from "vitest";
import { fileURLToPath } from "node:url";
import { renderToString } from "@solidjs/web";
import { createControlledProp, createControlledProps, SelectProp } from "../src/index.js";
import {
  hasPublishedBuild,
  runPublishedEntry,
} from "../../../scripts/test-utils/published-entry.ts";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

describe("SSR", () => {
  test("renders a controlled prop field", () => {
    const html = renderToString(() => {
      const [, , Field] = createControlledProp("count", { initialValue: 3, min: 1, max: 9 });
      return <Field />;
    });
    expect(html).toContain('type="number"');
    expect(html).toContain('name="count"');
    expect(html).toContain('value="3"');
  });

  test("renders every field of createControlledProps", () => {
    const html = renderToString(() => {
      const [, fields] = createControlledProps({ checked: true, label: "hi", size: 2 });
      return <>{fields}</>;
    });
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('type="text"');
    expect(html).toContain('value="hi"');
    expect(html).toContain('type="number"');
  });

  test("renders SelectProp options", () => {
    const html = renderToString(() => (
      <SelectProp name="lang" value={() => "de"} setValue={() => {}} options={["en", "de"]} />
    ));
    expect(html).toContain("<select");
    expect(html).toContain(">en</option>");
    expect(html).toContain(">de</option>");
  });
});

// Imports the built package, so it needs `pnpm -w build` first (CI always builds).
describe.skipIf(!hasPublishedBuild(packageDir))("published build", () => {
  const render = `
    import { renderToString } from "@solidjs/web";
    import { createControlledProp } from "@solid-primitives/controlled-props";
    process.stdout.write(renderToString(() => createControlledProp("count", 3)[2]({})));
  `;

  test("imports and renders on the server", () => {
    const html = runPublishedEntry(packageDir, render);
    expect(html).toContain('name="count"');
    expect(html).toContain('value="3"');
  });

  test.each(["solid", "worker", "deno"])("imports under the %s condition", condition => {
    expect(runPublishedEntry(packageDir, render, [condition])).toContain('name="count"');
  });
});
