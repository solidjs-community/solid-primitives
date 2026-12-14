import type { FileEntry } from "@tauri-apps/api/fs";
import type { AsyncFileSystemAdapter } from "./types.ts";
import type * as TauriFS from "@tauri-apps/api/fs";

/**
 * Structural copy of `FsDirOptions` from `@tauri-apps/api/fs` (v1); `dir` is a `BaseDirectory`
 * value. Declared here so the published types don't depend on `@tauri-apps/api`, which is only a
 * devDependency (the adapter talks to `window.__TAURI__.fs` at runtime).
 */
type TauriFsDirOptions = { dir?: number; recursive?: boolean };

export const makeTauriFileSystem = (
  options: TauriFsDirOptions = { dir: 22 /* BaseDirectory.AppData */ },
): AsyncFileSystemAdapter | null =>
  ((taurifs: typeof TauriFS | undefined | null) =>
    taurifs
      ? {
          async: true as const,
          getType: (path: string) =>
            taurifs.exists(path, options).then((present: boolean) =>
              present
                ? taurifs
                    .readDir(path)
                    .then(() => "dir" as const)
                    .catch(() => "file" as const)
                : null,
            ),
          mkdir: (path: string) => taurifs.createDir(path, { ...options, recursive: true }),
          readdir: (path: string) =>
            taurifs.readDir(path, options).then((entries: FileEntry[]) =>
              entries.reduce((list, entry) => {
                entry.name && list.push(entry.name);
                return list;
              }, [] as string[]),
            ),
          readFile: (path: string) => taurifs.readTextFile(path, options),
          rename: (previous: string, next: string) => taurifs.renameFile(previous, next),
          rm: (path: string) =>
            taurifs
              .readDir(path)
              .then(() => taurifs.removeDir(path, { ...options, recursive: true }))
              .catch(() => taurifs.removeFile(path, options)),
          writeFile: (path: string, data: string) => taurifs.writeTextFile(path, data),
        }
      : null)((globalThis as any).__TAURI__?.fs);
