import { PENDING_SPENT_TTL_MS } from '@/libs/spark-handler/constants';
import type { PreparedSparkSpend } from '@/libs/spark-handler';
import type { MyCoinModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import type { SparkSyncState } from './updateCoinSet';

export type PendingSpentCoinTag = {
  tag: string;
  txid: string;
  timestamp: number;
};

const db = new IndexedDBHelper();

export const activeTags = (entries: PendingSpentCoinTag[] = []) => {
  const now = Date.now();
  return entries.filter(entry => now - entry.timestamp < PENDING_SPENT_TTL_MS);
};

export const getActivePendingSpentTags = async (): Promise<
  PendingSpentCoinTag[]
> => {
  const pendingSpentCoinsTags = await db.readData<PendingSpentCoinTag[]>(
    DB_DATA_KEYS.pendingSpentCoinsTags,
  );
  return activeTags(pendingSpentCoinsTags);
};

// Other action tabs have their own send lock. Reserve before dispatch and
// recheck the confirmed rows in case sync already retired a reservation.
export const reserveSparkSpend = async (
  {
    selectedTags,
    walletId,
  }: Pick<PreparedSparkSpend, 'selectedTags' | 'walletId'>,
  txid: string,
) => {
  const tags = new Set(selectedTags);
  const timestamp = Date.now();
  await db.updateData<
    PendingSpentCoinTag[],
    [
      string | undefined,
      MyCoinModel[] | undefined,
      { tags: string[] } | undefined,
      SparkSyncState | undefined,
    ]
  >(
    DB_DATA_KEYS.pendingSpentCoinsTags,
    (entries, currentWallet, coins, spent, sync) => {
      const pending = activeTags(entries);
      const available = new Set(
        coins?.filter(coin => !coin.isUsed).map(coin => coin.tag),
      );
      if (
        currentWallet !== walletId ||
        sync?.pendingScan ||
        !tags.size ||
        tags.size !== selectedTags.length ||
        selectedTags.some(tag => !available.has(tag)) ||
        spent?.tags.some(tag => tags.has(tag)) ||
        pending.some(entry => tags.has(entry.tag))
      ) {
        throw new Error(
          'Spark inputs changed. Go back and prepare the payment again.',
        );
      }
      return [
        ...pending,
        ...selectedTags.map(tag => ({ tag, txid, timestamp })),
      ];
    },
    [
      DB_DATA_KEYS.walletId,
      DB_DATA_KEYS.myCoins,
      DB_DATA_KEYS.usedCoinsTags,
      DB_DATA_KEYS.sparkSync,
    ],
  );

  // A delayed rejection must not release a newer reservation.
  return () =>
    db.updateData<PendingSpentCoinTag[]>(
      DB_DATA_KEYS.pendingSpentCoinsTags,
      (entries = []) =>
        entries.filter(
          entry => entry.txid !== txid || entry.timestamp !== timestamp,
        ),
    );
};
