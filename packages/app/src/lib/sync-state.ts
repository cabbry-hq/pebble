import * as settings from "@/lib/storage";

/** The browser sync's last exchange, shown on the Backup page (the extension only: desktop has no sync). */
export interface SyncState {
  /** Epoch ms of the last successful exchange. */
  at?: number;
  error?: string;
}
export const syncState = settings.storageItem<SyncState>("local:syncState", {});
