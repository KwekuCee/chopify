import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Camera, Check, CheckCircle2, Upload } from "lucide-react";
import { toast } from "sonner";
import type { AccountProfile } from "@/lib/auth-types";
import type { CourierLivenessStatus } from "@/lib/ops-types";
import { IdentityFields } from "@/components/chopgate/identity-fields";
import { CourierLivenessCheck } from "@/components/chopgate/courier-liveness-check";
import { WebPushCard } from "@/components/chopgate/web-push-controls";
import { OnboardingWizardShell } from "@/components/chopgate/onboarding-wizard";
import { CourierTierProfileFields } from "@/components/chopgate/courier-two-tier-panels";
import type { CourierTier } from "@/lib/two-tier-dispatch";

export type CourierOnboardingWizardProps = {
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
  vehicleType: "motorbike" | "bicycle" | "foot";
  setVehicleType: (v: "motorbike" | "bicycle" | "foot") => void;
  courierTier: CourierTier;
  setCourierTier: (tier: CourierTier) => void;
  assignedInstitutionId: string;
  setAssignedInstitutionId: (id: string) => void;
  assignedGateIds: string[];
  setAssignedGateIds: (ids: string[]) => void;
  institutionAccessNote: string;
  setInstitutionAccessNote: (note: string) => void;
  operatingZones: string[];
  setOperatingZones: (zones: string[]) => void;
  plateNumber: string;
  setPlateNumber: (v: string) => void;
  ghanaCardId: string;
  setGhanaCardId: (v: string) => void;
  momoNumber: string;
  setMomoNumber: (v: string) => void;
  guarantorName: string;
  setGuarantorName: (v: string) => void;
  guarantorPhone: string;
  setGuarantorPhone: (v: string) => void;
  preferredZone: string;
  setPreferredZone: (v: string) => void;
  orientationAccepted: boolean;
  setOrientationAccepted: (v: boolean) => void;
  profilePhotoUrl: string;
  uploadingPhoto: boolean;
  onUploadPhoto: (file: File) => void;
  livenessStatus: CourierLivenessStatus;
  onLivenessSubmitted: () => void;
  isCourierVerifiedBadge: boolean;
  savingProfile: boolean;
  onSave: () => Promise<void> | void;
};

