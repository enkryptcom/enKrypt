import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { BaseFiroWallet } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';
import type { AnonymitySetMetaModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { getSetsFromDb } from '@/libs/utils/updateAndSync/getSetsFromDb';
import { fetchTagUpdates } from '@/libs/utils/updateAndSync/updateTagsSet';

export type SparkSyncState = {
  revision: string;
  pendingScan: boolean;
  tip: { height: number; hex: string };
};

export type StoredAnonymitySet = {
  coins: string[][];
  blockHash: string;
  setHash: string;
};

export type CoinSetSyncOptions = {
  intervalMs?: number;
  onUpdate?: (setsChanged: boolean) => void | Promise<void>;
  onError?: (error: unknown) => void;
};

const wallet = new BaseFiroWallet();
const db = new IndexedDBHelper();

const fetchCoinsForSet = async (
  setId: number,
  meta: AnonymitySetMetaModel,
  local?: StoredAnonymitySet,
) => {
  const sector = async (start: number, end: number) => {
    const { coins } = await wallet.fetchAnonymitySetSector(
      setId,
      meta.blockHash,
      start,
      end,
    );
    if (
      !Array.isArray(coins) ||
      coins.length !== end - start ||
      coins.some(
        coin =>
          !Array.isArray(coin) ||
          typeof coin[0] !== 'string' ||
          !coin[0] ||
          typeof coin[1] !== 'string' ||
          !coin[1] ||
          typeof coin[2] !== 'string',
      )
    ) {
      throw new Error('Incomplete Spark anonymity set');
    }
    return coins;
  };

  // Newest coins come first. Check the boundary before reusing the tail.
  if (local?.coins.length && meta.size > local.coins.length) {
    const count = meta.size - local.coins.length;
    const prefix = await sector(0, count + 1);
    if (prefix[count]?.every((value, i) => value === local.coins[0]?.[i])) {
      return prefix.slice(0, count).concat(local.coins);
    }
  }
  const middle = Math.floor(meta.size / 2);
  if (!middle) return sector(0, meta.size);
  const chunks = await Promise.all([
    sector(0, middle),
    sector(middle, meta.size),
  ]);
  return chunks.flat();
};

export const syncCoinSetsOnce = async (): Promise<boolean> => {
  const [previous, resetId, tip] = await Promise.all([
    db.readData<SparkSyncState | undefined>(DB_DATA_KEYS.sparkSync),
    db.readData<string | undefined>(DB_DATA_KEYS.resetId),
    wallet.getTipHeader(),
  ]);
  // A reorg can re-include the overlapping transaction. Only reuse a
  // prefix or tail when the previous tip still belongs to this chain.
  const oldTip = previous?.tip;
  const canAppend =
    !!oldTip &&
    (tip.height === oldTip.height
      ? tip.hex === oldTip.hex
      : tip.height > oldTip.height &&
        (await wallet.getBlockHeader(oldTip.height).catch(() => null)) ===
          oldTip.hex);
  const [remoteMetas, localSets, tags] = await Promise.all([
    wallet.getAllSparkAnonymitySetMeta(),
    getSetsFromDb(),
    fetchTagUpdates(canAppend),
  ]);

  if (!Array.isArray(remoteMetas) || !remoteMetas.length) {
    throw new Error('Missing Spark anonymity sets');
  }

  const sets = await Promise.all(
    remoteMetas.map(async (meta, index) => {
      if (
        !Number.isSafeInteger(meta.size) ||
        meta.size <= 0 ||
        !meta.blockHash ||
        typeof meta.setHash !== 'string'
      ) {
        throw new Error('Invalid Spark anonymity set metadata');
      }
      // Rebuild once when upgrading an unverified cache.
      const local = oldTip ? localSets[index] : undefined;
      if (
        local?.setHash === meta.setHash &&
        local.blockHash === meta.blockHash &&
        local.coins.length === meta.size
      ) {
        return local;
      }

      const coins = await fetchCoinsForSet(
        index + 1,
        meta,
        canAppend ? local : undefined,
      );
      if (new Set(coins.map(coin => coin[0])).size !== meta.size) {
        throw new Error('Duplicate Spark coins in anonymity set');
      }
      return { blockHash: meta.blockHash, setHash: meta.setHash, coins };
    }),
  );

  const changed = sets.findIndex((set, index) => set !== localSets[index]);
  const setsChanged = changed >= 0 || sets.length !== localSets.length;
  // Another tab may have downloaded a set and closed before scanning it.
  if (!setsChanged && !tags && previous) return previous.pendingScan;

  const latest = await wallet.getTipHeader();
  if (latest.hex !== tip.hex || latest.height !== tip.height)
    throw new Error('Spark chain tip changed during download');

  await db.updateMany(
    [
      DB_DATA_KEYS.sparkSync,
      DB_DATA_KEYS.resetId,
      DB_DATA_KEYS.lastCheckedSetIndex,
    ],
    (state?: SparkSyncState, reset?: string, cursor: number = 0) => {
      if (resetId !== reset || previous?.revision !== state?.revision)
        throw new Error('Spark sync changed during download');
      const first = changed < 0 ? sets.length - 1 : changed;
      return {
        [DB_DATA_KEYS.sparkSync]: {
          revision: crypto.randomUUID(),
          pendingScan: setsChanged || !!state?.pendingScan,
          tip,
        },
        ...(tags && { [DB_DATA_KEYS.usedCoinsTags]: tags }),
        ...(setsChanged && {
          [DB_DATA_KEYS.sets]: sets,
          [DB_DATA_KEYS.lastCheckedSetIndex]:
            Number.isInteger(cursor) && cursor >= 0
              ? Math.min(cursor, first)
              : 0,
        }),
      };
    },
  );
  return setsChanged || !!previous?.pendingScan;
};

export const startCoinSetSync = (options?: CoinSetSyncOptions) => {
  const intervalMs = options?.intervalMs ?? 60_000;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = async () => {
    try {
      const changed = await syncCoinSetsOnce();
      if (!stopped) await options?.onUpdate?.(changed);
    } catch (error) {
      if (!stopped) options?.onError?.(error);
    } finally {
      if (!stopped) timer = setTimeout(run, intervalMs);
    }
  };

  run();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
};
