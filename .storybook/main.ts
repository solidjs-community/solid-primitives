import type { StorybookConfig } from "storybook-solidjs-vite";
import { mergeConfig } from "vite";
import solidPlugin from "@solidjs/vite-plugin";
import { execFileSync } from "node:child_process";

function sourceRef(): string {
  if (process.env.STORYBOOK_SOURCE_REF) return process.env.STORYBOOK_SOURCE_REF;
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync("git", ["rev-parse", "--verify", "@{upstream}"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "main";
  }
}

const config: StorybookConfig = {
  stories: ["../packages/*/stories/*.stories.{ts,tsx}"],
  staticDirs: [
    { from: "../packages/audio/stories/assets", to: "/audio" },
    { from: "../assets/img", to: "/img" },
    { from: "../assets/video", to: "/video" },
    { from: "../node_modules/geist/dist/fonts", to: "/geist-fonts" },
  ],
  addons: ["@storybook/addon-docs"],
  framework: {
    name: "storybook-solidjs-vite",
    options: {},
  },
  docs: {},
  // Swap Storybook's Nunito Sans woff2 files for Geist equivalents so that
  // every existing `font-family: 'Nunito Sans'` rule in the manager runtime
  // renders Geist without needing CSS overrides.
  managerHead: (head = "") =>
    head
      .replace("./sb-common-assets/nunito-sans-regular.woff2", "/geist-fonts/geist-sans/Geist-Regular.woff2")
      .replace("./sb-common-assets/nunito-sans-bold.woff2", "/geist-fonts/geist-sans/Geist-Bold.woff2")
      .replace("./sb-common-assets/nunito-sans-italic.woff2", "/geist-fonts/geist-sans/Geist-Italic.woff2")
      .replace(
        "./sb-common-assets/nunito-sans-bold-italic.woff2",
        "/geist-fonts/geist-sans/Geist-BoldItalic.woff2",
      ),
  async viteFinal(config) {
    return mergeConfig(config, {
      define: {
        "import.meta.env.STORYBOOK_SOURCE_REF": JSON.stringify(sourceRef()),
      },
      plugins: [solidPlugin({ refresh: false, solid: { moduleName: "@solidjs/web", omitNestedClosingTags: false } })],
      // Keep direct signals imports in the same prebundle as Solid's runtime.
      optimizeDeps: { include: ["@solidjs/signals"] },
      resolve: {
        conditions: ["@solid-primitives/source"],
        alias: [{ find: "solid-js/web", replacement: "@solidjs/web" }],
        dedupe: ["react", "react-dom"],
      },
    });
  },
};

export default config;
