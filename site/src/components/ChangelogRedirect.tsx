import { createEffect } from "solid-js";
import { useLocation, useNavigate } from "@solidjs/router";

/** Finds the release for "v1.0.2", or for "102", the id of its heading. */
const findVersion = (versions: string[], id: string) =>
  versions.find(version => `v${version}` === id) ??
  versions.find(version => version.replaceAll(".", "") === id);

/**
 * Makes `/changelog/<package>#v1.0.2` a permanent link. Releases move to later pages as new ones
 * come out, so when the linked one isn't on this page, go to the page that has it.
 */
export function ChangelogRedirect(props: {
  base: string;
  page: number;
  /** version -> page */
  pages: Record<string, number>;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  createEffect(
    () => location.hash,
    hash => {
      const version = findVersion(Object.keys(props.pages), hash.slice(1));
      const page = version && props.pages[version];
      if (!page || page === props.page) return;
      navigate(`${props.base}${page === 1 ? "" : `/${page}`}#v${version}`, { replace: true });
    },
  );
  return null;
}
