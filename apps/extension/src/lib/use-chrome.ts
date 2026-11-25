import { setHost } from "@/lib/host";
import { chromeHost } from "./chrome-host";

// Imported first by every entrypoint, so the host is set before any shared module runs.
setHost(chromeHost);
