import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
// The face of the new look. Imported here and not in main.tsx, so the current
// pages do not load it.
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
const NotFound = lazy(() => import("../pages/NotFound"));

/** The pages of the new look, under /next until all of them are ready (#1894). */
export default function NextApp() {
  return (
    <NextShell>
      <Suspense fallback={<Waiting />}>
        <Routes>
          <Route path="/next" element={<NextHome />} />
          <Route path="/next/condition" element={<NextCondition />} />
          <Route path="/next/activities/:id" element={<NextRun />} />
          <Route path="/next/performance" element={<NextPerformance />} />
          <Route path="/next/goal" element={<NextGoal />} />
          <Route path="/next/activities" element={<NextRuns />} />
          <Route path="/next/plan" element={<NextPlan />} />
          <Route path="/next/weekly-reviews" element={<NextReviews />} />
          <Route
            path="/next/weekly-reviews/:weekStart"
            element={<NextReview />}
          />
          <Route path="/next/weekly-notes" element={<NextNote />} />
          <Route path="/next/weekly-notes/:weekStart" element={<NextNote />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </NextShell>
  );
}
