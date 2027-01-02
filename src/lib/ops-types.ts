import type { Database } from "@/integrations/supabase/types";
import type { VendorMoolreWithdrawalBuckets } from "./vendor-withdrawal";
import type { PromoCodeRecord, SavedDeliverySpot } from "./growth";
import type { CourierTier, DispatchTierMode, TwoTierHandoffStage } from "./two-tier-dispatch";

export type { PromoCodeRecord, SavedDeliverySpot };

export type HandoverPoint = {
  id: string;
  name: string;
  area: string;
  instructions: string;
  active: boolean;
  createdAt: string;
};

export type OpsSettings = {
  slotOpen: boolean;
  maintenanceMode: boolean;
  maintenanceBanner: string;
  announcementBanner: string;
  allowOfficeDelivery: boolean;
  officeDeliveryNote: string;
  cutoffLabel: string;
  handoverLabel: string;
  deliveryFeePesewas: number;
  serviceChargePesewas: number;
  courierMinCreditPesewas: number;
  courierCashCapPesewas: number;
  courierRequiredBondPesewas: number;
  courierProbationDropsLimit: number;
  courierProbationMaxOrdersPerRun: number;
  courierProbationCodCapPesewas: number;
  maxOrdersPerRun: number;
  maxOrdersPerSlot: number;
  notifySenderId: string;
  adminNotificationEmail: string;
  adminNotificationPhone: string;
  morningReminderEnabled?: boolean;
  lastMorningReminderDate?: string;
  backupCourierId?: string;
  backupCourierName?: string;
  backupCourierPhone?: string;
  courierCommissionBps?: number;
  defaultVendorCommissionBps?: number;
  footCourierBreakFeePesewas?: number;
  footCourierOffBreakFeePesewas?: number;
  outsideDeliveryFeePesewas?: number;
  eodWithdrawalUnlockHourGhana?: number;
};

export type ConnectedOrderStatus =
  | "placed"
  | "awaiting_payment"
  | "accepted"
  | "preparing"
  | "ready"
  | "picked_up"
  | "at_gate"
  | "delivered"
  | "cancelled"
  | "locked";

export type ConnectedOrderItem = {
  id: string;
  name: string;
  quantity: number;
  price_pesewas: number;
  isCustom?: boolean;
};

export type DeliveryProofMethod = "pin" | "photo";
export type OrderPaymentProvider = "korapay" | "moolre" | "manual_momo" | "cash" | "wallet";
export type VendorPayoutMode = "instant_momo" | "korapay_next_day";
export type MomoNetwork = "mtn" | "telecel" | "airteltigo";

export type VendorWalletEntryType = "order_credit" | "payout_debit" | "payout_refund";

export type VendorWalletEntry = {
  id: string;
  vendorId: string;
  orderId?: string | null;
  orderNumber: string;
  payoutId?: string | null;
  entryType: VendorWalletEntryType;
  grossFoodPesewas: number;
  commissionBps: number;
  commissionPesewas: number;
  netAmountPesewas: number;
  platformFeePesewas: number;
  settlesAt: string;
  reference: string;
  note: string;
  createdAt: string;
};

export type VendorPayoutStatus = "requested" | "processing" | "paid" | "failed" | "cancelled";

export type VendorPayoutRecord = {
  id: string;
  vendorId: string;
  vendorName?: string;
  reference: string;
  providerReference: string;
  amountPesewas: number;
  platformTransferFeePesewas: number;
  feeBorneBy: "platform";
  destinationMomoNumber: string;
  destinationMomoName: string;
  destinationNetwork: MomoNetwork | "";
  status: VendorPayoutStatus;
  failureReason: string;
  requestedAt: string;
  processedAt?: string | null;
  updatedAt: string;
};

export type VendorWalletSummaryView = {
  availablePesewas: number;
  pendingPesewas: number;
  totalGrossFoodPesewas: number;
  totalEarnedNetPesewas: number;
  totalCommissionRetainedPesewas: number;
  totalWithdrawnPesewas: number;
  totalPlatformFeesPesewas: number;
  nextSettlementAt: string | null;
};

