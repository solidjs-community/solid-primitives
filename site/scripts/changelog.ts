// Turns the packages' CHANGELOG.md files (written by changesets) into the site's changelog pages:
//
//   /changelog, /changelog/2 …            every release, newest first, one line per change
//   /changelog/<package>, …/<package>/2   the full release notes of one package
//
// `/changelog/<package>#v1.2.3` is the permanent link to a release. Releases move to later pages as
// new ones come out, so src/components/ChangelogRedirect.tsx forwards to the page that has it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { formatDay, type FeedEntry, type Kind } from "../src/lib/changelog.js";

const RELEASES_PER_PAGE = 10;
/** The feed never splits a day, so a page can hold more than this. */
const FEED_CHANGES_PER_PAGE = 30;

/** `body` is the Markdown of the list item without its bullet, indentation and commit hash. */
type Change = { kind: Kind | null; commit: string | null; body: string };
type Dependency = { name: string; version: string };
export type Release = {
  version: string;
  /** ISO day of the release commit, null when it isn't committed yet. */
  date: string | null;
  changes: Change[];
  dependencies: Dependency[];
};
export type Changelog = {
  releases: Release[];
  /** Notes from before the package used changesets. */
  legacy: { title: string; body: string } | null;
};
export type ChangelogPackage = { name: string; title: string; changelog: Changelog };

const isPrerelease = (version: string) => version.includes("-");

export const releaseAnchor = (version: string) => `v${version}`;
const pageHref = (base: string, page: number) => (page === 1 ? base : `${base}/${page}`);

// ---- reading -------------------------------------------------------------------------------------

/** Splits a changeset section into its top-level list items; text outside of a list is one item. */
function splitItems(section: string): string[] {
  // Where changes have commit hashes, a bullet without one is an unindented part of the change above.
  const itemStart = /^[-*] [0-9a-f]{7,40}: /m.test(section)
    ? /^[-*] (?:[0-9a-f]{7,40}: |Updated dependencies|@solid-primitives\/)/
    : /^[-*] /;
  const items: string[] = [];
  let current: string[] | null = null;
  for (const line of section.split("\n")) {
    if (itemStart.test(line)) {
      if (current) items.push(current.join("\n"));
      current = [line.slice(2)];
    } else if (current) {
      current.push(line.replace(/^ {1,2}/, ""));
    } else if (line.trim()) {
      current = [line];
    }
  }
  if (current) items.push(current.join("\n"));
  return items.map(item => item.trim()).filter(Boolean);
}

