export type CustomerOrderNotificationStatus =
  "preparing" | "ready" | "picked_up" | "at_gate" | "delivered";

export function shouldUsePushFirstWithSmsFallback(
  status: CustomerOrderNotificationStatus,
): boolean {
  return status === "picked_up" || status === "at_gate";
}

export function isPushNotificationDelivered(
  pushRes: { channel: string; sentCount: number } | null | undefined,
): boolean {
  return Boolean(pushRes && pushRes.channel === "web_push" && pushRes.sentCount > 0);
}

export function shouldSendSmsFallback(input: {
  pushFirst: boolean;
  pushDelivered: boolean;
  hasTargetPhone: boolean;
}): boolean {
  if (!input.hasTargetPhone) return false;
  if (!input.pushFirst) return true;
  return !input.pushDelivered;
}
