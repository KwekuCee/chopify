import test from "node:test";
import assert from "node:assert/strict";
import {
  GOOGLE_PROVIDER_DISABLED_MESSAGE,
  buildGoogleOAuthRedirectUrl,
  hasOAuthCallbackParams,
  isGoogleOAuthUser,
  isGoogleProviderEnabledFromSettings,
  parseOAuthCallbackError,
  shouldUseNativeGooglePicker,
} from "./google-oauth";

test("detects whether Google provider is enabled in Supabase auth settings payload", () => {
  assert.equal(isGoogleProviderEnabledFromSettings({ external: { google: true } }), true);
  assert.equal(isGoogleProviderEnabledFromSettings({ external: { google: false } }), false);
  assert.equal(isGoogleProviderEnabledFromSettings({ external: {} }), null);
  assert.equal(isGoogleProviderEnabledFromSettings(null), null);
});

test("maps portal roles to strict same-origin OAuth redirect paths", () => {
  assert.equal(
    buildGoogleOAuthRedirectUrl("https://chopify.shop/", "customer"),
    "https://chopify.shop/account",
  );
  assert.equal(
    buildGoogleOAuthRedirectUrl("https://chopify.shop", "vendor"),
    "https://chopify.shop/vendor",
  );
  assert.equal(
    buildGoogleOAuthRedirectUrl("https://chopify.shop", "courier"),
    "https://chopify.shop/courier",
  );
});

test("parses Supabase and Google OAuth callback errors from query or hash", () => {
  assert.equal(
    parseOAuthCallbackError(
      "?error=validation_failed&error_description=Unsupported+provider%3A+provider+is+not+enabled",
      "",
    ),
    GOOGLE_PROVIDER_DISABLED_MESSAGE,
  );
  assert.equal(
    parseOAuthCallbackError("", "#error=access_denied&error_description=User+cancelled"),
    "Google sign-in was cancelled. You can try again or use your Ghana phone number.",
  );
  assert.equal(parseOAuthCallbackError("?code=abc123", ""), null);
});

test("identifies Google OAuth users across primary and linked provider arrays", () => {
  assert.equal(isGoogleOAuthUser({ app_metadata: { provider: "google" } }), true);
  assert.equal(
    isGoogleOAuthUser({ app_metadata: { provider: "email", providers: ["email", "google"] } }),
    true,
  );
  assert.equal(isGoogleOAuthUser({ app_metadata: { provider: "phone" } }), false);
  assert.equal(isGoogleOAuthUser(null), false);
});

test("detects OAuth callback parameters in query or hash", () => {
  assert.equal(hasOAuthCallbackParams("?code=pkce_123", ""), true);
  assert.equal(hasOAuthCallbackParams("", "#access_token=tok"), true);
  assert.equal(hasOAuthCallbackParams("?welcome=1", ""), false);
});

test("enables native FedCM/One Tap Google picker only when client ID and WebCrypto are available", () => {
  assert.equal(
    shouldUseNativeGooglePicker({
      clientId: "123456.apps.googleusercontent.com",
      hasWindow: true,
      hasSubtleCrypto: true,
    }),
    true,
  );
  assert.equal(
    shouldUseNativeGooglePicker({
      clientId: "",
      hasWindow: true,
      hasSubtleCrypto: true,
    }),
    false,
  );
  assert.equal(
    shouldUseNativeGooglePicker({
      clientId: "123456.apps.googleusercontent.com",
      hasWindow: true,
      hasSubtleCrypto: false,
    }),
    false,
  );
});
