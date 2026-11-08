/**
 * The GEC tagger at the stricter setting its report names before this benchmark existed:
 * "if they feel noisy, set k to about 0.4" (see checker.ts). Fixed here, never tuned on
 * the benchmark's sets.
 */
import { gecChecker } from "./checker";

export default (folder?: string) => gecChecker(folder, 0.4);
