import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, CreditCard, KeyRound, RefreshCw, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { clearFormDraft, loadFormDraft, saveFormDraft } from "@/lib/form-draft";
import { useIdempotencyKey } from "@/lib/idempotency";
import { money } from "@/lib/money";
import {
  checkKorapayOrderPaymentStatusFn,
  initiateDirectMomoStkChargeFn,
} from "@/lib/ops.functions";
import type { MomoNetwork } from "@/lib/ops-types";
import { reportAndFormatError, toUserErrorMessage } from "@/lib/user-errors";

type StkDraft = {
  customerName?: string;
  momoPhone?: string;
  momoNetwork?: MomoNetwork;
  emailInput?: string;
};

type DirectMomoStkBoxProps = {
  purpose?: "customer_order" | "courier_tip" | "blue_gate_fee";
  targetId: string;
  orderIdForStatusCheck?: string;
  existingReference?: string | undefined;
  amountPesewas: number;
  tipAmountPesewas?: number;
  vendorName?: string;
  vendorMomoNumber?: string;
  vendorMomoName?: string;
  isInstantVendorPayout?: boolean;
  defaultName?: string;
  defaultPhone?: string;
  defaultEmail?: string;
  showEmailInput?: boolean;
  onEmailChange?: (email: string) => void;
  korapayError?: string | null;
  onSettled: () => Promise<void> | void;
  onFallbackCheckout: (email: string) => void;
  fallbackPending?: boolean;
  fallbackLabel?: string;
};