export type AdminVendorWalletOverview = {
  totalRetainedCommissionPesewas: number;
  totalVendorNetCreditedPesewas: number;
  totalPlatformTransferFeesPesewas: number;
  netPlatformCommissionAfterFeesPesewas: number;
  totalPaidOutPesewas: number;
  pendingPayoutsCount: number;
  pendingPayoutsPesewas: number;
};

export type ConnectedOrder = {
  id: string;
  orderNumber: string;
  vendorId: string;
  vendorName: string;
  customerAccountId?: string | null;
  customerName: string;
  customerPhone: string;
  deliveryType: "handover_point" | "office";
  handoverPointId: string | null;
  dropPoint: string;
  officeAddress: string;
  deliveryContactPhone: string;
  deliveryWindow?: "break" | "outside_break";
  requestedDeliveryTime?: string;
  items: ConnectedOrderItem[];
  foodTotalPesewas: number;
  deliveryFeePesewas: number;
  paymentMode: "momo" | "cash";
  paymentProvider?: OrderPaymentProvider;
  korapayReference?: string;
  korapayReferences?: string[];
  korapayPaidAt?: string;
  momoConfirmed: boolean;
  momoPaymentReference?: string;
  paymentScreenshotUrl?: string | null;
  paymentScreenshotUploadedAt?: string | null;
  customerMarkedPaidAt?: string;
  isCustomOrder?: boolean;
  customOrderBudgetPesewas?: number;
  customQuotePesewas?: number;
  customQuoteBreakdown?: Array<{ name: string; pricePesewas: number }>;
  customQuoteNote?: string;
  customQuoteStatus?: "pending_vendor" | "quoted" | "approved" | "declined";
  customQuoteUpdatedAt?: string;
  promoCode?: string;
  discountPesewas?: number;
  referralCreditUsedPesewas?: number;
  vendorSlaEscalatedAt?: string;
  commissionPesewas?: number;
  vendorNetPesewas?: number;
  commissionDeductedAtSource?: boolean;
  settlesAt?: string;
  vendorCashSettled?: boolean;
  vendorPayoutStatus?: "paid" | "processing" | "queued" | "failed";
  vendorPayoutReference?: string;
  vendorPayoutDestination?: string;
  notes: string;
  handoverCode: string;
  status: ConnectedOrderStatus;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  assignedCourierPhone: string | null;
  assignedCourierPhotoUrl?: string | null;
  assignedCourierVerified?: boolean;
  assignedCourierRating?: number | null;
  assignedCourierRatingCount?: number;
  failedHandoverAttempts: number;
  deliveryProofMethod?: DeliveryProofMethod | null;
  deliveryProofPhotoUrl?: string | null;
  deliveryProofNote?: string;
  customerEmailRegistered?: boolean;
  customerRating?: number | null;
  ratingComment?: string;
  courierRating?: number | null;
  courierRatingComment?: string;
  courierRatedAt?: string;
  vendorRating?: number | null;
  vendorRatingComment?: string;
  vendorRatedAt?: string;
  dishRatings?: Record<string, number>;
  courierTipPesewas?: number;
  courierTipStatus?: CourierTipStatus | null;
  deliveryFeePrepaid?: boolean;
  deliveryFeePaymentMode?: "moolre" | "cash_on_delivery";
  deliveryFeePayoutStatus?: "unpaid" | "processing" | "paid" | "failed";
  deliveryFeePayoutRef?: string;
  courierPickupChecklist?: Record<string, boolean>;
  courierQuickNotes?: CourierOrderQuickNote[];
  commissionBpsSnapshot?: number;
  dispatchTier?: DispatchTierMode | "direct_outside";
  institutionId?: string | null;
  institutionName?: string | null;
  gateId?: string | null;
  gateName?: string | null;
  handoffStage?: TwoTierHandoffStage | "vendor_to_gate";
  footCourierId?: string | null;
  footCourierName?: string | null;
  footCourierPhone?: string | null;
  outsideRiderGrossPesewas?: number;
  footCourierGrossPesewas?: number;
  courierCommissionBpsSnapshot?: number;
  footCourierPayoutStatus?: "unpaid" | "processing" | "paid" | "failed";
  gateArrivedAt?: string | null;
  gateHandoffAlertedCount?: number;
  vendorAddress?: string | null;
  vendorPrepMinutes?: number | null;
  vendorLat?: number | null;
  vendorLng?: number | null;
  customerLat?: number | null;
  customerLng?: number | null;
  customerPlaceId?: string | null;
  courierLiveLat?: number | null;
  courierLiveLng?: number | null;
  courierLocationUpdatedAt?: string | null;
  createdAt: string;
  deliveredAt?: string;
  chopifiedEmailSentAt?: string;
  updatedAt?: string;
};

