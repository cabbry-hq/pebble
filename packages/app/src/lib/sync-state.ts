import * as settings from "@/lib/storage";

/** Sync's last exchange (lib/sync/engine.ts), shown on the Backup page. */
export interface SyncState {
  /** Epoch ms of the last successful exchange. */
  at?: number;
  error?: string;
}
export const syncState = settings.storageItem<SyncState>("local:syncState", {});
