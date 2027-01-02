export type SlideDirection = -1 | 0 | 1;

export type NavGroup = "customer" | "admin" | "courier" | "vendor" | "other";

export interface NavPosition {
  group: NavGroup;
  index: number;
  routeKey: string;
  transitionKey: string;
}

export const MOBILE_TAB_SPRING = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.82,
} as const;

export const MOBILE_PAGE_TRANSITION_MS = 240;
export const MOBILE_PAGE_TRANSITION_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
export const MOBILE_PAGE_SLIDE_OFFSET_PX = 24;

const ADMIN_TAB_ORDER: Record<string, number> = {
  board: 0,
  dispatch: 1,
  handover: 2,
  vendors: 2.2,
  couriers: 2.4,
  approvals: 2.6,
  marketing: 3,
  ledger: 4,
  tickets: 4.2,
  deletions: 4.4,
  audit: 4.6,
  settings: 5,
};

const COURIER_TAB_ORDER: Record<string, number> = {
  runs: 0,
  alerts: 1,
  wallet: 2,
  profile: 3,
};

const VENDOR_TAB_ORDER: Record<string, number> = {
  orders: 0,
  menu: 1,
  statements: 2,
  audit: 3,
  profile: 4,
};

export function getNavPosition(input: {
  path: string;
  adminTab: string;
  courierTab: string;
  vendorTab: string;
}): NavPosition {
  const { path, adminTab, courierTab, vendorTab } = input;

  if (path.startsWith("/admin")) {
    const index = ADMIN_TAB_ORDER[adminTab] ?? 0;
    return {
      group: "admin",
      index,
      routeKey: "/admin",
      transitionKey: `/admin:${adminTab}`,
    };
  }

  if (path.startsWith("/courier")) {
    const index = COURIER_TAB_ORDER[courierTab] ?? 0;
    return {
      group: "courier",
      index,
      routeKey: "/courier",
      transitionKey: `/courier:${courierTab}`,
    };
  }

  if (path.startsWith("/vendor") && !path.startsWith("/vendors/")) {
    const index = VENDOR_TAB_ORDER[vendorTab] ?? 0;
    return {
      group: "vendor",
      index,
      routeKey: "/vendor",
      transitionKey: `/vendor:${vendorTab}`,
    };
  }

  if (path === "/") {
    return {
      group: "customer",
      index: 0,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/vendors/")) {
    return {
      group: "customer",
      index: 0.5,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/orders")) {
    return {
      group: "customer",
      index: 1,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/history")) {
    return {
      group: "customer",
      index: 2,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/wallet")) {
    return {
      group: "customer",
      index: 3,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/checkout")) {
    return {
      group: "customer",
      index: 3.5,
      routeKey: path,
      transitionKey: path,
    };
  }

  if (path.startsWith("/account")) {
    return {
      group: "customer",
      index: 4,
      routeKey: path,
      transitionKey: path,
    };
  }

  return {
    group: "other",
    index: 0,
    routeKey: path,
    transitionKey: path,
  };
}

export function getSlideDirection(
  prev: NavPosition | null | undefined,
  next: NavPosition,
): SlideDirection {
  if (!prev) return 0;
  if (prev.transitionKey === next.transitionKey) return 0;
  if (prev.group !== next.group || next.group === "other") return 0;
  if (next.index > prev.index) return 1;
  if (next.index < prev.index) return -1;
  return 0;
}

export function getPageSlideKeyframes(direction: SlideDirection): Keyframe[] {
  if (direction === 0) {
    return [
      { opacity: 0.84, transform: "translate3d(0, 8px, 0)" },
      { opacity: 1, transform: "translate3d(0, 0, 0)" },
    ];
  }
  const offset = direction * MOBILE_PAGE_SLIDE_OFFSET_PX;
  return [
    { opacity: 0.72, transform: `translate3d(${offset}px, 0, 0)` },
    { opacity: 1, transform: "translate3d(0, 0, 0)" },
  ];
}
