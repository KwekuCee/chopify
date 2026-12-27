import { useState } from "react";
import { CreditCard, Smartphone } from "lucide-react";
import { toast } from "sonner";
import type { AccountProfile } from "@/lib/auth-types";
import type { MomoNetwork } from "@/lib/ops-types";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import {
  VendorLocationPicker,
  type VendorLocationValue,
} from "@/components/chopgate/vendor-location-picker";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { OnboardingWizardShell } from "@/components/chopgate/onboarding-wizard";

export type VendorOnboardingWizardProps = {
  account: AccountProfile;
  fullName: string;
  setFullName: (v: string) => void;
  phone: string;
  setPhone: (v: string) => void;
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  confirmPassword: string;
  setConfirmPassword: (v: string) => void;
  shopName: string;
  setShopName: (v: string) => void;
  cuisine: string;
  setCuisine: (v: string) => void;
  shopDescription: string;
  setShopDescription: (v: string) => void;
  shopMenuMode: "daily" | "weekly";
  setShopMenuMode: (v: "daily" | "weekly") => void;
  dailyCapacity: number;
  setDailyCapacity: (v: number) => void;
  openingHours: string;
  setOpeningHours: (v: string) => void;
  momoNumber: string;
  setMomoNumber: (v: string) => void;
  momoAccountName: string;
  setMomoAccountName: (v: string) => void;
  momoNetwork: MomoNetwork | "";
  onMomoNetworkChange: (v: MomoNetwork | "") => void;
  shopPayoutMode: "korapay_next_day" | "instant_momo";
  setShopPayoutMode: (v: "korapay_next_day" | "instant_momo") => void;
  ghanaCardId: string;
  setGhanaCardId: (v: string) => void;
  hygieneCertNumber: string;
  setHygieneCertNumber: (v: string) => void;
  hygieneCertExpiry: string;
  setHygieneCertExpiry: (v: string) => void;
  shopLocation: VendorLocationValue;
  setShopLocation: (v: VendorLocationValue) => void;
  priceParityDeclared: boolean;
  setPriceParityDeclared: (v: boolean) => void;
  savingShop: boolean;
  onSave: () => Promise<void> | void;
};

