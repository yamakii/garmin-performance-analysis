import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, useLocation } from "react-router-dom";
import NextApp from "./next/NextApp";

const OldApp = lazy(() => import("./OldApp"));

/**
 * Scroll restoration for the SPA (#914).
 *
 * A browser resets the scroll position on every document load; a client-side
 * route change does not, so following a link from halfway down the activity
 * list used to open the next page already scrolled past its heading. Landing
 * at the top on navigation is what the reader expects from a page change.
 *
 * A hash navigation is the exception: the anchor target owns the position, and
 * scrolling to the top would undo the jump to the linked section.
 */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash !== "") {
      return;
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

/**
 * The old look lives under /old with a router of its own (#1931). The two only
 * link to each other with a full load, so the address is read once.
 */
export default function App() {
  const isOld = /^\/old(\/|$)/.test(window.location.pathname);
  return (
    <BrowserRouter basename={isOld ? "/old" : undefined}>
      <ScrollToTop />
      {isOld ? (
        <Suspense fallback={null}>
          <OldApp />
        </Suspense>
      ) : (
        <NextApp />
      )}
    </BrowserRouter>
  );
}
