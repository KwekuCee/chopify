import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import type {
  CourierProfileData,
  CustomerPreferences,
  UserPortalRole,
  VendorProfileData,
} from "./auth-types";
import {
  AUTH_COOKIE_MAX_AGE_SECONDS,
  AUTH_SESSION_COOKIE_NAME,
  TRUSTED_DEVICE_COOKIE_NAME,
  type ContinueGoogleAuthResult,
} from "./auth-types";
import type { RequestDeviceMeta } from "./auth.server";

function isHttpsRequest(req: Request | undefined): boolean {
  const fwdProto = req?.headers?.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (fwdProto === "https") return true;
  if (req?.url?.startsWith("https://")) return true;
  if (req?.headers?.get("origin")?.startsWith("https://")) return true;
  return process.env["NODE_ENV"] === "production";
}

function sessionCookieOptions() {
  const req = getRequest();
  const secure = isHttpsRequest(req);
  if (secure) {
    return {
      httpOnly: true,
      maxAge: AUTH_COOKIE_MAX_AGE_SECONDS,
      path: "/",
      sameSite: "none" as const,
      secure: true,
      partitioned: true,
    };
  }
  return {
    httpOnly: true,
    maxAge: AUTH_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax" as const,
    secure: false,
  };
}

function setSessionCookie(token: string): void {
  setCookie(AUTH_SESSION_COOKIE_NAME, token, sessionCookieOptions());
}

function setTrustedDeviceCookie(token: string): void {
  setCookie(TRUSTED_DEVICE_COOKIE_NAME, token, sessionCookieOptions());
}

function readCookieValue(name: string): string | null {
  const req = getRequest();
  const cookie = req?.headers?.get("cookie");
  if (!cookie) return null;
  const match = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!match) return null;
  const raw = match.slice(name.length + 1);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function assertSameOriginIfCookieAuth(req: Request | undefined): void {
  if (!req) return;
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const originHeader = req.headers.get("origin") || req.headers.get("referer");
  if (!originHeader) return;
  let originHost = "";
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    throw new Error("Cross-origin request rejected.");
  }
  const expectedHosts = new Set<string>();
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  const hostHeader = req.headers.get("host")?.trim().toLowerCase();
  if (forwardedHost) expectedHosts.add(forwardedHost);
  if (hostHeader) expectedHosts.add(hostHeader);
  if (req.url) {
    try {
      expectedHosts.add(new URL(req.url).host.toLowerCase());
    } catch {
      // ignore invalid URL
    }
  }
  if (expectedHosts.size > 0 && !expectedHosts.has(originHost)) {
    throw new Error("Cross-origin request rejected.");
  }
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
  const token = sessionCookie?.slice(AUTH_SESSION_COOKIE_NAME.length + 1) || null;
  if (token) {
    assertSameOriginIfCookieAuth(req);
  }
  return token;
}

function extractRequestDeviceMeta(): RequestDeviceMeta {
  const req = getRequest();
  const headers = req?.headers;
  return {
    userAgent: headers?.get("user-agent") ?? null,
    ip:
      headers?.get("x-forwarded-for") ||
      headers?.get("cf-connecting-ip") ||
      headers?.get("x-real-ip") ||
      null,
    city:
      headers?.get("x-vercel-ip-city") ||
      headers?.get("cf-ipcity") ||
      headers?.get("x-appengine-city") ||
      null,
    region: headers?.get("x-vercel-ip-country-region") || headers?.get("cf-region") || null,
    country:
      headers?.get("x-vercel-ip-country") ||
      headers?.get("cf-ipcountry") ||
      headers?.get("x-appengine-country") ||
      null,
  };
}

function extractRequestOrigin(): string | null {
  const req = getRequest();
  const origin = req?.headers?.get("origin");
  if (origin) return origin;
  if (req?.url) {
    try {
      return new URL(req.url).origin;
    } catch {
      return null;
    }
  }
  return null;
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
    const session = await verifySmsOtp(data, extractRequestDeviceMeta());
    setSessionCookie(session.token);
    return session;
  });

export const passwordSignInFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; identifier: string; password: string }) => data)
  .handler(async ({ data }) => {
    const { signInWithPassword } = await import("./auth.server");
    const session = await signInWithPassword(data, extractRequestDeviceMeta());
    setSessionCookie(session.token);
    return session;
  });

export const googleSessionBridgeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; accessToken: string }) => data)
  .handler(async ({ data }) => {
    const { bridgeGoogleAccount } = await import("./auth.server");
    const result = await bridgeGoogleAccount(
      data,
      extractRequestDeviceMeta(),
      readCookieValue(TRUSTED_DEVICE_COOKIE_NAME),
    );
    setSessionCookie(result.session.token);
    setTrustedDeviceCookie(result.trustedDeviceToken);
    return result.session;
  });

