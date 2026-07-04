import { Suspense, lazy, useEffect, type ComponentType, type LazyExoticComponent } from "react";
import { createBrowserRouter, isRouteErrorResponse, useRouteError } from "react-router";
import { Layout } from "./components/layout";
import { HomePage } from "./components/home-page";
import { CreatePage } from "./components/create-page";
import { CreateNftPage } from "./components/create-nft-page";
import { GenerateWizard, UploadWizard } from "./components/create-wizard";
import { StickerWizardPage } from "./components/sticker-wizard";
import { SbtCreatePage } from "./components/sbt-create-page";
import { maybeRecoverFromChunkError } from "./lib/chunk-recovery";
import { routeModuleLoaders } from "./lib/route-prefetch";

const ExplorePage = lazy(async () => ({ default: (await routeModuleLoaders.explore()).ExplorePage }));
const CollectionPage = lazy(async () => ({ default: (await routeModuleLoaders.collection()).CollectionPage }));
const DashboardPage = lazy(async () => ({ default: (await routeModuleLoaders.dashboard()).DashboardPage }));
const ManagePage = lazy(async () => ({ default: (await routeModuleLoaders.manage()).ManagePage }));
const ToolsPage = lazy(async () => ({ default: (await routeModuleLoaders.tools()).ToolsPage }));
const DocsPage = lazy(async () => ({ default: (await routeModuleLoaders.docs()).DocsPage }));

function RouteFallback() {
  return (
    <div className="px-4 py-10">
      <div className="rounded-3xl border border-border bg-card p-4">
        <div className="h-3 w-24 rounded-full bg-primary/15 mb-4 animate-pulse" />
        <div className="h-7 w-2/3 rounded-full bg-secondary mb-2 animate-pulse" />
        <div className="h-3 w-full rounded-full bg-secondary mb-2 animate-pulse" />
        <div className="h-3 w-5/6 rounded-full bg-secondary mb-5 animate-pulse" />
        <div className="grid grid-cols-2 gap-3">
          <div className="h-32 rounded-2xl bg-secondary animate-pulse" />
          <div className="h-32 rounded-2xl bg-secondary animate-pulse" />
        </div>
      </div>
    </div>
  );
}

function withSuspense(LazyComponent: LazyExoticComponent<ComponentType>) {
  return function SuspendedRoute() {
    return (
      <Suspense fallback={<RouteFallback />}>
        <LazyComponent />
      </Suspense>
    );
  };
}

function NotFound() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-32 text-center">
      <div className="text-6xl text-primary/30 mb-4">404</div>
      <h1 className="text-2xl text-foreground mb-2">Page Not Found</h1>
      <p className="text-muted-foreground mb-6">The page you're looking for doesn't exist or has been moved.</p>
      <a href="/" className="px-5 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm inline-block hover:bg-primary/90">Go Home</a>
    </div>
  );
}

function RouteErrorBoundary() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? error.status === 404
      ? "This page does not exist anymore."
      : error.statusText || "This screen could not be loaded."
    : error instanceof Error
      ? error.message
      : "Something went wrong while loading this screen.";

  useEffect(() => {
    void maybeRecoverFromChunkError(error);
  }, [error]);

  return (
    <div className="min-h-screen bg-background px-4 py-10 text-foreground">
      <div className="mx-auto flex min-h-[70vh] w-full max-w-md items-center">
        <div className="w-full rounded-[28px] border border-border bg-card p-6 shadow-[0_24px_80px_rgba(0,0,0,0.18)]">
          <div className="mb-3 inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 text-[10px] text-primary">
            OnMint
          </div>
          <h1 className="mb-2 text-xl text-foreground">Screen unavailable</h1>
          <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
            The app hit an unexpected state. Reload this screen or return to the main feed.
          </p>
          <div className="mb-5 rounded-2xl border border-border bg-secondary/70 p-3 text-xs text-muted-foreground">
            {message}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => window.location.reload()}
              className="rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground"
            >
              Reload
            </button>
            <a
              href="/"
              className="rounded-2xl border border-border px-4 py-3 text-center text-sm text-foreground"
            >
              Go Home
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    path: "/",
    Component: Layout,
    ErrorBoundary: RouteErrorBoundary,
    children: [
      { index: true, Component: HomePage },
      { path: "explore", Component: withSuspense(ExplorePage) },
      { path: "collection/:id", Component: withSuspense(CollectionPage) },
      { path: "create", Component: CreatePage },
      { path: "create/nft", Component: CreateNftPage },
      { path: "create/stickers", Component: StickerWizardPage },
      { path: "create/sbt", Component: SbtCreatePage },
      { path: "create/nft/generate", Component: GenerateWizard },
      { path: "create/nft/upload", Component: UploadWizard },
      { path: "create/generate", Component: GenerateWizard },
      { path: "create/upload", Component: UploadWizard },
      { path: "dashboard", Component: withSuspense(DashboardPage) },
      { path: "manage/:id", Component: withSuspense(ManagePage) },
      { path: "tools", Component: withSuspense(ToolsPage) },
      { path: "docs", Component: withSuspense(DocsPage) },
      { path: "*", Component: NotFound },
    ],
  },
]);
