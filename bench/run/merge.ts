/** Harper and a model merged as the extension merges them (`mergeGrammar`), item by item. */
import { mergeGrammar } from "@/lib/marks/model/checker";
import { fromFlag, toFlag } from "./flags";
import type { Flag, Output } from "./types";

const side = (harper: Flag[], model: Flag[]) => mergeGrammar(harper.map(fromFlag), model.map(fromFlag)).map(toFlag);

export function mergeOutputs(harper: Output[], model: Output[]): Output[] {
  const byId = new Map(model.map((o) => [o.id, o]));
  return harper.map((h) => {
    const m = byId.get(h.id);
    if (!m) throw new Error(`merge: ${h.id} has no model output`);
    const o: Output = { id: h.id, error: side(h.error, m.error) };
    if (h.clean && m.clean) o.clean = side(h.clean, m.clean);
    return o;
  });
}
