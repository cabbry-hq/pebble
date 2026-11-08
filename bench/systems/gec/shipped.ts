/** The GEC tagger with the thresholds it ships (see checker.ts). */
import { gecChecker } from "./checker";

export default (folder?: string) => gecChecker(folder, 1);