export function VendorOnboardingWizard(props: VendorOnboardingWizardProps) {
  const [step, setStep] = useState(0);

  const step1Done = Boolean(props.fullName.trim() && props.phone.trim() && props.shopName.trim());
  const step2Done = Boolean(props.momoNumber.trim() && props.momoAccountName.trim());
  const step3Done = Boolean(props.shopLocation.address.trim() && props.priceParityDeclared);

  const handleNext = () => {
    if (step === 0 && (!props.fullName.trim() || !props.phone.trim())) {
      toast.error("Enter owner name and phone.");
      return;
    }
    if (step === 0 && !props.shopName.trim()) {
      toast.error("Enter your kitchen name.");
      return;
    }
    setStep((prev) => Math.min(2, prev + 1));
  };

  return (
    <OnboardingWizardShell
      eyebrow="KITCHEN SETUP"
      title="Set up your kitchen to go live"
      steps={[
        { id: "kitchen", label: "Kitchen", complete: step1Done },
        { id: "payouts", label: "Payouts & ID", complete: step2Done },
        { id: "location", label: "Location", complete: step3Done },
      ]}
      activeStep={step}
      onSelectStep={setStep}
      onNext={handleNext}
      onFinish={props.onSave}
      finishLabel="Submit kitchen"
      busy={props.savingShop}
    >
      {step === 0 && (
        <div className="space-y-5">
          <WebPushCard isAuthenticated roleLabel="new kitchen order alerts" compact />
          <IdentityFields
            fullName={props.fullName}
            onFullNameChange={props.setFullName}
            fullNameLocked={props.account.fullNameLocked}
            phone={props.phone}
            onPhoneChange={props.setPhone}
            email={props.email}
            onEmailChange={props.setEmail}
            password={props.password}
            onPasswordChange={props.setPassword}
            confirmPassword={props.confirmPassword}
            onConfirmPasswordChange={props.setConfirmPassword}
            passwordAlreadySet={props.account.passwordSet}
          />
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="auth-phone-label" htmlFor="wiz-vendor-shop-name">
                Shop / Kitchen name
              </label>
              <input
                id="wiz-vendor-shop-name"
                className="auth-text-input mt-1.5"
                placeholder="e.g. Auntie Efua’s Kitchen"
                value={props.shopName}
                onChange={(e) => props.setShopName(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="wiz-vendor-cuisine">
                Cuisine &amp; specialty
              </label>
              <input
                id="wiz-vendor-cuisine"
                className="auth-text-input mt-1.5"
                placeholder="e.g. Jollof, Waakye, Banku"
                value={props.cuisine}
                onChange={(e) => props.setCuisine(e.target.value)}
              />
            </div>
            <div className="md:col-span-2">
              <label className="auth-phone-label" htmlFor="wiz-vendor-description">
                Kitchen description
              </label>
              <textarea
                id="wiz-vendor-description"
                className="mt-1.5"
                placeholder="Short menu summary..."
                value={props.shopDescription}
                onChange={(e) => props.setShopDescription(e.target.value)}
              />
            </div>
            <div>
              <label className="auth-phone-label" htmlFor="wiz-vendor-menu-mode">
                Menu mode
              </label>
              <select
                id="wiz-vendor-menu-mode"
                value={props.shopMenuMode}
                onChange={(e) =>
                  props.setShopMenuMode(e.target.value === "weekly" ? "weekly" : "daily")
                }
              >
                <option value="daily">Daily menu</option>
                <option value="weekly">Weekly menu</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="auth-phone-label" htmlFor="wiz-vendor-capacity">
                  Daily plates
                </label>
                <input
                  id="wiz-vendor-capacity"
                  className="auth-text-input mt-1.5"
                  type="number"
                  min={5}
                  value={props.dailyCapacity}
                  onChange={(e) => props.setDailyCapacity(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="wiz-vendor-hours">
                  Hours
                </label>
                <input
                  id="wiz-vendor-hours"
                  className="auth-text-input mt-1.5"
                  placeholder="08:00 – 15:00"
                  value={props.openingHours}
                  onChange={(e) => props.setOpeningHours(e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-momo">
              Vendor MoMo number
            </label>
            <input
              id="wiz-vendor-momo"
              className="auth-text-input mt-1.5"
              placeholder="024 000 0000"
              value={props.momoNumber}
              onChange={(e) => props.setMomoNumber(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-momo-name">
              MoMo registered name
            </label>
            <input
              id="wiz-vendor-momo-name"
              className="auth-text-input mt-1.5"
              placeholder="Account name on MoMo"
              value={props.momoAccountName}
              onChange={(e) => props.setMomoAccountName(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-momo-network">
              MoMo network
            </label>
            <select
              id="wiz-vendor-momo-network"
              className="mt-1.5"
              value={props.momoNetwork}
              onChange={(e) => props.onMomoNetworkChange(e.target.value as MomoNetwork | "")}
            >
              <option value="">Select network…</option>
              <option value="mtn">MTN MoMo</option>
              <option value="telecel">Telecel Cash</option>
              <option value="airteltigo">AT Money (AirtelTigo)</option>
            </select>
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-ghana-card">
              Owner Ghana Card
            </label>
            <input
              id="wiz-vendor-ghana-card"
              className="auth-text-input mt-1.5"
              placeholder="GHA-XXXXXXXXX-X"
              value={props.ghanaCardId}
              onChange={(e) => props.setGhanaCardId(e.target.value)}
            />
          </div>
          <div className="md:col-span-2 space-y-2">
            <span className="auth-phone-label block">Online order payout mode</span>
            <div className="grid gap-3 md:grid-cols-2">
              <button
                type="button"
                className={`payment-choice ${props.shopPayoutMode === "korapay_next_day" ? "selected" : ""}`}
                onClick={() => props.setShopPayoutMode("korapay_next_day")}
              >
                <CreditCard size={20} />
                <span>
                  <strong>Moolre · Auto-verified</strong>
                </span>
                <span className="radio-dot" />
              </button>
              <button
                type="button"
                className={`payment-choice ${props.shopPayoutMode === "instant_momo" ? "selected" : ""}`}
                onClick={() => props.setShopPayoutMode("instant_momo")}
              >
                <Smartphone size={20} />
                <span>
                  <strong>Instant MoMo · Direct</strong>
                </span>
                <span className="radio-dot" />
              </button>
            </div>
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-hygiene-no">
              Hygiene / FDA cert #
            </label>
            <input
              id="wiz-vendor-hygiene-no"
              className="auth-text-input mt-1.5"
              placeholder="Certificate number"
              value={props.hygieneCertNumber}
              onChange={(e) => props.setHygieneCertNumber(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-vendor-hygiene-exp">
              Cert expiry
            </label>
            <input
              id="wiz-vendor-hygiene-exp"
              className="auth-text-input mt-1.5"
              type="date"
              value={props.hygieneCertExpiry}
              onChange={(e) => props.setHygieneCertExpiry(e.target.value)}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="auth-phone-label block">Shop pickup location</span>
            <VendorLocationPicker value={props.shopLocation} onChange={props.setShopLocation} />
          </div>
          <label className="consent-line">
            <input
              type="checkbox"
              checked={props.priceParityDeclared}
              onChange={(e) => props.setPriceParityDeclared(e.target.checked)}
            />
            Chopify prices match my walk-in shop menu.
          </label>
        </div>
      )}
    </OnboardingWizardShell>
  );
}
