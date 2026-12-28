import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { currentPath, nextPath } from "./links";

const PAGES = [
  { path: "/", label: "ホーム" },
  { path: "/activities", label: "ラン" },
  { path: "/condition", label: "体調" },
  { path: "/performance", label: "走力" },
  { path: "/goal", label: "目標" },
  { path: "/plan", label: "計画" },
];

/** Frame of every /next page: the six names, the page, and the way back. */
export default function NextShell({ children }: { children: ReactNode }) {
  const current = currentPath(useLocation().pathname);
  return (
    <div className="nx">
      <a href="#main" className="nx-skip">
        本文へスキップ
      </a>
      <div className="nx-column">
        <nav aria-label="メインナビゲーション" className="nx-nav">
          {PAGES.map(({ path, label }) => (
            <Link
              key={path}
              to={nextPath(path)}
              aria-current={
                path === current || current.startsWith(`${path}/`)
                  ? "page"
                  : undefined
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
