import { lazy, Suspense } from "react";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";
import SitePage from "./pages/SitePage";

// deck.gl is large, so the Bronx map loads only when someone opens it.
const BronxHousing = lazy(() => import("./pages/BronxHousing"));
const OrbitStudio = lazy(() => import("./pages/OrbitStudio"));
const BronxImmerseIndex = lazy(() => import("./pages/BronxImmerse").then((m) => ({ default: m.BronxImmerseIndex })));
const BronxImmerseStory = lazy(() => import("./pages/BronxImmerse").then((m) => ({ default: m.BronxImmerseStory })));
const loading = <p className="grid h-screen place-items-center text-parchment/60">Loading…</p>;

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "")}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/site/:slug" element={<SitePage />} />
        <Route
          path="/bronx"
          element={
            <Suspense fallback={loading}>
              <BronxHousing />
            </Suspense>
          }
        />
        <Route
          path="/bronx/immerse"
          element={
            <Suspense fallback={loading}>
              <BronxImmerseIndex />
            </Suspense>
          }
        />
        <Route
          path="/bronx/immerse/:slug"
          element={
            <Suspense fallback={loading}>
              <BronxImmerseStory />
            </Suspense>
          }
        />
        <Route
          path="/orbit"
          element={
            <Suspense fallback={loading}>
              <OrbitStudio />
            </Suspense>
          }
        />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  );
}