export const continueGoogleAuthFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; accessToken: string }) => data)
  .handler(async ({ data }): Promise<ContinueGoogleAuthResult> => {
    const { continueGoogleAuth } = await import("./auth.server");
    const res = await continueGoogleAuth(
      data,
      extractRequestDeviceMeta(),
      readCookieValue(TRUSTED_DEVICE_COOKIE_NAME),
    );
    if (res.status === "authenticated") {
      setSessionCookie(res.session.token);
      setTrustedDeviceCookie(res.trustedDeviceToken);
      return {
        status: "authenticated",
        session: res.session,
      };
    }
    return res;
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
    const result = await verifyGoogleEmailOtp(
      data,
      extractRequestDeviceMeta(),
      readCookieValue(TRUSTED_DEVICE_COOKIE_NAME),
    );
    setSessionCookie(result.session.token);
    setTrustedDeviceCookie(result.trustedDeviceToken);
    return result.session;
  });

export const disableSocialLoginFn = createServerFn({ method: "POST" })
  .inputValidator((data: { newPassword: string; phone?: string | undefined }) => data)
  .handler(async ({ data }) => {
    const { disableSocialLogin } = await import("./auth.server");
    const session = await disableSocialLogin(extractBearerToken(), data);
    setSessionCookie(session.token);
    return session;
  });

// POST guarantees zero browser/PWA/CDN GET caching so profile photos & changes
// made on another device appear immediately on refresh.
export const getMyAccountFn = createServerFn({ method: "POST" }).handler(async () => {
  const { ensureTrustedGoogleDeviceForSession, getAccountFromToken, refreshSessionToken } =
    await import("./auth.server");
  const token = extractBearerToken();
  const result = await getAccountFromToken(token, extractRequestDeviceMeta());
  if (result && token) {
    const refreshed = refreshSessionToken(token, result.sessionId);
    if (refreshed) setSessionCookie(refreshed);
    if (
      result.account &&
      result.account.authProvider === "google" &&
      result.account.googleEmailVerified
    ) {
      const mintedTrustedToken = await ensureTrustedGoogleDeviceForSession(
        result.account.id,
        result.sessionId,
        readCookieValue(TRUSTED_DEVICE_COOKIE_NAME),
      );
      if (mintedTrustedToken) {
        setTrustedDeviceCookie(mintedTrustedToken);
      }
    }
  } else if (!result && token) {
    deleteCookie(AUTH_SESSION_COOKIE_NAME, sessionCookieOptions());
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
    const session = await saveAccountOnboarding(extractBearerToken(), data);
    if (session.token) {
      setSessionCookie(session.token);
    }
    return session;
  });

export const getMyDeviceSessionsFn = createServerFn({ method: "POST" }).handler(async () => {
  const { listAccountDeviceSessions } = await import("./auth.server");
  return listAccountDeviceSessions(extractBearerToken(), extractRequestDeviceMeta());
});

export const revokeDeviceSessionFn = createServerFn({ method: "POST" })
  .inputValidator((data: { sessionId: string }) => data)
  .handler(async ({ data }) => {
    const { revokeAccountDeviceSession } = await import("./auth.server");
    const res = await revokeAccountDeviceSession(extractBearerToken(), data.sessionId);
    if (res.revokedSelf) {
      deleteCookie(AUTH_SESSION_COOKIE_NAME, sessionCookieOptions());
      deleteCookie(TRUSTED_DEVICE_COOKIE_NAME, sessionCookieOptions());
    }
    return res;
  });

export const revokeOtherDeviceSessionsFn = createServerFn({ method: "POST" }).handler(async () => {
  const { revokeOtherAccountDeviceSessions } = await import("./auth.server");
  return revokeOtherAccountDeviceSessions(extractBearerToken());
});

export const changeAccountPasswordFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      currentPassword?: string | undefined;
      newPassword: string;
      confirmPassword: string;
      signOutOtherDevices?: boolean | undefined;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { changeAccountPassword } = await import("./auth.server");
    const session = await changeAccountPassword(
      extractBearerToken(),
      data,
      extractRequestDeviceMeta(),
    );
    setSessionCookie(session.token);
    return session;
  });

export const requestPasswordResetFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { identifier?: string | undefined; role?: UserPortalRole | undefined }) => data,
  )
  .handler(async ({ data }) => {
    const { requestPasswordResetEmail } = await import("./auth.server");
    return requestPasswordResetEmail({
      token: extractBearerToken(),
      identifier: data.identifier,
      role: data.role,
      requestOrigin: extractRequestOrigin(),
    });
  });

export const verifyPasswordResetTokenFn = createServerFn({ method: "POST" })
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data }) => {
    const { verifyPasswordResetToken } = await import("./auth.server");
    return verifyPasswordResetToken(data.token);
  });

export const completePasswordResetFn = createServerFn({ method: "POST" })
  .inputValidator((data: { token: string; newPassword: string; confirmPassword: string }) => data)
  .handler(async ({ data }) => {
    const { completePasswordReset } = await import("./auth.server");
    const session = await completePasswordReset(data, extractRequestDeviceMeta());
    setSessionCookie(session.token);
    return session;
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
  const { revokeCurrentSessionOnSignOut } = await import("./auth.server");
  await revokeCurrentSessionOnSignOut(extractBearerToken());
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
