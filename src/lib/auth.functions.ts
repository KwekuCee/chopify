import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import type {
  CourierProfileData,
  CustomerPreferences,
  UserPortalRole,
  VendorProfileData,
} from "./auth-types";
import { AUTH_COOKIE_MAX_AGE_SECONDS, AUTH_SESSION_COOKIE_NAME } from "./auth-types";

function sessionCookieOptions() {
  return {
    httpOnly: true,
    maxAge: AUTH_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax" as const,
    secure: process.env["NODE_ENV"] === "production",
  };
}

function setSessionCookie(token: string): void {
  setCookie(AUTH_SESSION_COOKIE_NAME, token, sessionCookieOptions());
}

function extractBearerToken(): string | null {
  const req = getRequest();
  const header = req?.headers?.get("x-chopify-auth") || req?.headers?.get("authorization");
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length).trim() || null;
  const cookie = req?.headers?.get("cookie");
  const sessionCookie = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${AUTH_SESSION_COOKIE_NAME}=`));
  return sessionCookie?.slice(AUTH_SESSION_COOKIE_NAME.length + 1) || null;
}

export const requestSmsOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; fullName: string; phone: string }) => data)
  .handler(async ({ data }) => {
    const { requestSmsOtp } = await import("./auth.server");
    return requestSmsOtp(data);
  });

export const verifySmsOtpFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      role: UserPortalRole;
      fullName: string;
      phone: string;
      code: string;
      referralCode?: string | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { verifySmsOtp } = await import("./auth.server");
    const session = await verifySmsOtp(data);
    setSessionCookie(session.token);
    return session;
  });

export const passwordSignInFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; identifier: string; password: string }) => data)
  .handler(async ({ data }) => {
    const { signInWithPassword } = await import("./auth.server");
    const session = await signInWithPassword(data);
    setSessionCookie(session.token);
    return session;
  });

export const googleSessionBridgeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; accessToken: string }) => data)
  .handler(async ({ data }) => {
    const { bridgeGoogleAccount } = await import("./auth.server");
    const session = await bridgeGoogleAccount(data);
    setSessionCookie(session.token);
    return session;
  });

export const requestGoogleEmailOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; accessToken: string }) => data)
  .handler(async ({ data }) => {
    const { requestGoogleEmailOtp } = await import("./auth.server");
    return requestGoogleEmailOtp(data);
  });

export const verifyGoogleEmailOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; accessToken: string; code: string }) => data)
  .handler(async ({ data }) => {
    const { verifyGoogleEmailOtp } = await import("./auth.server");
    const session = await verifyGoogleEmailOtp(data);
    setSessionCookie(session.token);
    return session;
  });

export const disableSocialLoginFn = createServerFn({ method: "POST" })
  .inputValidator((data: { newPassword: string; phone?: string | undefined }) => data)
  .handler(async ({ data }) => {
    const { disableSocialLogin } = await import("./auth.server");
    const session = await disableSocialLogin(extractBearerToken(), data);
    setSessionCookie(session.token);
    return session;
  });

export const getMyAccountFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getAccountFromToken, refreshSessionToken } = await import("./auth.server");
  const token = extractBearerToken();
  const result = await getAccountFromToken(token);
  if (result && token) {
    const refreshed = refreshSessionToken(token);
    if (refreshed) setSessionCookie(refreshed);
  }
  return result;
});

export const saveAccountOnboardingFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      fullName?: string | undefined;
      phone?: string | undefined;
      email?: string | undefined;
      newPassword?: string | undefined;
      customerPreferences?: CustomerPreferences | undefined;
      vendorProfile?: VendorProfileData | undefined;
      courierProfile?: CourierProfileData | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { saveAccountOnboarding } = await import("./auth.server");
    return saveAccountOnboarding(extractBearerToken(), data);
  });

export const getAdminTotpStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getAdminTotpStatus } = await import("./auth.server");
  return getAdminTotpStatus();
});

export const verifyAdminTotpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { username: string; code: string }) => data)
  .handler(async ({ data }) => {
    const { verifyAdminTotpLogin } = await import("./auth.server");
    const session = await verifyAdminTotpLogin(data);
    setSessionCookie(session.token);
    return session;
  });

export const signOutSessionFn = createServerFn({ method: "POST" }).handler(async () => {
  deleteCookie(AUTH_SESSION_COOKIE_NAME, sessionCookieOptions());
  return { ok: true };
});

export const resetAdminTotpWithPasscodeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { username: string; passcode: string }) => data)
  .handler(async ({ data }) => {
    const { resetAdminTotpWithPasscode } = await import("./auth.server");
    return resetAdminTotpWithPasscode(data);
  });

export const getAuthenticatedAdminQrSetupFn = createServerFn({ method: "GET" }).handler(
  async () => {
    const { getAuthenticatedAdminQrSetup } = await import("./auth.server");
    return getAuthenticatedAdminQrSetup(extractBearerToken());
  },
);

export const rotateAuthenticatedAdminTotpFn = createServerFn({ method: "POST" }).handler(
  async () => {
    const { rotateAuthenticatedAdminTotp } = await import("./auth.server");
    return rotateAuthenticatedAdminTotp(extractBearerToken());
  },
);

export const setAdminRecoveryPasscodeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { passcode: string }) => data)
  .handler(async ({ data }) => {
    const { setAdminRecoveryPasscode } = await import("./auth.server");
    return setAdminRecoveryPasscode(extractBearerToken(), data.passcode);
  });

export const checkMnotifySenderStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { senderName?: string }) => data)
  .handler(async ({ data }) => {
    const { checkMnotifySenderStatus } = await import("./auth.server");
    return checkMnotifySenderStatus(extractBearerToken(), data.senderName);
  });

export const checkMnotifySmsBalanceFn = createServerFn({ method: "GET" }).handler(async () => {
  const { checkMnotifySmsBalance } = await import("./auth.server");
  return checkMnotifySmsBalance(extractBearerToken());
});

export const resendWelcomeEmailFn = createServerFn({ method: "POST" }).handler(async () => {
  const { resendWelcomeEmail } = await import("./auth.server");
  return resendWelcomeEmail(extractBearerToken());
});

export const getResendEmailStatusFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getResendEmailStatus } = await import("./auth.server");
  return getResendEmailStatus(extractBearerToken());
});
