import {createHash} from "crypto";
import type {messaging} from "firebase-admin";

export const IOS_NSE_BADGE_STRATEGY = "nse-v1";
export const IOS_NSE_BADGE_MODE = "nse_v1";

export type PushTokenMetadata = {
  tokenHash?: unknown;
  platform?: unknown;
  badgeStrategy?: unknown;
  appVersion?: unknown;
};

export type PushRecipient = {
  allowsPushNotifications?: unknown;
  appVersion?: unknown;
  pushToken?: unknown;
  pushTokenMetadata?: PushTokenMetadata | null;
};

export const hashPushToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const iosNseBadgeRolloutEnabled = (): boolean =>
  process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED === "true";

export const isPushEnabled = (
  recipient: PushRecipient | null | undefined
): boolean => recipient?.allowsPushNotifications === true;

export function clearFailedPushRegistration<T extends PushRecipient>(
  current: T | null,
  attemptedToken: string
): T | undefined {
  if (!current || current.pushToken !== attemptedToken) return undefined;
  return {...current, pushToken: null, pushTokenMetadata: null};
}

export function supportsIosNseBadge(
  recipient: PushRecipient | null | undefined,
  token: string,
  rolloutEnabled = iosNseBadgeRolloutEnabled()
): boolean {
  if (!rolloutEnabled || !recipient || !token) return false;
  const metadata = recipient.pushTokenMetadata;
  return Boolean(
    metadata &&
      metadata.platform === "ios" &&
      metadata.badgeStrategy === IOS_NSE_BADGE_STRATEGY &&
      typeof metadata.tokenHash === "string" &&
      metadata.tokenHash === hashPushToken(token) &&
      typeof metadata.appVersion === "string" &&
      metadata.appVersion.length > 0 &&
      metadata.appVersion === recipient.appVersion
  );
}

function stringifyData(data?: Record<string, unknown>): Record<string, string> {
  const stringData: Record<string, string> = {};
  if (!data) return stringData;
  Object.entries(data).forEach(([key, value]) => {
    if (value !== null && value !== undefined) stringData[key] = String(value);
  });
  return stringData;
}

type BuildPushMessageInput = {
  token: string;
  recipient: PushRecipient | null | undefined;
  body: string;
  data?: Record<string, unknown>;
  rolloutEnabled?: boolean;
};

export function buildPushMessage({
  token,
  recipient,
  body,
  data,
  rolloutEnabled,
}: BuildPushMessageInput): messaging.Message {
  const stringData = stringifyData(data);
  const threadId = stringData.eventId || "default";
  const useNseBadge = supportsIosNseBadge(
    recipient,
    token,
    rolloutEnabled
  );

  const aps: Record<string, unknown> = {
    sound: "default",
    "content-available": 1,
    "thread-id": threadId,
  };
  if (useNseBadge) {
    aps["mutable-content"] = 1;
    stringData.iosBadgeMode = IOS_NSE_BADGE_MODE;
  }

  return {
    token,
    notification: {title: "Encurage", body},
    data: stringData,
    android: {
      priority: "high",
      collapseKey: threadId,
      notification: {sound: "default", channelId: "dose_reminders"},
    },
    apns: {
      headers: {"apns-priority": "10"},
      payload: {aps},
    },
  } as messaging.Message;
}
