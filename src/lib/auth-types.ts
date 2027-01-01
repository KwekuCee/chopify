import type { SavedDeliverySpot } from "./growth";

export type PortalRole = "customer" | "vendor" | "courier" | "admin";
export type UserPortalRole = "customer" | "vendor" | "courier";

export type VendorProfileData = {
  shopName: string;
  shopDescription: string;
  cuisine: string;
  momoNumber: string;
  momoAccountName: string;
  menuMode: "daily" | "weekly";
  dailyCapacity: number;
  openingHours: string;
  ghanaCardId: string;
  hygieneCertNumber: string;
  hygieneCertExpiry: string;
  shopAddress: string;
  shopPlaceId: string;
  shopLat: number | null;
  shopLng: number | null;
  priceParityDeclared: boolean;
  payoutMode?: "instant_momo" | "korapay_next_day";
  momoNetwork?: "" | "mtn" | "telecel" | "airteltigo";
  techExperienceScore?: number | null;
  dashboardMode?: "simple" | "full";
  techSurveyCompletedAt?: string | null;
};

export type CourierProfileData = {
  vehicleType: "motorbike" | "bicycle" | "foot";
  courierTier?: "outside_rider" | "institutional_foot";
  plateNumber: string;
  ghanaCardId: string;
  momoNumber: string;
  momoNetwork?: "" | "mtn" | "telecel" | "airteltigo";
  guarantorName: string;
  guarantorPhone: string;
  preferredZone: string;
  assignedInstitutionId?: string;
  assignedInstitutionName?: string;
  assignedGateIds?: string[];
  institutionAccessNote?: string;
  operatingZones?: string[];
  orientationAccepted: boolean;
  profilePhotoUrl?: string;
};

export type CustomerPreferences = {
  defaultDeliveryType?: "handover_point" | "office";
  defaultHandoverPointId?: string;
  defaultDropPoint?: string;
  savedOfficeAddress?: string;
  savedDeliverySpots?: SavedDeliverySpot[];
  primaryDeliverySpotId?: string;
  profilePhotoUrl?: string;
};

export type WelcomeEmailResult = {
  attempted: boolean;
  sent: boolean;
  channel: "resend" | "preview" | "skipped";
  to: string;
  emailId?: string;
  message: string;
};

export type AccountProfile = {
  id: string;
  role: UserPortalRole;
  fullName: string;
  fullNameLocked: boolean;
  phone: string;
  email: string;
  passwordSet: boolean;
  profileCompleted: boolean;
  onboardingStatus: "temporary" | "active";
  authProvider?: "phone" | "google";
  socialLoginEnabled?: boolean;
  socialLoginDisabledAt?: string;
  googleEmailVerified?: boolean;
  welcomeEmailSentAt?: string;
  customerPreferences?: CustomerPreferences;
  vendorProfile?: VendorProfileData;
  courierProfile?: CourierProfileData;
  updatedAt: string;
};

export type PendingGoogleOtpChallenge = {
  role: UserPortalRole;
  email: string;
  fullName: string;
  accessToken: string;
  delivery: "resend" | "preview";
  previewCode?: string;
};

export type AuthSessionPayload = {
  token: string;
  role: PortalRole;
  account?: AccountProfile;
  adminUsername?: string;
  welcomeEmail?: WelcomeEmailResult;
};

export type ContinueGoogleAuthResult =
  | {
      status: "authenticated";
      session: AuthSessionPayload;
    }
  | {
      status: "otp_required";
      role: UserPortalRole;
      email: string;
      fullName: string;
      delivery: "resend" | "preview";
      previewCode?: string;
    };

export const AUTH_SESSION_COOKIE_NAME = "chopify_session";
export const TRUSTED_DEVICE_COOKIE_NAME = "chopify_trusted_device";
export const AUTH_SESSION_TTL_SECONDS = 10 * 365 * 24 * 60 * 60;
export const AUTH_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export type AdminTotpStatus = {
  enrolled: boolean;
  serverTimeUtc: string;
  hasRecoveryPasscode: boolean;
  envSecretConfigured: boolean;
  setup?: {
    qrDataUrl: string;
    manualKey: string;
    issuer: string;
    accountName: string;
  };
};
