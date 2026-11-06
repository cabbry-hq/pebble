// ExtensionPay's success page posts here after a purchase; the library's own
// listener (registered on import) passes it to the background, which turns Pro
// on. ExtPay also checks the manifest for exactly this entry before onPaid works.
import "extpay";

export default defineContentScript({
  matches: ["https://extensionpay.com/*"],
  runAt: "document_start",
  main() {},
});
