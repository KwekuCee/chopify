import { useState } from "react";
import { Lock, Pencil, Check } from "lucide-react";
import { PasswordInput } from "./password-input";

type IdentityFieldsProps = {
  fullName: string;
  onFullNameChange: (value: string) => void;
  fullNameLocked: boolean;
  phone: string;
  onPhoneChange: (value: string) => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  passwordAlreadySet: boolean;
};

export function IdentityFields({
  fullName,
  onFullNameChange,
  fullNameLocked,
  phone,
  onPhoneChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  confirmPassword,
  onConfirmPasswordChange,
  passwordAlreadySet,
}: IdentityFieldsProps) {
  const [editingPhone, setEditingPhone] = useState(!phone);

  return (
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
        {fullNameLocked && (
          <p className="small muted mt-1">
            Your registered name is permanent and verified from sign-in.
          </p>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label className="auth-phone-label" htmlFor="onboarding-phone">
            Contact phone
          </label>
          {phone && (
            <button
              type="button"
              className="text-button inline-flex items-center gap-1 py-0"
              onClick={() => setEditingPhone((prev) => !prev)}
            >
              {editingPhone ? (
                <>
                  <Check size={12} /> Done
                </>
              ) : (
                <>
                  <Pencil size={12} /> Edit
                </>
              )}
            </button>
          )}
        </div>
        <input
          id="onboarding-phone"
          className="auth-text-input mt-1.5"
          type="tel"
          inputMode="tel"
          readOnly={!editingPhone}
          aria-readonly={!editingPhone}
          placeholder="+233 24 123 4567"
          value={phone}
          onChange={(e) => {
            if (editingPhone) onPhoneChange(e.target.value);
          }}
        />
        <p className="small muted mt-1">
          {editingPhone
            ? "Enter a valid Ghana mobile number (+233 or 0XX...)."
            : "Locked contact number. Click Edit if you need to update it."}
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-2">
          <label className="auth-phone-label" htmlFor="onboarding-email">
            Email address
          </label>
          <span className="subtle-tag">REQUIRED FOR SIGN-IN &amp; EMAIL</span>
        </div>
        <input
          id="onboarding-email"
          className="auth-text-input mt-1.5"
          type="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => onEmailChange(e.target.value)}
        />
        <p className="small muted mt-1">
          Receives your Chopify welcome &amp; confirmation email and lets you sign in with email +
          password.
        </p>
      </div>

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
    </div>
  );
}
