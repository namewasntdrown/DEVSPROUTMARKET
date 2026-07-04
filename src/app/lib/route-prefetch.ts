export const routeModuleLoaders = {
  explore: () => import("../components/explore-page"),
  collection: () => import("../components/collection-page"),
  dashboard: () => import("../components/dashboard-page"),
  manage: () => import("../components/manage-page"),
  tools: () => import("../components/tools-page"),
  docs: () => import("../components/docs-page"),
} as const;

export type RoutePrefetchKey = keyof typeof routeModuleLoaders;

const routePrefetches = new Map<RoutePrefetchKey, Promise<unknown>>();

function reportPrefetchError(error: unknown) {
  if (import.meta.env.DEV) {
    console.warn("Route prefetch failed", error);
  }
}

function getConnection() {
  if (typeof navigator === "undefined") {
    return null;
  }

  return (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection ?? null;
}

export function shouldUseResourcePrefetch() {
  if (typeof window === "undefined") {
    return false;
  }

  const connection = getConnection();

  if (connection?.saveData) {
    return false;
  }

  if (connection?.effectiveType && /2g/.test(connection.effectiveType)) {
    return false;
  }

  return true;
}

export function scheduleIdleTask(task: () => void, timeout = 1200) {
  if (typeof window === "undefined") {
    return;
  }

  if ("requestIdleCallback" in window) {
    window.requestIdleCallback(() => {
      task();
    }, { timeout });
    return;
  }

  window.setTimeout(task, Math.min(300, timeout));
}

export function prefetchRoute(route: RoutePrefetchKey) {
  if (!shouldUseResourcePrefetch()) {
    return Promise.resolve();
  }

  const existingPrefetch = routePrefetches.get(route);

  if (existingPrefetch) {
    return existingPrefetch;
  }

  const prefetchPromise = routeModuleLoaders[route]()
    .catch((error) => {
      routePrefetches.delete(route);
      throw error;
    });

  routePrefetches.set(route, prefetchPromise);
  return prefetchPromise;
}

export function scheduleRoutePrefetch(route: RoutePrefetchKey) {
  if (!shouldUseResourcePrefetch() || routePrefetches.has(route)) {
    return;
  }

  scheduleIdleTask(() => {
    void prefetchRoute(route).catch((error) => {
      reportPrefetchError(error);
    });
  });
}

export function swallowPrefetchError(error: unknown) {
  reportPrefetchError(error);
}
