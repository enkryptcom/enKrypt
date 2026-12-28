import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { MyCoinModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { activeTags, PendingSpentCoinTag } from './markCoinsAsPendingSpent';
import type { SparkSyncState } from './updateCoinSet';

// txHash is the spending tx as the server sends it (base64, reversed bytes).
export type SyncedSparkCoin = MyCoinModel & {
  txHash?: string | null;
  // Keep the scan's independent spent flag while a tag also marks this coin.
  metadataUsed?: boolean;
};

const db = new IndexedDBHelper();

export const markCoinsAsUsed = async (walletId: string, resetId?: string) => {
  let updatedCoins: SyncedSparkCoin[] = [];
  let revision: string | undefined;
  // A scan in another tab must never be overwritten by stale spent flags.
  await db.updateMany(
    [
      DB_DATA_KEYS.walletId,
      DB_DATA_KEYS.resetId,
      DB_DATA_KEYS.sparkSync,
      DB_DATA_KEYS.myCoins,
      DB_DATA_KEYS.usedCoinsTags,
      DB_DATA_KEYS.pendingSpentCoinsTags,
    ],
    (
      wallet: string,
      reset: string | undefined,
      sync?: SparkSyncState,
      myCoins: SyncedSparkCoin[] = [],
      usedCoinsTags?: { tags: string[]; txHashes: [string, string][] },
      pending?: PendingSpentCoinTag[],
    ) => {
      if (wallet !== walletId || reset !== resetId || sync?.pendingScan)
        throw new Error('Spark wallet or sets changed before updating spends');
      if (!usedCoinsTags?.tags) throw new Error('Missing Spark spent tags');
      revision = sync?.revision;
      const coinsTagsSet = new Set(usedCoinsTags.tags);
      const txHashesMap = new Map(usedCoinsTags.txHashes || []);
      updatedCoins = myCoins.map(coin => {
        if (!coinsTagsSet.has(coin.tag)) {
          // A replacement tag list can detach a previously confirmed spend.
          if (!coin.txHash) return coin;
          return { ...coin, isUsed: !!coin.metadataUsed, txHash: null };
        }
        return {
          ...coin,
          metadataUsed: coin.txHash ? coin.metadataUsed : coin.isUsed,
          isUsed: true,
          txHash: txHashesMap.get(coin.tag) || null,
        };
      });

      return {
        [DB_DATA_KEYS.myCoins]: updatedCoins,
        [DB_DATA_KEYS.pendingSpentCoinsTags]: activeTags(pending).filter(
          entry => !coinsTagsSet.has(entry.tag),
        ),
      };
    },
  );
  return { coins: updatedCoins, revision };
};
