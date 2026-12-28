import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
// The face of the new look. Imported here and not in main.tsx, so the current
// pages do not load it.
import "@fontsource/zen-kaku-gothic-new/400.css";
import "@fontsource/zen-kaku-gothic-new/500.css";
import "@fontsource/zen-kaku-gothic-new/700.css";
import "./next.css";
import NextShell from "./NextShell";
import { Waiting } from "./parts";

const NextCondition = lazy(() => import("./condition/NextCondition"));
const NextRun = lazy(() => import("./run/NextRun"));
const NextPerformance = lazy(() => import("./performance/NextPerformance"));
const NextGoal = lazy(() => import("./goal/NextGoal"));
const NotFound = lazy(() => import("../pages/NotFound"));

/**
 * The pages of the new look, under /next until all of them are ready (#1894).
 * The page to land on is the condition page until the home page is built.
 */
export default function NextApp() {
  return (
    <NextShell>
      <Suspense fallback={<Waiting />}>
        <Routes>
          <Route
            path="/next"
            element={<Navigate to="/next/condition" replace />}
          />
          <Route path="/next/condition" element={<NextCondition />} />
          <Route path="/next/activities/:id" element={<NextRun />} />
          <Route path="/next/performance" element={<NextPerformance />} />
          <Route path="/next/goal" element={<NextGoal />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </NextShell>
  );
}
