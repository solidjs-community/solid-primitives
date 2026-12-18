/**
 * Resolves the root (`"."`) entry of a package `exports` map the way Node does: condition keys are
 * tried in the order they appear, the first one that is active (or `default`) wins, and arrays
 * fall through to their first resolvable item. Returns `undefined` when nothing matches.
 *
 * Only the target is resolved (not whether the file exists), so the published-manifest check can
 * ask "which file does a runtime with these conditions load?" rather than "is there some key
 * pointing at the server build?". The second question accepts maps where an earlier `default`
 * shadows the server targets.
 */
export function resolveRootExport(
  exports: unknown,
  conditions: ReadonlySet<string>,
): string | undefined {
  if (exports && typeof exports === "object" && !Array.isArray(exports)) {
    const keys = Object.keys(exports);
    if (keys.some(k => k.startsWith("."))) {
      return resolveTarget((exports as Record<string, unknown>)["."], conditions) ?? undefined;
    }
  }
  return resolveTarget(exports, conditions) ?? undefined;
}

function resolveTarget(
  target: unknown,
  conditions: ReadonlySet<string>,
): string | null | undefined {
  if (target === null) return null;
  if (typeof target === "string") return target;
  if (Array.isArray(target)) {
    for (const item of target) {
      const resolved = resolveTarget(item, conditions);
      if (typeof resolved === "string") return resolved;
    }
    return undefined;
  }
  if (target && typeof target === "object") {
    for (const [key, value] of Object.entries(target)) {
      if (key !== "default" && !conditions.has(key)) continue;
      const resolved = resolveTarget(value, conditions);
      if (resolved !== undefined) return resolved;
    }
  }
  return undefined;
}
