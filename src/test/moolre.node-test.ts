import { createHmac } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { isOrderCommissionDeductedAtSource } from "../lib/money";
import {
  DEFAULT_MOOLRE_API_URL,
  mapNetworkToMoolreChannel,
  normalizeGhanaMomoForMoolre,
  parseMoolreSignatureHeader,
  parseMoolreWebhookEvents,
  resolveVendorSettlementPlan,
  validateMoolreApiUrl,
  validateMoolreCheckoutUrl,
} from "../lib/moolre";
import {
  isValidMoolreCallbackSecret,
  isValidMoolreSignature,
  verifyMoolreWebhookRequest,
} from "../lib/moolre.server";

test("validateMoolreApiUrl accepts HTTPS moolre.com URLs and rejects unsafe hosts", () => {
  assert.equal(validateMoolreApiUrl(undefined), DEFAULT_MOOLRE_API_URL);
  assert.equal(validateMoolreApiUrl("https://api.moolre.com/"), "https://api.moolre.com");
  assert.equal(
    validateMoolreApiUrl("https://sandbox.moolre.com/v1/"),
    "https://sandbox.moolre.com/v1",
  );

  assert.throws(() => validateMoolreApiUrl("http://api.moolre.com"));
  assert.throws(() => validateMoolreApiUrl("https://localhost:8080"));
  assert.throws(() => validateMoolreApiUrl("https://127.0.0.1"));
  assert.throws(() => validateMoolreApiUrl("https://evil-moolre.com"));
  assert.throws(() => validateMoolreApiUrl("https://moolre.com.attacker.tld"));
});

test("validateMoolreCheckoutUrl accepts HTTPS moolre.com checkout links and blocks others", () => {
  assert.equal(
    validateMoolreCheckoutUrl("https://pay.moolre.com/link/abc123"),
    "https://pay.moolre.com/link/abc123",
  );
  assert.throws(() => validateMoolreCheckoutUrl("http://pay.moolre.com/link/abc123"));
  assert.throws(() => validateMoolreCheckoutUrl("https://checkout.evil.example/pay"));
  assert.throws(() => validateMoolreCheckoutUrl("javascript:alert(1)"));
  assert.throws(() => validateMoolreCheckoutUrl(""));
});

test("mapNetworkToMoolreChannel and normalizeGhanaMomoForMoolre format Ghana MoMo payloads", () => {
  assert.equal(mapNetworkToMoolreChannel("mtn"), "MTN");
  assert.equal(mapNetworkToMoolreChannel("telecel"), "TELECEL");
  assert.equal(mapNetworkToMoolreChannel("vodafone"), "TELECEL");
  assert.equal(mapNetworkToMoolreChannel("airteltigo"), "AT");
  assert.equal(mapNetworkToMoolreChannel("at"), "AT");
  assert.equal(mapNetworkToMoolreChannel("unknown"), "");

  assert.equal(normalizeGhanaMomoForMoolre("024 123 4567"), "0241234567");
  assert.equal(normalizeGhanaMomoForMoolre("+233 55 987 6543"), "0559876543");
  assert.equal(normalizeGhanaMomoForMoolre("233201112222"), "0201112222");
  assert.equal(normalizeGhanaMomoForMoolre("12345"), "");
});

