/**
 * Where a link inside /next goes (#1894).
 *
 * The new pages are built one at a time. A page that exists opens under /next;
 * one that does not opens the current page, so nothing is ever a dead end. Add
 * a page here when its route is added to `NextApp`.
 */
const BUILT = new Set([
  "/",
  "/activities",
  "/condition",
  "/goal",
  "/performance",
  "/plan",
  "/weekly-notes",
  "/weekly-reviews",
]);
/** Pages with an id in their address. */
const BUILT_DETAIL = [
  /^\/activities\/\d+$/,
  /^\/weekly-notes\/\d{4}-\d{2}-\d{2}$/,
  /^\/weekly-reviews\/\d{4}-\d{2}-\d{2}$/,
];

export function nextPath(path: string): string {
  const [pathname] = path.split(/[?#]/);
  return BUILT.has(pathname) ||
    BUILT_DETAIL.some((pattern) => pattern.test(pathname))
    ? `/next${path.replace(/^\/(?=$|[?#])/, "")}`
    : path;
}

/** The current page behind a /next address, for the way back. */
export function currentPath(pathname: string): string {
  return pathname.replace(/^\/next/, "") || "/";
}
