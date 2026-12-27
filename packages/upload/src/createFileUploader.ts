import { createMemo, createStore, onCleanup } from "solid-js";
import { isServer } from "@solidjs/web";
import type {
  FileUploader,
  FileUploadEntry,
  SendFunction,
  UploadFile,
  UploadProgress,
  UploadStatus,
} from "./types.ts";

type UploadJob = { file: UploadFile; controller: AbortController };

/**
 * Primitive for uploading files with per-file and aggregate reactive state.
 *
 * Each file in a batch gets its own request (one `send` call per file, all in parallel).
 * Per-file `progress`, `status`, `error`, and `response` are tracked in a store array
 * for fine-grained reactivity — read `files[i].status` directly in JSX.
 * Aggregate `progress` and `status` are derived across all entries.
 *
 * Pass a `SendFunction` to control the transport. Use the exported `fileSender` factory
 * for XHR uploads, or supply your own to use fetch, WebSocket, etc. Keeping them separate
 * allows bundlers to tree-shake `fileSender` when it is not used.
 *
 * @param send - Transport function called once per file (e.g. `fileSender("/api/upload")`)
 *
 * @example
 * ```ts
 * import { createFileUploader, fileSender } from "@solid-primitives/upload";
 *
 * const { upload, files, progress, status } = createFileUploader(fileSender("/api/upload"));
 *
 * // Per-file state in JSX:
 * // <For each={files}>{f => <p>{f.file.name} — {f.progress.percentage}%</p>}</For>
 * ```
 */
function createFileUploader(send: SendFunction): FileUploader {
  if (isServer) {
    return {
      upload: async () => [],
      files: [] as readonly FileUploadEntry[],
      progress: () => ({ loaded: 0, total: 0, percentage: 0 }),
      status: () => "idle",
      abort: () => {},
      removeFile: () => {},
      clearFiles: () => {},
    };
  }

  const [files, setFiles] = createStore<FileUploadEntry[]>([]);
  // One job per entry of `files`, in the same order. Dropping a job makes its request's later writes no-ops.
  let jobs: UploadJob[] = [];

  /** Update the entry belonging to `job`, wherever removals have moved it; no-op once it is gone. */
  const updateEntry = (job: UploadJob, update: (entry: FileUploadEntry) => void) => {
    const idx = jobs.indexOf(job);
    if (idx !== -1) setFiles(s => update(s[idx]!));
  };

  const abort = () => jobs.forEach(job => job.controller.abort());

  const upload = async (uploadFiles: UploadFile[]): Promise<unknown[]> => {
    abort();
    const batch = uploadFiles.map((file): UploadJob => ({
      file,
      controller: new AbortController(),
    }));
    // Copied, because `removeFile` mutates `jobs` while `batch` is still in use below.
    jobs = [...batch];

    setFiles(() =>
      uploadFiles.map(file => ({
        file,
        progress: { loaded: 0, total: 0, percentage: 0 },
        status: "uploading" as UploadStatus,
        error: null,
        response: null,
      })),
    );

    const settled = await Promise.allSettled(
      batch.map(job =>
        new Promise<unknown>(resolve =>
          resolve(
            send(
              job.file,
              (p: UploadProgress) =>
                updateEntry(job, entry => {
                  entry.progress = p;
                }),
              job.controller.signal,
            ),
          ),
        ).then(
          result => {
            updateEntry(job, entry => {
              entry.status = "success";
              entry.response = result;
            });
            return result;
          },
          (err: unknown) => {
            const aborted = err instanceof DOMException && err.name === "AbortError";
            updateEntry(job, entry => {
              entry.status = aborted ? "aborted" : "error";
              entry.error = aborted ? null : err;
            });
            return undefined;
          },
        ),
      ),
    );

    return settled.map(r => (r.status === "fulfilled" ? r.value : undefined));
  };

  const removeFile = (fileName: string) => {
    const idx = jobs.findIndex(job => job.file.name === fileName);
    if (idx === -1) return;
    const [removed] = jobs.splice(idx, 1);
    setFiles(s => {
      s.splice(idx, 1);
    });
    removed!.controller.abort();
  };

  const clearFiles = () => {
    abort();
    jobs = [];
    setFiles(() => []);
  };

  // Transparent memos: the server creates no nodes here, so a plain memo would take a hydration id
  // the server never took and shift the ids of every later element (#1181). While hydrating the
  // store is empty, so they read the server's values.
  const progress = createMemo(
    (): UploadProgress => {
      if (files.length === 0) return { loaded: 0, total: 0, percentage: 0 };
      const loaded = files.reduce((sum, f) => sum + f.progress.loaded, 0);
      const total = files.reduce((sum, f) => sum + f.progress.total, 0);
      return {
        loaded,
        total,
        percentage: total === 0 ? 0 : Math.round((loaded / total) * 100),
      };
    },
    { transparent: true },
  );

  const status = createMemo(
    (): UploadStatus => {
      if (files.length === 0) return "idle";
      if (files.some(f => f.status === "uploading")) return "uploading";
      if (files.some(f => f.status === "error")) return "error";
      if (files.some(f => f.status === "aborted")) return "aborted";
      return "success";
    },
    { transparent: true },
  );

  onCleanup(abort);

  return { upload, files, progress, status, abort, removeFile, clearFiles };
}

export { createFileUploader };
