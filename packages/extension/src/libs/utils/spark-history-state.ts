import { PENDING_SPENT_TTL_MS } from '@/libs/spark-handler/constants';
import BrowserStorage from '@/libs/common/browser-storage';
import { Activity, ActivityStatus, ActivityType } from '@/types/activity';
import { InternalStorageNamespace } from '@/types/provider';
import {
  getSparkHistoryOptions,
  isCurrentSparkHistory,
  withSparkHistoryLock,
  type SparkHistoryOptions,
} from './spark-history';

export const MAX_SPARK_ACTIVITIES = 500;

// Keep unknown block times hidden. Order undated rows locally so new receipts
// survive the history limit even when older rows have known block times.
type SparkActivity = Activity & { sparkSeenAt?: number };
type StoredHistory = {
  activity: SparkActivity[];
  synced: Record<string, string>;
};
type ActivityTime = Pick<SparkActivity, 'timestamp' | 'sparkSeenAt'>;
export const newestFirst = (a: ActivityTime, b: ActivityTime) =>
  (b.timestamp || b.sparkSeenAt || 0) - (a.timestamp || a.sparkSeenAt || 0);

const recentActivities = (
  rows: SparkActivity[],
  synced: Record<string, string>,
) => {
  if (rows.length <= MAX_SPARK_ACTIVITIES) return rows.sort(newestFirst);
  // The first scan can discover hundreds of undated receipts at once. Keep
  // pending sends while their inputs are reserved, then apply normal ordering.
  const cutoff = Date.now() - PENDING_SPENT_TTL_MS;
  const pending = (row: SparkActivity) =>
    Number(row.status === ActivityStatus.pending && row.timestamp > cutoff);
  // A local payment can confirm in the same scan as older receipts. Use
  // observation order for retention without changing its displayed date.
  const observed = (row: SparkActivity) => row.sparkSeenAt || row.timestamp;
  rows.sort(
    (a, b) =>
      pending(b) - pending(a) ||
      observed(b) - observed(a) ||
      b.timestamp - a.timestamp,
  );
  const visible = rows.slice(0, MAX_SPARK_ACTIVITIES).sort(newestFirst);
  // A scan cannot recover a local recipient or the amount excluding fees.
  // Keep the latest 500 local sends independently of the visible cache.
  const local = (row: SparkActivity) =>
    row.transactionHash &&
    !row.isIncoming &&
    row.type === ActivityType.transaction &&
    !(row.transactionHash in synced);
  const slots = MAX_SPARK_ACTIVITIES - visible.filter(local).length;
  return visible.concat(
    rows.slice(MAX_SPARK_ACTIVITIES).filter(local).slice(0, slots),
  );
};

// Storage replaces the entire namespace, so all action tabs and wallets
// must serialize their read-modify-write operations on the same lock.
const writeHistory = (
  options: SparkHistoryOptions,
  write: () => Promise<void>,
) =>
  withSparkHistoryLock(async () => {
    if (await isCurrentSparkHistory(options)) await write();
  });

/**
 * Private (Spark) history, kept in its own storage instead of the shared
 * ActivityState one. The explorer cannot see Spark sends, so this list is
 * their only record: writes to other accounts' history must never touch it,
 * and pending entries are not dropped after a while like account ones are.
 */
class SparkHistoryState {
  #storage: BrowserStorage;
  #legacyStorage: BrowserStorage;

