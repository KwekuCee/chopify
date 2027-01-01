import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Laptop,
  Smartphone,
  Tablet,
  RefreshCw,
  LogOut,
  ShieldCheck,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import {
  getMyDeviceSessionsFn,
  revokeDeviceSessionFn,
  revokeOtherDeviceSessionsFn,
} from "@/lib/auth.functions";
import {
  formatRelativeSessionTime,
  type DeviceSessionRecord,
  type DeviceType,
} from "@/lib/account-sync";
import { reportAndFormatError } from "@/lib/user-errors";
import { useChopGate } from "./provider";

function DeviceIcon({ type }: { type: DeviceType }) {
  if (type === "mobile") return <Smartphone size={17} strokeWidth={1.9} />;
  if (type === "tablet") return <Tablet size={17} strokeWidth={1.9} />;
  return <Laptop size={17} strokeWidth={1.9} />;
}

function formatSignedInStamp(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  return new Date(ts).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AccountDevicesPanel() {
  const { account, signOutSession } = useChopGate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingAll, setRevokingAll] = useState(false);

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["my-device-sessions", account?.id],
    queryFn: () => getMyDeviceSessionsFn(),
    enabled: Boolean(account?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  if (!account) return null;

  const sessions: DeviceSessionRecord[] = data?.sessions ?? [];
  const activeSessions = sessions.filter((s) => !s.revokedAt);
  const otherActiveCount = activeSessions.filter((s) => !s.isCurrent).length;

  const handleRevokeOne = async (session: DeviceSessionRecord) => {
    if (revokingId) return;
    setRevokingId(session.id);
    try {
      const res = await revokeDeviceSessionFn({ data: { sessionId: session.id } });
      if (res.revokedSelf) {
        await signOutSession();
        toast.info("Signed out of this device.");
        return;
      }
      queryClient.setQueryData(["my-device-sessions", account.id], {
        currentSessionId: data?.currentSessionId ?? null,
        sessions: res.sessions,
      });
      toast.success(`Signed out ${session.deviceName}.`);
    } catch (error) {
      toast.error(
        reportAndFormatError(
          "account.revoke-session",
          error,
          "We couldn't sign out that device right now. Please try again.",
          "auth",
        ),
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOthers = async () => {
    if (revokingAll || otherActiveCount === 0) return;
    setRevokingAll(true);
    try {
      const res = await revokeOtherDeviceSessionsFn();
      queryClient.setQueryData(["my-device-sessions", account.id], {
        currentSessionId: data?.currentSessionId ?? null,
        sessions: res.sessions,
      });
      toast.success(
        res.revokedCount > 0
          ? `Signed out ${res.revokedCount} other device${res.revokedCount === 1 ? "" : "s"}.`
          : "No other active devices to sign out.",
      );
    } catch (error) {
      toast.error(
        reportAndFormatError(
          "account.revoke-other-sessions",
          error,
          "We couldn't sign out your other devices right now. Please try again.",
          "auth",
        ),
      );
    } finally {
      setRevokingAll(false);
    }
  };

  return (
    <section className="checkout-section mt-4" aria-label="Signed-in devices">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck size={17} className="text-primary shrink-0" />
          <h2 className="text-[15px] font-bold tracking-tight text-foreground m-0 truncate">
            Signed-in devices
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
            {activeSessions.length} active
          </span>
          <ChevronDown
            size={17}
            className={`text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
          />
        </div>
      </button>

      {open && (
        <div className="mt-3 pt-3 border-t border-border/70">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-[12px] text-muted-foreground">
              <strong className="font-semibold text-foreground tabular-nums">
                {activeSessions.length}
              </strong>{" "}
              active {activeSessions.length === 1 ? "device" : "devices"}
              <span aria-hidden="true"> · </span>
              <span className="tabular-nums">{sessions.length}</span> recent{" "}
              {sessions.length === 1 ? "sign-in" : "sign-ins"}
            </span>
            <div className="flex items-center gap-2">
              {otherActiveCount > 0 && (
                <button
                  type="button"
                  className="text-[12px] font-semibold text-primary hover:underline min-h-[32px]"
                  disabled={revokingAll}
                  onClick={() => void handleRevokeOthers()}
                >
                  {revokingAll ? "Signing out..." : `Sign out others (${otherActiveCount})`}
                </button>
              )}
              <button
                type="button"
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[11.5px] font-semibold text-foreground transition-colors hover:bg-muted/60"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw size={13} className={isFetching ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>
          </div>

          {isLoading ? (
            <div className="py-6 text-center text-[12.5px] text-muted-foreground">
              Loading signed-in devices…
            </div>
          ) : sessions.length === 0 ? (
            <div className="py-5 text-[12.5px] text-muted-foreground">
              No device sign-ins recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-border border-t border-b border-border/80">
              {sessions.map((session) => {
                const isSignedOut = Boolean(session.revokedAt);
                const statusText = isSignedOut
                  ? "Signed out"
                  : session.isActiveNow
                    ? "Active now"
                    : `Active · ${formatRelativeSessionTime(session.lastActiveAt)}`;

                return (
                  <div
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                          isSignedOut
                            ? "bg-muted text-muted-foreground"
                            : session.isCurrent
                              ? "bg-primary/10 text-primary"
                              : "bg-secondary text-foreground"
                        }`}
                      >
                        <DeviceIcon type={session.deviceType} />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <strong className="text-[13px] font-semibold text-foreground truncate">
                            {session.deviceName}
                          </strong>
                          {session.isCurrent && (
                            <span className="text-[11px] font-semibold text-primary">
                              This device
                            </span>
                          )}
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
                          <span
                            className={
                              isSignedOut
                                ? "text-muted-foreground"
                                : session.isActiveNow
                                  ? "font-semibold text-emerald-700"
                                  : "font-medium text-foreground/80"
                            }
                          >
                            {statusText}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{session.locationLabel}</span>
                          {session.ipHint && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[11px] tabular-nums">
                                {session.ipHint}
                              </span>
                            </>
                          )}
                        </div>

                        <p className="mt-0.5 text-[11px] text-muted-foreground/85 tabular-nums">
                          Signed in {formatSignedInStamp(session.signedInAt)}
                          {isSignedOut && session.revokedAt
                            ? ` · Ended ${formatRelativeSessionTime(session.revokedAt)}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    {!isSignedOut && !session.isCurrent && (
                      <button
                        type="button"
                        className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-[11.5px] font-semibold text-foreground transition-colors hover:bg-muted/60"
                        disabled={revokingId === session.id}
                        aria-label={`Sign out ${session.deviceName}`}
                        onClick={() => void handleRevokeOne(session)}
                      >
                        <LogOut size={13} />
                        {revokingId === session.id ? "Signing out..." : "Sign out"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
