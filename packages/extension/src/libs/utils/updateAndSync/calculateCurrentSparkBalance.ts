import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { MyCoinModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { getActivePendingSpentTags } from './markCoinsAsPendingSpent';
import { sumSparkCoins } from './sumSparkCoins';

const readMyCoins = async () => {
  const db = new IndexedDBHelper();
  await db.waitInit();
  return (await db.readData<MyCoinModel[]>(DB_DATA_KEYS.myCoins)) ?? [];
};

export const calculateCurrentSparkBalance = async () =>
  sumSparkCoins(await readMyCoins());

/** Balance the next send can use: also leaves out coins that a recent send
 * already spent but that are not confirmed yet, the same as coin selection. */
export const calculateSpendableSparkBalance = async () => {
  const [myCoins, pendingSpentTags] = await Promise.all([
    readMyCoins(),
    getActivePendingSpentTags(),
  ]);
  return sumSparkCoins(myCoins, new Set(pendingSpentTags.map(e => e.tag)));
};
