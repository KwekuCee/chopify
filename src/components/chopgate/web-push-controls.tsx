import { useEffect, useState } from "react";
import { Bell, BellOff, BellRing, Download, Loader2, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { useWebPush } from "@/hooks/use-web-push";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function usePwaInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);
    setIsIOS(/iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase()));

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function WebPushCard({
  isAuthenticated,
  roleLabel = "order alerts",
  compact = false,
}: {
  isAuthenticated: boolean;
  roleLabel?: string;
  compact?: boolean;
}) {
  const push = useWebPush(isAuthenticated);
  const pwa = usePwaInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  const handleToggle = async () => {
    if (push.subscribed) {
      const res = await push.disablePush();
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
      return;
    }
    const res = await push.enablePush();
    if (res.ok) toast.success(res.message);
    else toast.error(res.message);
  };

  const statusText = (() => {
    if (push.loading) return "Checking notification status…";
    if (push.isIOS && !push.isStandalone) {
      return "On iPhone/iPad, install Chopify to your Home Screen first to enable Web Push alerts.";
    }
    if (!push.supported) {
      return "This browser doesn't support Web Push — SMS and email alerts still protect your orders.";
    }
    if (!push.configured) {
      return "Push alerts are ready to go once VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY are added on the server.";
    }
    if (push.permission === "denied") {
      return "Notifications are blocked in browser settings. Re-enable them for Chopify to receive instant alerts.";
    }
    if (push.subscribed) {
      return `Active on this device${push.deviceCount > 1 ? ` (${push.deviceCount} devices linked)` : ""}. Your ${roleLabel} stay linked even when signed out or closed — updating in one pinned notification until delivered.`;
    }
    return `Get free ${roleLabel} in one live notification that updates from placed to delivery and clears when delivered — even when signed out or closed.`;
  })();

  return (
    <div
      className={
        compact
          ? "rounded-xl border border-[#eadbd2] bg-[#fdf6f2] p-3"
          : "rounded-2xl border border-[#eadbd2] bg-white p-4 shadow-sm"
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#9e2a2b]/10 text-[#9e2a2b]">
            {push.subscribed ? (
              <BellRing className="h-4 w-4" aria-hidden="true" />
            ) : push.permission === "denied" ? (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Bell className="h-4 w-4" aria-hidden="true" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#1f1714]">
              {push.subscribed ? "Web Push alerts enabled" : "Enable instant Web Push alerts"}
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-[#6b5a52]">{statusText}</p>
            {push.error && <p className="mt-1 text-xs font-medium text-[#9e2a2b]">{push.error}</p>}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {!pwa.isInstalled && pwa.isInstallable && (
            <button
              type="button"
              onClick={() => {
                void pwa.install();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcc9be] bg-white px-3 py-1.5 text-xs font-medium text-[#1f1714] transition hover:bg-[#faf2ed]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Install app
            </button>
          )}
          {!pwa.isInstalled && pwa.isIOS && (
            <button
              type="button"
              onClick={() => setShowIosGuide((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dcc9be] bg-white px-3 py-1.5 text-xs font-medium text-[#1f1714] transition hover:bg-[#faf2ed]"
            >
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              Install on iOS
            </button>
          )}
          {isAuthenticated && push.supported && !(push.isIOS && !push.isStandalone) && (
            <button
              type="button"
              disabled={push.busy || push.loading || !push.configured}
              onClick={() => {
                void handleToggle();
              }}
              className={
                push.subscribed
                  ? "inline-flex items-center gap-1.5 rounded-lg border border-[#dcc9be] bg-white px-3 py-1.5 text-xs font-semibold text-[#1f1714] transition hover:bg-[#faf2ed] disabled:cursor-not-allowed disabled:opacity-50"
                  : "inline-flex items-center gap-1.5 rounded-lg bg-[#9e2a2b] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#822122] disabled:cursor-not-allowed disabled:opacity-50"
              }
            >
              {push.busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              {push.subscribed ? "Turn off" : "Turn on alerts"}
            </button>
          )}
        </div>
      </div>

      {showIosGuide && (
        <div className="mt-3 rounded-lg border border-[#eadbd2] bg-white p-3 text-xs text-[#4a3d37]">
          <p className="font-semibold text-[#1f1714]">Install Chopify on iPhone or iPad:</p>
          <ol className="mt-1.5 list-inside list-decimal space-y-1">
            <li>
              Tap the <strong>Share</strong> button in Safari.
            </li>
            <li>
              Choose <strong>Add to Home Screen</strong>.
            </li>
            <li>
              Open Chopify from your Home Screen and tap <strong>Turn on alerts</strong>.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
}
