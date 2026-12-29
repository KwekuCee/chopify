import test from "node:test";
import assert from "node:assert/strict";
import {
  canUseGoogleSignIn,
  canUsePasswordSignIn,
  requiresPasswordForProfileSave,
} from "./social-auth-rules";

test("Google social-login accounts cannot sign in with email/password while Google login is active", () => {
  const res = canUsePasswordSignIn({
    authProvider: "google",
    socialLoginEnabled: true,
    passwordSet: false,
  });
  assert.equal(res.allowed, false);
  if (!res.allowed) {
    assert.equal(res.reason, "social_login_active");
  }
  assert.equal(
    requiresPasswordForProfileSave({
      authProvider: "google",
      socialLoginEnabled: true,
      passwordSet: false,
    }),
    false,
  );
});

test("disabling Google social login enables password sign-in and blocks future Google sign-in", () => {
  const switchedAccount = {
    authProvider: "phone" as const,
    socialLoginEnabled: false,
    socialLoginDisabledAt: "2026-12-28T10:00:00.000Z",
    passwordSet: true,
  };

  assert.equal(canUsePasswordSignIn(switchedAccount).allowed, true);
  const googleRes = canUseGoogleSignIn(switchedAccount);
  assert.equal(googleRes.allowed, false);
  if (!googleRes.allowed) {
    assert.equal(googleRes.reason, "social_login_disabled");
  }
});

test("new or active Google accounts can use Google sign-in", () => {
  assert.equal(canUseGoogleSignIn(null).allowed, true);
  assert.equal(
    canUseGoogleSignIn({
      authProvider: "google",
      socialLoginEnabled: true,
      passwordSet: false,
    }).allowed,
    true,
  );
});

test("temporary SMS accounts require setting a password before password login or profile completion", () => {
  const tempAccount = {
    authProvider: "phone" as const,
    socialLoginEnabled: false,
    passwordSet: false,
  };
  const pwdRes = canUsePasswordSignIn(tempAccount);
  assert.equal(pwdRes.allowed, false);
  if (!pwdRes.allowed) {
    assert.equal(pwdRes.reason, "password_not_set");
  }
  assert.equal(requiresPasswordForProfileSave(tempAccount), true);
});

test("Google accounts that explicitly set a password can sign in with password", () => {
  const hybridAccount = {
    authProvider: "google" as const,
    socialLoginEnabled: true,
    passwordSet: true,
  };
  assert.equal(canUsePasswordSignIn(hybridAccount).allowed, true);
  assert.equal(canUseGoogleSignIn(hybridAccount).allowed, true);
});
