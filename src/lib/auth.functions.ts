import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type {
  CourierProfileData,
  CustomerPreferences,
  UserPortalRole,
  VendorProfileData,
} from "./auth-types";

function extractBearerToken(): string | null {
  const req = getRequest();
  const header = req?.headers?.get("x-chopify-auth") || req?.headers?.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length).trim() || null;
}

export const requestSmsOtpFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; fullName: string; phone: string }) => data)
  .handler(async ({ data }) => {
    const { requestSmsOtp } = await import("./auth.server");
    return requestSmsOtp(data);
  });

export const verifySmsOtpFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { role: UserPortalRole; fullName: string; phone: string; code: string }) => data,
  )
  .handler(async ({ data }) => {
    const { verifySmsOtp } = await import("./auth.server");
    return verifySmsOtp(data);
  });

export const passwordSignInFn = createServerFn({ method: "POST" })
  .inputValidator((data: { role: UserPortalRole; identifier: string; password: string }) => data)
  .handler(async ({ data }) => {
    const { signInWithPassword } = await import("./auth.server");
    return signInWithPassword(data);
  });

export const googleSessionBridgeFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { role: UserPortalRole; email?: string | undefined; fullName?: string | undefined }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { bridgeGoogleAccount } = await import("./auth.server");
    return bridgeGoogleAccount(data);
  });

export const getMyAccountFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getAccountFromToken } = await import("./auth.server");
  return getAccountFromToken(extractBearerToken());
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
    return verifyAdminTotpLogin(data);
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

export const reverseGeocodeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { lat: number; lng: number }) => data)
  .handler(async ({ data }) => {
    const { reverseGeocodeCoordinates } = await import("./auth.server");
    return reverseGeocodeCoordinates(data);
  });
