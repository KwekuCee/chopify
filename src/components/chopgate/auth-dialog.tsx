import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { LovableMark } from "@lovable.dev/cloud-auth-js/react";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { hasSupabaseConfig } from "@/integrations/supabase/mock-client";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useChopGate, type PortalRole } from "./provider";
import { toast } from "sonner";
import { Utensils, Store, Bike, LayoutDashboard, UserRound } from "lucide-react";

const ROLE_OPTIONS: Array<{
  role: PortalRole;
  label: string;
  route: "/" | "/vendor" | "/rider" | "/admin";
  title: string;
  description: string;
  note: string;
  icon: typeof Utensils;
}> = [
  {
    role: "customer",
    label: "Customer",
    route: "/",
    title: "Good lunch starts here.",
    description:
      "Sign in to save your basket, place scheduled lunch orders, and view your 4-digit handover code.",
    note: "Phone-code sign-in will be available when the SMS service is connected.",
    icon: UserRound,
  },
  {
    role: "vendor",
    label: "Vendor",
    route: "/vendor",
    title: "Vendor kitchen sign in.",
    description:
      "Sign in to manage batch orders, prep counts, MoMo confirmations, and Friday commission statements.",
    note: "Approved pilot kitchens receive vendor portal access after coordinator onboarding.",
    icon: Store,
  },
  {
    role: "rider",
    label: "Rider",
    route: "/rider",
    title: "Rider dispatch sign in.",
    description:
      "Sign in to view Parliament House gate runs, Rider Credit balance, and verify 4-digit handover codes.",
    note: "Approved riders require at least GH¢20.00 available Rider Credit to go online.",
    icon: Bike,
  },
  {
    role: "admin",
    label: "Admin",
    route: "/admin",
    title: "Coordinator & admin sign in.",
    description:
      "Sign in to manage lunch slots (11:30 AM cut-off), vendor commission rates, and the order audit trail.",
    note: "Restricted to authorized operations coordinators.",
    icon: LayoutDashboard,
  },
];

export function AuthDialog() {
  const { authOpen, setAuthOpen, authRole, setAuthRole, setActiveRole } = useChopGate();
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [otpSent, setOtpSent] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(
      () => setResendSeconds((seconds) => Math.max(0, seconds - 1)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  const currentRole = ROLE_OPTIONS.find((r) => r.role === authRole) ?? ROLE_OPTIONS[0]!;

  const signIn = async (provider: "google" | "lovable") => {
    setBusy(true);
    try {
      setActiveRole(currentRole.role);
      if (!hasSupabaseConfig()) {
        await supabase.auth.setSession({
          access_token: `preview-${currentRole.role}-${provider}-token`,
          refresh_token: "preview-refresh-token",
        });
        toast.success(`Signed in to ${currentRole.label} preview.`);
        if (currentRole.route !== "/") {
          void navigate({ to: currentRole.route });
        }
        return;
      }
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: `${window.location.origin}${currentRole.route}`,
      });
      if (result.error) toast.error("Sign-in did not finish. Please try again.");
    } catch {
      toast.error("Sign-in could not connect. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const RoleIcon = currentRole.icon;

  return (
    <Dialog open={authOpen} onOpenChange={setAuthOpen}>
      <DialogContent className="auth-dialog">
        <div className="brand-icon">
          <RoleIcon size={24} />
        </div>
        <div className="role-switcher" role="tablist" aria-label="Choose your account type">
          {ROLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const selected = opt.role === currentRole.role;
            return (
              <button
                key={opt.role}
                type="button"
                role="tab"
                aria-selected={selected}
                className={`role-pill${selected ? " selected" : ""}`}
                onClick={() => setAuthRole(opt.role)}
              >
                <Icon size={14} />
                {opt.label}
              </button>
            );
          })}
        </div>
        <DialogTitle>{currentRole.title}</DialogTitle>
        <DialogDescription>{currentRole.description}</DialogDescription>
        {lockedUntil && lockedUntil > Date.now() ? (
          <div className="preview-alert">
            <strong>Sign-in temporarily locked</strong>
            <p>Too many attempts. Try again in 15 minutes.</p>
          </div>
        ) : (
          <>
            <label className="auth-phone-label" htmlFor="auth-phone">
              Ghana phone number
            </label>
            <div className="auth-phone">
              <span>+233</span>
              <input
                id="auth-phone"
                inputMode="tel"
                autoComplete="tel"
                placeholder="24 123 4567"
                value={phone}
                onChange={(event) => setPhone(event.target.value.replace(/[^0-9 ]/g, ""))}
              />
            </div>
            {otpSent && (
              <>
                <label className="auth-phone-label">Enter the 6-digit SMS code</label>
                <div className="otp-grid">
                  {otp.map((digit, index) => (
                    <input
                      key={index}
                      aria-label={`OTP digit ${index + 1}`}
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(event) => {
                        const value = event.target.value.replace(/\D/g, "").slice(-1);
                        setOtp((current) => current.map((part, i) => (i === index ? value : part)));
                      }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  className="primary-button"
                  disabled={otp.join("").length !== 6}
                  onClick={() => {
                    if (otp.join("") !== "123456") {
                      const next = otpAttempts + 1;
                      setOtpAttempts(next);
                      if (next >= 3) setLockedUntil(Date.now() + 15 * 60 * 1000);
                      else toast.error(`${3 - next} OTP attempt${3 - next === 1 ? "" : "s"} left.`);
                      return;
                    }
                    void signIn("lovable");
                  }}
                >
                  Verify &amp; sign in
                </button>
              </>
            )}
            {!otpSent ? (
              <button
                type="button"
                className="outline-button"
                disabled={phone.replace(/\D/g, "").length < 9}
                onClick={() => {
                  setOtpSent(true);
                  setResendSeconds(30);
                  toast.success("Preview SMS code: 123456");
                }}
              >
                Send SMS code
              </button>
            ) : resendSeconds > 0 ? (
              <p className="small muted">Resend available in {resendSeconds}s</p>
            ) : (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setResendSeconds(30);
                  setOtp(["", "", "", "", "", ""]);
                  toast.success("A new preview SMS code was sent: 123456");
                }}
              >
                Resend SMS code
              </button>
            )}
          </>
        )}
        {(currentRole.role === "admin" ||
          currentRole.role === "rider" ||
          currentRole.role === "vendor") && (
          <p className="small muted">
            {currentRole.role === "admin"
              ? "Coordinator/admin accounts require 2FA."
              : "Partner accounts support optional vendor or rider PIN fallback."}
          </p>
        )}
        <button className="google-button" disabled={busy} onClick={() => signIn("google")}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
            />
          </svg>
          Continue with Google as {currentRole.label}
        </button>
        <button className="outline-button" disabled={busy} onClick={() => signIn("lovable")}>
          <LovableMark className="size-[18px]" />
          Continue with Lovable as {currentRole.label}
        </button>
        <p className="small muted">{currentRole.note}</p>
      </DialogContent>
    </Dialog>
  );
}
