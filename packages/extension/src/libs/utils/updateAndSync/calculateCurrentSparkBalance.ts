import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { MyCoinModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { getActivePendingSpentTags } from './markCoinsAsPendingSpent';
import { sumSparkCoins } from './sumSparkCoins';
import { activateSparkWallet } from './activateSparkWallet';

const readMyCoins = async () => {
  await activateSparkWallet();
  const db = new IndexedDBHelper();
  return (await db.readData<MyCoinModel[]>(DB_DATA_KEYS.myCoins)) ?? [];
};

/** Balance the next send can use: also leaves out coins that a recent send
 * already spent but that are not confirmed yet, the same as coin selection. */
export const calculateCurrentSparkBalance = async () => {
  const [myCoins, pendingSpentTags] = await Promise.all([
    readMyCoins(),
    getActivePendingSpentTags(),
  ]);
  return sumSparkCoins(myCoins, new Set(pendingSpentTags.map(e => e.tag)));
};
