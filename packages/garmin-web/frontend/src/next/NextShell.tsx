import { useMemo, type ReactNode } from "react";
import { createPath, Link, useLocation } from "react-router-dom";
import { ArrivalContext, useArrival } from "./arrival";

/** `also`: pages reached from this one that have no name of their own here. */
const PAGES = [
  { path: "/", label: "ホーム" },
  { path: "/activities", label: "ラン" },
  { path: "/condition", label: "体調" },
  { path: "/performance", label: "走力", also: "/weekly-notes" },
  { path: "/goal", label: "目標" },
  { path: "/plan", label: "計画", also: "/weekly-reviews" },
];

/** Frame of every page: the six names, the page, and the way to the old look. */
export default function NextShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const current = location.pathname;
  const { arriving, wait } = useArrival(current);
  const arrival = useMemo(() => ({ arriving, wait }), [arriving, wait]);
  const isAt = (path: string | undefined) =>
    path != null && (path === current || current.startsWith(`${path}/`));
  return (
    <div className="nx">
      <a href="#main" className="nx-skip">
        本文へスキップ
      </a>
      <div className={arriving ? "nx-column nx-arriving" : "nx-column"}>
        <nav aria-label="メインナビゲーション" className="nx-nav">
          {PAGES.map(({ path, label, also }) => (
            <Link
              key={path}
              to={path}
              aria-current={
                isAt(path) || isAt(also) ? "page" : undefined
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          <ArrivalContext value={arrival}>{children}</ArrivalContext>
        </main>
        <footer className="nx-foot">
          {/* Another router serves the old look, so this is a full load. */}
          <a href={`/old${createPath(location)}`} className="nx-link">
            このページを前の画面で見る
          </a>
        </footer>
      </div>
    </div>
  );
}