export function CourierOnboardingWizard(props: CourierOnboardingWizardProps) {
  const [step, setStep] = useState(0);

  const step1Done = Boolean(props.fullName.trim() && props.phone.trim());
  const step2Done = Boolean(
    props.ghanaCardId.trim() && props.momoNumber.trim() && props.guarantorName.trim(),
  );
  const step3Done = Boolean(props.orientationAccepted);

  const handleNext = () => {
    if (step === 0 && !props.fullName.trim()) {
      toast.error("Enter your full name to continue.");
      return;
    }
    if (step === 0 && !props.phone.trim()) {
      toast.error("Enter your alert phone number.");
      return;
    }
    setStep((prev) => Math.min(2, prev + 1));
  };

  return (
    <OnboardingWizardShell
      eyebrow="COURIER SETUP"
      title="Finish setup to start runs"
      steps={[
        { id: "account", label: "Account", complete: step1Done },
        { id: "vehicle", label: "Vehicle & ID", complete: step2Done },
        { id: "photo", label: "Photo & Submit", complete: step3Done },
      ]}
      activeStep={step}
      onSelectStep={setStep}
      onNext={handleNext}
      onFinish={props.onSave}
      finishLabel="Submit courier profile"
      busy={props.savingProfile}
    >
      {step === 0 && (
        <div className="space-y-4">
          <IdentityFields
            fullName={props.fullName}
            onFullNameChange={props.setFullName}
            fullNameLocked={false}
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
          <WebPushCard
            isAuthenticated={Boolean(props.account)}
            roleLabel="ready-for-delivery dispatch alerts"
          />
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-4 md:grid-cols-2">
          <CourierTierProfileFields
            idPrefix="wiz-courier"
            courierTier={props.courierTier}
            setCourierTier={props.setCourierTier}
            vehicleType={props.vehicleType}
            setVehicleType={props.setVehicleType}
            assignedInstitutionId={props.assignedInstitutionId}
            setAssignedInstitutionId={props.setAssignedInstitutionId}
            assignedGateIds={props.assignedGateIds}
            setAssignedGateIds={props.setAssignedGateIds}
            institutionAccessNote={props.institutionAccessNote}
            setInstitutionAccessNote={props.setInstitutionAccessNote}
            operatingZones={props.operatingZones}
            setOperatingZones={props.setOperatingZones}
          />
          {props.courierTier === "outside_rider" && (
            <>
              <div>
                <label className="auth-phone-label" htmlFor="wiz-courier-vehicle">
                  Vehicle type
                </label>
                <select
                  id="wiz-courier-vehicle"
                  value={props.vehicleType}
                  onChange={(e) =>
                    props.setVehicleType(
                      e.target.value === "bicycle"
                        ? "bicycle"
                        : e.target.value === "foot"
                          ? "foot"
                          : "motorbike",
                    )
                  }
                >
                  <option value="motorbike">Motorbike / Dispatch Okada</option>
                  <option value="bicycle">Bicycle / E-bike</option>
                </select>
              </div>
              <div>
                <label className="auth-phone-label" htmlFor="wiz-courier-plate">
                  Registration / Plate number
                </label>
                <input
                  id="wiz-courier-plate"
                  className="auth-text-input mt-1.5"
                  placeholder="e.g. M-24-GR 4812"
                  value={props.plateNumber}
                  onChange={(e) => props.setPlateNumber(e.target.value)}
                />
              </div>
            </>
          )}
          <div>
            <label className="auth-phone-label" htmlFor="wiz-courier-ghana-card">
              Ghana Card / National ID
            </label>
            <input
              id="wiz-courier-ghana-card"
              className="auth-text-input mt-1.5"
              placeholder="GHA-XXXXXXXXX-X"
              value={props.ghanaCardId}
              onChange={(e) => props.setGhanaCardId(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-courier-momo">
              Courier MoMo number
            </label>
            <input
              id="wiz-courier-momo"
              className="auth-text-input mt-1.5"
              placeholder="024 000 0000"
              value={props.momoNumber}
              onChange={(e) => props.setMomoNumber(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-courier-guarantor-name">
              Guarantor full name
            </label>
            <input
              id="wiz-courier-guarantor-name"
              className="auth-text-input mt-1.5"
              placeholder="Next-of-kin or guarantor"
              value={props.guarantorName}
              onChange={(e) => props.setGuarantorName(e.target.value)}
            />
          </div>
          <div>
            <label className="auth-phone-label" htmlFor="wiz-courier-guarantor-phone">
              Guarantor phone number
            </label>
            <input
              id="wiz-courier-guarantor-phone"
              className="auth-text-input mt-1.5"
              placeholder="020 000 0000"
              value={props.guarantorPhone}
              onChange={(e) => props.setGuarantorPhone(e.target.value)}
            />
          </div>
          <div className="md:col-span-2">
            <label className="auth-phone-label" htmlFor="wiz-courier-zone">
              Preferred pickup &amp; handover zone
            </label>
            <input
              id="wiz-courier-zone"
              className="auth-text-input mt-1.5"
              placeholder="Parliament House · Osu / Ridge"
              value={props.preferredZone}
              onChange={(e) => props.setPreferredZone(e.target.value)}
            />
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-background p-4">
            <div className="cg-avatar-ring-wrap">
              <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-primary/20 bg-muted flex items-center justify-center">
                {props.profilePhotoUrl ? (
                  <img
                    src={props.profilePhotoUrl}
                    alt={props.account.fullName || "Courier profile"}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <Camera size={26} className="text-muted-foreground" />
                )}
              </div>
              {props.isCourierVerifiedBadge && (
                <span className="cg-avatar-verified-badge" aria-label="Verified courier">
                  <Check size={11} strokeWidth={3} />
                </span>
              )}
            </div>
            <div className="min-w-0 sm:min-w-[200px] flex-1 space-y-2">
              <strong className="block text-sm">Delivery profile photo</strong>
              <div className="flex flex-wrap items-center gap-2">
                <label className="outline-button cursor-pointer inline-flex items-center gap-1.5">
                  <Upload size={15} />
                  {props.uploadingPhoto
                    ? "Uploading..."
                    : props.profilePhotoUrl
                      ? "Change photo"
                      : "Upload photo"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    disabled={props.uploadingPhoto}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) props.onUploadPhoto(file);
                      e.target.value = "";
                    }}
                  />
                </label>
                {props.profilePhotoUrl && (
                  <span className="status-pill">
                    <CheckCircle2 size={13} /> Photo ready
                  </span>
                )}
              </div>
            </div>
          </div>

          <CourierLivenessCheck
            livenessStatus={props.livenessStatus}
            onSubmitted={props.onLivenessSubmitted}
          />

          <label className="consent-line">
            <input
              type="checkbox"
              checked={props.orientationAccepted}
              onChange={(e) => props.setOrientationAccepted(e.target.checked)}
            />
            <span>
              I accept courier orientation, Security Bond terms, probation limits,{" "}
              <Link
                to="/terms"
                className="font-medium text-foreground underline underline-offset-2"
              >
                Terms
              </Link>{" "}
              and{" "}
              <Link
                to="/privacy"
                className="font-medium text-foreground underline underline-offset-2"
              >
                Privacy Policy
              </Link>
              .
            </span>
          </label>
        </div>
      )}
    </OnboardingWizardShell>
  );
}
