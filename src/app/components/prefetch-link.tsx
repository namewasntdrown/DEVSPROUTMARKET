import { forwardRef, useEffect, useRef, type Ref } from "react";
import { Link, type LinkProps } from "react-router";
import { prefetchRoute, scheduleIdleTask, shouldUseResourcePrefetch, swallowPrefetchError, type RoutePrefetchKey } from "../lib/route-prefetch";

type PrefetchMode = "auto" | "intent" | "viewport" | "off";

type PrefetchLinkProps = LinkProps & {
  route?: RoutePrefetchKey;
  prefetchData?: (() => void | Promise<unknown>) | undefined;
  prefetchMode?: PrefetchMode;
};

function assignRef<T>(ref: Ref<T> | undefined, value: T) {
  if (typeof ref === "function") {
    ref(value);
    return;
  }

  if (ref && typeof ref === "object") {
    ref.current = value;
  }
}

export const PrefetchLink = forwardRef<HTMLAnchorElement, PrefetchLinkProps>(function PrefetchLink(
  {
    route,
    prefetchData,
    prefetchMode = "auto",
    onPointerEnter,
    onFocus,
    onTouchStart,
    ...props
  },
  forwardedRef,
) {
  const linkRef = useRef<HTMLAnchorElement | null>(null);
  const prefetchedRef = useRef(false);
  const prefetchDataRef = useRef(prefetchData);

  prefetchDataRef.current = prefetchData;

  const prefetchNow = (immediate = false) => {
    if (prefetchedRef.current || !shouldUseResourcePrefetch()) {
      return;
    }

    prefetchedRef.current = true;

    const runPrefetch = () => {
      if (route) {
        void prefetchRoute(route).catch((error) => {
          swallowPrefetchError(error);
        });
      }

      void Promise.resolve(prefetchDataRef.current?.()).catch((error) => {
        swallowPrefetchError(error);
      });
    };

    if (immediate) {
      runPrefetch();
      return;
    }

    scheduleIdleTask(runPrefetch);
  };

  useEffect(() => {
    if (prefetchMode === "off" || prefetchMode === "intent" || !shouldUseResourcePrefetch()) {
      return;
    }

    const node = linkRef.current;

    if (!node || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        prefetchNow(false);
        observer.disconnect();
      }
    }, { rootMargin: "240px" });

    observer.observe(node);

    return () => {
      observer.disconnect();
    };
  }, [prefetchMode, route]);

  return (
    <Link
      {...props}
      ref={(node) => {
        linkRef.current = node;
        assignRef(forwardedRef, node);
      }}
      onPointerEnter={(event) => {
        onPointerEnter?.(event);
        prefetchNow(true);
      }}
      onFocus={(event) => {
        onFocus?.(event);
        prefetchNow(true);
      }}
      onTouchStart={(event) => {
        onTouchStart?.(event);
        prefetchNow(true);
      }}
    />
  );
});
