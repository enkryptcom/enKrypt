// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { PENDING_SPENT_TTL_MS } from '@/libs/spark-handler/constants';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import {
  getActivePendingSpentTags,
  reserveSparkSpend,
} from '../updateAndSync/markCoinsAsPendingSpent';
import { markCoinsAsUsed } from '../updateAndSync/markCoinsAsUsed';

const db = new IndexedDBHelper();
const spend = { walletId: 'wallet', selectedTags: ['a', 'b'] };

beforeEach(async () => {
  await db.resetDB();
  await db.saveData(DB_DATA_KEYS.walletId, spend.walletId);
  await db.saveData(DB_DATA_KEYS.myCoins, [
    { tag: 'a' },
    { tag: 'b' },
    { tag: 'c' },
    { tag: 'used', isUsed: true },
  ]);
});

it('allows just one overlapping spend and rolls back the entire losing set', async () => {
  const first = reserveSparkSpend(spend, 'one');
  const second = reserveSparkSpend(
    { ...spend, selectedTags: ['b', 'c'] },
    'two',
  );
  await expect(second).rejects.toThrow('inputs changed');
  const release = await first;
  const other = { ...spend, selectedTags: ['c'] };
  await reserveSparkSpend(other, 'three');
  expect(await getActivePendingSpentTags()).toMatchObject([
    { tag: 'a', txid: 'one' },
    { tag: 'b', txid: 'one' },
    { tag: 'c', txid: 'three' },
  ]);
  await release();
  expect(await getActivePendingSpentTags()).toMatchObject([
    { tag: 'c', txid: 'three' },
  ]);
  await reserveSparkSpend(spend, 'retry');
});

it('checks spent tags after sync retires a confirmed reservation', async () => {
  await reserveSparkSpend(spend, 'one');
  await db.saveData(DB_DATA_KEYS.usedCoinsTags, { tags: ['a', 'b'] });
  await markCoinsAsUsed(
    spend.walletId,
    await db.readData(DB_DATA_KEYS.resetId),
  );
  expect(await getActivePendingSpentTags()).toEqual([]);
  await expect(reserveSparkSpend(spend, 'two')).rejects.toThrow(
    'inputs changed',
  );
});

it('refuses cached inputs until a replacement set has been scanned', async () => {
  await db.saveData(DB_DATA_KEYS.sparkSync, { pendingScan: true });
  await expect(reserveSparkSpend(spend, 'stale')).rejects.toThrow(
    'inputs changed',
  );
  expect(await getActivePendingSpentTags()).toEqual([]);
});

it('allows expired inputs but refuses stale, missing, or duplicate inputs', async () => {
  await db.saveData(DB_DATA_KEYS.pendingSpentCoinsTags, [
    { tag: 'a', timestamp: Date.now() - PENDING_SPENT_TTL_MS, txid: 'old' },
  ]);
  for (const selectedTags of [[], ['a', 'a'], ['used'], ['missing']]) {
    await expect(
      reserveSparkSpend({ ...spend, selectedTags }, 'tx'),
    ).rejects.toThrow('inputs changed');
  }
  await expect(
    reserveSparkSpend({ ...spend, walletId: 'other' }, 'tx'),
  ).rejects.toThrow('inputs changed');
  await reserveSparkSpend(spend, 'new');
  expect(await getActivePendingSpentTags()).toHaveLength(2);
});
