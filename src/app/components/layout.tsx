import { useEffect, useState } from "react";
import { CHAIN, toUserFriendlyAddress, useIsConnectionRestored, useTonConnectUI, useTonWallet } from "@tonconnect/ui-react";
import { Outlet, useLocation } from "react-router";
import { Wallet, Zap, Diamond, User, Home, Compass, Rocket, Wrench, LayoutDashboard } from "lucide-react";
import { api, type SessionState, type TelegramBotStatus, type TelegramMiniAppUser } from "../lib/api";
import { getTelegramWebApp } from "../lib/telegram";
import { PrefetchLink } from "./prefetch-link";

const tabs = [
  { to: "/", icon: Home, label: "Home" },
  { to: "/explore", icon: Compass, label: "Explore", route: "explore" as const },
  { to: "/tools", icon: Wrench, label: "Tools", route: "tools" as const },
  { to: "/create", icon: Rocket, label: "Create" },
  { to: "/dashboard", icon: LayoutDashboard, label: "My", route: "dashboard" as const },
];

const emptySession: SessionState = {
  id: "",
  connected: false,
  walletName: null,
  walletAddress: null,
  walletAddressRaw: null,
  walletAppName: null,
  walletChain: null,
  isWalletVerified: false,
  walletVerifiedAt: null,
  role: "guest",
  authMethod: "guest",
  isTelegramAuthenticated: false,
  telegramUser: null,
  user: null,
};

function getTonWalletName(wallet: { name?: string; device?: { appName?: string } } | null) {
  return [wallet?.name, wallet?.device?.appName]
    .map((value) => value?.trim())
    .find(Boolean) ?? "TON Wallet";
}

function shortenAddress(address: string | null) {
  if (!address) {
    return null;
  }

  if (address.length <= 12) {
    return address;
  }

  return `${address.slice(0, 4)}...${address.slice(-4)}`;
}

function buildWalletSessionPayload(wallet: NonNullable<ReturnType<typeof useTonWallet>>) {
  return {
    walletName: getTonWalletName(wallet),
    walletAppName: wallet.device.appName ?? null,
    walletChain: wallet.account.chain ?? null,
    walletAddress: toUserFriendlyAddress(wallet.account.address, wallet.account.chain === CHAIN.TESTNET),
    walletAddressRaw: wallet.account.address,
    walletPublicKey: wallet.account.publicKey ?? null,
  };
}

