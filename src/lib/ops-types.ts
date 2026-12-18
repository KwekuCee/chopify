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
  momoConfirmed: boolean;
  momoPaymentReference?: string;
  vendorCashSettled?: boolean;
  notes: string;
  handoverCode: string;
  status: ConnectedOrderStatus;
  assignedCourierId: string | null;
  assignedCourierName: string | null;
  assignedCourierPhone: string | null;
  assignedCourierPhotoUrl?: string | null;
  assignedCourierRating?: number | null;
  assignedCourierRatingCount?: number;
  failedHandoverAttempts: number;
  customerEmailRegistered?: boolean;
  customerRating?: number | null;
  ratingComment?: string;
  courierRating?: number | null;
  courierRatingComment?: string;
  courierRatedAt?: string;
  commissionBpsSnapshot?: number;
  createdAt: string;
  deliveredAt?: string;
  updatedAt?: string;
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
  profilePhotoUrl?: string | null;
  isOnline?: boolean;
  lastOnlineAt?: string;
  ratingAverage?: number | null;
  ratingCount?: number;
  status: "active" | "pending" | "suspended";
  source: "signup" | "admin";
  updatedAt: string;
};

export type RegisteredVendorSummary = {
  id: string;
  name: string;
  ownerName: string;
  phone: string;
  momoNumber: string;
  cuisine: string;
  shopAddress: string;
  shopLat: number | null;
  shopLng: number | null;
  menuMode: "daily" | "weekly";
  hygieneCertNumber: string;
  hygieneCertExpiry: string;
  commissionBps: number;
  status: "active" | "paused" | "pending";
  source: "seed" | "signup";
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
  adjustmentsTotalPesewas: number;
};

export type PublicOpsConfig = {
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  pausedVendorIds: string[];
  extraVendors: RegisteredVendorSummary[];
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
  financialAdjustments: FinancialAdjustment[];
  finances: AdminFinanceSummary;
  notifyConfigured: boolean;
  notifyEndpoint: string;
};

export type CourierSecuritySnapshot = {
  livenessStatus: CourierLivenessStatus;
  ghanaCardId: string;
  securityBondPesewas: number;
  securityBondStatus: CourierSecurityBondStatus;
  securityBondReference?: string;
  probationCompletedDrops: number;
  probationLimitDrops: number;
  probationGraduated: boolean;
  activeClaimedCount: number;
  effectiveMaxActiveRuns: number;
  effectiveCodCapPesewas: number;
  bondLedger: CourierBondEntry[];
};

export type CourierPortalData = {
  authenticated: boolean;
  courierStatus?: "active" | "pending" | "suspended";
  isOnline?: boolean;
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
};

export type VendorPortalData = {
  authenticated: boolean;
  settings: OpsSettings;
  handoverPoints: HandoverPoint[];
  vendors: RegisteredVendorSummary[];
  vendorSettlements: Record<string, VendorBillingSettlement>;
  commissionStatement?: VendorCommissionStatement;
  orders: ConnectedOrder[];
};
