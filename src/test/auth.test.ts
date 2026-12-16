import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getResendEmailStatus,
  requestSmsOtp,
  saveAccountOnboarding,
  signInWithPassword,
  verifySmsOtp,
} from "@/lib/auth.server";

const AUTH_FILE = path.resolve(process.cwd(), ".data", "chopify-auth.json");
let originalAuthSnapshot: string | null = null;
let hadAuthSnapshot = false;

describe("Auth registration, Resend welcome email, and sign-in", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env["RESEND_API_KEY"];
    delete process.env["RESEND_FROM_EMAIL"];
    if (hadAuthSnapshot && originalAuthSnapshot !== null) {
      fs.writeFileSync(AUTH_FILE, originalAuthSnapshot, "utf8");
    }
  });

  it("registers via name & phone OTP, completes onboarding with email+password, sends branded Resend welcome email, and signs in with phone or email", async () => {
    hadAuthSnapshot = fs.existsSync(AUTH_FILE);
    originalAuthSnapshot = hadAuthSnapshot ? fs.readFileSync(AUTH_FILE, "utf8") : null;

    const uniqueSuffix = String(Date.now()).slice(-7);
    const phoneDigits = `24${uniqueSuffix}`;
    const emailAddress = `kwame.202612345+${uniqueSuffix}@example.com`;
    const password = "StrongPassword!23";

    const otpReq = await requestSmsOtp({
      role: "customer",
      fullName: "Kwame <Test> Mensah",
      phone: phoneDigits,
    });
    expect(otpReq.delivery).toBe("preview");
    expect(otpReq.previewCode).toMatch(/^\d{6}$/);

    const tempSession = verifySmsOtp({
      role: "customer",
      fullName: "Kwame <Test> Mensah",
      phone: phoneDigits,
      code: otpReq.previewCode!,
    });
    expect(tempSession.account?.onboardingStatus).toBe("temporary");
    expect(tempSession.account?.fullNameLocked).toBe(true);
    expect(tempSession.account?.email).toBe("");

    await expect(
      saveAccountOnboarding(tempSession.token, {
        phone: phoneDigits,
        email: "",
        newPassword: password,
      }),
    ).rejects.toThrow("Enter your email address");

    process.env["RESEND_API_KEY"] = "re_test_key_placeholder";
    process.env["RESEND_FROM_EMAIL"] = "Chopify <hello@chopify.gh>";
    expect(getResendEmailStatus()).toEqual({
      configured: true,
      fromEmail: "Chopify <hello@chopify.gh>",
    });

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ id: "email_123" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const activeSession = await saveAccountOnboarding(tempSession.token, {
      phone: phoneDigits,
      email: emailAddress,
      newPassword: password,
    });

    expect(activeSession.account?.onboardingStatus).toBe("active");
    expect(activeSession.account?.passwordSet).toBe(true);
    expect(activeSession.account?.welcomeEmailSentAt).toBeTruthy();
    expect(activeSession.welcomeEmail?.sent).toBe(true);
    expect(activeSession.welcomeEmail?.channel).toBe("resend");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [fetchUrl, fetchInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(fetchUrl).toBe("https://api.resend.com/emails");
    const sentBody = JSON.parse(String(fetchInit.body)) as {
      from: string;
      to: string[];
      subject: string;
      html: string;
    };
    expect(sentBody.from).toBe("Chopify <hello@chopify.gh>");
    expect(sentBody.to).toEqual([emailAddress]);
    expect(sentBody.subject).toContain("Chopify");
    expect(sentBody.html).toContain("Kwame &lt;Test&gt; Mensah");
    expect(sentBody.html).not.toContain("Kwame <Test> Mensah");

    const phoneLogin = signInWithPassword({
      role: "customer",
      identifier: `0${phoneDigits}`,
      password,
    });
    expect(phoneLogin.account?.email).toBe(emailAddress);

    const emailLogin = signInWithPassword({
      role: "customer",
      identifier: emailAddress,
      password,
    });
    expect(emailLogin.account?.id).toBe(phoneLogin.account?.id);
  });
});
