import { ActivityOptions } from '@/libs/activity-state/types';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { activateSparkWallet } from './updateAndSync/activateSparkWallet';
import type { SparkSyncState } from './updateAndSync/updateCoinSet';

export const SPARK_HISTORY_ADDRESS = 'spark-history';

export type SparkHistoryOptions = ActivityOptions & {
  resetId?: string;
  revision?: string;
};

export const getSparkResetId = () =>
  new IndexedDBHelper().readData<string | undefined>(DB_DATA_KEYS.resetId);

export const isCurrentSparkHistory = async (options: SparkHistoryOptions) => {
  if (options.resetId !== (await getSparkResetId())) return false;
  // Only a complete scan is bound to a particular chain revision. Local
  // payments must survive any number of blocks during broadcast.
  if (!options.revision) return true;
  const sync = await new IndexedDBHelper().readData<SparkSyncState>(
    DB_DATA_KEYS.sparkSync,
  );
  return sync?.revision === options.revision && !sync.pendingScan;
};

// Reset clears the entire storage namespace. Wait for any active writer and
// keep queued replies out until the reset ID has changed and deletion is done.
export const withSparkHistoryLock = <T>(run: () => Promise<T>) =>
  navigator.locks.request('enkrypt-spark-history', run);

export const isSparkHistoryOptions = (options: ActivityOptions): boolean =>
  options.address === SPARK_HISTORY_ADDRESS ||
  options.address.startsWith(SPARK_HISTORY_ADDRESS + ':');

/**
 * Firo's private (Spark) wallet comes from the seed phrase and is shared by
 * every Firo account, so its history is kept in one list of its own instead
 * of under an account. Every Firo account shows it. Keeping it apart also
 * stops explorer history from pushing it out of the stored account list.
 */
export const getSparkHistoryOptions = (
  network: string,
  walletId?: string,
  resetId?: string,
): SparkHistoryOptions => ({
  address: walletId
    ? SPARK_HISTORY_ADDRESS + ':' + walletId
    : SPARK_HISTORY_ADDRESS,
  network,
  resetId,
});

export const getActiveSparkHistoryOptions = async (network: string) => {
  const resetId = await getSparkResetId();
  return getSparkHistoryOptions(network, await activateSparkWallet(), resetId);
};