function parseRelease(version: string, body: string, date: string | null): Release {
  const release: Release = { version, date, changes: [], dependencies: [] };
  // [text, "Major", text, "Patch", text, …]
  const parts = body.split(/^### (Major|Minor|Patch) Changes[ \t]*$/m);
  for (let i = 0; i < parts.length; i += 2) {
    const kind = i === 0 ? null : (parts[i - 1]!.toLowerCase() as Kind);
    for (const item of splitItems(parts[i]!)) {
      // Older changelogs have the updated packages as plain items, without the "Updated" line.
      if (/^(Updated dependencies|@solid-primitives\/[\w-]+@\S+$)/.test(item)) {
        for (const [, name, depVersion] of item.matchAll(
          /^(?:- )?@solid-primitives\/([\w-]+)@(\S+)/gm,
        )) {
          release.dependencies.push({ name: name!, version: depVersion! });
        }
        continue;
      }
      const [, commit = null, text] = item.match(/^(?:([0-9a-f]{7,40}): )?([^]*)$/)!;
      release.changes.push({ kind, commit, body: text! });
    }
  }
  return release;
}

export function parseChangelog(source: string, dates: ReadonlyMap<string, string>): Changelog {
  const [, ...sections] = source.split(/^## /m);
  const versions: { title: string; body: string }[] = [];
  let legacy: Changelog["legacy"] = null;
  for (const section of sections) {
    const [title = "", ...rest] = section.split("\n");
    const parsed = { title: title.trim(), body: rest.join("\n").trim() };
    if (/^\d+\.\d+\.\d+/.test(parsed.title)) versions.push(parsed);
    else if (/^Changelog up to/i.test(parsed.title)) legacy = parsed;
    // A heading written inside of a changeset: part of the release above.
    else if (versions.length > 0) versions.at(-1)!.body += `\n\n## ${section.trim()}`;
    else throw new Error(`Unexpected section "## ${parsed.title}" before the first release`);
  }
  const stable = new Set(versions.map(s => s.title).filter(v => !isPrerelease(v)));
  return {
    releases: versions
      // The notes of a stable release repeat those of its prereleases.
      .filter(s => !isPrerelease(s.title) || !stable.has(s.title.split("-")[0]!))
      .map(s => parseRelease(s.title, s.body, dates.get(s.title) ?? null)),
    legacy,
  };
}

/**
 * Hosted builds often start from a shallow clone, where every file seems to come from the newest
 * commit. Fetch the rest, or all release dates (and the "Last Updated" cells) would be wrong.
 */
export function ensureFullHistory(rootDir: string, repoUrl: string): void {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: rootDir, encoding: "utf8" }).trim();
  if (git("rev-parse", "--is-shallow-repository") !== "true") return;
  // oxlint-disable-next-line no-console
  console.log("Shallow clone: fetching the full history for release dates…");
  // By commit, so it also works for builds of a branch.
  git("fetch", "--unshallow", "--quiet", "--no-tags", repoUrl, git("rev-parse", "HEAD"));
}

/**
 * package -> version -> ISO day of the commit that added the version to the CHANGELOG. For a renamed
 * package that includes the releases under its former name.
 */
export function getReleaseDates(rootDir: string): Map<string, Map<string, string>> {
  const log = execFileSync(
    "git",
    // prettier-ignore
    ["log", "--reverse", "--format=commit:%as", "-p", "--unified=0", "--find-renames", "--no-color", "--no-ext-diff", "--", "packages/*/CHANGELOG.md"],
    { cwd: rootDir, encoding: "utf8", maxBuffer: 1024 ** 3 },
  );
  const dates = new Map<string, Map<string, string>>();
  let day = "";
  let versions: Map<string, string> | undefined;
  let renamedFrom = "";
  const formerDates = new Map<string, ReadonlyMap<string, string>>();
  for (const line of log.split("\n")) {
    if (line.startsWith("commit:")) day = line.slice("commit:".length);
    else if (line.startsWith("rename from ")) renamedFrom = line.split("/")[1]!;
    else if (line.startsWith("rename to ")) {
      const former = [...(formerDates.get(renamedFrom) ?? []), ...(dates.get(renamedFrom) ?? [])];
      formerDates.set(line.split("/")[1]!, new Map(former));
    } else if (line.startsWith("+++ ")) {
      const name = line.match(/packages\/([^/]+)\/CHANGELOG\.md/)?.[1];
      versions = name === undefined ? undefined : (dates.get(name) ?? new Map());
      if (name !== undefined) dates.set(name, versions!);
    } else if (versions && line.startsWith("+## ")) {
      const version = line.slice("+## ".length).trim();
      if (!versions.has(version)) versions.set(version, day);
    }
  }
  for (const [name, former] of formerDates) {
    dates.set(name, new Map([...former, ...(dates.get(name) ?? [])]));
  }
  return dates;
}

// ---- Markdown -> MDX -----------------------------------------------------------------------------

