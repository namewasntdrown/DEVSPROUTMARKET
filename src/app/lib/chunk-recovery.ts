const CHUNK_RECOVERY_PREFIX = "__mintforge_chunk_recovery__";

const chunkErrorPatterns = [
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "importing a module script failed",
  "failed to load module script",
  "loading chunk",
  "unable to preload css",
];

function getErrorMessage(error: unknown) {
  if (typeof error === "string") {
    return error;
  }

  if (error && typeof error === "object") {
    if ("message" in error && typeof error.message === "string") {
      return error.message;
    }

    if ("reason" in error) {
      return getErrorMessage(error.reason);
    }
  }

  return "";
}

function getRecoveryKey() {
  if (typeof window === "undefined") {
    return CHUNK_RECOVERY_PREFIX;
  }

  return `${CHUNK_RECOVERY_PREFIX}:${window.location.pathname}`;
}

export function isChunkLoadError(error: unknown) {
  const message = getErrorMessage(error).trim().toLowerCase();

  if (!message) {
    return false;
  }

  return chunkErrorPatterns.some((pattern) => message.includes(pattern));
}

export function maybeRecoverFromChunkError(error: unknown) {
  if (typeof window === "undefined" || !isChunkLoadError(error)) {
    return false;
  }

  const key = getRecoveryKey();

  try {
    if (window.sessionStorage.getItem(key) === "1") {
      return false;
    }

    window.sessionStorage.setItem(key, "1");
  } catch {
    // Ignore storage failures and still try a one-off reload.
  }

  window.location.reload();
  return true;
}

export function scheduleChunkRecoveryReset(delayMs = 15000) {
  if (typeof window === "undefined") {
    return;
  }

  const key = getRecoveryKey();

  window.setTimeout(() => {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore storage failures.
    }
  }, delayMs);
}