export type CourierOrderQuickNote = {
  id: string;
  text: string;
  createdAt: string;
  by: string;
};

export type CourierPayoutStatus = "requested" | "processing" | "paid" | "failed";

export type CourierPayoutRecord = {
  id: string;
  courierAccountId: string;
  courierName: string;
  reference: string;
  providerReference: string;
  orderIds: string[];
  orderNumbers: string[];
  tipIds: string[];
  deliveryFeesPesewas: number;
  tipsPesewas: number;
  grossPesewas: number;
  serviceChargeDeductedPesewas: number;
  transferFeeBps: number;
  transferFeePesewas: number;
  netPayoutPesewas: number;
  destinationMomoNumber: string;
  destinationNetwork: MomoNetwork;
  status: CourierPayoutStatus;
  failureReason: string;
  createdAt: string;
  processedAt?: string | null;
  updatedAt: string;
};

export type CourierCashSettlementRecord = {
  id: string;
  courierAccountId: string;
  courierName: string;
  vendorId?: string | null;
  vendorName: string;
  amountPesewas: number;
  orderNumbers: string[];
  reference: string;
  note: string;
  settledAt: string;
};

export type VendorMealPeriod = "breakfast" | "lunch" | "dinner";

export type VendorAddonItem = {
  id: string;
  name: string;
  group: string;
  pricePesewas: number;
  required: boolean;
  active: boolean;
};

export type VendorPromoRule = {
  id: string;
  title: string;
  discountType: "percent" | "fixed";
  value: number;
  minOrderPesewas: number;
  active: boolean;
  endsAt?: string | null;
};

export type VendorStaffMember = {
  id: string;
  name: string;
  contact: string;
  role: "kitchen" | "cashier";
  active: boolean;
  invitedAt: string;
};

export type VendorReviewReply = {
  reply: string;
  repliedAt: string;
};

export type VendorKitchenControlState = {
  prepMinutes: number;
  ordersPaused: boolean;
  busyMode?: boolean;
  maxPlatesPerBatch: number | null;
  maxActiveOrders?: number | null;
  soldOutItemIds: string[];
  autoRestockDaily?: boolean;
  featuredItemIds?: string[];
  mealPeriods?: Record<string, VendorMealPeriod[]>;
  addons?: VendorAddonItem[];
  promos?: VendorPromoRule[];
  reviewReplies?: Record<string, VendorReviewReply>;
  cutoffReminderMinutes: number;
  operatingDays?: string[];
  breakHours?: string;
  holidayMode?: boolean;
  holidayUntil?: string | null;
  landmarkNote?: string;
  handoverInstructions?: string;
  autoPauseMinutes?: number | null;
  defaultPackagingFeePesewas?: number;
  minOrderPesewas?: number;
  repeatChimeSeconds?: number;
  payoutAlertsEnabled?: boolean;
  lowRatingAlertsEnabled?: boolean;
  compactReceiptMode?: "a6" | "80mm" | "58mm";
  bannerUrl?: string;
  logoUrl?: string;
  hygieneCertUrl?: string;
  staffMembers?: VendorStaffMember[];
  payoutFrequency?: "daily" | "weekly";
  payoutCycleAnchorIso?: string | null;
  lastAutoPayoutPeriodKey?: string | null;
  updatedAt?: string;
};

export type CourierTipStatus = "pending_payment" | "paid_pending_payout" | "disbursed" | "failed";

