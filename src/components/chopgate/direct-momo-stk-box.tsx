import { useState } from "react";
import { CheckCircle2, CreditCard, KeyRound, RefreshCw, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { money } from "@/lib/money";
import {
  checkKorapayOrderPaymentStatusFn,
  initiateDirectMomoStkChargeFn,
} from "@/lib/ops.functions";
import type { MomoNetwork } from "@/lib/ops-types";

type DirectMomoStkBoxProps = {
  purpose?: "customer_order" | "courier_tip" | "blue_gate_fee";
  targetId: string;
  orderIdForStatusCheck?: string;
  amountPesewas: number;
  tipAmountPesewas?: number;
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
  amountPesewas,
  tipAmountPesewas,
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
  const [customerName, setCustomerName] = useState(defaultName);
  const [momoPhone, setMomoPhone] = useState(defaultPhone);
  const [momoNetwork, setMomoNetwork] = useState<MomoNetwork>("mtn");
  const [emailInput, setEmailInput] = useState(defaultEmail);
  const [otpInput, setOtpInput] = useState("");
  const [sendingPrompt, setSendingPrompt] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [stkInfo, setStkInfo] = useState<{
    reference: string;
    message: string;
    requiresOtp?: boolean;
    sessionId?: string;
  } | null>(null);

  const resolvedEmail = (showEmailInput ? emailInput : defaultEmail || emailInput).trim();

  const handleSendPrompt = async (submitOtp = false) => {
    if (!customerName.trim()) {
      toast.error("Enter the full name on your Mobile Money account.");
      return;
    }
    if (!momoPhone.trim()) {
      toast.error("Enter your 10-digit Ghana Mobile Money number.");
      return;
    }
    if (showEmailInput && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
      toast.error("Enter a valid receipt email address.");
      return;
    }
    if (submitOtp && !/^\d{4,8}$/.test(otpInput.replace(/\D/g, ""))) {
      toast.error("Enter the numeric OTP code sent by Moolre via SMS.");
      return;
    }

    setSendingPrompt(true);
    try {
      const res = await initiateDirectMomoStkChargeFn({
        data: {
          purpose,
          targetId,
          customerName: customerName.trim(),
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
        },
      });
      if (res.settled) {
        toast.success(res.message || "Payment confirmed! Thank you.");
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
            "Moolre sent a one-time verification code via SMS to confirm your MoMo number. Enter it below to receive your PIN prompt.",
        });
        toast.info("Enter the SMS verification code from Moolre below.");
        return;
      }
      setOtpInput("");
      setStkInfo({
        reference: res.reference,
        requiresOtp: false,
        message:
          res.message ||
          `PIN prompt sent to ${momoPhone.trim()}. Approve on your phone and tap Check payment below.`,
      });
      toast.success("MoMo PIN prompt sent to your phone!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send MoMo PIN prompt.");
    } finally {
      setSendingPrompt(false);
    }
  };

  const handleCheckStatus = async () => {
    setCheckingPayment(true);
    try {
      const res = await checkKorapayOrderPaymentStatusFn({
        data: {
          ...(stkInfo?.reference ? { reference: stkInfo.reference } : {}),
          ...(orderIdForStatusCheck ? { orderId: orderIdForStatusCheck } : {}),
        },
      });
      if (res.settled) {
        toast.success(res.message || "Payment confirmed!");
        await onSettled();
        return;
      }
      toast.info(
        res.message ||
          "Still waiting for your MoMo PIN confirmation. Enter your PIN on your phone and check again.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not check payment status yet.");
    } finally {
      setCheckingPayment(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border bg-background/80 p-3.5 text-left">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong className="inline-flex items-center gap-1.5 text-xs font-bold text-foreground">
          <Smartphone size={14} className="text-primary" />
          Instant MoMo PIN prompt via Moolre (no *170# needed)
        </strong>
        <span className="subtle-tag tabular-nums">{money(amountPesewas)}</span>
      </div>

      {korapayError && (
        <div className="preview-alert my-0 text-left">
          <p className="m-0 text-xs">{korapayError}</p>
        </div>
      )}

      <div className="grid gap-2.5 sm:grid-cols-2">
        <label className="text-xs font-semibold text-foreground">
          Account holder name
          <input
            type="text"
            className="auth-text-input mt-1"
            placeholder="e.g. Ama Mensah"
            value={customerName}
            onChange={(e) => setCustomerName(e.target.value)}
          />
        </label>
        <label className="text-xs font-semibold text-foreground">
          Mobile Money network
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
        <label className="text-xs font-semibold text-foreground sm:col-span-2">
          Ghana MoMo number
          <input
            type="tel"
            inputMode="tel"
            className="auth-text-input mt-1 tabular-nums"
            placeholder="024 000 0000"
            value={momoPhone}
            onChange={(e) => setMomoPhone(e.target.value)}
          />
        </label>
        {showEmailInput && (
          <label className="text-xs font-semibold text-foreground sm:col-span-2">
            Receipt email (for Moolre payment receipt)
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
        <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-left">
          <p className="m-0 text-xs font-semibold text-foreground">
            <KeyRound size={13} className="mr-1 inline" />
            SMS verification required (first-time MoMo number)
          </p>
          <p className="m-0 text-xs text-muted-foreground">{stkInfo.message}</p>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              className="auth-text-input flex-1 tabular-nums"
              placeholder="Enter Moolre SMS OTP"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 8))}
            />
            <button
              type="button"
              className="primary-button min-h-[42px]"
              disabled={sendingPrompt}
              onClick={() => void handleSendPrompt(true)}
            >
              {sendingPrompt ? "Verifying OTP…" : "Verify OTP & Send PIN Prompt"}
            </button>
          </div>
        </div>
      )}

      {stkInfo && !stkInfo.requiresOtp && (
        <div className="checkout-info my-0 text-left">
          <CheckCircle2 size={16} className="shrink-0" />
          <span className="text-xs">
            <strong>Prompt sent (ref {stkInfo.reference}):</strong> {stkInfo.message}
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="primary-button min-h-[44px] flex-1"
          disabled={sendingPrompt}
          onClick={() => void handleSendPrompt(false)}
        >
          <Smartphone size={16} />
          {sendingPrompt
            ? "Sending PIN prompt…"
            : stkInfo && !stkInfo.requiresOtp
              ? `Resend MoMo PIN prompt · ${money(amountPesewas)}`
              : `Send PIN prompt to my phone · ${money(amountPesewas)}`}
        </button>

        {stkInfo && !stkInfo.requiresOtp && (
          <button
            type="button"
            className="outline-button min-h-[44px] flex-1"
            disabled={checkingPayment}
            onClick={() => void handleCheckStatus()}
          >
            <RefreshCw size={15} className={checkingPayment ? "animate-spin" : ""} />
            {checkingPayment ? "Verifying payment…" : "I've entered my MoMo PIN — Check payment"}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
        <span className="text-[11px] text-muted-foreground">
          Prefer card or Moolre checkout page?
        </span>
        <button
          type="button"
          className="outline-button min-h-[38px] text-xs"
          disabled={fallbackPending}
          onClick={() => onFallbackCheckout(resolvedEmail)}
        >
          <CreditCard size={14} />
          {fallbackPending
            ? "Opening Moolre…"
            : fallbackLabel || `Open Moolre checkout · ${money(amountPesewas)}`}
        </button>
      </div>
    </div>
  );
}
