// @vitest-environment node
import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { getSparkState } from '@/libs/spark-handler/generateSparkWallet';
import {
  activateSparkWallet,
  loadSparkWallet,
} from '../updateAndSync/activateSparkWallet';

vi.mock('@/providers/bitcoin/libs/firo-wallet/spark-key', () => ({
  getSparkSpendKey: async () => Buffer.alloc(32),
}));
vi.mock('@/libs/spark-handler/generateSparkWallet', () => ({
  getSparkState: vi.fn(),
}));

const db = new IndexedDBHelper();

it('rejects activation across reset, including first use in another tab', async () => {
  const other = new IndexedDBHelper();
  vi.mocked(getSparkState).mockImplementationOnce(async () => {
    await other.resetDB();
    return { defaultAddress: 'old' };
  });
  await expect(activateSparkWallet()).rejects.toThrow(/cancelled/);
  expect(await db.readData(DB_DATA_KEYS.walletId)).toBeUndefined();

  vi.mocked(getSparkState).mockResolvedValue({ defaultAddress: 'new' });
  expect(await activateSparkWallet()).toBe('new');
  const { resetId } = await loadSparkWallet();
  await db.saveData(DB_DATA_KEYS.myCoins, ['new-coin'], 'new', resetId);
  await loadSparkWallet();
  expect(await db.readData(DB_DATA_KEYS.myCoins)).toEqual(['new-coin']);
});

it('does not replace the active wallet after scan cancellation', async () => {
  const controller = new AbortController();
  vi.mocked(getSparkState).mockImplementationOnce(async () => {
    controller.abort();
    return { defaultAddress: 'stale' };
  });
  const before = await db.readData(DB_DATA_KEYS.walletId);
  await expect(loadSparkWallet(controller.signal)).rejects.toThrow(/cancelled/);
  expect(await db.readData(DB_DATA_KEYS.walletId)).toEqual(before);
});

it('rejects writes from before a reset even when restoring the same wallet', async () => {
  vi.mocked(getSparkState).mockResolvedValue({ defaultAddress: 'restored' });
  const previous = await loadSparkWallet();
  await db.resetDB();
  const { walletId, resetId } = await loadSparkWallet();
  await db.saveData(DB_DATA_KEYS.myCoins, ['new'], walletId, resetId);
  await expect(
    db.saveData(
      DB_DATA_KEYS.myCoins,
      ['stale'],
      previous.walletId,
      previous.resetId,
    ),
  ).rejects.toThrow(/wallet changed/);
  expect(await db.readData(DB_DATA_KEYS.myCoins)).toEqual(['new']);
});
