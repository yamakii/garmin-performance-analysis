import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
// Morning Brief faces (Epic #1115) — only the weights the type scale uses:
// BIZ UDPGothic 400/700 for prose and headings, IBM Plex Mono 400/500/600
// for numerals, dates and labels.
import "@fontsource/biz-udpgothic/400.css";
import "@fontsource/biz-udpgothic/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-mono/600.css";
import Layout from "./components/Layout";
import { PageLoading } from "./components/PageState";

const Dashboard = lazy(() => import("./pages/Dashboard"));
const ActivityList = lazy(() => import("./pages/ActivityList"));
const ActivityDetail = lazy(() => import("./pages/ActivityDetail"));
const Condition = lazy(() => import("./pages/Condition"));
const Performance = lazy(() => import("./pages/Performance"));
const Goal = lazy(() => import("./pages/Goal"));
const Plan = lazy(() => import("./pages/Plan"));
const WeeklyReviews = lazy(() => import("./pages/WeeklyReviews"));
const WeeklyReviewDetail = lazy(() => import("./pages/WeeklyReviewDetail"));
const WeeklyNote = lazy(() => import("./pages/WeeklyNote"));
const NotFound = lazy(() => import("./pages/NotFound"));

/**
 * `/trends` was split into `/condition` and `/performance` (#892). Old
 * bookmarks and the Home snapshot tiles' deep links (`/trends#recovery`) land
 * on the condition page; the hash and query string are carried across so the
 * anchor still resolves.
 */
function TrendsRedirect() {
  const { hash, search } = useLocation();
  return <Navigate to={{ pathname: "/condition", hash, search }} replace />;
}

/**
 * The look before the switch (#1931), kept under /old until it is removed
 * (#1894). Its router has /old as its base, so its own links stay in it.
 */
export default function OldApp() {
  return (
    <Layout>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/activities" element={<ActivityList />} />
          <Route path="/activities/:id" element={<ActivityDetail />} />
          <Route path="/condition" element={<Condition />} />
          <Route path="/performance" element={<Performance />} />
          <Route path="/trends" element={<TrendsRedirect />} />
          <Route path="/goal" element={<Goal />} />
          <Route path="/plan" element={<Plan />} />
          {/* The review list left the nav for /plan (#983) but stays
              routable: the grid links into it and into each week. */}
          <Route path="/weekly-reviews" element={<WeeklyReviews />} />
          <Route
            path="/weekly-reviews/:weekStart"
            element={<WeeklyReviewDetail />}
          />
          {/* The coach's note on a week (#1888), reached from /performance;
              without a week it opens the latest. */}
          <Route path="/weekly-notes" element={<WeeklyNote />} />
          <Route path="/weekly-notes/:weekStart" element={<WeeklyNote />} />
          {/* Catch-all: unknown URLs land on 404 instead of a blank page. */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Layout>
  );
}
