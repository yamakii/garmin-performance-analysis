import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { currentPath, nextPath } from "./links";

/** `also`: pages reached from this one that have no name of their own here. */
const PAGES = [
  { path: "/", label: "ホーム" },
  { path: "/activities", label: "ラン" },
  { path: "/condition", label: "体調" },
  { path: "/performance", label: "走力", also: "/weekly-notes" },
  { path: "/goal", label: "目標" },
  { path: "/plan", label: "計画", also: "/weekly-reviews" },
];

/** Frame of every /next page: the six names, the page, and the way back. */
export default function NextShell({ children }: { children: ReactNode }) {
  const current = currentPath(useLocation().pathname);
  const isAt = (path: string | undefined) =>
    path != null && (path === current || current.startsWith(`${path}/`));
  return (
    <div className="nx">
      <a href="#main" className="nx-skip">
        本文へスキップ
      </a>
      <div className="nx-column">
        <nav aria-label="メインナビゲーション" className="nx-nav">
          {PAGES.map(({ path, label, also }) => (
            <Link
              key={path}
              to={nextPath(path)}
              aria-current={
                isAt(path) || isAt(also) ? "page" : undefined
              }
            >
              {label}
            </Link>
          ))}
        </nav>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="nx-foot">
          新しい画面の試し見です。
          <Link to={current} className="nx-link">
            今の画面で見る
          </Link>
        </footer>
      </div>
    </div>
  );
}