test("parseMoolreSignatureHeader & isValidMoolreSignature enforce HMAC-SHA256 and 5-min window", () => {
  const secret = "whsec_moolre_test_1234567890";
  const rawBody = JSON.stringify({ status: 1, code: "P11", data: { event: "payout.succeeded" } });
  const nowSec = 1_760_000_000;
  const v1 = createHmac("sha256", secret).update(`${nowSec}.${rawBody}`).digest("hex");
  const header = `t=${nowSec},v1=${v1}`;

  assert.deepEqual(parseMoolreSignatureHeader(header), { timestamp: nowSec, v1 });
  assert.equal(
    isValidMoolreSignature(rawBody, header, { secretOverride: secret, nowSeconds: nowSec + 30 }),
    true,
  );
  // Tampered payload fails
  assert.equal(
    isValidMoolreSignature(`${rawBody} `, header, {
      secretOverride: secret,
      nowSeconds: nowSec + 30,
    }),
    false,
  );
  // Expired timestamp (>300s replay) fails
  assert.equal(
    isValidMoolreSignature(rawBody, header, { secretOverride: secret, nowSeconds: nowSec + 301 }),
    false,
  );
  // Wrong secret fails
  assert.equal(
    isValidMoolreSignature(rawBody, header, { secretOverride: "wrong-secret", nowSeconds: nowSec }),
    false,
  );
  // Malformed header fails
  assert.equal(parseMoolreSignatureHeader("v1=nothex"), null);
});

test("verifyMoolreWebhookRequest requires signature header when present and supports callback secret", () => {
  const secret = "moolre_signing_secret_xyz";
  const callbackBody = {
    status: 1,
    code: "P01",
    data: {
      txstatus: 1,
      externalref: "CHOPORDER123",
      amount: "25.00",
      secret,
    },
  };
  const rawCallback = JSON.stringify(callbackBody);

  // Valid legacy callback secret with no X-Moolre-Signature header
  assert.equal(isValidMoolreCallbackSecret(callbackBody, secret), true);
  assert.equal(
    verifyMoolreWebhookRequest(rawCallback, null, callbackBody, { secretOverride: secret }),
    true,
  );

  // If X-Moolre-Signature IS provided but invalid, it MUST NOT fall back to data.secret
  assert.equal(
    verifyMoolreWebhookRequest(rawCallback, "t=1760000000,v1=" + "0".repeat(64), callbackBody, {
      secretOverride: secret,
      nowSeconds: 1_760_000_000,
    }),
    false,
  );

  // Unsigned request without secret is rejected
  assert.equal(
    verifyMoolreWebhookRequest(
      JSON.stringify({ status: 1, data: { externalref: "CHOP1", amount: "10.00" } }),
      null,
      { status: 1, data: { externalref: "CHOP1", amount: "10.00" } },
      { secretOverride: secret },
    ),
    false,
  );
});

test("parseMoolreWebhookEvents normalizes data.hooks payouts and direct payment callbacks", () => {
  const payoutWebhook = {
    status: 1,
    code: "P11",
    message: "Payout successful",
    data: {
      event: "payout.succeeded",
      event_id: "evt_01",
      currency: "GHS",
      hooks: [
        {
          status: 1,
          code: "SS01",
          message: "Transaction Successful",
          data: {
            transactionid: "10000001",
            externalref: "CHOPPAY999",
            amount: "25.00",
            fee: "0.50",
            currency: "GHS",
            receiver: "0240000001",
            channel: "MTN",
            txstatus: 1,
          },
        },
      ],
    },
  };

  const payoutEvents = parseMoolreWebhookEvents(payoutWebhook);
  assert.equal(payoutEvents.length, 1);
  assert.deepEqual(payoutEvents[0], {
    kind: "payout",
    status: "success",
    reference: "CHOPPAY999",
    providerReference: "10000001",
    amountPesewas: 2500,
    feePesewas: 50,
    currency: "GHS",
    eventName: "payout.succeeded",
    message: "Transaction Successful",
  });

  const paymentCallback = {
    status: 1,
    code: "P01",
    message: "Payment successful",
    data: {
      txstatus: 1,
      payer: "0241234567",
      externalref: "CHOPORDER42",
      transactionid: "TX-8881",
      amount: "45.50",
      currency: "GHS",
    },
  };
  const paymentEvents = parseMoolreWebhookEvents(paymentCallback);
  assert.equal(paymentEvents.length, 1);
  assert.deepEqual(paymentEvents[0], {
    kind: "payment",
    status: "success",
    reference: "CHOPORDER42",
    providerReference: "TX-8881",
    amountPesewas: 4550,
    feePesewas: 0,
    currency: "GHS",
    eventName: "payment.success",
    message: "Payment successful",
  });
});

