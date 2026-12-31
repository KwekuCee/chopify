import test from "node:test";
import assert from "node:assert/strict";
import {
  MOBILE_SPLASH_HOLD_MS,
  MOBILE_WELCOME_MAX_WIDTH,
  isEligibleMobileWelcomeRoute,
  resolvePostSplashStage,
  shouldRunMobileBootSplash,
  shouldShowMobileWelcome,
} from "./mobile-welcome";

test("mobile boot splash runs FIRST on fresh mobile launch regardless of login state", () => {
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 390,
      pathname: "/",
      alreadyPlayedThisSession: false,
    }),
    true,
  );
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: MOBILE_WELCOME_MAX_WIDTH,
      pathname: "/account",
      alreadyPlayedThisSession: false,
    }),
    true,
  );
  // Once played in this session, in-app navigation does not replay splash
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 390,
      pathname: "/orders",
      alreadyPlayedThisSession: true,
    }),
    false,
  );
});

test("post-splash stage opens account/app directly for logged-in users and welcome for signed-out users", () => {
  assert.equal(
    resolvePostSplashStage({
      isAuthenticated: true,
      hasPendingGoogleOtp: false,
    }),
    "hidden",
  );
  assert.equal(
    resolvePostSplashStage({
      isAuthenticated: false,
      hasPendingGoogleOtp: false,
    }),
    "welcome",
  );
  assert.equal(
    resolvePostSplashStage({
      isAuthenticated: false,
      hasPendingGoogleOtp: true,
    }),
    "auth",
  );
  assert.equal(
    resolvePostSplashStage({
      isAuthenticated: true,
      forcePreview: true,
    }),
    "welcome",
  );
});

test("mobile boot splash and auth gate stay hidden on desktop, excluded routes, and autostart=1", () => {
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 768,
      pathname: "/",
      alreadyPlayedThisSession: false,
    }),
    false,
  );
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 1440,
      pathname: "/",
      alreadyPlayedThisSession: false,
    }),
    false,
  );
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 390,
      pathname: "/admin",
      alreadyPlayedThisSession: false,
    }),
    false,
  );
  assert.equal(
    shouldRunMobileBootSplash({
      viewportWidth: 390,
      pathname: "/",
      alreadyPlayedThisSession: false,
      autostartSkip: true,
    }),
    false,
  );
  assert.equal(
    shouldShowMobileWelcome({
      viewportWidth: 1440,
      isAuthenticated: true,
      pathname: "/",
      forcePreview: true,
    }),
    true,
  );
});

test("mobile auth gate gates signed-out mobile visitors and hides for authenticated users", () => {
  assert.equal(
    shouldShowMobileWelcome({
      viewportWidth: 360,
      isAuthenticated: false,
      pathname: "/",
    }),
    true,
  );
  assert.equal(
    shouldShowMobileWelcome({
      viewportWidth: 390,
      isAuthenticated: true,
      pathname: "/orders",
    }),
    false,
  );
  assert.equal(isEligibleMobileWelcomeRoute("/"), true);
  assert.equal(isEligibleMobileWelcomeRoute("/orders"), true);
  assert.equal(isEligibleMobileWelcomeRoute("/admin"), false);
  assert.equal(isEligibleMobileWelcomeRoute("/privacy"), false);
  assert.equal(isEligibleMobileWelcomeRoute("/terms"), false);
  assert.equal(isEligibleMobileWelcomeRoute("/help"), false);
  assert.equal(MOBILE_SPLASH_HOLD_MS, 4000);
});
