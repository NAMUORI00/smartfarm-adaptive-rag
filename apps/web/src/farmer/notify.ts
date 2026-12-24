/**
 * Browser notifications for this device. Some browsers have none (a phone
 * browser tab often), a denied permission can only be changed in the browser's
 * site settings, and Android Chrome shows them only through a service worker.
 */
export type NotifySupport = "unsupported" | "default" | "granted" | "denied";

export function notifySupport(): NotifySupport {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/** Whether notifications are turned on for this device (the settings switch). */
export function notifyOn(): boolean {
  try { return localStorage.getItem("farmer.notify") === "true"; } catch { return false; }
}

/** Shows one notification and says whether the browser took it; one that refuses never breaks the page. */
export async function showNotification(title: string, body: string, tag = "farmer-brief"): Promise<boolean> {
  if (notifySupport() !== "granted") return false;
  const options = { body, tag };
  try {
    const shown = new Notification(title, options);
    shown.onclick = () => { window.focus(); shown.close(); };
    return true;
  } catch {
    // "Illegal constructor" on Android: only a registered service worker may show it.
    const worker = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
    return worker ? worker.showNotification(title, options).then(() => true, () => false) : false;
  }
}
