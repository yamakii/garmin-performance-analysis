import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import "@fontsource/zen-kaku-gothic-new/400.css";
import "@fontsource/zen-kaku-gothic-new/500.css";
import "@fontsource/zen-kaku-gothic-new/700.css";
import "./next.css";
import NextShell from "./NextShell";
import { Waiting } from "./parts";

const NextHome = lazy(() => import("./home/NextHome"));
const NextCondition = lazy(() => import("./condition/NextCondition"));
const NextRun = lazy(() => import("./run/NextRun"));
const NextPerformance = lazy(() => import("./performance/NextPerformance"));
const NextGoal = lazy(() => import("./goal/NextGoal"));
const NextRuns = lazy(() => import("./runs/NextRuns"));
const NextPlan = lazy(() => import("./plan/NextPlan"));
const NextReviews = lazy(() => import("./review/NextReviews"));
const NextReview = lazy(() => import("./review/NextReview"));
const NextNote = lazy(() => import("./notes/NextNote"));
const NotFound = lazy(() => import("./NotFound"));

/** `/trends` was split in two (#892); old bookmarks land on the condition page. */
function TrendsRedirect() {
  const { hash, search } = useLocation();
  return <Navigate to={{ pathname: "/condition", hash, search }} replace />;
}

/** The pages were tried out under /next before the switch (#1931). */
function TrialRedirect() {
  const { hash, pathname, search } = useLocation();
  return (
    <Navigate
      to={{ pathname: pathname.replace(/^\/next/, "") || "/", hash, search }}
      replace
    />
  );
}

/** The site: every page in the look that is read from its figures (#1894). */
export default function NextApp() {
  return (
    <NextShell>
      <Suspense fallback={<Waiting />}>
        <Routes>
          <Route path="/" element={<NextHome />} />
          <Route path="/condition" element={<NextCondition />} />
          <Route path="/activities/:id" element={<NextRun />} />
          <Route path="/performance" element={<NextPerformance />} />
          <Route path="/goal" element={<NextGoal />} />
          <Route path="/activities" element={<NextRuns />} />
          <Route path="/plan" element={<NextPlan />} />
          <Route path="/weekly-reviews" element={<NextReviews />} />
          <Route
            path="/weekly-reviews/:weekStart"
            element={<NextReview />}
          />
          <Route path="/weekly-notes" element={<NextNote />} />
          <Route path="/weekly-notes/:weekStart" element={<NextNote />} />
          <Route path="/trends" element={<TrendsRedirect />} />
          <Route path="/next/*" element={<TrialRedirect />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </NextShell>
  );
}