export type CourierTipRecord = {
  id: string;
  orderId: string;
  orderNumber: string;
  customerAccountId: string;
  courierAccountId: string;
  courierName: string;
  courierPhone: string;
  courierNetwork: MomoNetwork;
  amountPesewas: number;
  korapayReference: string;
  payoutReference: string;
  providerReference: string;
  status: CourierTipStatus;
  failureReason: string;
  paidAt?: string | null;
  disbursedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type BlueGatePickupStatus = "open" | "accepted" | "picked_up" | "delivered" | "cancelled";
export type BlueGateItemPaymentStatus = "prepaid" | "cod_paid_by_courier" | "pay_on_arrival";

export type BlueGatePickupRecord = {
  id: string;
  bookingNumber: string;
  customerAccountId: string;
  customerName: string;
  customerPhone: string;
  outsideVendorName: string;
  outsideRiderName: string;
  outsideRiderPhone: string;
  itemDescription: string;
  itemCostPesewas: number;
  itemPaymentStatus: BlueGateItemPaymentStatus;
  pickupGate: "Blue Gate";
  deliveryDestination: string;
  deliveryFeePesewas: number;
  feePaymentMode?: "cash_on_delivery" | "korapay" | "wallet";
  feePaymentStatus?: "unpaid" | "awaiting_korapay" | "paid";
  feePaymentReference?: string;
  pickupProofPhotoUrl?: string | null;
  pickupProofUploadedAt?: string | null;
  handoverCode: string;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  assignedCourierPhone: string | null;
  status: BlueGatePickupStatus;
  notes: string;
  outsideRiderEtaMinutes?: number;
  alertScheduledAt?: string | null;
  initialAlertSentAt?: string | null;
  realertSentAt?: string | null;
  backupAlertSentAt?: string | null;
  backupEscalatedToCourierId?: string | null;
  backupEscalatedToCourierName?: string | null;
  releaseCount?: number;
  lastReleasedAt?: string | null;
  lastReleaseReason?: string;
  createdAt: string;
  updatedAt: string;
};

export type SmsDispatchAlert = {
  id: string;
  orderId: string;
  orderNumber: string;
  title: string;
  message: string;
  recipientCount: number;
  recipientsMasked: string[];
  channel: "notify" | "preview";
  campaignId?: string;
  creditLeft?: number | null;
  providerMessage?: string;
  createdAt: string;
};

export type OpsAuditEntry = {
  id: string;
  timestamp: string;
  actor: string;
  orderNumber: string;
  event: string;
  reason: string;
};

export type OpsIncident = {
  id: string;
  ticket: string;
  category: string;
  summary: string;
  status: "open" | "investigating" | "resolved";
  createdAt: string;
};

export type CourierLivenessStatus = "not_submitted" | "submitted" | "verified" | "rejected";

export type CourierSecurityBondStatus =
  "unpaid" | "pending_review" | "posted" | "slashed" | "refunded";

export type CourierBondEntry = {
  id: string;
  courierId: string;
  kind:
    | "deposit_submitted"
    | "bond_confirmed"
    | "bond_slashed"
    | "bond_refunded"
    | "service_charge_deducted";
  amountPesewas: number;
  balanceAfterPesewas: number;
  reference: string;
  note: string;
  createdAt: string;
};

export type CourierRatingRecord = {
  id: string;
  orderId: string;
  orderNumber: string;
  courierId: string;
  customerAccountId: string | null;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type VendorRatingRecord = {
  id: string;
  orderId: string;
  orderNumber: string;
  vendorId: string;
  customerAccountId: string | null;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type DishRatingRecord = {
  id: string;
  orderId: string;
  vendorId: string;
  menuItemId: string;
  menuItemName: string;
  rating: number;
  createdAt: string;
};

export type PublicVendorReview = {
  id: string;
  customerName: string;
  rating: number;
  comment: string;
  createdAt: string;
};

export type VendorRatingSummary = {
  average: number;
  count: number;
  recentReviews: PublicVendorReview[];
};

export type DishRatingSummary = {
  average: number;
  count: number;
};

export type RegisteredDispatchCourier = {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  vehicleType: string;
  plateNumber: string;
  ghanaCardId: string;
  livenessStatus: CourierLivenessStatus;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondReference?: string;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  probationGraduated: boolean;
  guarantorName?: string;
  guarantorPhone?: string;
  preferredZone: string;
  courierTier?: CourierTier;
  assignedInstitutionId?: string;
  assignedInstitutionName?: string;
  assignedGateIds?: string[];
  institutionAccessNote?: string;
  operatingZones?: string[];
  profilePhotoUrl?: string | null;
  isOnline?: boolean;
  lastOnlineAt?: string;
  onSiteCheckedInAt?: string;
  onSiteExpiresAt?: string;
  isOnSiteToday?: boolean;
  ratingAverage?: number | null;
  ratingCount?: number;
  status: "active" | "pending" | "suspended";
  rejectionReason?: string;
  source: "signup" | "admin";
  updatedAt: string;
};

export type RegisteredVendorSummary = {
  id: string;
  name: string;
  ownerName: string;
  phone: string;
  momoNumber: string;
  momoAccountName?: string;
  momoNetwork?: MomoNetwork | "";
  payoutMode: VendorPayoutMode;
  cuisine: string;
  shopAddress: string;
  shopLat: number | null;
  shopLng: number | null;
  menuMode: "daily" | "weekly";
  hygieneCertNumber: string;
  hygieneCertExpiry: string;
  commissionBps: number;
  ratingAverage?: number | null;
  ratingCount?: number;
  status: "active" | "paused" | "pending";
  source: "seed" | "signup";
  prepMinutes?: number;
  busyMode?: boolean;
  ordersPaused?: boolean;
  holidayMode?: boolean;
  holidayUntil?: string | null;
  landmarkNote?: string;
  handoverInstructions?: string;
  minOrderPesewas?: number;
  defaultPackagingFeePesewas?: number;
  maxActiveOrders?: number | null;
  maxPlatesPerBatch?: number | null;
  activePromosCount?: number;
  activeAddonsCount?: number;
  staffCount?: number;
  autoPauseMinutes?: number | null;
  compactReceiptMode?: "a6" | "80mm" | "58mm";
  hygieneCertUrl?: string;
  rejectionReason?: string;
};

export type PublicVendorShopMeta = {
  bannerUrl?: string;
  logoUrl?: string;
  prepMinutes: number;
  busyMode: boolean;
  ordersPaused: boolean;
  holidayMode: boolean;
  holidayUntil?: string | null;
  operatingDays: string[];
  breakHours?: string;
  featuredItemIds: string[];
  mealPeriods: Record<string, VendorMealPeriod[]>;
  addons: VendorAddonItem[];
  promos: VendorPromoRule[];
  reviewReplies: Record<string, VendorReviewReply>;
  defaultPackagingFeePesewas: number;
  minOrderPesewas: number;
};

export type RegisteredCustomerSummary = {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  onboardingStatus: "temporary" | "active";
  ordersCount: number;
  totalSpentPesewas: number;
  defaultDropPoint: string;
  updatedAt: string;
};

export type VendorBillingSettlement = {
  vendorId: string;
  status: "accruing" | "issued" | "paid" | "grace" | "paused";
  note: string;
  updatedAt: string;
};

export type VendorCommissionStatement = {
  periodStart: string;
  periodEnd: string;
  orderCount: number;
  foodSubtotalPesewas: number;
  commissionBps: number;
  grossCommissionPesewas?: number;
  discountReimbursementPesewas?: number;
  vendorCreditSurplusPesewas?: number;
  amountDuePesewas: number;
  status: "accruing" | "issued" | "grace" | "overdue" | "paid";
  issuedAt: string;
  dueAt: string;
  graceUntil: string;
};

export type CourierCreditLedgerEntry = {
  id: string;
  entryType:
    | "topup"
    | "run_reserve"
    | "delivery_settle"
    | "reserve_release"
    | "refund_debit"
    | "admin_adjustment";
  amountPesewas: number;
  balanceAfterPesewas: number;
  referenceId: string;
  reason: string;
  createdAt: string;
};

export type FinancialAdjustment = {
  id: string;
  kind: "refund" | "payout" | "bonus" | "penalty";
  targetName: string;
  amountPesewas: number;
  reason: string;
  createdAt: string;
};

export type AdminFinanceSummary = {
  totalOrders: number;
  ongoingOrders: number;
  deliveredOrders: number;
  cancelledOrLockedOrders: number;
  awaitingMomoOrders: number;
  unclaimedOrders: number;
  totalGmvPesewas: number;
  deliveredFoodPesewas: number;
  totalCommissionPesewas: number;
  deliveryFeePoolPesewas: number;
  serviceChargeRevenuePesewas: number;
  momoVolumePesewas: number;
  cashVolumePesewas: number;
  netVendorPayablePesewas: number;
  promoAndReferralSubsidyPesewas?: number;
  adjustmentsTotalPesewas: number;
};

export type PublicOpsConfig = {
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  pausedVendorIds: string[];
  extraVendors: RegisteredVendorSummary[];
  vendorShopMeta?: Record<string, PublicVendorShopMeta>;
  vendorRatings?: Record<string, VendorRatingSummary>;
  dishRatings?: Record<string, DishRatingSummary>;
  korapayConfigured?: boolean;
  outsideBreakOrdersToday?: number;
  outsideBreakFeePesewas?: number;
};

export type SupportTicketCategory = "customer" | "vendor" | "courier" | "general" | "payment";

export type SupportTicketStatus = "open" | "in_progress" | "resolved" | "closed";

export type SupportTicketRecord = {
  id: string;
  ticketNumber: string;
  accountId: string | null;
  senderRole: "customer" | "vendor" | "courier" | "admin" | "guest";
  senderName: string;
  senderPhone: string;
  senderEmail: string;
  category: SupportTicketCategory;
  targetInbox: string;
  orderNumber: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminNotes: string;
  resendMessageId?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AccountDeletionStatus = "pending" | "approved" | "rejected";

export type AccountDeletionRequestRecord = {
  id: string;
  accountId: string;
  role: "customer" | "vendor" | "courier";
  userFullName: string;
  userPhone: string;
  userEmail: string;
  registeredAt: string;
  reason: string;
  status: AccountDeletionStatus;
  adminNotes: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminDashboardData = {
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  orders: ConnectedOrder[];
  smsAlerts: SmsDispatchAlert[];
  auditLog: OpsAuditEntry[];
  incidents: OpsIncident[];
  supportTickets: SupportTicketRecord[];
  accountDeletionRequests: AccountDeletionRequestRecord[];
  vendors: RegisteredVendorSummary[];
  couriers: RegisteredDispatchCourier[];
  courierBondLedger: CourierBondEntry[];
  customers: RegisteredCustomerSummary[];
  vendorSettlements: Record<string, VendorBillingSettlement>;
  vendorPayouts?: VendorPayoutRecord[];
  vendorWalletOverview?: AdminVendorWalletOverview;
  moolrePayoutHealth?: {
    configured: boolean;
    autoPayoutsEnabled: boolean;
    hasApiKey: boolean;
    hasApiUser: boolean;
    hasAccountNumber: boolean;
    keyMatchesPubkey: boolean;
    apiUrl: string;
    issues: string[];
  };
  blueGatePickups?: BlueGatePickupRecord[];
  courierTips?: CourierTipRecord[];
  promoCodes?: PromoCodeRecord[];
  marketingCampaigns?: MarketingCampaignRecord[];
  financialAdjustments: FinancialAdjustment[];
  finances: AdminFinanceSummary;
  notifyConfigured: boolean;
  notifyEndpoint: string;
  whatsappConfigured?: boolean;
  whatsappEndpoint?: string;
  whatsappWebhookConfigured?: boolean;
  whatsappWebhookUrl?: string;
  whatsappSessionStatus?: string;
  whatsappSessionUpdatedAt?: string;
  webPush?: {
    configured: boolean;
    publicKeyPreview: string;
    subject: string;
    totalDevices: number;
    customerDevices: number;
    vendorDevices: number;
    courierDevices: number;
    adminDevices: number;
  };
  notificationLogs?: Array<{
    id: string;
    accountId: string | null;
    orderId: string | null;
    orderNumber: string | null;
    eventType: string;
    channel: "sms" | "whatsapp" | "web_push" | "email";
    recipientMasked: string;
    status: "sent" | "failed" | "preview";
    providerMessage: string;
    createdAt: string;
  }>;
};

export type CourierSecuritySnapshot = {
  livenessStatus: CourierLivenessStatus;
  ghanaCardId: string;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondReference?: string;
  lowBondAlertThresholdPesewas?: number;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  probationGraduated: boolean;
  activeClaimedCount: number;
  effectiveMaxActiveRuns: number;
  effectiveCodCapPesewas: number;
  onSiteCheckedInAt?: string;
  onSiteExpiresAt?: string;
  isOnSiteToday?: boolean;
  bondLedger: CourierBondEntry[];
};

export type CourierPortalData = {
  authenticated: boolean;
  courierStatus?: "active" | "pending" | "suspended";
  rejectionReason?: string;
  isOnline?: boolean;
  isOnSiteToday?: boolean;
  onSiteCheckedInAt?: string;
  onSiteExpiresAt?: string;
  ratingAverage?: number | null;
  ratingCount?: number;
  courierSecurity?: CourierSecuritySnapshot;
  creditBalancePesewas?: number;
  creditLedger?: CourierCreditLedgerEntry[];
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  vendors: RegisteredVendorSummary[];
  orders: ConnectedOrder[];
  smsAlerts: SmsDispatchAlert[];
  blueGatePickups?: BlueGatePickupRecord[];
  courierTips?: CourierTipRecord[];
  courierTipsTotalPesewas?: number;
  courierPayouts?: CourierPayoutRecord[];
  cashSettlements?: CourierCashSettlementRecord[];
  momoNetwork?: MomoNetwork | "";
  pendingBondReference?: string | null;
};

export type VendorPortalData = {
  authenticated: boolean;
  viewerRole?: "vendor" | "admin" | null;
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  vendors: RegisteredVendorSummary[];
  vendorSettlements: Record<string, VendorBillingSettlement>;
  commissionStatement?: VendorCommissionStatement;
  payoutMode?: VendorPayoutMode;
  techExperienceScore?: number | null;
  dashboardMode?: "simple" | "full";
  techSurveyCompletedAt?: string | null;
  walletSummary?: VendorWalletSummaryView;
  walletEntries?: VendorWalletEntry[];
  payouts?: VendorPayoutRecord[];
  moolreWithdrawalBuckets?: VendorMoolreWithdrawalBuckets;
  autoPayoutSchedule?: {
    frequency: "daily" | "weekly";
    windowOpen: boolean;
    windowLabel: string;
    scheduleSummary: string;
    nextAutoPayoutAtIso: string;
    nextAutoPayoutLabel: string;
    periodKey: string;
    isAutoPayoutDueNow: boolean;
    cycleDayNumber?: number;
    cycleTotalDays?: number;
  };
  korapayConfigured?: boolean;
  ratingAverage?: number | null;
  ratingCount?: number;
  recentReviews?: PublicVendorReview[];
  dishRatings?: Array<{ menuItemId: string; rating: number }>;
  kitchenControls?: VendorKitchenControlState;
  myMenuItems?: Database["public"]["Tables"]["menu_items"]["Row"][];
  auditTrail?: OpsAuditEntry[];
  rejectionReason?: string;
  orders: ConnectedOrder[];
};

export type CustomQuoteBreakdownItem = {
  name: string;
  pricePesewas: number;
};

export type MarketingCampaignRecord = {
  id: string;
  vendorId: string;
  vendorName: string;
  headline: string;
  description: string;
  smsRecipientCount: number;
  smsChannel: "notify" | "preview";
  emailRecipientCount: number;
  emailSentCount: number;
  emailChannel: "resend" | "preview";
  sentBy: string;
  createdAt: string;
};

export type CustomerWalletTransactionType =
  "deposit" | "withdrawal" | "order_payment" | "dispatch_payment" | "refund";

export type CustomerWalletTransaction = {
  id: string;
  accountId: string;
  type: CustomerWalletTransactionType;
  amountPesewas: number; // positive for deposits/refunds, negative for withdrawals/order/dispatch debits
  balanceAfterPesewas: number;
  reference: string;
  description: string;
  status: "completed" | "pending" | "failed";
  createdAt: string;
};

export type CustomerWalletSummary = {
  accountId: string;
  balancePesewas: number;
  totalDepositedPesewas: number;
  totalSpentPesewas: number;
  totalWithdrawnPesewas: number;
  onlineDepositConfigured?: boolean;
  transactions: CustomerWalletTransaction[];
  pendingTopups: Array<{
    reference: string;
    amountPesewas: number;
    createdAt: string;
  }>;
};