test("isOrderCommissionDeductedAtSource recognizes both moolre and legacy korapay orders", () => {
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "moolre", momoConfirmed: true }),
    true,
  );
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "korapay", momoConfirmed: true }),
    true,
  );
  assert.equal(
    isOrderCommissionDeductedAtSource({ paymentProvider: "manual_momo", momoConfirmed: true }),
    false,
  );
});

test("resolveVendorSettlementPlan settles instant_momo immediately and korapay_next_day tomorrow", () => {
  const paidAtIso = "2026-08-12T11:30:00.000Z";

  const instantAuto = resolveVendorSettlementPlan({
    payoutMode: "instant_momo",
    paidAtIso,
    vendorMomoNumber: "+233 55 987 6543",
    vendorMomoNetwork: "telecel",
    autoPayoutsEnabled: true,
  });
  assert.deepEqual(instantAuto, {
    settlesImmediately: true,
    settlesAt: paidAtIso,
    destinationLocalNumber: "0559876543",
    destinationNetwork: "telecel",
    destinationChannel: "TELECEL",
    shouldAutoDisburse: true,
  });

  const instantManualPayouts = resolveVendorSettlementPlan({
    payoutMode: "instant_momo",
    paidAtIso,
    vendorMomoNumber: "0241234567",
    vendorMomoNetwork: "mtn",
    autoPayoutsEnabled: false,
  });
  assert.equal(instantManualPayouts.settlesImmediately, true);
  assert.equal(instantManualPayouts.settlesAt, paidAtIso);
  assert.equal(instantManualPayouts.shouldAutoDisburse, false);

  const instantMissingPhone = resolveVendorSettlementPlan({
    payoutMode: "instant_momo",
    paidAtIso,
    vendorMomoNumber: "",
    vendorMomoNetwork: "mtn",
    autoPayoutsEnabled: true,
  });
  assert.equal(instantMissingPhone.settlesImmediately, true);
  assert.equal(instantMissingPhone.shouldAutoDisburse, false);

  const nextDay = resolveVendorSettlementPlan({
    payoutMode: "korapay_next_day",
    paidAtIso,
    vendorMomoNumber: "0241234567",
    vendorMomoNetwork: "mtn",
    autoPayoutsEnabled: true,
  });
  assert.equal(nextDay.settlesImmediately, false);
  assert.equal(nextDay.settlesAt, "2026-08-13T00:00:00.000Z");
  assert.equal(nextDay.shouldAutoDisburse, false);

  const directToVendorOverride = resolveVendorSettlementPlan({
    payoutMode: "korapay_next_day",
    paidAtIso,
    vendorMomoNumber: "+233 24 123 4567",
    vendorMomoNetwork: "mtn",
    autoPayoutsEnabled: true,
    directToVendorOnMoolre: true,
  });
  assert.equal(directToVendorOverride.settlesImmediately, true);
  assert.equal(directToVendorOverride.shouldAutoDisburse, true);
  assert.equal(directToVendorOverride.destinationLocalNumber, "0241234567");
});

test("parseMoolreWebhookEvents supports flat top-level callback payloads with value field", () => {
  const events = parseMoolreWebhookEvents({
    externalref: "CHOPFLAT99",
    transactionid: 554433,
    txstatus: 1,
    value: "45.50",
    currency: "GHS",
    secret: "top-level-secret",
  });
  assert.equal(events.length, 1);
  assert.equal(events[0]?.reference, "CHOPFLAT99");
  assert.equal(events[0]?.providerReference, "554433");
  assert.equal(events[0]?.status, "success");
  assert.equal(events[0]?.amountPesewas, 4550);
  assert.equal(events[0]?.currency, "GHS");
});