/** Applies `fn` to the Markdown outside of fenced code blocks and code spans. */
function mapProse(markdown: string, fn: (prose: string) => string): string {
  const fence =
    /^([ \t]*(?:> ?)*(?:[-*] )?[ \t]*)(`{3,}|~{3,})[^\n]*\n(?:[^]*?\n)??[ \t]*(?:> ?)*[ \t]*\2[`~]*[ \t]*$/;
  // A code span can continue on the next line, but not into another block.
  const span =
    /(?<!`)(`+)(?!`)(?:(?!\n[ \t]*(?:\n|[-*+>#|]|\d+[.)]|`{3}|~{3}|:{3}))[^])*?(?<!`)\1(?!`)/;
  const code = new RegExp(`${fence.source}|${span.source.replace("\\1", "\\3")}`, "gm");
  let out = "";
  let last = 0;
  for (const match of markdown.matchAll(code)) {
    out += fn(markdown.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + fn(markdown.slice(last));
}

/**
 * CHANGELOGs are plain Markdown, where `<For>` or `{ a }` outside of code is just text. In MDX those
 * are JSX and expressions, and would break the build or disappear from the page.
 */
export function toMdx(markdown: string, repoUrl: string): string {
  return mapProse(markdown, prose =>
    prose
      .replace(/<(https?:\/\/[^\s>]+)>/g, "[$1]($1)")
      .replace(/\\?([{}])/g, "\\$1")
      .replace(/\\?</g, "&lt;")
      // `:name` is a directive
      .replace(/\\?:(?=[a-zA-Z:])/g, "\\:")
      .replace(/^(im|ex)(?=port\b)/gm, m => `&#${m.charCodeAt(0)};${m[1]}`)
      // keep the page outline to the release headings
      .replace(/^([ \t]*)#{1,3}(?= )/gm, "$1####")
      // issue references, except in links and URLs; six digits are a color
      .replace(
        /!?\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])|https?:\/\/\S+|(?<![\w/&#])#([1-9]\d{1,4})\b/g,
        (match, issue?: string) => (issue ? `[#${issue}](${repoUrl}/issues/${issue})` : match),
      ),
  );
}

/** First paragraph of a change, on one line. */
function summarize(body: string): string {
  const [first = ""] = body
    .replace(/^#{1,6} .*\n*/, "")
    .split(/\n[ \t]*\n|\n[ \t]*(?:[-*] |```|#{1,6} )/);
  return first
    .replace(/\s*\n\s*/g, " ")
    .trim()
    .replace(/:$/, "");
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Renders the inline Markdown of a summary, for the filtered feed, which isn't compiled by MDX. */
export function inlineToHtml(markdown: string, repoUrl: string): string {
  const kept: string[] = [];
  const keep = (html: string) => `\0${kept.push(html) - 1}\0`;
  const link = (href: string, html: string) =>
    /^(https?:\/\/|\/|#)/.test(href)
      ? `${keep(`<a href="${href}"${href.startsWith("http") ? ' target="_blank" rel="noopener noreferrer"' : ""}>`)}${html}${keep("</a>")}`
      : html;
  let html = markdown
    .replace(/(?<!`)(`+)(?!`)([^]*?[^`])\1(?!`)/g, (_, _ticks, code: string) =>
      keep(`<code>${escapeHtml(code.replace(/^ (.*) $/, "$1"))}</code>`),
    )
    .replace(/\\([!-/:-@[-`{-~])/g, (_, char: string) => keep(escapeHtml(char)))
    .replace(/<(https?:\/\/[^\s>]+)>/g, "[$1]($1)");
  html = escapeHtml(html)
    .replace(/!?\[([^\]]*)\]\(([^)\s]*)\)/g, (_, text: string, href: string) => link(href, text))
    .replace(/(?<![\w/&#])#([1-9]\d{1,4})\b/g, (match, issue: string) =>
      link(`${repoUrl}/issues/${issue}`, match),
    )
    .replace(/\*\*(\S(?:[^]*?\S)?)\*\*/g, "<strong>$1</strong>")
    .replace(/(?<![\w*])([*_])(?=\S)([^*_]*?\S)\1(?![\w*])/g, "<em>$2</em>");
  // Twice, for code inside of a link's text.
  for (let i = 0; i < 2; i++) html = html.replace(/\0(\d+)\0/g, (_, index) => kept[index]!);
  return html;
}

// ---- pages ---------------------------------------------------------------------------------------

function frontmatter(title: string, description: string): string {
  const data = { title, description, lastUpdated: false, prev: false, next: false };
  return `---\n${Object.entries(data)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n")}\n---\n`;
}

function pager(base: string, page: number, pages: number): string {
  if (pages === 1) return "";
  const link = (target: number, label: string, attrs = "") =>
    `<a href="${pageHref(base, target)}"${attrs}>${label}</a>`;
  const shown = [...new Set([1, page - 1, page, page + 1, pages])].filter(
    n => n >= 1 && n <= pages,
  );
  const items = shown.flatMap((n, i) => [
    ...(i > 0 && n - shown[i - 1]! > 1 ? [`<span aria-hidden="true">…</span>`] : []),
    link(n, String(n), ` aria-label="Page ${n}"${n === page ? ' aria-current="page"' : ""}`),
  ]);
  if (page > 1) items.unshift(link(page - 1, "← Newer", ' rel="prev"'));
  if (page < pages) items.push(link(page + 1, "Older →", ' rel="next"'));
  return `<nav class="cl-pager" aria-label="Changelog pages">${items.join("")}</nav>`;
}

/**
 * Writes the changelog routes, and the data for filtering the feed (src/components/ChangelogFeed.tsx).
 * Returns how many pages there are.
 */
export function writeChangelogPages(
  packages: readonly ChangelogPackage[],
  routesDir: string,
  generatedDir: string,
  repoUrl: string,
): number {
  const dir = path.join(routesDir, "changelog");
  fs.rmSync(dir, { recursive: true, force: true });
  let written = 0;
  const write = (base: string, page: number, content: string[]) => {
    const file = path.join(routesDir, base, `${page === 1 ? "index" : page}.mdx`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${content.filter(Boolean).join("\n\n")}\n`);
    written++;
  };

  // package -> version -> page, to link a release directly to the page it's on
  const pageOf = new Map(
    packages.map(({ name, changelog }) => [
      name,
      new Map(changelog.releases.map((r, i) => [r.version, Math.floor(i / RELEASES_PER_PAGE) + 1])),
    ]),
  );
  const releaseHref = (name: string, version: string) => {
    const page = pageOf.get(name)?.get(version);
    return page && `${pageHref(`/changelog/${name}`, page)}#${releaseAnchor(version)}`;
  };

  const releaseSection = (release: Release) => {
    const out = [
      `<a id="${releaseAnchor(release.version)}" class="cl-anchor"></a>`,
      `## ${release.version}`,
      release.date
        ? `<p class="cl-meta"><time datetime="${release.date}">${formatDay(release.date)}</time></p>`
        : "",
    ];
    let kind: Kind | null = null;
    for (const change of release.changes) {
      if (change.kind && change.kind !== kind) {
        out.push(`<p class="cl-kind cl-${change.kind}">${change.kind}</p>`);
      }
      kind = change.kind;
      const commit = change.commit
        ? `[\`${change.commit.slice(0, 7)}\`](${repoUrl}/commit/${change.commit}) `
        : "";
      const text = `${commit}${toMdx(change.body, repoUrl)}`;
      out.push(text.startsWith("#") ? text : `- ${text}`.replace(/\n(?=.)/g, "\n  "));
    }
    if (release.dependencies.length > 0) {
      const links = release.dependencies.map(dep => {
        const href = releaseHref(dep.name, dep.version);
        return href ? `[${dep.name} ${dep.version}](${href})` : `${dep.name} ${dep.version}`;
      });
      out.push(`Updated dependencies\\: ${links.join(", ")}`);
    } else if (release.changes.length === 0) {
      out.push("No notable changes.");
    }
    return out.filter(Boolean).join("\n\n");
  };

  for (const { name, title, changelog } of packages) {
    const base = `/changelog/${name}`;
    const { releases, legacy } = changelog;
    const pages = Math.max(1, Math.ceil(releases.length / RELEASES_PER_PAGE));
    const versionPages = JSON.stringify(Object.fromEntries(pageOf.get(name)!));
    for (let page = 1; page <= pages; page++) {
      write(base, page, [
        frontmatter(
          `${title} Changelog${page > 1 ? ` (page ${page})` : ""}`,
          `Release notes for @solid-primitives/${name}`,
        ),
        `import { ChangelogRedirect } from "../../../components/ChangelogRedirect";`,
        `# ${title} Changelog`,
        `Release notes for [\`@solid-primitives/${name}\`](/${name}). See also [npm](https://www.npmjs.com/package/@solid-primitives/${name}?activeTab=versions) and [all releases](/changelog).`,
        `<ChangelogRedirect base="${base}" page={${page}} pages={${versionPages}} />`,
        ...releases
          .slice((page - 1) * RELEASES_PER_PAGE, page * RELEASES_PER_PAGE)
          .map(releaseSection),
        page === pages && legacy ? `## Earlier versions\n\n${toMdx(legacy.body, repoUrl)}` : "",
        releases.length === 0 && !legacy ? "Not released yet." : "",
        pager(base, page, pages),
      ]);
    }
  }

  // The feed: the same change released in several packages is listed once.
  type FeedChange = {
    summary: string;
    kind: Kind | null;
    releases: [name: string, version: string][];
  };
  const days = new Map<string, Map<string, FeedChange>>();
  for (const { name, changelog } of packages) {
    for (const { version, date, changes } of changelog.releases) {
      if (!date) continue;
      for (const change of changes) {
        const summary = summarize(change.body);
        if (!summary) continue;
        const day = days.get(date) ?? new Map<string, FeedChange>();
        days.set(date, day);
        const key = `${change.commit}\0${change.kind}\0${summary}`;
        const entry = day.get(key) ?? { summary, kind: change.kind, releases: [] };
        day.set(key, entry);
        if (!entry.releases.some(([n, v]) => n === name && v === version)) {
          entry.releases.push([name, version]);
        }
      }
    }
  }
  const sortedDays = [...days].sort(([a], [b]) => b.localeCompare(a));
  const entries: FeedEntry[] = sortedDays.flatMap(([date, changes]) =>
    [...changes.values()].map(({ summary, kind, releases }) => ({
      date,
      kind,
      releases,
      html: inlineToHtml(summary, repoUrl),
    })),
  );
  fs.writeFileSync(path.join(generatedDir, "changelog-feed.json"), JSON.stringify(entries));

  const feed: string[][] = [];
  let room = 0;
  for (const [day, changes] of sortedDays) {
    if (room <= 0) {
      feed.push([]);
      room = FEED_CHANGES_PER_PAGE;
    }
    room -= changes.size;
    const items = [...changes.values()].map(({ summary, kind, releases }) => {
      const links = releases.map(([n, v]) => `[${n} ${v}](${releaseHref(n, v)})`).join(", ");
      const badge = kind ? `<span class="cl-kind cl-${kind}">${kind}</span> ` : "";
      return `- ${badge}**${links}** — ${toMdx(summary, repoUrl)}`;
    });
    feed.at(-1)!.push(`## ${formatDay(day)}\n\n${items.join("\n")}`);
  }
  feed.forEach((content, i) => {
    write("/changelog", i + 1, [
      frontmatter(
        `Changelog${i > 0 ? ` (page ${i + 1})` : ""}`,
        "Every release of the Solid Primitives packages, newest first",
      ),
      `import { ChangelogFeed } from "../../components/ChangelogFeed";`,
      "# Changelog",
      "Every release, newest first. Follow a package to its full release notes. Releases that only update dependencies are left out here.",
      "<ChangelogFeed>",
      ...content,
      pager("/changelog", i + 1, feed.length),
      "</ChangelogFeed>",
    ]);
  });
  return written;
}
