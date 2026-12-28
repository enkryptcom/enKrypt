import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { StoredAnonymitySet } from '@/libs/utils/updateAndSync/updateCoinSet';

const db = new IndexedDBHelper();

export const getSetsFromDb = async (): Promise<StoredAnonymitySet[]> => {
  return (await db.readData<StoredAnonymitySet[]>(DB_DATA_KEYS.sets)) ?? [];
};
