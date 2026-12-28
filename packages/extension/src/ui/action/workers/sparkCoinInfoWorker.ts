import { getSparkCoinInfo } from '@/libs/spark-handler/getSparkCoinInfo';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { wasmInstance } from '@/libs/utils/wasm-loader';
import {
  getIncomingViewKey,
  getSpendKeyObj,
} from '@/libs/spark-handler/generateSparkWallet';
import {
  AnonymitySetModel,
  MyCoinModel,
} from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { getSetsFromDb } from '@/libs/utils/updateAndSync/getSetsFromDb';
import type { SparkSyncState } from '@/libs/utils/updateAndSync/updateCoinSet';
import { removeDuplicates } from '@/libs/spark-handler/owned-coins';
import { keepSpentFlags } from '@/libs/utils/updateAndSync/keepSpentFlags';
import { FiroSecretsRequiredError } from '@/providers/bitcoin/libs/firo-wallet/errors';

const db = new IndexedDBHelper();

async function fetchAllCoinInfos(
  allSets: AnonymitySetModel[],
  start: number,
  fullViewKeyObj: number,
  incomingViewKeyObj: number,
  Module: WasmModule,
) {
  const scanned: MyCoinModel[] = [];
  for (const [index, set] of allSets.entries()) {
    if (index < start) continue;
    for (const coin of set.coins) {
      try {
        const info = await getSparkCoinInfo({
          coin,
          fullViewKeyObj,
          incomingViewKeyObj,
          wasmModule: Module,
        });
        scanned.push({
          coin: info.originalCoin,
          setId: index + 1,
          value: info.value,
          tag: info.tag,
          setHash: set.setHash,
          isUsed: info.isUsed,
        });
      } catch (error) {
        // Metadata is only available for coins belonging to this wallet.
        if (
          error instanceof Error &&
          error.message === 'FAILED_TO_GET_METADATA'
        )
          continue;
        throw error;
      }
    }
  }

  return scanned;
}

addEventListener(
  'message',
  async (
    event: MessageEvent<{
      seed?: Uint8Array;
      walletId: string;
      resetId?: string;
    }>,
  ) => {
    try {
      // The worker receives the derived Spark key from the page.
      const seed = event.data?.seed;
      if (!seed?.length || !event.data.walletId)
        throw new FiroSecretsRequiredError();
      await synchronizeCoins(
        Buffer.from(seed),
        event.data.walletId,
        event.data.resetId,
      );
      postMessage({});
    } catch (error) {
      postMessage({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
);

async function synchronizeCoins(
  seed: Buffer,
  walletId: string,
  resetId?: string,
) {
  const Module = await wasmInstance.getInstance();

  const spendKeyObj = await getSpendKeyObj(Module, seed);

  if (!spendKeyObj || spendKeyObj === 0) {
    throw new Error('Failed to create spendKeyObj');
  }

  let incomingViewKeyObj = 0;
  let fullViewKeyObj = 0;
  try {
    ({ incomingViewKeyObj, fullViewKeyObj } = await getIncomingViewKey(
      Module,
      spendKeyObj,
    ));
    if (!incomingViewKeyObj || !fullViewKeyObj) {
      throw new Error('Failed to create Spark view keys');
    }

    const snapshot = await db.readData<SparkSyncState>(DB_DATA_KEYS.sparkSync);
    const allSets = await getSetsFromDb();
    if (!allSets.length) throw new Error('Missing Spark anonymity sets');
    const cursor = await db.readData<number>(DB_DATA_KEYS.lastCheckedSetIndex);
    const start =
      Number.isInteger(cursor) && cursor >= 0 && cursor < allSets.length
        ? cursor
        : 0;
    const scanned = await fetchAllCoinInfos(
      allSets,
      start,
      fullViewKeyObj,
      incomingViewKeyObj,
      Module,
    );
    await db.updateMany(
      [
        DB_DATA_KEYS.sparkSync,
        DB_DATA_KEYS.walletId,
        DB_DATA_KEYS.resetId,
        DB_DATA_KEYS.myCoins,
      ],
      (
        state: SparkSyncState,
        wallet: string,
        reset: string | undefined,
        saved: MyCoinModel[] = [],
      ) => {
        if (
          wallet !== walletId ||
          reset !== resetId ||
          !snapshot?.revision ||
          state?.revision !== snapshot.revision
        )
          throw new Error('Spark wallet or sets changed during scan');
        // Set IDs are one-based. Keep untouched sets and the latest spent flags.
        const coins = removeDuplicates(
          new Set([
            ...saved.filter(coin => coin.setId <= start),
            ...keepSpentFlags(saved, scanned),
          ]),
        );
        return {
          [DB_DATA_KEYS.myCoins]: Array.from(coins),
          [DB_DATA_KEYS.lastCheckedSetIndex]: allSets.length - 1,
          [DB_DATA_KEYS.sparkSync]: { ...state, pendingScan: false },
        };
      },
    );
  } finally {
    if (incomingViewKeyObj)
      Module.ccall(
        'js_freeIncomingViewKey',
        null,
        ['number'],
        [incomingViewKeyObj],
      );
    if (fullViewKeyObj)
      Module.ccall('js_freeFullViewKey', null, ['number'], [fullViewKeyObj]);
    Module.ccall('js_freeSpendKey', null, ['number'], [spendKeyObj]);
  }
}