export function Layout() {
  const [session, setSession] = useState<SessionState>(emptySession);
  const [loadingSession, setLoadingSession] = useState(false);
  const [walletSyncing, setWalletSyncing] = useState(false);
  const [walletProofReady, setWalletProofReady] = useState(false);
  const [telegramStatus, setTelegramStatus] = useState<TelegramBotStatus | null>(null);
  const [telegramUser, setTelegramUser] = useState<TelegramMiniAppUser | null>(null);
  const [telegramAuthError, setTelegramAuthError] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [tonConnectUI] = useTonConnectUI();
  const tonWallet = useTonWallet();
  const isTonConnectionRestored = useIsConnectionRestored();
  const location = useLocation();

  useEffect(() => {
    let cancelled = false;

    setLoadingSession(true);
    api.getSession()
      .then(({ session: nextSession }) => {
        if (!cancelled) {
          setSession(nextSession);
          setTelegramUser(nextSession.telegramUser);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    api.getTelegramStatus()
      .then((status) => {
        if (!cancelled) {
          setTelegramStatus(status);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTelegramStatus(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function syncTonProofPayload() {
      try {
        tonConnectUI.setConnectRequestParameters({ state: "loading" });
        const payload = await api.getTonProofPayload();

        if (cancelled) {
          return;
        }

        tonConnectUI.setConnectRequestParameters({
          state: "ready",
          value: { tonProof: payload.payload },
        });
        setWalletError(null);
        setWalletProofReady(true);
      } catch (error) {
        if (cancelled) {
          return;
        }

        tonConnectUI.setConnectRequestParameters(null);
        setWalletProofReady(false);
      }
    }

    void syncTonProofPayload();
    const intervalId = window.setInterval(() => {
      void syncTonProofPayload();
    }, 10 * 60 * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      tonConnectUI.setConnectRequestParameters(null);
    };
  }, [tonConnectUI]);

  useEffect(() => {
    const webApp = getTelegramWebApp();
    if (!webApp) return;

    const root = document.documentElement;
    const setVar = (name: string, value: number | undefined) => {
      root.style.setProperty(name, `${Math.max(0, value ?? 0)}px`);
    };

    const applyInsets = () => {
      const safe = webApp.safeAreaInset;
      const content = webApp.contentSafeAreaInset;
      setVar("--tg-safe-top", safe?.top);
      setVar("--tg-safe-bottom", safe?.bottom);
      setVar("--tg-safe-left", safe?.left);
      setVar("--tg-safe-right", safe?.right);
      setVar("--tg-content-safe-top", content?.top);
      setVar("--tg-content-safe-bottom", content?.bottom);
      setVar("--tg-content-safe-left", content?.left);
      setVar("--tg-content-safe-right", content?.right);
    };

    const applyViewport = () => {
      if (typeof webApp.viewportStableHeight === "number") {
        root.style.setProperty("--tg-viewport-stable-height", `${webApp.viewportStableHeight}px`);
      }
      if (typeof webApp.viewportHeight === "number") {
        root.style.setProperty("--tg-viewport-height", `${webApp.viewportHeight}px`);
      }
    };

    applyInsets();
    applyViewport();

    webApp.onEvent?.("safeAreaChanged", applyInsets);
    webApp.onEvent?.("contentSafeAreaChanged", applyInsets);
    webApp.onEvent?.("fullscreenChanged", applyInsets);
    webApp.onEvent?.("viewportChanged", applyViewport);

    return () => {
      webApp.offEvent?.("safeAreaChanged", applyInsets);
      webApp.offEvent?.("contentSafeAreaChanged", applyInsets);
      webApp.offEvent?.("fullscreenChanged", applyInsets);
      webApp.offEvent?.("viewportChanged", applyViewport);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const webApp = getTelegramWebApp();

    if (!webApp) {
      return () => {
        cancelled = true;
      };
    }

    webApp.ready();
    webApp.expand();
    webApp.disableVerticalSwipes?.();
    setTelegramUser(webApp.initDataUnsafe.user ?? null);

    if (!webApp.initData) {
      return () => {
        cancelled = true;
      };
    }

    api.validateTelegramInitData(webApp.initData)
      .then(({ auth, session: nextSession }) => {
        if (!cancelled) {
          setSession(nextSession);
          setTelegramUser(auth.user);
          setTelegramAuthError(null);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setTelegramAuthError(error instanceof Error ? error.message : "Telegram auth failed");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTonConnectionRestored) {
      return;
    }

    let cancelled = false;

    async function syncWalletAuth() {
      if (!tonWallet) {
        return;
      }

      const walletPayload = buildWalletSessionPayload(tonWallet);
      const sessionMatchesWallet = session.walletAddressRaw === walletPayload.walletAddressRaw;

      if (sessionMatchesWallet && (session.isWalletVerified || session.connected)) {
        return;
      }

      const tonProof = tonWallet.connectItems?.tonProof;

      if (!tonProof || !("proof" in tonProof)) {
        setWalletSyncing(true);

        try {
          const { session: nextSession } = await api.connectWallet(walletPayload);

          if (!cancelled) {
            setSession(nextSession);
            setWalletError("Wallet connected without proof verification");
          }
        } catch (error) {
          if (!cancelled) {
            setWalletError(error instanceof Error ? error.message : "Wallet connection failed");
          }

          await tonConnectUI.disconnect();
        } finally {
          if (!cancelled) {
            setWalletSyncing(false);
          }
        }

        return;
      }

      setWalletSyncing(true);
      setWalletError(null);

      try {
        const { session: nextSession } = await api.verifyTonProof({
          wallet: {
            ...walletPayload,
            walletStateInit: tonWallet.account.walletStateInit,
          },
          proof: tonProof.proof,
        });

        if (!cancelled) {
          setSession(nextSession);
          setWalletError(null);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Wallet proof verification failed";

        if (!cancelled) {
          setWalletError(message);
        }

        try {
          const { session: nextSession } = await api.connectWallet(walletPayload);

          if (!cancelled) {
            setSession(nextSession);
            setWalletError(`Wallet connected without proof verification: ${message}`);
          }
        } catch (connectError) {
          if (!cancelled) {
            setWalletError(connectError instanceof Error ? connectError.message : message);
          }

          await tonConnectUI.disconnect();
        }
      } finally {
        if (!cancelled) {
          setWalletSyncing(false);
        }
      }
    }

    void syncWalletAuth();

    return () => {
      cancelled = true;
    };
  }, [isTonConnectionRestored, session.connected, session.isWalletVerified, session.walletAddressRaw, tonConnectUI, tonWallet]);

  const handleWalletAction = async () => {
    setWalletError(null);

    try {
      if (tonWallet) {
        setWalletSyncing(true);
        await tonConnectUI.disconnect();
        const { session: nextSession } = await api.disconnectWallet();
        setSession(nextSession);
        setWalletSyncing(false);
        return;
      }

      if (!walletProofReady) {
        tonConnectUI.setConnectRequestParameters(null);
      }

      await tonConnectUI.openModal();
    } catch (error) {
      setWalletError(error instanceof Error ? error.message : "Wallet action failed");
      setWalletSyncing(false);
    }
  };

  const activeTab = tabs.find(tab => {
    if (tab.to === "/") return location.pathname === "/";
    return location.pathname.startsWith(tab.to);
  })?.to || "/";

  const hideBottomBar = location.pathname.startsWith("/create/") || location.pathname.startsWith("/manage/");
  const effectiveTelegramUser = telegramUser ?? session.telegramUser;
  const telegramLabel = effectiveTelegramUser?.username ? `@${effectiveTelegramUser.username}` : effectiveTelegramUser?.first_name;
  const showTelegramChip = Boolean(telegramLabel) || session.isTelegramAuthenticated || Boolean(telegramStatus?.configured);
  const walletFriendlyAddress = tonWallet
    ? toUserFriendlyAddress(tonWallet.account.address, tonWallet.account.chain === CHAIN.TESTNET)
    : session.walletAddress;
  const walletConnected = Boolean(tonWallet) || session.connected;
  const walletBusy = loadingSession || walletSyncing || !isTonConnectionRestored;
  const walletAddressLabel = shortenAddress(walletFriendlyAddress);
  const showIdentityRow = showTelegramChip || session.isWalletVerified;

  return (
    <div className="twa-shell relative flex min-h-dvh w-full flex-col bg-background text-foreground">
      <header className="twa-header sticky top-0 z-40 shrink-0 border-b border-border bg-background/90 px-3 py-2 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <Diamond className="w-5 h-5 text-primary" />
            <span className="truncate text-sm text-foreground">OnMint</span>
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[10px] text-primary">
              <span className="flex items-center gap-1">
                <Zap className="w-2.5 h-2.5" /> TON
              </span>
            </span>
          </div>
          <div className="ml-auto shrink-0">
            <button
              onClick={() => {
                void handleWalletAction();
              }}
              disabled={walletBusy}
              className={`flex min-w-0 shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] disabled:opacity-60 ${
                walletConnected
                  ? "bg-secondary border-border text-foreground"
                  : "bg-primary border-primary text-primary-foreground"
              }`}
            >
              <div className={`w-4 h-4 rounded-full flex items-center justify-center ${walletConnected ? "bg-primary/30" : "bg-primary-foreground/20"}`}>
                {walletConnected ? <User className="w-2.5 h-2.5 text-primary" /> : <Wallet className="w-2.5 h-2.5 text-primary-foreground" />}
              </div>
              <span className="max-w-24 truncate min-[380px]:max-w-32 sm:max-w-none">{walletBusy ? "Loading" : walletConnected ? walletAddressLabel ?? "Connected" : "Connect"}</span>
            </button>
          </div>
        </div>
        {showIdentityRow && (
          <div className="twa-chip-strip scrollbar-hide mt-2 flex items-center gap-1.5 overflow-x-auto">
            {showTelegramChip && (
              <span className="flex shrink-0 items-center gap-1 rounded-full border border-border bg-secondary px-2 py-1 text-[10px] text-foreground">
                <span className="text-[#229ED9]">TG</span>
                <span className="max-w-40 truncate min-[380px]:max-w-56 sm:max-w-none">{telegramLabel ?? telegramStatus?.menuButtonText ?? "Mini App"}</span>
              </span>
            )}
            {session.isWalletVerified && (
              <span className="shrink-0 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[10px] text-emerald-400">
                verified
              </span>
            )}
          </div>
        )}
      </header>
      {telegramAuthError && (
        <div className="twa-text-break border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-[10px] text-destructive">
          Telegram auth: {telegramAuthError}
        </div>
      )}
      {walletError && (
        <div className="twa-text-break border-b border-destructive/20 bg-destructive/10 px-4 py-2 text-[10px] text-destructive">
          Wallet: {walletError}
        </div>
      )}

      <main className="twa-main flex-1 overflow-y-auto">
        <Outlet />
      </main>

      {!hideBottomBar && (
        <nav className="twa-bottom-nav fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-md border-t border-border bg-card">
          <div className="flex items-center gap-1 px-2 h-16 pb-1">
            {tabs.map(tab => {
              const isActive = activeTab === tab.to;

              return (
                <PrefetchLink
                  key={tab.to}
                  to={tab.to}
                  route={tab.route}
                  prefetchMode="intent"
                  className={`flex-1 flex flex-col items-center justify-center gap-1 rounded-2xl py-2 transition-colors ${
                    isActive ? "bg-primary/12 text-primary" : "text-muted-foreground active:text-foreground"
                  }`}
                >
                  <tab.icon className="w-4.5 h-4.5" />
                  <span className="text-[10px]">{tab.label}</span>
                </PrefetchLink>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
