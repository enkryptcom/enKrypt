import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { getSparkState } from '@/libs/spark-handler/generateSparkWallet';

let currentAddress: string | undefined;

// A fixed public receiving address identifies the shared private wallet,
// independent of which account (diversifier) is selected in the popup.
export const getSparkWalletId = async (key: Buffer) => {
  const wallet = await getSparkState(key, 0);
  if (!wallet?.defaultAddress) throw new Error('Missing Spark wallet address');
  return wallet.defaultAddress;
};

export const loadSparkWallet = async (signal?: AbortSignal) => {
  const db = new IndexedDBHelper();
  const resetId = await db.readData<string | undefined>(DB_DATA_KEYS.resetId);
  const { getSparkSpendKey } =
    await import('@/providers/bitcoin/libs/firo-wallet/spark-key');
  signal?.throwIfAborted();
  const key = await getSparkSpendKey();
  const walletId = await getSparkWalletId(key);
  await db.activateSparkWallet(walletId, resetId, signal);
  currentAddress = walletId;
  return { key, walletId, resetId };
};

export const activateSparkWallet = async (): Promise<string> => {
  const db = new IndexedDBHelper();
  if (
    currentAddress &&
    currentAddress === (await db.readData(DB_DATA_KEYS.walletId))
  ) {
    return currentAddress;
  }
  return (await loadSparkWallet()).walletId;
};
