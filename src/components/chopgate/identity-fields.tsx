import { useState } from "react";
import { Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { disableSocialLoginFn } from "@/lib/auth.functions";
import { PasswordInput } from "./password-input";
import { useChopGate } from "./provider";

type IdentityFieldsProps = {
  fullName: string;
  onFullNameChange: (value: string) => void;
  fullNameLocked?: boolean;
  phone: string;
  onPhoneChange: (value: string) => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  passwordAlreadySet: boolean;
  socialLoginEnabled?: boolean;
  hidePasswordFields?: boolean;
};

export function IdentityFields({
  fullName,
  onFullNameChange,
  fullNameLocked = false,
  phone,
  onPhoneChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  passwordAlreadySet,
  socialLoginEnabled,
  hidePasswordFields = false,
}: IdentityFieldsProps) {
  const { account, applyAuthSession } = useChopGate();
  const isGoogleSocialActive = socialLoginEnabled ?? Boolean(account?.socialLoginEnabled);
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [switchPassword, setSwitchPassword] = useState("");
  const [switchConfirmPassword, setSwitchConfirmPassword] = useState("");
  const [disablingSocial, setDisablingSocial] = useState(false);

  const handleDisableSocialLogin = async () => {
    if (switchPassword.length < 8) {
      toast.error("Choose a password of at least 8 characters.");
      return;
    }
    if (switchPassword !== switchConfirmPassword) {
      toast.error("Passwords do not match.");
      return;
    }
    setDisablingSocial(true);
    try {
      const res = await disableSocialLoginFn({
        data: {
          newPassword: switchPassword,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        },
      });
      applyAuthSession(res);
      setSwitchPassword("");
      setSwitchConfirmPassword("");
      setShowDisableForm(false);
      toast.success(
        "Google sign-in disabled. You can now sign in with your email/phone and password.",
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not disable Google sign-in.");
    } finally {
      setDisablingSocial(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="auth-phone-label" htmlFor="onboarding-full-name">
              Full name
            </label>
            {fullNameLocked && (
              <span className="subtle-tag inline-flex items-center gap-1">
                <Lock size={10} /> PERMANENT
              </span>
            )}
          </div>
          <input
            id="onboarding-full-name"
            className="auth-text-input mt-1.5"
            type="text"
            readOnly={fullNameLocked}
            aria-readonly={fullNameLocked}
            placeholder="Your full name"
            value={fullName}
            onChange={(e) => {
              if (!fullNameLocked) onFullNameChange(e.target.value);
            }}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="auth-phone-label" htmlFor="onboarding-phone">
              Contact phone
            </label>
            {isGoogleSocialActive && !phone.trim() && (
              <span className="text-[10px] font-semibold text-primary">Add phone number</span>
            )}
          </div>
          <input
            id="onboarding-phone"
            className="auth-text-input mt-1.5"
            type="tel"
            inputMode="tel"
            placeholder="+233 24 123 4567"
            value={phone}
            onChange={(e) => onPhoneChange(e.target.value)}
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label className="auth-phone-label" htmlFor="onboarding-email">
              Email address
            </label>
            {isGoogleSocialActive && (
              <span className="text-[10px] font-semibold text-muted-foreground">Google linked</span>
            )}
          </div>
          <input
            id="onboarding-email"
            className="auth-text-input mt-1.5"
            type="email"
            autoComplete="email"
            required
            readOnly={isGoogleSocialActive}
            aria-readonly={isGoogleSocialActive}
            placeholder="you@example.com"
            value={email}
            onChange={(e) => {
              if (!isGoogleSocialActive) onEmailChange(e.target.value);
            }}
          />
        </div>

        {!isGoogleSocialActive && !hidePasswordFields && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="auth-phone-label" htmlFor="onboarding-password">
                {passwordAlreadySet ? "New password (optional)" : "Set password"}
              </label>
              <PasswordInput
                id="onboarding-password"
                wrapperClassName="mt-1.5"
                className="auth-text-input"
                autoComplete="new-password"
                placeholder={passwordAlreadySet ? "Leave blank to keep" : "Min 8 characters"}
                value={password}
                onChange={(e) => onPasswordChange(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="onboarding-confirm-password">
                Confirm password
              </label>
              <PasswordInput
                id="onboarding-confirm-password"
                wrapperClassName="mt-1.5"
                className="auth-text-input"
                autoComplete="new-password"
                placeholder="Repeat password"
                value={confirmPassword}
                onChange={(e) => onConfirmPasswordChange(e.target.value)}
              />
            </div>
          </div>
        )}
      </div>

      {isGoogleSocialActive && (
        <div className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-1.5 text-[12px] font-bold text-foreground">
                <ShieldCheck size={14} className="shrink-0 text-primary" />
                <span>Google sign-in is active</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {passwordAlreadySet
                  ? `You can sign in with Google (${email || account?.email}) or with your Chopify password.`
                  : `You sign in with your Google account (${email || account?.email}). You can also set a Chopify password below anytime.`}
              </p>
            </div>
            {!showDisableForm && (
              <button
                type="button"
                className="outline-button shrink-0"
                onClick={() => setShowDisableForm(true)}
              >
                Disable Google sign-in
              </button>
            )}
          </div>

          {showDisableForm && (
            <div className="border-t border-border pt-3 space-y-3">
              <p className="text-[11px] font-medium text-foreground">
                Set a password (at least 8 characters) to switch from Google sign-in to email/phone
                &amp; password login:
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="auth-phone-label" htmlFor="disable-social-password">
                    New password
                  </label>
                  <PasswordInput
                    id="disable-social-password"
                    wrapperClassName="mt-1.5"
                    className="auth-text-input"
                    autoComplete="new-password"
                    placeholder="Min 8 characters"
                    value={switchPassword}
                    onChange={(e) => setSwitchPassword(e.target.value)}
                  />
                </div>
                <div>
                  <label className="auth-phone-label" htmlFor="disable-social-confirm">
                    Confirm password
                  </label>
                  <PasswordInput
                    id="disable-social-confirm"
                    wrapperClassName="mt-1.5"
                    className="auth-text-input"
                    autoComplete="new-password"
                    placeholder="Repeat password"
                    value={switchConfirmPassword}
                    onChange={(e) => setSwitchConfirmPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="primary-button"
                  disabled={
                    disablingSocial ||
                    switchPassword.length < 8 ||
                    switchPassword !== switchConfirmPassword
                  }
                  onClick={() => void handleDisableSocialLogin()}
                >
                  {disablingSocial ? "Switching..." : "Disable Google & set password"}
                </button>
                <button
                  type="button"
                  className="outline-button"
                  disabled={disablingSocial}
                  onClick={() => {
                    setShowDisableForm(false);
                    setSwitchPassword("");
                    setSwitchConfirmPassword("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
