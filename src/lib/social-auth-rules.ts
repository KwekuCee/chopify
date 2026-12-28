export type SocialAuthAccountFlags = {
  authProvider?: "phone" | "google";
  socialLoginEnabled?: boolean;
  socialLoginDisabledAt?: string;
  passwordSet?: boolean;
};

export type PasswordSignInEligibility =
  | { allowed: true }
  | { allowed: false; reason: "social_login_active" | "password_not_set"; message: string };

export type GoogleSignInEligibility =
  { allowed: true } | { allowed: false; reason: "social_login_disabled"; message: string };

export function canUsePasswordSignIn(account: SocialAuthAccountFlags): PasswordSignInEligibility {
  if (account.socialLoginEnabled) {
    return {
      allowed: false,
      reason: "social_login_active",
      message:
        "This account uses Google sign-in. Use Continue with Google to log in, or disable Google sign-in in Account Settings to set a password.",
    };
  }
  if (!account.passwordSet) {
    return {
      allowed: false,
      reason: "password_not_set",
      message:
        "Your temporary account does not have a password yet. Register with SMS OTP or set a password in Account Settings.",
    };
  }
  return { allowed: true };
}

export function canUseGoogleSignIn(
  account: SocialAuthAccountFlags | null | undefined,
): GoogleSignInEligibility {
  if (!account) {
    return { allowed: true };
  }
  if (account.socialLoginDisabledAt && !account.socialLoginEnabled) {
    return {
      allowed: false,
      reason: "social_login_disabled",
      message:
        "Google sign-in has been disabled for this account. Sign in with your email or phone number and password instead.",
    };
  }
  return { allowed: true };
}

export function requiresPasswordForProfileSave(account: SocialAuthAccountFlags): boolean {
  if (account.socialLoginEnabled) return false;
  return !account.passwordSet;
}
