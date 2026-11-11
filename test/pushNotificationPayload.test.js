const test = require("node:test");
const assert = require("node:assert/strict");
const {
  buildPushMessage,
  clearFailedPushRegistration,
  hashPushToken,
  isPushEnabled,
  supportsIosNseBadge,
} = require("../lib/pushNotificationPayload");

const token = "fixture-token-not-a-real-fcm-token";
const appVersion = "2.6.3";
const capableRecipient = {
  allowsPushNotifications: true,
  appVersion,
  pushTokenMetadata: {
    tokenHash: hashPushToken(token),
    platform: "ios",
    badgeStrategy: "nse-v1",
    appVersion,
  },
};

test("keeps the legacy payload unchanged when the rollout is disabled", () => {
  const message = buildPushMessage({
    token,
    recipient: capableRecipient,
    body: "Reminder",
    data: {childId: "child", eventId: "event", optional: null},
    rolloutEnabled: false,
  });
  assert.deepEqual(message, {
    token,
    notification: {title: "Encurage", body: "Reminder"},
    data: {childId: "child", eventId: "event"},
    android: {
      priority: "high",
      collapseKey: "event",
      notification: {sound: "default", channelId: "dose_reminders"},
    },
    apns: {
      headers: {"apns-priority": "10"},
      payload: {
        aps: {
          sound: "default",
          "content-available": 1,
          "thread-id": "event",
        },
      },
    },
  });
});

test("adds the NSE contract only for the matching token-bound capability", () => {
  const message = buildPushMessage({
    token,
    recipient: capableRecipient,
    body: "Reminder",
    data: {childId: "child", eventId: "event", screen: "PrimarySchedule"},
    rolloutEnabled: true,
  });
  assert.equal(message.data.iosBadgeMode, "nse_v1");
  assert.equal(message.apns.payload.aps["mutable-content"], 1);
  assert.equal(message.data.childId, "child");
  assert.equal(message.data.eventId, "event");
  assert.equal(message.data.screen, "PrimarySchedule");
  assert.equal(message.android.collapseKey, "event");
});

test("rejects stale, Android, and app-version-mismatched metadata", () => {
  const variants = [
    {...capableRecipient, pushTokenMetadata: {...capableRecipient.pushTokenMetadata, tokenHash: hashPushToken("stale")}},
    {...capableRecipient, pushTokenMetadata: {...capableRecipient.pushTokenMetadata, platform: "android"}},
    {...capableRecipient, pushTokenMetadata: {...capableRecipient.pushTokenMetadata, appVersion: "old"}},
    {...capableRecipient, appVersion: "new"},
  ];
  variants.forEach((recipient) => {
    assert.equal(supportsIosNseBadge(recipient, token, true), false);
    const message = buildPushMessage({
      token,
      recipient,
      body: "Reminder",
      data: {eventId: "event"},
      rolloutEnabled: true,
    });
    assert.equal(message.data.iosBadgeMode, undefined);
    assert.equal(message.apns.payload.aps["mutable-content"], undefined);
  });
});

test("requires an explicit notification opt-in", () => {
  assert.equal(isPushEnabled(capableRecipient), true);
  assert.equal(isPushEnabled({...capableRecipient, allowsPushNotifications: false}), false);
  assert.equal(isPushEnabled({...capableRecipient, allowsPushNotifications: undefined}), false);
});

test("clears only the token registration that actually failed", () => {
  const failed = {
    pushToken: token,
    pushTokenMetadata: capableRecipient.pushTokenMetadata,
    allowsPushNotifications: true,
  };
  assert.deepEqual(clearFailedPushRegistration(failed, token), {
    pushToken: null,
    pushTokenMetadata: null,
    allowsPushNotifications: true,
  });
  assert.equal(
    clearFailedPushRegistration({...failed, pushToken: "rotated-token"}, token),
    undefined
  );
  assert.equal(clearFailedPushRegistration(null, token), undefined);
});

test("the environment rollout gate is opt-in and exact", () => {
  const previous = process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED;
  delete process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED;
  assert.equal(supportsIosNseBadge(capableRecipient, token), false);
  process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED = "TRUE";
  assert.equal(supportsIosNseBadge(capableRecipient, token), false);
  process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED = "true";
  assert.equal(supportsIosNseBadge(capableRecipient, token), true);
  if (previous === undefined) delete process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED;
  else process.env.ENCURAGE_IOS_NSE_BADGE_ENABLED = previous;
});

test("preserves V2 checkpoint routing data and caregiver routes", () => {
  const checkpointMessage = buildPushMessage({
    token,
    recipient: capableRecipient,
    body: "Reminder",
    data: {
      childId: "child-b",
      eventId: "event-b",
      screen: "EpisodeSchedule",
      checkpointKey: "as_needed:event-b:123:2",
    },
    rolloutEnabled: true,
  });
  assert.equal(checkpointMessage.data.checkpointKey, "as_needed:event-b:123:2");
  assert.equal(checkpointMessage.data.screen, "EpisodeSchedule");

  const caregiverMessage = buildPushMessage({
    token,
    recipient: capableRecipient,
    body: "Invitation accepted",
    data: {screen: "Caregivers"},
    rolloutEnabled: true,
  });
  assert.equal(caregiverMessage.data.screen, "Caregivers");
  assert.equal(caregiverMessage.android.collapseKey, "default");
  assert.equal(caregiverMessage.apns.payload.aps["thread-id"], "default");
});
