
import { createRoot } from "react-dom/client";
import App from "./app/App.tsx";
import { maybeRecoverFromChunkError, scheduleChunkRecoveryReset } from "./app/lib/chunk-recovery";
import "./styles/index.css";

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    const preloadEvent = event as Event & { payload?: unknown };

    if (maybeRecoverFromChunkError(preloadEvent.payload)) {
      preloadEvent.preventDefault?.();
    }
  });

  scheduleChunkRecoveryReset();
}

createRoot(document.getElementById("root")!).render(<App />);
  
