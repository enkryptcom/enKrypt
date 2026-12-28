import { AnonymitySetModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';

export const DB_DATA_KEYS = {
  walletId: 'walletId',
  resetId: 'resetId',
  sparkSync: 'sparkSync',
  sets: 'sets',
  myCoins: 'myCoins',
  usedCoinsTags: 'usedCoinsTags',
  sparkBalance: 'sparkBalance',
  lastCheckedSetIndex: 'lastCheckedSetIndex',
  pendingSpentCoinsTags: 'pendingSpentCoinsTags',
  sparkSpendStats: 'sparkSpendStats',
} as const;

export class IndexedDBHelper {
  private dbName = 'SparkDatabase';
  private storeName = 'DataStore';
  private dbVersion = 1;
  private db!: IDBDatabase;
  // One connection shared by every helper instance in this context.
  private static dbPromise: Promise<IDBDatabase> | null = null;

  constructor() {
    this.initDB().catch(() => undefined);
  }

  waitInit(): Promise<number> {
    return this.initDB().then(() => 1);
  }

  private initDB(): Promise<IDBDatabase> {
    if (!IndexedDBHelper.dbPromise) {
      IndexedDBHelper.dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.dbName, this.dbVersion);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName);
          }
        };

        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          console.error('Error opening IndexedDB', request.error);
          // Allow a later call to retry the open.
          IndexedDBHelper.dbPromise = null;
          reject(request.error);
        };
      });
    }
    return IndexedDBHelper.dbPromise.then(db => {
      this.db = db;
      return db;
    });
  }

  async resetDB() {
    if (!this.db) await this.waitInit();
    return new Promise<void>((resolve, reject) => {
      const store = this.getObjectStore('readwrite');
      store.clear();
      // Invalidate pending derivations in every action tab, even on first use
      // when the wallet ID was already absent before the reset.
      store.put(crypto.randomUUID(), DB_DATA_KEYS.resetId);
      store.transaction.oncomplete = () => resolve();
      store.transaction.onabort = () => reject(store.transaction.error);
    });
  }

  // Keep the public chain data, but rescan private outputs on the first
  // upgrade or a change of wallet. Never persist key material here.
  async activateSparkWallet(
    walletId: string,
    resetId: string | undefined,
    signal?: AbortSignal,
  ): Promise<void> {
    if (!walletId) throw new Error('Missing Spark wallet address');
    if (!this.db) await this.waitInit();
    return new Promise((resolve, reject) => {
      const store = this.getObjectStore('readwrite');
      store.transaction.oncomplete = () => resolve();
      store.transaction.onabort = () =>
        reject(
          store.transaction.error ?? new Error('Spark activation cancelled'),
        );
      const reset = store.get(DB_DATA_KEYS.resetId);
      const request = store.get(DB_DATA_KEYS.walletId);
      request.onsuccess = () => {
        if (signal?.aborted || reset.result !== resetId) {
          store.transaction.abort();
          return;
        }
        if (request.result === walletId) return;
        store.delete(DB_DATA_KEYS.myCoins);
        store.delete(DB_DATA_KEYS.lastCheckedSetIndex);
        store.delete(DB_DATA_KEYS.sparkBalance);
        store.delete(DB_DATA_KEYS.sparkSpendStats);
        // Legacy reservations can still protect this wallet's inputs until
        // they expire. Only tags matching its own coins affect selection.
        if (request.result) store.delete(DB_DATA_KEYS.pendingSpentCoinsTags);
        store.put(walletId, DB_DATA_KEYS.walletId);
      };
    });
  }

  private getObjectStore(mode: IDBTransactionMode): IDBObjectStore {
    if (!this.db) throw new Error('Missing db');
    const transaction = this.db.transaction(this.storeName, mode);
    return transaction.objectStore(this.storeName);
  }

  async readData<T>(key: string): Promise<T> {
    if (!this.db) await this.waitInit();
    return new Promise((resolve, reject) => {
      const store = this.getObjectStore('readonly');
      const request = store.get(key);

      request.onsuccess = () => {
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }

  async clearData(key: string): Promise<void> {
    if (!this.db) await this.waitInit();
    return new Promise((resolve, reject) => {
      const store = this.getObjectStore('readwrite');
      const request = store.delete(key);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  async saveData<T>(
    key: string,
    data: T,
    walletId?: string,
    resetId?: string,
  ): Promise<void> {
    if (!this.db) await this.waitInit();
    return new Promise((resolve, reject) => {
      const store = this.getObjectStore('readwrite');
      // Reset invalidates old scans even if the same wallet is restored.
      if (walletId) {
        const reset = store.get(DB_DATA_KEYS.resetId);
        const request = store.get(DB_DATA_KEYS.walletId);
        request.onsuccess = () => {
          if (request.result !== walletId || reset.result !== resetId)
            store.transaction.abort();
          else store.put(data, key);
        };
      } else {
        store.put(data, key);
      }
      store.transaction.oncomplete = () => resolve();
      store.transaction.onabort = () =>
        reject(store.transaction.error ?? new Error('Spark wallet changed'));
    });
  }

  async appendData(key: string, data: any[]): Promise<void> {
    const oldData = await this.readData<any[]>(key);
    const newData = (oldData || []).concat(data);
    await this.saveData(key, newData);
  }

  // Run the read and write in one transaction, even across extension contexts.
  async updateData<T, Related extends unknown[] = []>(
    key: string,
    update: (value: T | undefined, ...related: Related) => T,
    readKeys: string[] = [],
  ): Promise<void> {
    return this.updateMany<[T | undefined, ...Related]>(
      [key, ...readKeys],
      (value, ...related) => ({ [key]: update(value, ...related) }),
    );
  }

  // Publish related changes (e.g. coins and their scan cursor) atomically.
  async updateMany<Values extends unknown[]>(
    readKeys: string[],
    update: (...values: Values) => Record<string, unknown>,
  ): Promise<void> {
    if (!this.db) await this.waitInit();
    return new Promise((resolve, reject) => {
      const store = this.getObjectStore('readwrite');
      const tx = store.transaction;
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);

      // IndexedDB delivers these reads in order, within the same transaction.
      const requests = readKeys.map(name => store.get(name));
      requests[requests.length - 1]!.onsuccess = () => {
        try {
          const values = requests.map(read => read.result) as Values;
          for (const [key, value] of Object.entries(update(...values)))
            store.put(value, key);
        } catch (error) {
          tx.abort();
          reject(error);
        }
      };
    });
  }

  async appendSetData(
    key: string,
    index: number,
    input: {
      coins: string[][];
      setHash: string;
      blockHash: string;
    },
  ): Promise<void> {
    const data = await this.readData<Record<number, any>>(key);
    if (!data[index]) throw new Error('Invalid index');
    data[index].blockHash = input.blockHash;
    data[index].setHash = input.setHash;
    data[index].coins = [...input.coins];
    await this.saveData(key, data);
  }

  async removeSector(
    key: string,
    index: number,
    startIndex: number,
    endIndex: number,
  ): Promise<void> {
    const data = await this.readData<Record<number, any>>(key);
    if (!data[index]) throw new Error('Invalid index');
    data[index].coins = data[index].coins.slice(startIndex, endIndex);
    await this.saveData(key, data);
  }

  async getLength(key: string): Promise<number> {
    const data = await this.readData<any[]>(key);
    return data.reduce((sum, set) => sum + set.coins.length, 0);
  }

  async getLengthOf(key: string, index?: number): Promise<number> {
    const data = await this.readData<any[]>(key);
    if (index) {
      if (!data[index]) throw new Error('Invalid index');
      return data[index].coins.length;
    }

    return data?.length;
  }

  async getBlockHashes(): Promise<string[]> {
    const data = await this.readData<any[]>(DB_DATA_KEYS.sets);
    return data.map(set => set.blockHash);
  }

  async getSetHashes(): Promise<string[]> {
    const data = await this.readData<any[]>(DB_DATA_KEYS.sets);
    return data.map(set => set.setHash);
  }

  async getSetById(id: number): Promise<AnonymitySetModel | null> {
    const data = await this.readData<any[]>(DB_DATA_KEYS.sets);
    return data[id - 1] || null;
  }
}
