import ExtPay from "extpay";
import * as settings from "@/lib/storage";

/**
 * Background only. Payments go through ExtensionPay (Stripe underneath): a
 * one-time purchase, restorable on any browser with the email used to pay.
 * Register the extension at extensionpay.com under this id, with one $4.99
 * one-time plan.
 */
const EXTPAY_ID = (import.meta.env.WXT_EXTPAY_ID as string | undefined) || "pebble";

const extpay = () => ExtPay(EXTPAY_ID);

async function save(user: { paid: boolean; paidAt: Date | null; email: string | null }) {
  const current = await settings.license.getValue();
  if (current.source === "test") return;
  await settings.license.setValue({
    paid: user.paid,
    paidAt: user.paidAt?.getTime() ?? null,
    email: user.email,
    checkedAt: Date.now(),
  });
}

/** Asks the payment service again. Offline, the last answer stands. */
export async function refreshLicense(): Promise<settings.License> {
  const current = await settings.license.getValue();
  if (current.source === "test") return current;
  try {
    await save(await extpay().getUser());
  } catch {
    // Offline or the service is down: keep what we knew.
  }
  return settings.license.getValue();
}

/** Once, at the top of the background worker. */
export function startLicense() {
  const pay = extpay();
  pay.startBackground();
  pay.onPaid.addListener((user) => void save(user));
  void refreshLicense();
}

export const openPayment = () => extpay().openPaymentPage();
export const openRestore = () => extpay().openLoginPage();
