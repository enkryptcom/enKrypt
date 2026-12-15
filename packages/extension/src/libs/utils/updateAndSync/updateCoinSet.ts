import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { BaseFiroWallet } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';
import type { AnonymitySetMetaModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { getSetsFromDb } from '@/libs/utils/updateAndSync/getSetsFromDb';
import { syncTagsOnce } from '@/libs/utils/updateAndSync/updateTagsSet';

export type StoredAnonymitySet = {
  coins: string[][];
  blockHash: string;
  setHash: string;
};

export type StoredCoin = {
  coin: string[];
  setId?: number;
  tag?: string;
};

export type CoinSetUpdateResult = {
  setId: number;
  blockHash: string;
  setHash: string;
  newCoins: string[][];
  containsMyCoins: boolean;
  matchedCoins: string[][];
};

export type CoinSetSyncOptions = {
  intervalMs?: number;
  onUpdate?: (results: CoinSetUpdateResult[]) => void | Promise<void>;
  onMyCoinDetected?: (result: CoinSetUpdateResult) => void;
  onError?: (error: unknown) => void;
  onComplete?: () => void;
};

const wallet = new BaseFiroWallet();
const db = new IndexedDBHelper();

const getMyCoinHashes = async (): Promise<Set<string>> => {
  try {
    const myCoins = await db.readData<StoredCoin[]>(DB_DATA_KEYS.myCoins);
    if (!Array.isArray(myCoins)) {
      return new Set();
    }
    return new Set(
      myCoins
        .map(entry => entry?.coin?.[0])
        .filter(
          (hash): hash is string => typeof hash === 'string' && hash.length > 0,
        ),
    );
  } catch (error) {
    console.warn(
      'updateCoinSet:getMyCoinHashes',
      'Failed to read myCoins',
      error,
    );
    return new Set();
  }
};

const fetchNewCoinsForSet = async (
  setId: number,
  meta: AnonymitySetMetaModel,
  localSet: StoredAnonymitySet | undefined,
): Promise<{ coins: string[][]; isFullReplacement: boolean }> => {
  const localCoinsCount = localSet?.coins?.length ?? 0;

  console.debug('===>>>localCoinsCount', localCoinsCount);

  console.debug('===>>>Meta for set', meta, localCoinsCount);

  if (!localSet || meta.size <= localCoinsCount) {
    const [firstChunk, secondChunk] = await Promise.all([
      wallet.fetchAnonymitySetSector(
        setId,
        meta.blockHash,
        0,
        Math.floor(meta.size / 2),
      ),
      wallet.fetchAnonymitySetSector(
        setId,
        meta.blockHash,
        Math.floor(meta.size / 2),
        meta.size,
      ),
    ]);
    const coins = [...firstChunk.coins, ...secondChunk.coins];
    return { coins, isFullReplacement: true };
  }

  const sector = await wallet.fetchAnonymitySetSector(
    setId,
    meta.blockHash,
    0,
    meta.size - localCoinsCount,
  );

  const coins = sector.coins ?? [];
  return { coins, isFullReplacement: false };
};

export const syncCoinSetsOnce = async (): Promise<CoinSetUpdateResult[]> => {
  const [remoteMetas, localSets, myCoinHashes] = await Promise.all([
    wallet.getAllSparkAnonymitySetMeta(),
    getSetsFromDb(),
    getMyCoinHashes(),
    syncTagsOnce(),
  ]);

  if (!Array.isArray(remoteMetas) || remoteMetas.length === 0) {
    return [];
  }

  const updatesList = await Promise.all(
    remoteMetas.map(async (remoteMeta, index) => {
      const setId = index + 1;
      const localSet = localSets[index];

      const hasLocalSet = Boolean(localSet);
      const localCoinCount = localSet?.coins?.length ?? 0;

      if (hasLocalSet) {
        const hashesMatch = remoteMeta.setHash === localSet!.setHash;
        const sizesMatch = remoteMeta.size === localCoinCount;

        if (hashesMatch && sizesMatch) {
          return null;
        }
      }

      const { coins: newCoins, isFullReplacement } = await fetchNewCoinsForSet(
        setId,
        remoteMeta,
        localSet,
      ).catch(error => {
        console.warn('syncCoinSetsOnce:fetchNewCoinsForSet', error);
        return { coins: [], isFullReplacement: false };
      });

      if (!newCoins.length) {
        return null;
      }

      // Coins are identified by their hash (first element). Comparing the
      // string[] entries directly would compare array references and never
      // match, duplicating the whole set on every full replacement.
      const existingCoins = localSets?.[index]?.coins ?? [];
      const existingHashes = new Set(existingCoins.map(coin => coin?.[0]));
      const uniqueNewCoins = newCoins.filter(
        coin => !existingHashes.has(coin?.[0]),
      );

      localSets[index] = {
        blockHash: remoteMeta.blockHash,
        setHash: remoteMeta.setHash,
        coins: [...uniqueNewCoins, ...existingCoins],
      };

      if (!localSets[index] || isFullReplacement) {
        await db.saveData(DB_DATA_KEYS.sets, localSets);
      } else {
        // await db.appendSetData(DB_DATA_KEYS.sets, index, {
        //   ...localSets[index],
        // });
      }

      const matchedCoins = newCoins.filter(coin =>
        myCoinHashes.has(coin?.[0] ?? ''),
      );

      return {
        setId,
        blockHash: remoteMeta.blockHash,
        setHash: remoteMeta.setHash,
        newCoins,
        containsMyCoins: matchedCoins.length > 0,
        matchedCoins,
      };
    }),
  );

  return updatesList.filter(Boolean) as CoinSetUpdateResult[];
};

export const startCoinSetSync = (options?: CoinSetSyncOptions) => {
  const intervalMs = options?.intervalMs ?? 60_000;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let isRunning = false;
  let hasCompletedOnce = false;

  const fireCompleteOnce = () => {
    if (!hasCompletedOnce) {
      hasCompletedOnce = true;
      options?.onComplete?.();
    }
  };

  const scheduleNext = () => {
    if (stopped) return;
    timer = setTimeout(run, intervalMs);
  };

  const run = async () => {
    if (isRunning) {
      scheduleNext();
      return;
    }

    isRunning = true;
    try {
      const updates = await syncCoinSetsOnce();

      if (updates.length) {
        await options?.onUpdate?.(updates);

        updates
          .filter(update => update.containsMyCoins)
          .forEach(update => options?.onMyCoinDetected?.(update));
      }

      fireCompleteOnce();
    } catch (error) {
      options?.onError?.(error);
    } finally {
      isRunning = false;
      scheduleNext();
    }
  };

  run();

  return () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
};
