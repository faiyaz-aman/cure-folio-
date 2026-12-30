/**
 * Browser-side Web Push helpers.
 *
 * The VAPID public key is fetched from `/api/push/public-key` at runtime rather
 * than read from a build-time `NEXT_PUBLIC_*` constant, so env changes take
 * effect without relying on inlining and the UI can surface configuration
 * errors accurately.
 */

export type BrowserNotificationPermission = NotificationPermission | "unsupported";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

function toBytes(value: BufferSource): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return new Uint8Array(value);
}

export async function fetchVapidPublicKey(): Promise<string> {
  try {
    const res = await fetch("/api/push/public-key", { cache: "no-store" });
    if (!res.ok) return "";
    const json = (await res.json().catch(() => ({}))) as { publicKey?: string };
    return typeof json.publicKey === "string" ? json.publicKey.trim() : "";
  } catch {
    return "";
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  const reg =
    (await navigator.serviceWorker.getRegistration().catch(() => undefined)) ??
    (await navigator.serviceWorker.getRegistration("/").catch(() => undefined));
  if (!reg) return null;
  return reg.pushManager.getSubscription();
}

/**
 * True only when this browser both has notification permission and an active
 * push subscription, so UI state is restored correctly after reload/navigation.
 */
export async function isWebPushEnabledInThisBrowser(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== "granted") return false;
  const sub = await getExistingPushSubscription();
  return Boolean(sub);
}

export async function enableWebPush(): Promise<PushSubscription> {
  if (!isPushSupported()) {
    throw new Error("This browser does not support Web Push notifications.");
  }

  const publicKey = await fetchVapidPublicKey();
  if (!publicKey) {
    throw new Error(
      "Web Push is not configured on the server (VAPID public key missing).",
    );
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission === "denied") {
    throw new Error(
      "Notifications are blocked for this site. Allow them in your browser settings and try again.",
    );
  }
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted.");
  }

  await navigator.serviceWorker.register("/sw.js");
  const reg = await navigator.serviceWorker.ready;

  let subscription = await reg.pushManager.getSubscription();
  if (subscription?.options.applicationServerKey) {
    const actual = toBytes(subscription.options.applicationServerKey);
    const expected = urlBase64ToUint8Array(publicKey);
    const sameKey =
      actual.length === expected.length &&
      actual.every((byte, index) => byte === expected[index]);
    if (!sameKey) {
      // VAPID key rotated: the old subscription cannot be used with the new key.
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
  }

  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const res = await fetch("/api/push/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? "Failed to register push subscription.");
  }

  return subscription;
}

export async function disableWebPush(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return;
  }
  const reg =
    (await navigator.serviceWorker.getRegistration().catch(() => undefined)) ??
    (await navigator.serviceWorker.getRegistration("/").catch(() => undefined));
  const subscription = await reg?.pushManager.getSubscription();
  if (!subscription) return;

  try {
    await fetch("/api/push/subscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: subscription.endpoint }),
    });
  } finally {
    await subscription.unsubscribe().catch(() => false);
  }
}
