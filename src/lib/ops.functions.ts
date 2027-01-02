import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { AUTH_SESSION_COOKIE_NAME } from "./auth-types";
import type { VendorMenuMode, WeekdayKey } from "./catalog";
import { getServerIdempotencyStore } from "./idempotency";
import type {
  BlueGateItemPaymentStatus,
  ConnectedOrderStatus,
  FinancialAdjustment,
  MomoNetwork,
  OpsSettings,
  SupportTicketStatus,
  VendorAddonItem,
  VendorBillingSettlement,
  VendorMealPeriod,
  VendorPayoutMode,
  VendorPromoRule,
  VendorStaffMember,
} from "./ops-types";

const placeOrderSchema = z.object({
  vendorId: z.string().trim().min(1).max(120),
  items: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(120),
        name: z.string().max(180).optional(),
        quantity: z.number().int().min(1).max(50),
        price_pesewas: z.number().int().min(0).max(10_000_000).optional(),
        isCustom: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(50),
  paymentMode: z.enum(["momo", "cash"]),
  paymentProvider: z.enum(["moolre", "korapay", "manual_momo", "cash", "wallet"]).optional(),
  deliveryFeePaymentMode: z.enum(["moolre", "cash_on_delivery"]).optional(),
  paymentScreenshotUrl: z.string().max(2_000_000).optional(),
  momoPaymentReference: z.string().max(160).optional(),
  notes: z.string().max(1000),
  deliveryType: z.enum(["handover_point", "office"]),
  dispatchTier: z.enum(["institutional_two_tier", "direct_outside", "direct_one_tier"]).optional(),
  institutionId: z.string().max(120).nullable().optional(),
  institutionName: z.string().max(160).optional(),
  gateId: z.string().max(120).nullable().optional(),
  gateName: z.string().max(160).optional(),
  customerLat: z.number().finite().min(-90).max(90).nullable().optional(),
  customerLng: z.number().finite().min(-180).max(180).nullable().optional(),
  customerPlaceId: z.string().max(200).optional(),
  handoverPointId: z.string().max(120).nullable().optional(),
  officeAddress: z.string().max(300).optional(),
  deliveryContactPhone: z.string().max(40).optional(),
  deliveryWindow: z.enum(["break", "outside_break"]).optional(),
  requestedDeliveryTime: z.string().max(60).optional(),
  customerName: z.string().max(120).optional(),
  orderNumber: z.string().max(40).optional(),
  handoverCode: z.string().max(12).optional(),
  promoCode: z.string().max(40).optional(),
  applyReferralCredit: z.boolean().optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const updateAdminOrderSchema = z.object({
  orderId: z.string().trim().min(1).max(120),
  status: z
    .enum([
      "awaiting_payment",
      "placed",
      "accepted",
      "preparing",
      "ready",
      "picked_up",
      "at_gate",
      "delivered",
      "cancelled",
      "locked",
    ])
    .optional(),
  momoConfirmed: z.boolean().optional(),
  assignedCourierId: z.string().max(120).nullable().optional(),
  dropPoint: z.string().max(200).optional(),
  deliveryContactPhone: z.string().max(40).optional(),
  notes: z.string().max(1000).optional(),
  reason: z.string().max(400).optional(),
});

const reviewAccountDeletionSchema = z.object({
  requestId: z.string().trim().min(1).max(120),
  decision: z.enum(["approved", "rejected"]),
  adminNotes: z.string().max(1000).optional(),
});

const submitSupportTicketSchema = z.object({
  senderName: z.string().max(120).optional(),
  senderPhone: z.string().max(40).optional(),
  senderEmail: z.string().trim().min(3).max(200),
  category: z.string().trim().min(1).max(60),
  subject: z.string().trim().min(3).max(180),
  message: z.string().trim().min(10).max(2000),
  orderNumber: z.string().max(40).optional(),
  orderId: z.string().max(120).optional(),
  idempotencyKey: z.string().max(160).optional(),
});

const withdrawCourierSchema = z
  .object({
    momoNetwork: z.enum(["", "mtn", "telecel", "airteltigo"]).optional(),
  })
  .optional();

const payoutIdSchema = z.object({
  payoutId: z.string().trim().min(1).max(120),
});

const adminEditVendorSchema = z.object({
  vendorId: z.string().trim().min(1).max(120),
  shopName: z.string().max(160).optional(),
  ownerName: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  cuisine: z.string().max(120).optional(),
  shopAddress: z.string().max(240).optional(),
  momoNumber: z.string().max(40).optional(),
  momoNetwork: z.enum(["", "mtn", "telecel", "airteltigo"]).optional(),
  commissionBps: z.number().int().min(0).max(5000).optional(),
  payoutMode: z.enum(["korapay_next_day", "instant_momo"]).optional(),
  status: z.enum(["active", "paused", "pending"]).optional(),
});

const adminEditCourierSchema = z.object({
  courierId: z.string().trim().min(1).max(120),
  fullName: z.string().max(120).optional(),
  phone: z.string().max(40).optional(),
  preferredZone: z.string().max(120).optional(),
  vehicleType: z.enum(["bicycle", "motorbike", "foot", "walking"]).optional(),
  plateNumber: z.string().max(40).optional(),
  status: z.enum(["active", "pending", "suspended"]).optional(),
});

const gateArrivalSchema = z.object({
  orderId: z.string().trim().min(1).max(120),
  gateId: z.string().max(120).optional(),
  gateName: z.string().max(160).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});

const orderIdSchema = z.object({
  orderId: z.string().trim().min(1).max(120),
});

const liveLocationSchema = z.object({
  orderId: z.string().trim().min(1).max(120),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

const bondThresholdSchema = z.object({
  thresholdPesewas: z.number().int().min(0).max(100_000),
});

function assertSameOriginIfCookieAuth(req: Request | undefined): void {
  if (!req) return;
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;
  const originHeader = req.headers.get("origin") || req.headers.get("referer");
  if (!originHeader) return;
  let originHost = "";
  try {
    originHost = new URL(originHeader).host.toLowerCase();
  } catch {
    throw new Error("Cross-origin request rejected.");
  }
  const expectedHosts = new Set<string>();
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
  const hostHeader = req.headers.get("host")?.trim().toLowerCase();
  if (forwardedHost) expectedHosts.add(forwardedHost);
  if (hostHeader) expectedHosts.add(hostHeader);
  if (req.url) {
    try {
      expectedHosts.add(new URL(req.url).host.toLowerCase());
    } catch {
      // ignore invalid URL
    }
  }
  if (expectedHosts.size > 0 && !expectedHosts.has(originHost)) {
    throw new Error("Cross-origin request rejected.");
  }
}

function extractRequestIp(): string | undefined {
  const req = getRequest();
  const raw =
    req?.headers?.get("x-forwarded-for") ||
    req?.headers?.get("cf-connecting-ip") ||
    req?.headers?.get("x-real-ip") ||
    undefined;
  return raw ? raw.split(",")[0]?.trim() : undefined;
}

function extractBearerToken(): string | null {
  const req = getRequest();
  const header = req?.headers?.get("x-chopify-auth") || req?.headers?.get("authorization");
  if (header?.startsWith("Bearer ")) return header.slice("Bearer ".length).trim() || null;
  const cookie = req?.headers?.get("cookie");
  const sessionCookie = cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${AUTH_SESSION_COOKIE_NAME}=`));
  const token = sessionCookie?.slice(AUTH_SESSION_COOKIE_NAME.length + 1) || null;
  if (token) {
    assertSameOriginIfCookieAuth(req);
  }
  return token;
}

export const getPublicOpsConfigFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getPublicOpsConfig } = await import("./ops.server");
  return getPublicOpsConfig();
});

export const placeConnectedOrderAndNotifyFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      vendorId: string;
      items: Array<{
        id: string;
        name?: string;
        quantity: number;
        price_pesewas?: number;
        isCustom?: boolean;
      }>;
      paymentMode: "momo" | "cash";
      paymentProvider?: "moolre" | "korapay" | "manual_momo" | "cash" | "wallet";
      deliveryFeePaymentMode?: "moolre" | "cash_on_delivery";
      paymentScreenshotUrl?: string;
      momoPaymentReference?: string;
      notes: string;
      deliveryType: "handover_point" | "office";
      dispatchTier?: "institutional_two_tier" | "direct_outside" | "direct_one_tier";
      institutionId?: string | null;
      institutionName?: string;
      gateId?: string | null;
      gateName?: string;
      customerLat?: number | null;
      customerLng?: number | null;
      customerPlaceId?: string;
      handoverPointId?: string | null;
      officeAddress?: string;
      deliveryContactPhone?: string;
      deliveryWindow?: "break" | "outside_break";
      requestedDeliveryTime?: string;
      customerName?: string;
      orderNumber?: string;
      handoverCode?: string;
      promoCode?: string;
      applyReferralCredit?: boolean;
      idempotencyKey?: string;
    }) => {
      placeOrderSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("place_order", idempotencyKey, async () => {
      const { placeConnectedOrderAndNotify } = await import("./ops.server");
      return placeConnectedOrderAndNotify(token, payload);
    });
  });

export const getMyConnectedOrdersFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getMyConnectedOrders } = await import("./ops.server");
  return getMyConnectedOrders(extractBearerToken());
});

export const cancelCustomerConnectedOrderFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId?: string; orderNumber?: string }) => data)
  .handler(async ({ data }) => {
    const { cancelCustomerConnectedOrder } = await import("./ops.server");
    return cancelCustomerConnectedOrder(extractBearerToken(), data);
  });

export const rateCustomerConnectedOrderFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { orderId?: string; orderNumber?: string; rating: number; comment?: string }) => data,
  )
  .handler(async ({ data }) => {
    const { rateCustomerConnectedOrder } = await import("./ops.server");
    return rateCustomerConnectedOrder(extractBearerToken(), data);
  });

export const rateOrderCourierFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { orderId?: string; orderNumber?: string; rating: number; comment?: string }) => data,
  )
  .handler(async ({ data }) => {
    const { rateOrderCourier } = await import("./ops.server");
    return rateOrderCourier(extractBearerToken(), data);
  });

export const rateOrderVendorFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId?: string;
      orderNumber?: string;
      rating: number;
      comment?: string;
      dishRatings?: Array<{ menuItemId: string; rating: number }>;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { rateOrderVendor } = await import("./ops.server");
    return rateOrderVendor(extractBearerToken(), data);
  });

export const beginCustomerOrderKorapayFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { orderId: string; customerEmail?: string; idempotencyKey?: string }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("order_moolre_checkout", idempotencyKey, async () => {
      const { beginCustomerOrderKorapay } = await import("./ops.server");
      return beginCustomerOrderKorapay(token, payload);
    });
  });

export const submitCustomerMomoReferenceFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; reference?: string }) => data)
  .handler(async ({ data }) => {
    const { submitCustomerMomoReference } = await import("./ops.server");
    return submitCustomerMomoReference(extractBearerToken(), data);
  });

export const getCourierPortalDataFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getCourierPortalData } = await import("./ops.server");
  return getCourierPortalData(extractBearerToken());
});

export const setCourierOnlineStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { isOnline: boolean }) => data)
  .handler(async ({ data }) => {
    const { setCourierOnlineStatus } = await import("./ops.server");
    return setCourierOnlineStatus(extractBearerToken(), data);
  });

export const claimCourierOrderFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string }) => data)
  .handler(async ({ data }) => {
    const { claimCourierOrder } = await import("./ops.server");
    return claimCourierOrder(extractBearerToken(), data.orderId);
  });

export const advanceCourierOrderStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; status: "picked_up" | "at_gate" }) => data)
  .handler(async ({ data }) => {
    const { advanceCourierOrderStatus } = await import("./ops.server");
    return advanceCourierOrderStatus(extractBearerToken(), data);
  });

export const verifyCourierHandoverFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; code: string }) => data)
  .handler(async ({ data }) => {
    const { verifyCourierHandover } = await import("./ops.server");
    return verifyCourierHandover(extractBearerToken(), data);
  });

export const markCourierOrderDeliveredFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId: string;
      code?: string;
      deliveryProofPhotoUrl?: string;
      deliveryProofNote?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { markCourierOrderDelivered } = await import("./ops.server");
    return markCourierOrderDelivered(extractBearerToken(), data);
  });

export const uploadDeliveryProofPhotoFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { orderId: string; fileName: string; contentType: string; base64Data: string }) => data,
  )
  .handler(async ({ data }) => {
    const { uploadDeliveryProofPhoto } = await import("./ops.server");
    return uploadDeliveryProofPhoto(extractBearerToken(), data);
  });

export const uploadCourierProfilePhotoFn = createServerFn({ method: "POST" })
  .inputValidator((data: { fileName: string; contentType: string; base64Data: string }) => data)
  .handler(async ({ data }) => {
    const { uploadCourierProfilePhoto } = await import("./ops.server");
    return uploadCourierProfilePhoto(extractBearerToken(), data);
  });

export const uploadCustomerProfilePhotoFn = createServerFn({ method: "POST" })
  .inputValidator((data: { fileName: string; contentType: string; base64Data: string }) => data)
  .handler(async ({ data }) => {
    const { uploadCustomerProfilePhoto } = await import("./ops.server");
    return uploadCustomerProfilePhoto(extractBearerToken(), data);
  });

export const submitCourierIdentityVerificationFn = createServerFn({ method: "POST" })
  .inputValidator((data: Record<string, never>) => data)
  .handler(async () => {
    const { submitCourierIdentityVerification } = await import("./ops.server");
    return submitCourierIdentityVerification(extractBearerToken());
  });

export const submitCourierBondDepositFn = createServerFn({ method: "POST" })
  .inputValidator((data: { reference: string; amountPesewas: number }) => data)
  .handler(async ({ data }) => {
    const { submitCourierBondDeposit } = await import("./ops.server");
    return submitCourierBondDeposit(extractBearerToken(), data);
  });

export const beginCourierBondPaymentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { amountPesewas: number; idempotencyKey?: string }) => data)
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("courier_bond_payment", idempotencyKey, async () => {
      const { beginCourierBondPayment } = await import("./ops.server");
      return beginCourierBondPayment(token, payload);
    });
  });

export const verifyCourierBondPaymentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { reference: string }) => data)
  .handler(async ({ data }) => {
    const { verifyCourierBondPayment } = await import("./ops.server");
    return verifyCourierBondPayment(extractBearerToken(), data);
  });

export const beginCourierCreditTopupFn = createServerFn({ method: "POST" })
  .inputValidator((data: { amountPesewas: number; idempotencyKey?: string }) => data)
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("courier_credit_topup", idempotencyKey, async () => {
      const { beginCourierCreditTopup } = await import("./ops.server");
      return beginCourierCreditTopup(token, payload);
    });
  });

export const manageCourierSecurityFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      courierId: string;
      action:
        | "verify_liveness"
        | "reject_liveness"
        | "confirm_bond"
        | "slash_bond"
        | "refund_bond"
        | "graduate_probation"
        | "reset_probation";
      amountPesewas?: number;
      reference?: string;
      note?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { manageCourierSecurity } = await import("./ops.server");
    return manageCourierSecurity(extractBearerToken(), data);
  });

export const getVendorPortalDataFn = createServerFn({ method: "POST" }).handler(async () => {
  const { getVendorPortalData } = await import("./ops.server");
  return getVendorPortalData(extractBearerToken());
});

export const beginVendorCommissionPaymentFn = createServerFn({ method: "POST" }).handler(
  async () => {
    const { beginVendorCommissionPayment } = await import("./ops.server");
    return beginVendorCommissionPayment(extractBearerToken());
  },
);

export const updateVendorPayoutModeFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { vendorId: string; payoutMode: VendorPayoutMode; momoNetwork?: MomoNetwork | "" }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { updateVendorPayoutMode } = await import("./ops.server");
    return updateVendorPayoutMode(extractBearerToken(), data);
  });

export const requestVendorPayoutFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      vendorId: string;
      amountPesewas?: number;
      momoNetwork: MomoNetwork;
      period?: "daily" | "weekly" | "all";
      withdrawAll?: boolean;
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("vendor_payout", idempotencyKey, async () => {
      const { requestVendorPayout } = await import("./ops.server");
      return requestVendorPayout(token, payload);
    });
  });

export const updateVendorConnectedOrderFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId: string;
      status?: ConnectedOrderStatus;
      momoConfirmed?: boolean;
      vendorCashSettled?: boolean;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { updateVendorConnectedOrder } = await import("./ops.server");
    return updateVendorConnectedOrder(extractBearerToken(), data);
  });

export const toggleVendorOwnOpenStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { vendorId: string; active: boolean }) => data)
  .handler(async ({ data }) => {
    const { toggleVendorOwnOpenStatus } = await import("./ops.server");
    return toggleVendorOwnOpenStatus(extractBearerToken(), data);
  });

export const createVendorMenuItemFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      vendorId: string;
      name: string;
      pricePesewas: number;
      description?: string;
      category?: string;
      imageKey?: string;
      availableDays?: WeekdayKey[];
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("create_menu_item", idempotencyKey, async () => {
      const { createVendorMenuItem } = await import("./ops.server");
      return createVendorMenuItem(token, payload);
    });
  });

export const updateVendorMenuItemFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      itemId: string;
      available?: boolean;
      pricePesewas?: number;
      stockLimit?: number | null;
      imageKey?: string;
      availableDays?: WeekdayKey[];
    }) => data,
  )
  .handler(async ({ data }) => {
    const { updateVendorMenuItem } = await import("./ops.server");
    return updateVendorMenuItem(extractBearerToken(), data);
  });

export const updateVendorMenuScheduleFn = createServerFn({ method: "POST" })
  .inputValidator((data: { vendorId: string; menuMode: VendorMenuMode }) => data)
  .handler(async ({ data }) => {
    const { updateVendorMenuSchedule } = await import("./ops.server");
    return updateVendorMenuSchedule(extractBearerToken(), data);
  });

export const uploadVendorDishImageFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { vendorId: string; fileName: string; contentType: string; base64Data: string }) => data,
  )
  .handler(async ({ data }) => {
    const { uploadVendorDishImage } = await import("./ops.server");
    return uploadVendorDishImage(extractBearerToken(), data);
  });

export const sendVendorA6TicketEmailFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      vendorId: string;
      recipientType: "vendor" | "customer";
      orderId?: string;
      fallbackOrders?: Array<{
        orderNumber: string;
        customerLabel: string;
        dropPoint: string;
        itemsSummary: string;
        notes: string;
        paymentSummary: string;
        foodTotalPesewas: number;
      }>;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { sendVendorA6TicketEmail } = await import("./ops.server");
    return sendVendorA6TicketEmail(extractBearerToken(), data);
  });

export const getAdminDashboardDataFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getAdminDashboardData } = await import("./ops.server");
  return getAdminDashboardData(extractBearerToken());
});

export const upsertHandoverPointFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { id?: string; name: string; area: string; instructions: string; active: boolean }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { upsertHandoverPoint } = await import("./ops.server");
    return upsertHandoverPoint(extractBearerToken(), data);
  });

export const deleteHandoverPointFn = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const { deleteHandoverPoint } = await import("./ops.server");
    return deleteHandoverPoint(extractBearerToken(), data.id);
  });

export const updateAdminSettingsFn = createServerFn({ method: "POST" })
  .inputValidator((data: Partial<OpsSettings>) => data)
  .handler(async ({ data }) => {
    const { updateAdminSettings } = await import("./ops.server");
    return updateAdminSettings(extractBearerToken(), data);
  });

export const updateAdminOrderFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId: string;
      status?: ConnectedOrderStatus;
      momoConfirmed?: boolean;
      assignedCourierId?: string | null;
      dropPoint?: string;
      deliveryContactPhone?: string;
      notes?: string;
      reason?: string;
    }) => {
      updateAdminOrderSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { updateAdminOrder } = await import("./ops.server");
    return updateAdminOrder(extractBearerToken(), data);
  });

export const broadcastCourierSmsFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId?: string; customMessage?: string }) => data)
  .handler(async ({ data }) => {
    const { broadcastCourierSms } = await import("./ops.server");
    return broadcastCourierSms(extractBearerToken(), data);
  });

export const testMnotifySmsFn = createServerFn({ method: "POST" })
  .inputValidator((data: { phone: string; message?: string }) => data)
  .handler(async ({ data }) => {
    const { testMnotifySms } = await import("./ops.server");
    return testMnotifySms(extractBearerToken(), data);
  });

export const testWasenderWhatsappFn = createServerFn({ method: "POST" })
  .inputValidator((data: { phone: string; message?: string }) => data)
  .handler(async ({ data }) => {
    const { testWasenderWhatsapp } = await import("./ops.server");
    return testWasenderWhatsapp(extractBearerToken(), data);
  });

export const getWebPushConfigFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getPublicWebPushConfig } = await import("./web-push.server");
  return getPublicWebPushConfig();
});

export const getMyWebPushStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { endpoint?: string } | undefined) => data)
  .handler(async ({ data }) => {
    const { getMyWebPushStatus } = await import("./ops.server");
    return getMyWebPushStatus(extractBearerToken(), data?.endpoint);
  });

export const subscribeWebPushFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { endpoint: string; keys: { p256dh: string; auth: string }; userAgent?: string }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { subscribeMyWebPush } = await import("./ops.server");
    return subscribeMyWebPush(extractBearerToken(), data);
  });

export const unsubscribeWebPushFn = createServerFn({ method: "POST" })
  .inputValidator((data: { endpoint: string }) => data)
  .handler(async ({ data }) => {
    const { unsubscribeMyWebPush } = await import("./ops.server");
    return unsubscribeMyWebPush(extractBearerToken(), data.endpoint);
  });

export const testWebPushFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      audience: "self" | "all" | "customer" | "vendor" | "courier" | "admin";
      title?: string;
      message?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { testWebPushAdmin } = await import("./ops.server");
    return testWebPushAdmin(extractBearerToken(), data);
  });

export const updatePartnerManagementFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      partnerId: string;
      partnerKind: "vendor" | "courier";
      status?: "active" | "paused" | "suspended" | "pending";
      commissionBps?: number;
      rejectionReason?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { updatePartnerManagement } = await import("./ops.server");
    return updatePartnerManagement(extractBearerToken(), data);
  });

export const addDispatchCourierPhoneFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { fullName: string; phone: string; vehicleType?: string; preferredZone?: string }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { addDispatchCourierPhone } = await import("./ops.server");
    return addDispatchCourierPhone(extractBearerToken(), data);
  });

export const updateVendorSettlementFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { vendorId: string; status: VendorBillingSettlement["status"]; note?: string }) => data,
  )
  .handler(async ({ data }) => {
    const { updateVendorSettlement } = await import("./ops.server");
    return updateVendorSettlement(extractBearerToken(), data);
  });

export const resolveAdminVendorPayoutFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      payoutId: string;
      action: "mark_paid" | "reject";
      providerReference?: string;
      transferFeePesewas?: number;
      reason?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { resolveAdminVendorPayout } = await import("./ops.server");
    return resolveAdminVendorPayout(extractBearerToken(), data);
  });

export const addFinancialAdjustmentFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      kind: FinancialAdjustment["kind"];
      targetName: string;
      amountPesewas: number;
      reason: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { addFinancialAdjustment } = await import("./ops.server");
    return addFinancialAdjustment(extractBearerToken(), data);
  });

export const createAdminIncidentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { category: string; summary: string }) => data)
  .handler(async ({ data }) => {
    const { createAdminIncident } = await import("./ops.server");
    return createAdminIncident(extractBearerToken(), data);
  });

export const resolveAdminIncidentFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { incidentId: string; status: "open" | "investigating" | "resolved"; note?: string }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { resolveAdminIncident } = await import("./ops.server");
    return resolveAdminIncident(extractBearerToken(), data);
  });

export const resetDemoOrdersFn = createServerFn({ method: "POST" }).handler(async () => {
  const { resetDemoOrders } = await import("./ops.server");
  return resetDemoOrders(extractBearerToken());
});

export const hardDeleteOrderFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string }) => data)
  .handler(async ({ data }) => {
    const { hardDeleteOrder } = await import("./ops.server");
    return hardDeleteOrder(extractBearerToken(), data.orderId);
  });

export const getMyAccountDeletionRequestFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getMyAccountDeletionRequest } = await import("./ops.server");
  return getMyAccountDeletionRequest(extractBearerToken());
});

export const requestAccountDeletionFn = createServerFn({ method: "POST" })
  .inputValidator((data: { reason: string }) => data)
  .handler(async ({ data }) => {
    const { requestAccountDeletion } = await import("./ops.server");
    return requestAccountDeletion(extractBearerToken(), data);
  });

export const reviewAccountDeletionFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      requestId: string;
      decision: "approved" | "rejected";
      adminNotes?: string | undefined;
    }) => {
      reviewAccountDeletionSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { reviewAccountDeletion } = await import("./ops.server");
    return reviewAccountDeletion(extractBearerToken(), data);
  });

export const submitSupportTicketFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      senderName?: string | undefined;
      senderPhone?: string | undefined;
      senderEmail: string;
      category: string;
      subject: string;
      message: string;
      orderNumber?: string | undefined;
      orderId?: string | undefined;
      idempotencyKey?: string;
    }) => {
      submitSupportTicketSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const requestIp = extractRequestIp();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("support_ticket", idempotencyKey, async () => {
      const { submitSupportTicket } = await import("./support.server");
      return submitSupportTicket(token, { ...payload, requestIp });
    });
  });

export const updateAdminSupportTicketFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { ticketId: string; status: SupportTicketStatus; adminNotes?: string | undefined }) =>
      data,
  )
  .handler(async ({ data }) => {
    const { updateAdminSupportTicket } = await import("./ops.server");
    return updateAdminSupportTicket(extractBearerToken(), data);
  });

export const uploadOrderPaymentScreenshotFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; screenshotUrl: string; reference?: string }) => data)
  .handler(async ({ data }) => {
    const { uploadOrderPaymentScreenshot } = await import("./ops.server");
    return uploadOrderPaymentScreenshot(extractBearerToken(), data);
  });

export const beginCourierTipKorapayFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId: string;
      amountPesewas: number;
      customerEmail?: string;
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("courier_tip_checkout", idempotencyKey, async () => {
      const { beginCourierTipKorapay } = await import("./ops.server");
      return beginCourierTipKorapay(token, payload);
    });
  });

export const createBlueGatePickupFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      outsideVendorName?: string;
      outsideRiderName: string;
      outsideRiderPhone: string;
      itemDescription: string;
      itemCostPesewas?: number;
      itemPaymentStatus: BlueGateItemPaymentStatus;
      deliveryDestination: string;
      customerPhone?: string;
      notes?: string;
      feePaymentMode?: "cash_on_delivery" | "korapay" | "wallet";
      outsideRiderEtaMinutes?: number;
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("blue_gate_pickup", idempotencyKey, async () => {
      const { createBlueGatePickup } = await import("./ops.server");
      return createBlueGatePickup(token, payload);
    });
  });

export const listMyBlueGatePickupsFn = createServerFn({ method: "GET" }).handler(async () => {
  const { listMyBlueGatePickups } = await import("./ops.server");
  return listMyBlueGatePickups(extractBearerToken());
});

export const claimBlueGatePickupFn = createServerFn({ method: "POST" })
  .inputValidator((data: { pickupId: string }) => data)
  .handler(async ({ data }) => {
    const { claimBlueGatePickup } = await import("./ops.server");
    return claimBlueGatePickup(extractBearerToken(), data.pickupId);
  });

export const releaseBlueGatePickupFn = createServerFn({ method: "POST" })
  .inputValidator((data: { pickupId: string; reason?: string }) => data)
  .handler(async ({ data }) => {
    const { releaseBlueGatePickup } = await import("./ops.server");
    return releaseBlueGatePickup(extractBearerToken(), data);
  });

export const releaseCourierOrderFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; reason?: string }) => data)
  .handler(async ({ data }) => {
    const { releaseCourierOrder } = await import("./ops.server");
    return releaseCourierOrder(extractBearerToken(), data);
  });

export const setCourierOnSiteCheckInFn = createServerFn({ method: "POST" })
  .inputValidator((data: { onSite: boolean }) => data)
  .handler(async ({ data }) => {
    const { setCourierOnSiteCheckIn } = await import("./ops.server");
    return setCourierOnSiteCheckIn(extractBearerToken(), data);
  });

export const runBlueGateEscalationSweepAdminFn = createServerFn({ method: "POST" }).handler(
  async () => {
    const { runBlueGateEscalationSweepAdmin } = await import("./ops.server");
    return runBlueGateEscalationSweepAdmin(extractBearerToken());
  },
);

export const updateBlueGatePickupStatusFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      pickupId: string;
      status: "picked_up" | "delivered";
      handoverCode?: string;
      pickupProofPhotoUrl?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { updateBlueGatePickupStatus } = await import("./ops.server");
    return updateBlueGatePickupStatus(extractBearerToken(), data);
  });

export const cancelBlueGatePickupFn = createServerFn({ method: "POST" })
  .inputValidator((data: { pickupId: string }) => data)
  .handler(async ({ data }) => {
    const { cancelBlueGatePickup } = await import("./ops.server");
    return cancelBlueGatePickup(extractBearerToken(), data.pickupId);
  });

export const saveVendorTechSurveyFn = createServerFn({ method: "POST" })
  .inputValidator((data: { score: number; vendorId?: string }) => data)
  .handler(async ({ data }) => {
    const { saveVendorTechSurvey } = await import("./ops.server");
    return saveVendorTechSurvey(extractBearerToken(), data);
  });

export const setVendorDashboardModeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { mode: "simple" | "full"; vendorId?: string }) => data)
  .handler(async ({ data }) => {
    const { setVendorDashboardMode } = await import("./ops.server");
    return setVendorDashboardMode(extractBearerToken(), data);
  });

export const checkVendorOrderSlaAdminFn = createServerFn({ method: "POST" }).handler(async () => {
  const { checkVendorOrderSlaAdmin } = await import("./ops.server");
  return checkVendorOrderSlaAdmin(extractBearerToken());
});

export const sendMorningLunchReminderAdminFn = createServerFn({ method: "POST" }).handler(
  async () => {
    const { sendMorningLunchReminderAdmin } = await import("./ops.server");
    return sendMorningLunchReminderAdmin(extractBearerToken());
  },
);

export const updateMorningReminderSettingAdminFn = createServerFn({ method: "POST" })
  .inputValidator((data: { enabled: boolean }) => data)
  .handler(async ({ data }) => {
    const { updateMorningReminderSettingAdmin } = await import("./ops.server");
    return updateMorningReminderSettingAdmin(extractBearerToken(), data.enabled);
  });

export const submitVendorCustomOrderQuoteFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      orderId: string;
      quotePesewas: number;
      note?: string;
      breakdown?: Array<{ name: string; pricePesewas: number }>;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { submitVendorCustomOrderQuote } = await import("./ops.server");
    return submitVendorCustomOrderQuote(extractBearerToken(), data);
  });

export const broadcastVendorMarketingCampaignFn = createServerFn({ method: "POST" })
  .inputValidator((data: { vendorId: string; headline?: string; description?: string }) => data)
  .handler(async ({ data }) => {
    const { broadcastVendorMarketingCampaign } = await import("./ops.server");
    return broadcastVendorMarketingCampaign(extractBearerToken(), data);
  });

export const respondToCustomOrderQuoteFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; action: "approve" | "decline" }) => data)
  .handler(async ({ data }) => {
    const { respondToCustomOrderQuote } = await import("./ops.server");
    return respondToCustomOrderQuote(extractBearerToken(), data);
  });

export const beginBlueGateFeeKorapayFn = createServerFn({ method: "POST" })
  .inputValidator((data: { pickupId: string }) => data)
  .handler(async ({ data }) => {
    const { beginBlueGateFeeKorapay } = await import("./ops.server");
    return beginBlueGateFeeKorapay(extractBearerToken(), data.pickupId);
  });

export const getMySavedDeliverySpotsFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getMySavedDeliverySpots } = await import("./ops.server");
  return getMySavedDeliverySpots(extractBearerToken());
});

export const saveMyDeliverySpotFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      label: string;
      deliveryType: "handover_point" | "office";
      dropPoint: string;
      department?: string;
      officeFloor?: string;
      officeRoom?: string;
      notes?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { saveMyDeliverySpot } = await import("./ops.server");
    return saveMyDeliverySpot(extractBearerToken(), data);
  });

export const setPrimaryMyDeliverySpotFn = createServerFn({ method: "POST" })
  .inputValidator((data: { spotId: string }) => data)
  .handler(async ({ data }) => {
    const { setPrimaryMyDeliverySpot } = await import("./ops.server");
    return setPrimaryMyDeliverySpot(extractBearerToken(), data.spotId);
  });

export const deleteMyDeliverySpotFn = createServerFn({ method: "POST" })
  .inputValidator((data: { spotId: string }) => data)
  .handler(async ({ data }) => {
    const { deleteMyDeliverySpot } = await import("./ops.server");
    return deleteMyDeliverySpot(extractBearerToken(), data.spotId);
  });

export const listPromoCodesAdminFn = createServerFn({ method: "GET" }).handler(async () => {
  const { listPromoCodesAdmin } = await import("./ops.server");
  return listPromoCodesAdmin(extractBearerToken());
});

export const createPromoCodeAdminFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      code: string;
      discountType: "flat" | "percent";
      value: number;
      minOrderPesewas?: number;
      maxDiscountPesewas?: number;
      maxUses?: number;
      expiresAt?: string;
      description?: string;
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("create_promo_code", idempotencyKey, async () => {
      const { createPromoCodeAdmin } = await import("./ops.server");
      return createPromoCodeAdmin(token, payload);
    });
  });

export const togglePromoCodeAdminFn = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string; active: boolean }) => data)
  .handler(async ({ data }) => {
    const { togglePromoCodeAdmin } = await import("./ops.server");
    return togglePromoCodeAdmin(extractBearerToken(), data);
  });

export const getMyReferralSummaryFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getMyReferralSummary } = await import("./ops.server");
  return getMyReferralSummary(extractBearerToken());
});

export const previewPromoOrReferralFn = createServerFn({ method: "POST" })
  .inputValidator((data: { code: string; foodTotalPesewas: number }) => data)
  .handler(async ({ data }) => {
    const { previewPromoOrReferral } = await import("./ops.server");
    return previewPromoOrReferral(extractBearerToken(), data);
  });

export const deleteVendorMenuItemFn = createServerFn({ method: "POST" })
  .inputValidator((data: { itemId: string }) => data)
  .handler(async ({ data }) => {
    const { deleteVendorMenuItem } = await import("./ops.server");
    return deleteVendorMenuItem(extractBearerToken(), data.itemId);
  });

export const deleteVendorAdminFn = createServerFn({ method: "POST" })
  .inputValidator((data: { vendorId: string }) => data)
  .handler(async ({ data }) => {
    const { deleteVendorAdmin } = await import("./ops.server");
    return deleteVendorAdmin(extractBearerToken(), data.vendorId);
  });

export const initiateDirectMomoStkChargeFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      purpose: "customer_order" | "courier_tip" | "blue_gate_fee";
      targetId: string;
      customerName: string;
      momoPhone: string;
      momoNetwork: "mtn" | "telecel" | "airteltigo";
      customerEmail?: string;
      tipAmountPesewas?: number;
      otpCode?: string;
      existingReference?: string;
      sessionId?: string;
      idempotencyKey?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("direct_momo_stk", idempotencyKey, async () => {
      const { initiateDirectMomoStkCharge } = await import("./ops.server");
      return initiateDirectMomoStkCharge(token, payload);
    });
  });

export const checkKorapayOrderPaymentStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { reference?: string; orderId?: string }) => data)
  .handler(async ({ data }) => {
    const { checkKorapayOrderPaymentStatus } = await import("./ops.server");
    return checkKorapayOrderPaymentStatus(extractBearerToken(), data);
  });

export const withdrawCourierMoolreEarningsFn = createServerFn({ method: "POST" })
  .inputValidator((data: { momoNetwork?: MomoNetwork } | undefined) => {
    withdrawCourierSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { withdrawCourierMoolreEarnings } = await import("./ops.server");
    return withdrawCourierMoolreEarnings(extractBearerToken(), data);
  });

export const retryCourierPayoutFn = createServerFn({ method: "POST" })
  .inputValidator((data: { payoutId: string }) => {
    payoutIdSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { retryCourierPayout } = await import("./ops.server");
    return retryCourierPayout(extractBearerToken(), data);
  });

export const updateCourierOrderChecklistFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; itemKey: string; checked: boolean }) => data)
  .handler(async ({ data }) => {
    const { updateCourierOrderChecklist } = await import("./ops.server");
    return updateCourierOrderChecklist(extractBearerToken(), data);
  });

export const reportCourierOrderIncidentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; type: string; note?: string }) => data)
  .handler(async ({ data }) => {
    const { reportCourierOrderIncident } = await import("./ops.server");
    return reportCourierOrderIncident(extractBearerToken(), data);
  });

export const sendCourierQuickTemplateFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; message: string }) => data)
  .handler(async ({ data }) => {
    const { sendCourierQuickTemplate } = await import("./ops.server");
    return sendCourierQuickTemplate(extractBearerToken(), data);
  });

export const recordCourierCashSettlementFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { vendorId?: string; vendorName?: string; note?: string; idempotencyKey?: string }) =>
      data,
  )
  .handler(async ({ data }) => {
    const token = extractBearerToken();
    const { idempotencyKey, ...payload } = data;
    return getServerIdempotencyStore().run("courier_cash_settlement", idempotencyKey, async () => {
      const { recordCourierCashSettlement } = await import("./ops.server");
      return recordCourierCashSettlement(token, payload);
    });
  });

const updateVendorKitchenControlsSchema = z.object({
  prepMinutes: z.number().int().min(5).max(120).optional(),
  ordersPaused: z.boolean().optional(),
  busyMode: z.boolean().optional(),
  maxPlatesPerBatch: z.number().int().min(1).max(500).nullable().optional(),
  maxActiveOrders: z.number().int().min(1).max(100).nullable().optional(),
  autoRestockDaily: z.boolean().optional(),
  featuredItemIds: z.array(z.string().max(120)).max(30).optional(),
  mealPeriods: z
    .record(z.string().max(120), z.array(z.enum(["breakfast", "lunch", "dinner"])).max(3))
    .optional(),
  addons: z
    .array(
      z.object({
        id: z.string().max(80),
        name: z.string().max(80),
        group: z.string().max(40),
        pricePesewas: z.number().int().min(0).max(100_000),
        required: z.boolean(),
        active: z.boolean(),
      }),
    )
    .max(80)
    .optional(),
  promos: z
    .array(
      z.object({
        id: z.string().max(80),
        title: z.string().max(80),
        discountType: z.enum(["percent", "fixed"]),
        value: z.number().int().min(1).max(500_000),
        minOrderPesewas: z.number().int().min(0).max(500_000),
        active: z.boolean(),
        endsAt: z.string().max(30).nullable().optional(),
      }),
    )
    .max(30)
    .optional(),
  reviewReply: z
    .object({
      reviewId: z.string().min(1).max(120),
      reply: z.string().max(400),
    })
    .optional(),
  cutoffReminderMinutes: z.number().int().min(5).max(60).optional(),
  operatingDays: z
    .array(z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]))
    .max(7)
    .optional(),
  breakHours: z.string().max(80).optional(),
  holidayMode: z.boolean().optional(),
  holidayUntil: z.string().max(20).nullable().optional(),
  landmarkNote: z.string().max(180).optional(),
  handoverInstructions: z.string().max(240).optional(),
  autoPauseMinutes: z.number().int().min(5).max(180).nullable().optional(),
  defaultPackagingFeePesewas: z.number().int().min(0).max(50_000).optional(),
  minOrderPesewas: z.number().int().min(0).max(200_000).optional(),
  repeatChimeSeconds: z.number().int().min(10).max(60).optional(),
  payoutAlertsEnabled: z.boolean().optional(),
  lowRatingAlertsEnabled: z.boolean().optional(),
  compactReceiptMode: z.enum(["a6", "80mm", "58mm"]).optional(),
  bannerUrl: z.string().max(250_000).optional(),
  logoUrl: z.string().max(250_000).optional(),
  hygieneCertUrl: z.string().max(250_000).optional(),
  staffMembers: z
    .array(
      z.object({
        id: z.string().max(80),
        name: z.string().max(80),
        contact: z.string().max(120),
        role: z.enum(["kitchen", "cashier"]),
        active: z.boolean(),
        invitedAt: z.string().max(40),
      }),
    )
    .max(20)
    .optional(),
  payoutFrequency: z.enum(["daily", "weekly"]).optional(),
});

export const updateVendorKitchenControlsFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      prepMinutes?: number;
      ordersPaused?: boolean;
      busyMode?: boolean;
      maxPlatesPerBatch?: number | null;
      maxActiveOrders?: number | null;
      autoRestockDaily?: boolean;
      featuredItemIds?: string[];
      mealPeriods?: Record<string, VendorMealPeriod[]>;
      addons?: VendorAddonItem[];
      promos?: VendorPromoRule[];
      reviewReply?: { reviewId: string; reply: string };
      cutoffReminderMinutes?: number;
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
    }) => {
      updateVendorKitchenControlsSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { updateVendorKitchenControls } = await import("./ops.server");
    return updateVendorKitchenControls(extractBearerToken(), data);
  });

export const toggleVendorSoldOutItemFn = createServerFn({ method: "POST" })
  .inputValidator((data: { itemId: string; soldOut: boolean }) => data)
  .handler(async ({ data }) => {
    const { toggleVendorSoldOutItem } = await import("./ops.server");
    return toggleVendorSoldOutItem(extractBearerToken(), data);
  });

export const adminEditVendorFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      vendorId: string;
      shopName?: string;
      ownerName?: string;
      phone?: string;
      cuisine?: string;
      shopAddress?: string;
      momoNumber?: string;
      momoNetwork?: MomoNetwork;
      commissionBps?: number;
      payoutMode?: VendorPayoutMode;
      status?: "active" | "paused" | "pending";
    }) => {
      adminEditVendorSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { adminEditVendor } = await import("./ops.server");
    return adminEditVendor(extractBearerToken(), data);
  });

export const adminEditCourierFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      courierId: string;
      fullName?: string;
      phone?: string;
      preferredZone?: string;
      vehicleType?: "bicycle" | "motorbike" | "foot" | "walking";
      plateNumber?: string;
      status?: "active" | "pending" | "suspended";
    }) => {
      adminEditCourierSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { adminEditCourier } = await import("./ops.server");
    return adminEditCourier(extractBearerToken(), data);
  });

export const adminDeleteCourierFn = createServerFn({ method: "POST" })
  .inputValidator((data: { courierId: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeleteCourier } = await import("./ops.server");
    return adminDeleteCourier(extractBearerToken(), data.courierId);
  });

export const adminEditCustomerFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      customerId: string;
      fullName?: string;
      phone?: string;
      email?: string;
      defaultDropPoint?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { adminEditCustomer } = await import("./ops.server");
    return adminEditCustomer(extractBearerToken(), data);
  });

export const adminDeleteCustomerFn = createServerFn({ method: "POST" })
  .inputValidator((data: { customerId: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeleteCustomer } = await import("./ops.server");
    return adminDeleteCustomer(extractBearerToken(), data.customerId);
  });

export const adminEditPromoCodeFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      id: string;
      discountType?: "flat" | "percent";
      value?: number;
      minOrderPesewas?: number;
      maxUses?: number;
      active?: boolean;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { adminEditPromoCode } = await import("./ops.server");
    return adminEditPromoCode(extractBearerToken(), data);
  });

export const adminDeletePromoCodeFn = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeletePromoCode } = await import("./ops.server");
    return adminDeletePromoCode(extractBearerToken(), data.id);
  });

export const adminDeleteIncidentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { incidentId: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeleteIncident } = await import("./ops.server");
    return adminDeleteIncident(extractBearerToken(), data.incidentId);
  });

export const adminDeleteSupportTicketFn = createServerFn({ method: "POST" })
  .inputValidator((data: { ticketId: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeleteSupportTicket } = await import("./ops.server");
    return adminDeleteSupportTicket(extractBearerToken(), data.ticketId);
  });

export const adminDeleteFinancialAdjustmentFn = createServerFn({ method: "POST" })
  .inputValidator((data: { adjustmentId: string }) => data)
  .handler(async ({ data }) => {
    const { adminDeleteFinancialAdjustment } = await import("./ops.server");
    return adminDeleteFinancialAdjustment(extractBearerToken(), data.adjustmentId);
  });

export const adminManageBlueGatePickupFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      pickupId: string;
      action: "update" | "delete";
      status?: "open" | "accepted" | "picked_up" | "delivered" | "cancelled";
      assignedCourierId?: string | null;
      deliveryDestination?: string;
      itemDescription?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const { adminManageBlueGatePickup } = await import("./ops.server");
    return adminManageBlueGatePickup(extractBearerToken(), data);
  });

export const courierArrivedAtInstitutionGateFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { orderId: string; gateId?: string; gateName?: string; lat?: number; lng?: number }) => {
      gateArrivalSchema.parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { courierArrivedAtInstitutionGate } = await import("./ops.server");
    return courierArrivedAtInstitutionGate(extractBearerToken(), data);
  });

export const claimTwoTierGateHandoffFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string }) => {
    orderIdSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { claimTwoTierGateHandoff } = await import("./ops.server");
    return claimTwoTierGateHandoff(extractBearerToken(), data);
  });

export const updateCourierOrderLiveLocationFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string; lat: number; lng: number }) => {
    liveLocationSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { updateCourierOrderLiveLocation } = await import("./ops.server");
    return updateCourierOrderLiveLocation(extractBearerToken(), data);
  });

export const updateCourierBondAlertThresholdFn = createServerFn({ method: "POST" })
  .inputValidator((data: { thresholdPesewas: number }) => {
    bondThresholdSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { updateCourierBondAlertThreshold } = await import("./ops.server");
    return updateCourierBondAlertThreshold(extractBearerToken(), data);
  });

export const getCustomerWalletFn = createServerFn({ method: "GET" }).handler(async () => {
  const { getCustomerWallet } = await import("./ops.server");
  return getCustomerWallet(extractBearerToken());
});

export const initiateCustomerWalletDepositFn = createServerFn({ method: "POST" })
  .inputValidator((data: { amountPesewas: number; customerEmail?: string }) => {
    z.object({
      amountPesewas: z.number().int().min(500).max(500_000),
      customerEmail: z.string().email().optional(),
    }).parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { initiateCustomerWalletDeposit } = await import("./ops.server");
    return initiateCustomerWalletDeposit(extractBearerToken(), data);
  });

export const verifyCustomerWalletDepositFn = createServerFn({ method: "POST" })
  .inputValidator((data: { reference: string }) => {
    z.object({ reference: z.string().min(4).max(120) }).parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { verifyCustomerWalletDeposit } = await import("./ops.server");
    return verifyCustomerWalletDeposit(extractBearerToken(), data);
  });

export const payOrderWithCustomerWalletFn = createServerFn({ method: "POST" })
  .inputValidator((data: { orderId: string }) => {
    orderIdSchema.parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { payOrderWithCustomerWallet } = await import("./ops.server");
    return payOrderWithCustomerWallet(extractBearerToken(), data);
  });

export const withdrawCustomerWalletFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { amountPesewas: number; momoNumber: string; momoNetwork: MomoNetwork }) => {
      z.object({
        amountPesewas: z.number().int().min(500).max(500_000),
        momoNumber: z.string().trim().min(9).max(20),
        momoNetwork: z.enum(["mtn", "telecel", "airteltigo"]),
      }).parse(data);
      return data;
    },
  )
  .handler(async ({ data }) => {
    const { withdrawCustomerWallet } = await import("./ops.server");
    return withdrawCustomerWallet(extractBearerToken(), data);
  });

export const reverseGeocodeCoordsFn = createServerFn({ method: "POST" })
  .inputValidator((data: { lat: number; lng: number }) => {
    z.object({
      lat: z.number().finite().min(-90).max(90),
      lng: z.number().finite().min(-180).max(180),
    }).parse(data);
    return data;
  })
  .handler(async ({ data }) => {
    const { reverseGeocodeCoords } = await import("./ops.server");
    return reverseGeocodeCoords(data);
  });