  constructor() {
    this.#storage = new BrowserStorage(
      InternalStorageNamespace.sparkActivityState,
    );
    this.#legacyStorage = new BrowserStorage(
      InternalStorageNamespace.activityState,
    );
  }

  getActivityId(options: SparkHistoryOptions) {
    return `${options.address.toLowerCase()}-${options.network}`;
  }

  async addActivities(
    activity: Activity[],
    options: SparkHistoryOptions,
  ): Promise<void> {
    return writeHistory(options, async () => {
      const { activity: activities, synced } =
        await this.getStoredHistory(options);
      // A sync later reports the same tx with less detail ("Hidden" address,
      // coin value); keep what the send page saved and take only the status.
      const newActivities = activity.filter(newAct => {
        if (!newAct.transactionHash) return true;
        const existing = activities.find(
          act => act.transactionHash === newAct.transactionHash,
        );
        // The scan may have confirmed before the broadcast reply arrived.
        // Keep its status but replace the reconstructed payment details.
        if (newAct.transactionHash in synced) {
          delete synced[newAct.transactionHash];
          if (!existing) return true;
          Object.assign(existing, newAct, { status: existing.status });
          return false;
        }
        if (!existing) return true;
        existing.status = newAct.status;
        return false;
      });
      await this.#setActivities(
        recentActivities(activities.concat(newActivities), synced),
        synced,
        options,
      );
    });
  }

  // Older send pages stored the recipient under the sending Spark address.
  // Copy those rows without deleting the original or replacing newer sends.
  async importLegacySends(
    address: string,
    options: SparkHistoryOptions,
  ): Promise<void> {
    const id = this.getActivityId({ ...options, address });
    const legacy: Record<string, Activity[]> | null =
      await this.#legacyStorage.get(id);
    const sends = (legacy?.activity ?? []).filter(
      a => a.type === ActivityType.transaction,
    );
    // Intermediate releases used one shared key without a wallet ID.
    // A send's source address proves which current account it belongs to.
    const shared = getSparkHistoryOptions(options.network);
    if (shared.address !== options.address) {
      const { activity: rows, synced: signatures } =
        await this.getStoredHistory(shared);
      sends.unshift(
        ...rows.filter(
          a =>
            a.type === ActivityType.transaction &&
            a.from === address &&
            !(a.transactionHash in signatures),
        ),
      );
    }
    if (!sends.length) return;

    return writeHistory(options, async () => {
      const { activity: activities, synced } =
        await this.getStoredHistory(options);
      let changed = false;
      for (const send of sends) {
        const hash = send.transactionHash;
        const existing = activities.find(
          a =>
            a.transactionHash === hash &&
            (hash ||
              (a.timestamp === send.timestamp &&
                a.to === send.to &&
                a.value === send.value)),
        );
        if (existing) {
          if (
            !(hash in synced) &&
            existing.type !== ActivityType.spark_transaction
          )
            continue;
          const status = existing.status;
          // Keep the net debit for a self-send already corrected by sync.
          const value = send.isIncoming ? existing.value : send.value;
          Object.assign(existing, send, { status, value, isIncoming: false });
        } else {
          activities.push(send);
        }
        delete synced[hash];
        changed = true;
      }
      if (!changed) return;
      await this.#setActivities(
        recentActivities(activities, synced),
        synced,
        options,
      );
    });
  }

  // Keep recipients recorded by the send page when refreshing the status.
  async upsertSyncedActivities(
    activity: Activity[],
    signatures: Record<string, string>,
    options: SparkHistoryOptions,
    detached: ReadonlySet<string> = new Set(),
    selfSends: ReadonlySet<string> = new Set(),
    detailsOnly = false,
  ): Promise<void> {
    return writeHistory(options, async () => {
      const { activity: saved, synced } = await this.getStoredHistory(options);
      // Rows saved by the send page have no sync signature. Preserve those
      // even if the transaction disappears from the chain.
      const activities = saved.filter(row => {
        if (!detached.has(row.transactionHash)) return true;
        if (row.transactionHash in synced) return false;
        if (row.status === ActivityStatus.success)
          row.status = ActivityStatus.dropped;
        return true;
      });
      for (const hash of detached) delete synced[hash];
      const indexByHash = new Map(
        activities.map((act, idx) => [act.transactionHash, idx]),
      );
      const added: Activity[] = [];
      const seenAt = Date.now();

      activity.forEach((newAct: SparkActivity) => {
        const hash = newAct.transactionHash;
        const idx = indexByHash.get(hash);
        const existing = idx === undefined ? undefined : activities[idx];
        // Another tab may have replaced or removed this row during the RPC.
        if (
          detailsOnly &&
          (!existing || existing.timestamp || synced[hash] !== signatures[hash])
        )
          return;
        // An evicted row restored after a reorg is older than the retained
        // rows. Don't stamp it with the time of this scan.
        if (!existing && hash in synced && synced[hash] === signatures[hash]) {
          activities.push(newAct);
          return;
        }
        if (!newAct.timestamp) {
          newAct = { ...newAct, sparkSeenAt: existing?.sparkSeenAt ?? seenAt };
        }
        if (!existing || idx === undefined) {
          added.push(newAct);
          synced[hash] = signatures[hash] ?? '';
          return;
        }
        const isSyncRow =
          existing.type === ActivityType.spark_transaction || hash in synced;
        if (!isSyncRow) {
          if (
            existing.status === ActivityStatus.pending &&
            newAct.status === ActivityStatus.success
          )
            existing.sparkSeenAt = seenAt;
          existing.status = newAct.status;
          // Older self-sends include receipts and transfers between this
          // wallet's own addresses. Both cost only the net debit.
          if (
            (existing.isIncoming || selfSends.has(hash)) &&
            !newAct.isIncoming
          ) {
            existing.isIncoming = false;
            existing.value = newAct.value;
          }
          return;
        }
        activities[idx] = newAct;
        synced[hash] = signatures[hash] ?? '';
      });

      await this.#setActivities(
        recentActivities(added.concat(activities), synced),
        synced,
        options,
      );
    });
  }

  async getSyncedSignatures(options: SparkHistoryOptions) {
    return (await this.getStoredHistory(options)).synced;
  }

  async updateActivity(
    activity: Activity,
    options: SparkHistoryOptions,
  ): Promise<void> {
    if (!activity.transactionHash) return;
    return writeHistory(options, async () => {
      const { activity: activities, synced } =
        await this.getStoredHistory(options);
      const updated = activities.map(act =>
        act.transactionHash === activity.transactionHash ? activity : act,
      );
      await this.#setActivities(updated, synced, options);
    });
  }

  async getAllActivities(
    options: SparkHistoryOptions,
  ): Promise<SparkActivity[]> {
    return (await this.getStoredHistory(options)).activity.slice(
      0,
      MAX_SPARK_ACTIVITIES,
    );
  }

  // Earlier versions stored signatures separately, including entries past
  // the display limit. Prefer the combined record even when synced is empty.
  async getStoredHistory(options: SparkHistoryOptions): Promise<StoredHistory> {
    const id = this.getActivityId(options);
    const saved: Partial<StoredHistory> | null =
      (await this.#storage.get(id)) ?? (await this.#legacyStorage.get(id));
    return {
      activity: saved?.activity ?? [],
      synced:
        saved?.synced ??
        (await this.#storage.get(id + '-synced'))?.synced ??
        {},
    };
  }

  // A signature marks a row as recoverable from the chain. Commit both
  // together so an interrupted save cannot misclassify a local payment.
  async #setActivities(
    activity: SparkActivity[],
    synced: Record<string, string>,
    options: SparkHistoryOptions,
  ): Promise<void> {
    await this.#storage.set(this.getActivityId(options), { activity, synced });
  }
}

export default SparkHistoryState;
