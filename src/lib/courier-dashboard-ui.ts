import type { CourierLivenessStatus } from "./ops-types";

export type CourierStepState = "done" | "current" | "locked";

export type CourierOnboardingStep = {
  id: "profile" | "approval" | "bond";
  label: string;
  caption: string;
  state: CourierStepState;
};

export function getCourierOnboardingSteps(params: {
  profileCompleted: boolean;
  livenessStatus: CourierLivenessStatus | undefined;
  courierStatus: string | undefined;
  bondSatisfied: boolean;
}): {
  allReady: boolean;
  steps: CourierOnboardingStep[];
  nextAction: "complete_profile" | "await_admin" | "deposit_bond" | "ready";
} {
  const isApproved = params.courierStatus === "active";
  const profileDone = params.profileCompleted || isApproved;
  const approvalDone = isApproved;
  const bondDone = approvalDone && params.bondSatisfied;

  const steps: CourierOnboardingStep[] = [
    {
      id: "profile",
      label: "Profile & ID",
      caption: profileDone ? "Submitted" : "Add Ghana Card",
      state: profileDone ? "done" : "current",
    },
    {
      id: "approval",
      label: "Admin Approval",
      caption: approvalDone ? "Approved" : profileDone ? "NIA review" : "Locked",
      state: approvalDone ? "done" : profileDone ? "current" : "locked",
    },
    {
      id: "bond",
      label: "Security Bond",
      caption: bondDone ? "Funded" : approvalDone ? "Deposit now" : "After approval",
      state: bondDone ? "done" : approvalDone ? "current" : "locked",
    },
  ];

  const nextAction = !profileDone
    ? "complete_profile"
    : !approvalDone
      ? "await_admin"
      : !bondDone
        ? "deposit_bond"
        : "ready";

  return {
    allReady: nextAction === "ready",
    steps,
    nextAction,
  };
}

export type DeliveryTimelineInfo = {
  stageIndex: 0 | 1 | 2 | 3;
  progressPct: number;
  badgeLabel: string;
  centerTag: string;
  tone: "available" | "active" | "at_drop" | "delivered" | "locked";
};

export function getDeliveryTimelineStage(params: {
  assignedCourierId: string | null;
  liveStatus: string;
  state: "pending" | "delivered" | "locked" | "noshow";
}): DeliveryTimelineInfo {
  if (params.state === "locked") {
    return {
      stageIndex: 2,
      progressPct: 78,
      badgeLabel: "Locked",
      centerTag: "Handover locked",
      tone: "locked",
    };
  }
  if (params.state === "delivered" || params.liveStatus === "delivered") {
    return {
      stageIndex: 3,
      progressPct: 100,
      badgeLabel: "Delivered",
      centerTag: "Delivered",
      tone: "delivered",
    };
  }
  if (!params.assignedCourierId) {
    return {
      stageIndex: 0,
      progressPct: 16,
      badgeLabel: "Available",
      centerTag: "Ready to claim",
      tone: "available",
    };
  }
  if (params.liveStatus === "at_gate") {
    return {
      stageIndex: 2,
      progressPct: 82,
      badgeLabel: "At drop",
      centerTag: "At drop",
      tone: "at_drop",
    };
  }
  if (params.liveStatus === "picked_up") {
    return {
      stageIndex: 2,
      progressPct: 58,
      badgeLabel: "In transit",
      centerTag: "On the way",
      tone: "active",
    };
  }
  return {
    stageIndex: 1,
    progressPct: 34,
    badgeLabel: "Pickup",
    centerTag: "Head to kitchen",
    tone: "active",
  };
}

export function filterCourierRuns<
  T extends {
    orderNumber: string;
    vendorName: string;
    customerName: string;
    dropPoint: string;
    liveStatus: string;
    state: "pending" | "delivered" | "locked" | "noshow";
    assignedCourierId: string | null;
  },
>(
  orders: T[],
  options: {
    filter: "all" | "alerts" | "mine" | "delivered";
    query: string;
    accountId: string | undefined;
  },
): T[] {
  const q = options.query.trim().toLowerCase();
  const isClaimable = (o: T) =>
    !o.assignedCourierId &&
    (o.liveStatus === "placed" ||
      o.liveStatus === "accepted" ||
      o.liveStatus === "preparing" ||
      o.liveStatus === "ready");
  return orders.filter((o) => {
    const matchesTab =
      options.filter === "alerts"
        ? isClaimable(o)
        : options.filter === "mine"
          ? o.state === "pending" && o.assignedCourierId === options.accountId
          : options.filter === "delivered"
            ? o.state === "delivered"
            : Boolean(o.assignedCourierId) || isClaimable(o);
    if (!matchesTab) return false;
    if (!q) return true;
    return (
      o.orderNumber.toLowerCase().includes(q) ||
      o.vendorName.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.dropPoint.toLowerCase().includes(q)
    );
  });
}

export function computeBondCoverage(params: {
  bondPostedPesewas: number;
  requiredBondPesewas: number;
  serviceChargePerDropPesewas: number;
}): {
  progressPct: number;
  dropsCovered: number;
  shortfallPesewas: number;
  funded: boolean;
} {
  const posted = Math.max(0, Math.round(params.bondPostedPesewas));
  const required = Math.max(100, Math.round(params.requiredBondPesewas));
  const charge = Math.max(1, Math.round(params.serviceChargePerDropPesewas));
  const shortfallPesewas = Math.max(0, required - posted);
  const progressPct = Math.min(100, Math.round((posted / required) * 100));
  const dropsCovered = Math.floor(posted / charge);
  return {
    progressPct,
    dropsCovered,
    shortfallPesewas,
    funded: shortfallPesewas === 0 && posted >= charge,
  };
}

export function getCourierFirstName(fullName: string | null | undefined): string {
  const cleaned = (fullName ?? "").trim();
  if (!cleaned) return "Courier";
  return cleaned.split(/\s+/)[0] || "Courier";
}