export function DirectMomoStkBox({
  purpose = "customer_order",
  targetId,
  orderIdForStatusCheck,
  existingReference,
  amountPesewas,
  tipAmountPesewas,
  vendorName,
  vendorMomoNumber,
  vendorMomoName,
  isInstantVendorPayout = false,
  defaultName = "",
  defaultPhone = "",
  defaultEmail = "",
  showEmailInput = false,
  onEmailChange,
  korapayError,
  onSettled,
  onFallbackCheckout,
  fallbackPending = false,
  fallbackLabel,
}: DirectMomoStkBoxProps) {
  const draftId = `direct_momo_${purpose}`;
  const [customerName, setCustomerName] = useState(defaultName);
  const [momoPhone, setMomoPhone] = useState(defaultPhone);
  const [momoNetwork, setMomoNetwork] = useState<MomoNetwork>("mtn");
  const [emailInput, setEmailInput] = useState(defaultEmail);
  const [otpInput, setOtpInput] = useState("");
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [stkInfo, setStkInfo] = useState<{
    reference: string;
    message: string;
    requiresOtp?: boolean;
    sessionId?: string;
  } | null>(null);
  const settledRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;
  const { getKey, rotateKey } = useIdempotencyKey(`stk_${purpose}`);

  useEffect(() => {
    const saved = loadFormDraft<StkDraft>(draftId);
    if (saved) {
      if (saved.customerName && !defaultName) setCustomerName(saved.customerName);
      if (saved.momoPhone) setMomoPhone(saved.momoPhone);
      if (saved.momoNetwork) setMomoNetwork(saved.momoNetwork);
      if (saved.emailInput && !defaultEmail) {
        setEmailInput(saved.emailInput);
        onEmailChange?.(saved.emailInput);
      }
    }
    setDraftLoaded(true);
  }, [draftId, defaultName, defaultEmail, onEmailChange]);

  useEffect(() => {
    if (!draftLoaded) return;
    saveFormDraft(draftId, {
      customerName,
      momoPhone,
      momoNetwork,
      emailInput,
    });
  }, [draftLoaded, draftId, customerName, momoPhone, momoNetwork, emailInput]);

  const resolvedEmail = (showEmailInput ? emailInput : defaultEmail || emailInput).trim();
  const isOrderPayment = purpose === "customer_order";
  const hasVendorDetails = Boolean(isOrderPayment && (vendorName || vendorMomoNumber));
  const activeReference = (stkInfo?.reference || existingReference || "").trim();
  const persistentPaymentError =
    paymentError || (korapayError ? toUserErrorMessage(korapayError, undefined, "payment") : null);

  // Auto-poll Moolre status after a USSD prompt is sent so payment confirms automatically without extra taps.
  useEffect(() => {
    const refToPoll = stkInfo && !stkInfo.requiresOtp ? stkInfo.reference : "";
    if (!refToPoll || settledRef.current) return;

    let cancelled = false;
    let attempts = 0;
    const maxAttempts = 24;

    const pollOnce = async () => {
      if (cancelled || settledRef.current) return;
      attempts += 1;
      try {
        const res = await checkKorapayOrderPaymentStatusFn({
          data: {
            reference: refToPoll,
            ...(orderIdForStatusCheck ? { orderId: orderIdForStatusCheck } : {}),
          },
        });
        if (cancelled) return;
        if (res.settled && !settledRef.current) {
          settledRef.current = true;
          toast.success(
            res.message ||
              (isInstantVendorPayout
                ? "Payment confirmed via MoMo! Vendor notified and payout released."
                : "Payment confirmed via MoMo! Kitchen notified."),
          );
          await onSettledRef.current();
        }
      } catch {
        // Silent during background poll; user can still tap manual verify
      }
    };

    const intervalId = window.setInterval(() => {
      if (attempts >= maxAttempts || settledRef.current) {
        window.clearInterval(intervalId);
        return;
      }
      void pollOnce();
    }, 4000);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && !settledRef.current) {
        void pollOnce();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [stkInfo, orderIdForStatusCheck, isInstantVendorPayout]);

  const handleSendPrompt = async (submitOtp = false) => {
    if (sendingPrompt) return;
    const digits = momoPhone.replace(/\D/g, "");
    if (digits.length < 9) {
      setPhoneError("Enter a valid 10-digit Ghana Mobile Money number (e.g. 024 000 0000).");
      return;
    }
    setPhoneError(null);
    if (submitOtp && !/^\d{4,8}$/.test(otpInput.replace(/\D/g, ""))) {
      setOtpError("Enter the 4–8 digit verification code sent by Moolre via SMS.");
      return;
    }
    setOtpError(null);
    setPaymentError(null);

    setSendingPrompt(true);
    try {
      const res = await initiateDirectMomoStkChargeFn({
        data: {
          purpose,
          targetId,
          customerName: customerName.trim() || "Chopify Customer",
          momoPhone: momoPhone.trim(),
          momoNetwork,
          ...(resolvedEmail ? { customerEmail: resolvedEmail } : {}),
          ...(purpose === "courier_tip" && tipAmountPesewas != null ? { tipAmountPesewas } : {}),
          ...(submitOtp && stkInfo?.reference
            ? {
                otpCode: otpInput.replace(/\D/g, ""),
                existingReference: stkInfo.reference,
                ...(stkInfo.sessionId ? { sessionId: stkInfo.sessionId } : {}),
              }
            : {}),
          idempotencyKey: submitOtp ? `${getKey()}-otp` : getKey(),
        },
      });
      if (res.settled) {
        settledRef.current = true;
        rotateKey();
        clearFormDraft(draftId);
        toast.success(res.message || "Payment confirmed to vendor!");
        await onSettled();
        return;
      }
      if (res.requiresOtp || res.status === "otp_required") {
        setStkInfo({
          reference: res.reference,
          requiresOtp: true,
          ...(res.sessionId ? { sessionId: res.sessionId } : {}),
          message:
            res.message ||
            "Moolre sent a one-time verification code via SMS to confirm your MoMo number. Enter it below to trigger the USSD PIN prompt.",
        });
        toast.info("Enter the SMS verification code from Moolre below.");
        return;
      }
      rotateKey();
      setOtpInput("");
      setStkInfo({
        reference: res.reference,
        requiresOtp: false,
        message:
          res.message ||
          `USSD PIN prompt sent to ${momoPhone.trim()} for ${money(amountPesewas)}. Enter your MoMo PIN on your phone — we'll confirm automatically once approved.`,
      });
      toast.success("MoMo USSD PIN prompt sent to your phone!");
    } catch (err) {
      const friendly = reportAndFormatError(
        "direct-momo-stk",
        err,
        "We couldn't send the MoMo PIN prompt right now. Check your number and network, or tap Open Moolre checkout below.",
        "payment",
      );
      setPaymentError(friendly);
    } finally {
      setSendingPrompt(false);
    }
  };

  const handleCheckStatus = async () => {
    if (checkingPayment) return;
    setCheckingPayment(true);
    setPaymentError(null);
    try {
      const res = await checkKorapayOrderPaymentStatusFn({
        data: {
          ...(activeReference ? { reference: activeReference } : {}),
          ...(orderIdForStatusCheck ? { orderId: orderIdForStatusCheck } : {}),
        },
      });
      if (res.settled) {
        settledRef.current = true;
        clearFormDraft(draftId);
        toast.success(
          res.message ||
            (isInstantVendorPayout
              ? "Payment confirmed via MoMo! Vendor notified and payout released."
              : "Payment confirmed via MoMo! Kitchen notified."),
        );
        await onSettled();
        return;
      }
      toast.info(
        res.message ||
          "Still waiting for your MoMo PIN confirmation. Enter your PIN on your phone and tap confirm again.",
      );
    } catch (err) {
      const friendly = reportAndFormatError(
        "direct-momo-status",
        err,
        "We couldn't confirm your payment status yet. Wait a few seconds and tap Confirm payment received again.",
        "payment",
      );
      setPaymentError(friendly);
    } finally {
      setCheckingPayment(false);
    }
  };

  return (
    <div className="mt-3 w-full max-w-full min-w-0 space-y-3 rounded-xl border border-border bg-background/80 p-3.5 text-left">
      {hasVendorDetails && (
        <div className="w-full max-w-full min-w-0 rounded-lg border border-primary/25 bg-primary/5 p-3">
          <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Paying vendor
              </span>
              <strong className="block break-words text-sm font-bold text-foreground">
                {vendorName || "Kitchen"}
              </strong>
              {vendorMomoNumber && (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-foreground min-w-0">
                  <span className="break-all font-mono font-semibold tabular-nums">
                    {vendorMomoNumber}
                  </span>
                  {vendorMomoName && (
                    <span className="break-words text-muted-foreground">({vendorMomoName})</span>
                  )}
                  <button
                    type="button"
                    className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-foreground hover:bg-muted"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(vendorMomoNumber);
                        toast.success("Vendor MoMo number copied.");
                      } catch {
                        toast.info(`Vendor MoMo: ${vendorMomoNumber}`);
                      }
                    }}
                  >
                    <Copy size={11} /> Copy
                  </button>
                </div>
              )}
            </div>
            <div className="shrink-0 text-left sm:text-right">
              <span className="subtle-tag tabular-nums">{money(amountPesewas)}</span>
              <span className="mt-1 block text-[11px] font-medium text-muted-foreground">
                {isInstantVendorPayout ? "Instant MoMo confirmation" : "Moolre verified"}
              </span>
            </div>
          </div>
        </div>
      )}

      {!hasVendorDetails && (
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <strong className="inline-flex min-w-0 items-center gap-1.5 text-xs font-bold text-foreground">
            <Smartphone size={14} className="shrink-0 text-primary" />
            <span className="break-words">Instant MoMo PIN prompt via Moolre</span>
          </strong>
          <span className="subtle-tag shrink-0 tabular-nums">{money(amountPesewas)}</span>
        </div>
      )}

      {persistentPaymentError && (
        <div className="cg-payment-error-banner w-full max-w-full min-w-0" role="alert">
          <strong>Payment did not go through</strong>
          <p className="break-words">{persistentPaymentError}</p>
        </div>
      )}

      <div className="grid w-full max-w-full min-w-0 gap-2.5 sm:grid-cols-2">
        <label className="min-w-0 text-xs font-semibold text-foreground sm:col-span-2">
          Your Ghana MoMo number (receives USSD PIN prompt)
          <input
            type="tel"
            inputMode="tel"
            aria-invalid={Boolean(phoneError)}
            aria-describedby={phoneError ? "momo-phone-error" : undefined}
            className="auth-text-input mt-1 tabular-nums"
            placeholder="024 000 0000"
            value={momoPhone}
            onChange={(e) => {
              setMomoPhone(e.target.value);
              if (phoneError) setPhoneError(null);
            }}
          />
          {phoneError && (
            <p id="momo-phone-error" className="cg-field-error" role="alert">
              {phoneError}
            </p>
          )}
        </label>
        <label className="min-w-0 text-xs font-semibold text-foreground">
          Your MoMo network
          <select
            className="auth-text-input mt-1"
            value={momoNetwork}
            onChange={(e) => setMomoNetwork(e.target.value as MomoNetwork)}
          >
            <option value="mtn">MTN MoMo</option>
            <option value="telecel">Telecel Cash</option>
            <option value="airteltigo">AT Money (AirtelTigo)</option>
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-foreground">
          Amount (pre-filled)
          <input
            type="text"
            readOnly
            aria-label="Pre-filled payment amount"
            className="auth-text-input mt-1 bg-muted/50 font-semibold tabular-nums"
            value={money(amountPesewas)}
          />
        </label>
        <label className="min-w-0 text-xs font-semibold text-foreground sm:col-span-2">
          Name on your MoMo account
          <input
            type="text"
            className="auth-text-input mt-1"
            placeholder="e.g. Ama Mensah"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </label>
        {showEmailInput && (
          <label className="min-w-0 text-xs font-semibold text-foreground sm:col-span-2">
            Receipt email (optional for MoMo prompt; needed for card page)
            <input
              type="email"
              className="auth-text-input mt-1"
              placeholder="you@example.com"
              value={emailInput}
              onChange={(e) => {
                setEmailInput(e.target.value);
                onEmailChange?.(e.target.value);
              }}
            />
          </label>
        )}
      </div>

      {stkInfo?.requiresOtp && (
        <div className="w-full max-w-full min-w-0 space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-left">
          <p className="m-0 text-xs font-semibold text-foreground">
            <KeyRound size={13} className="mr-1 inline" />
            SMS verification required (first-time MoMo number)
          </p>
          <p className="m-0 break-words text-xs text-muted-foreground">{stkInfo.message}</p>
          <div className="flex flex-wrap gap-2 min-w-0">
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              aria-invalid={Boolean(otpError)}
              aria-describedby={otpError ? "momo-otp-error" : undefined}
              className="auth-text-input min-w-0 w-full flex-1 tabular-nums sm:w-auto"
              placeholder="Enter Moolre SMS OTP"
              value={otpInput}
              onChange={(e) => {
                setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 8));
                if (otpError) setOtpError(null);
              }}
            />
            <button
              type="button"
              className="primary-button min-h-[42px] w-full min-w-0 max-w-full whitespace-normal text-center sm:w-auto"
              disabled={sendingPrompt}
              onClick={() => void handleSendPrompt(true)}
            >
              {sendingPrompt ? "Verifying OTP…" : "Verify OTP & Send PIN Prompt"}
            </button>
          </div>
          {otpError && (
            <p id="momo-otp-error" className="cg-field-error" role="alert">
              {otpError}
            </p>
          )}
        </div>
      )}

      {stkInfo && !stkInfo.requiresOtp && (
        <div className="checkout-info my-0 w-full max-w-full min-w-0 text-left">
          <CheckCircle2 size={16} className="shrink-0" />
          <span className="min-w-0 break-words text-xs">
            <strong className="break-all">USSD prompt sent (ref {stkInfo.reference}):</strong>{" "}
            {stkInfo.message}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 min-w-0">
        <button
          type="button"
          className="primary-button min-h-[44px] w-full min-w-0 max-w-full flex-1 basis-full whitespace-normal text-center sm:w-auto sm:basis-auto"
          disabled={sendingPrompt}
          onClick={() => void handleSendPrompt(false)}
        >
          <Smartphone size={16} className="shrink-0" />
          {sendingPrompt
            ? "Sending USSD prompt…"
            : stkInfo && !stkInfo.requiresOtp
              ? `Resend MoMo prompt · ${money(amountPesewas)}`
              : isOrderPayment
                ? `Pay to vendor · ${money(amountPesewas)}`
                : `Send PIN prompt · ${money(amountPesewas)}`}
        </button>

        {activeReference && !stkInfo?.requiresOtp && (
          <button
            type="button"
            className="outline-button min-h-[44px] w-full min-w-0 max-w-full flex-1 basis-full whitespace-normal text-center sm:w-auto sm:basis-auto"
            disabled={checkingPayment}
            onClick={() => void handleCheckStatus()}
          >
            <RefreshCw size={15} className={`shrink-0 ${checkingPayment ? "animate-spin" : ""}`} />
            {checkingPayment
              ? "Confirming via Moolre…"
              : stkInfo
                ? "Confirm payment received"
                : "Already paid? Confirm now"}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-2.5 min-w-0">
        <button
          type="button"
          className="outline-button min-h-[38px] max-w-full whitespace-normal text-center text-xs"
          disabled={fallbackPending}
          onClick={() => onFallbackCheckout(resolvedEmail)}
        >
          <CreditCard size={14} className="shrink-0" />
          {fallbackPending
            ? "Opening Moolre…"
            : fallbackLabel || `Open Moolre checkout · ${money(amountPesewas)}`}
        </button>
      </div>
    </div>
  );
}
