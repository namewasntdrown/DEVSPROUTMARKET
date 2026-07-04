import { Component, type ErrorInfo, type ReactNode } from "react";
import { TonConnectUIProvider } from "@tonconnect/ui-react";
import { RouterProvider } from "react-router";
import { router } from "./routes";

function getPreferredLanguage() {
  try {
    const language = typeof navigator !== "undefined" ? String(navigator.language || "").toLowerCase() : "";
    return language.startsWith("ru") ? "ru" : "en";
  } catch {
    return "en";
  }
}

function getManifestUrl() {
  if (typeof import.meta.env.VITE_TONCONNECT_MANIFEST_URL === "string" && import.meta.env.VITE_TONCONNECT_MANIFEST_URL.trim()) {
    return import.meta.env.VITE_TONCONNECT_MANIFEST_URL.trim();
  }

  if (typeof window !== "undefined" && window.location?.origin) {
    return `${window.location.origin}/tonconnect-manifest.json`;
  }

  return "/tonconnect-manifest.json";
}

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Mini App bootstrap failed", error, errorInfo);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center px-4">
          <div className="w-full max-w-sm rounded-3xl border border-border bg-card p-6 text-center">
            <div className="text-lg text-foreground mb-2">App failed to start</div>
            <p className="text-sm text-muted-foreground mb-4">
              Reload the Mini App. If the problem persists, reopen it from Telegram.
            </p>
            <button
              onClick={() => window.location.reload()}
              className="w-full rounded-2xl bg-primary px-4 py-3 text-sm text-primary-foreground"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <TonConnectUIProvider
        manifestUrl={getManifestUrl()}
        language={getPreferredLanguage()}
        restoreConnection={true}
        actionsConfiguration={{
          twaReturnUrl: import.meta.env.VITE_TELEGRAM_TWA_RETURN_URL || "https://t.me/onmintbot?startapp",
        }}
        uiPreferences={{
          borderRadius: "s",
        }}
      >
        <RouterProvider router={router} />
      </TonConnectUIProvider>
    </AppErrorBoundary>
  );
}
