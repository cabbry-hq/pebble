import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";

export { FREE_LIMITS, PRICE, PRO_PITCH, type ProFeature } from "./plan";

/** True once Pro is bought. `undefined` until storage answers. */
export function usePro(): boolean | undefined {
  const [license] = useStored(settings.license);
  return license?.paid;
}

export async function isPro(): Promise<boolean> {
  return (await settings.license.getValue()).paid;
}
