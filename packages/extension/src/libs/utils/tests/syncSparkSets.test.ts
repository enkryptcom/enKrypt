// @vitest-environment node
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { keepSpentFlags } from '../updateAndSync/keepSpentFlags';
import { markCoinsAsUsed } from '../updateAndSync/markCoinsAsUsed';
import { sumSparkCoins } from '../updateAndSync/sumSparkCoins';
import { DB_DATA_KEYS as keys, IndexedDBHelper } from '@action/db/indexedDB';
import { syncCoinSetsOnce } from '../updateAndSync/updateCoinSet';

const { wallet, metadata } = vi.hoisted(() => ({
  metadata: vi.fn(),
  wallet: {
    getTipHeader: vi.fn(),
    getBlockHeader: vi.fn(),
    getUsedCoinsTagsTxHashes: vi.fn(),
    getUsedSparkCoinsTags: vi.fn(),
    getAllSparkAnonymitySetMeta: vi.fn(),
    fetchAnonymitySetSector: vi.fn(),
  },
}));
vi.mock('@/libs/spark-handler/getSparkCoinInfo', () => ({
  getSparkCoinInfo: metadata,
}));
vi.mock('@/libs/spark-handler/generateSparkWallet', () => ({
  getSpendKeyObj: async () => 1,
  getIncomingViewKey: async () => ({
    fullViewKeyObj: 2,
    incomingViewKeyObj: 3,
  }),
}));
vi.mock('@/libs/utils/wasm-loader', () => ({
  wasmInstance: { getInstance: async () => ({ ccall: vi.fn() }) },
}));
vi.mock('@/providers/bitcoin/libs/firo-wallet/base-firo-wallet', () => ({
  BaseFiroWallet: class {
    constructor() {
      return wallet;
    }
  },
}));
const db = new IndexedDBHelper();
const tip = { height: 10, hex: 'ab'.repeat(80) };
let resetId: string;
beforeEach(async () => {
  vi.resetAllMocks();
  wallet.getTipHeader.mockResolvedValue(tip);
  await db.resetDB();
  resetId = await db.readData(keys.resetId);
  await db.activateSparkWallet('wallet', resetId);
  await db.saveData(keys.sparkSync, {
    revision: 'initial',
    pendingScan: false,
    tip,
  });
});

describe('anonymity set synchronization', () => {
  const coin = (id: string) => [id, 'tx-' + id, 'context'];
  const set = (id: string, ...ids: string[]) => ({
    blockHash: 'block-' + id,
    setHash: id,
    coins: ids.map(coin),
  });
  const original = [set('old', 'a', 'b'), set('last', 'c')];

  beforeEach(async () => {
    await db.saveData(keys.sets, original);
    await db.saveData(keys.lastCheckedSetIndex, 1);
    wallet.getUsedCoinsTagsTxHashes.mockResolvedValue({ tagsandtxids: [] });
    wallet.getUsedSparkCoinsTags.mockResolvedValue({ tags: [] });
  });

  const remote = (...sets: typeof original) => {
    wallet.getAllSparkAnonymitySetMeta.mockResolvedValue(
      sets.map(({ coins, ...meta }) => ({ ...meta, size: coins.length })),
    );
    wallet.fetchAnonymitySetSector.mockImplementation(
      async (id: number, _: string, start: number, end: number) => ({
        coins: sets[id - 1]!.coins.slice(start, end),
      }),
    );
  };

  it('keeps unchanged sets and the cursor intact', async () => {
    remote(...original);
    await syncCoinSetsOnce();
    expect(wallet.fetchAnonymitySetSector).not.toHaveBeenCalled();
    expect(await db.readData(keys.sets)).toEqual(original);
    expect(await db.readData(keys.lastCheckedSetIndex)).toBe(1);
  });

  it('repairs an unverified cache even if the set metadata already matches', async () => {
    await db.clearData(keys.sparkSync);
    const corrected = [set('old', 'a', 'replaced'), original[1]!];
    remote(...corrected);
    await syncCoinSetsOnce();
    expect(await db.readData(keys.sets)).toEqual(corrected);
    expect(await db.readData(keys.lastCheckedSetIndex)).toBe(0);
    expect(await db.readData(keys.sparkSync)).toMatchObject({
      tip,
      pendingScan: true,
    });
  });

  it('replaces a changed earlier set and rewinds scanning', async () => {
    const replacement = [set('new', 'x', 'a'), original[1]!];
    remote(...replacement);
    await syncCoinSetsOnce();
    expect(await db.readData(keys.sets)).toEqual(replacement);
    expect(await db.readData(keys.lastCheckedSetIndex)).toBe(0);
  });

  it('removes dropped sets and coins', async () => {
    const replacement = set('new', 'b');
    remote(replacement);
    await syncCoinSetsOnce();
    expect(await db.readData(keys.sets)).toEqual([replacement]);
  });

  it.each(['a', 'x'])('checks overlap when a set grows with %s', async id => {
    const grown = [set('new', 'z', id, 'b'), original[1]!];
    remote(...grown);
    await syncCoinSetsOnce();
    expect(await db.readData(keys.sets)).toEqual(grown);
  });

  it.each([false, true])(
    'checks the previous header before reusing a growing set (reorg %s)',
    async reorg => {
      wallet.getTipHeader.mockResolvedValue({
        height: 11,
        hex: 'cd'.repeat(80),
      });
      wallet.getBlockHeader.mockResolvedValue(
        reorg ? 'ef'.repeat(80) : tip.hex,
      );
      const grown = [
        set('new', 'z', 'a', reorg ? 'replaced' : 'b'),
        original[1]!,
      ];
      remote(...grown);
      await syncCoinSetsOnce();
      expect(await db.readData(keys.sets)).toEqual(grown);
      expect(wallet.getBlockHeader).toHaveBeenCalledWith(tip.height);
      expect(wallet.fetchAnonymitySetSector).toHaveBeenCalledTimes(
        reorg ? 2 : 1,
      );
    },
  );

  it('discards a download if its chain tip changed between requests', async () => {
    wallet.getTipHeader
      .mockResolvedValueOnce(tip)
      .mockResolvedValueOnce({ ...tip, hex: 'ef'.repeat(80) });
    remote(set('replacement', 'z'));
    await expect(syncCoinSetsOnce()).rejects.toThrow(/tip changed/);
    expect(await db.readData(keys.sets)).toEqual(original);
    expect(await db.readData(keys.lastCheckedSetIndex)).toBe(1);
  });

  it('keeps an unscanned download pending if the downloading tab closes', async () => {
    remote(original[0]!, set('grown', 'd', 'c'));
    expect(await syncCoinSetsOnce()).toBe(true);
    expect(await syncCoinSetsOnce()).toBe(true);
    await expect(markCoinsAsUsed('wallet', resetId)).rejects.toThrow(/changed/);
  });

  it('rejects a late download after another tab has replaced the sets', async () => {
    remote(set('old-fork', 'stale'));
    let resume!: () => void;
    wallet.fetchAnonymitySetSector.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resume = () => resolve({ coins: [coin('stale')] });
        }),
    );
    const pending = syncCoinSetsOnce();
    await vi.waitFor(() => expect(resume).toBeDefined());
    const newer = [set('new-fork', 'fresh')];
    remote(...newer);
    await syncCoinSetsOnce();
    resume();
    await expect(pending).rejects.toThrow(/changed/);
    expect(await db.readData(keys.sets)).toEqual(newer);
  });

  it('rejects a delayed scan without overwriting a newer scan or cursor', async () => {
    const listener = vi.fn();
    const reply = vi.fn();
    vi.stubGlobal('addEventListener', listener);
    vi.stubGlobal('postMessage', reply);
    try {
      await import('@action/workers/sparkCoinInfoWorker');
      const scan = () =>
        listener.mock.calls[0]![1]({
          data: { seed: new Uint8Array(32), walletId: 'wallet', resetId },
        });
      await db.saveData(keys.lastCheckedSetIndex, 0);
      const info = (originalCoin: string[]) => ({
        originalCoin,
        tag: originalCoin[0],
        value: 1n,
        isUsed: false,
      });
      let resume!: () => void;
      metadata
        .mockImplementationOnce(
          ({ coin }) =>
            new Promise(resolve => {
              resume = () => resolve(info(coin));
            }),
        )
        .mockImplementation(({ coin }) => info(coin));
      const pending = scan();
      await vi.waitFor(() => expect(resume).toBeDefined());
      remote(set('replacement', 'fresh'));
      await syncCoinSetsOnce();
      await scan();
      expect(reply).toHaveBeenLastCalledWith({});
      resume();
      await pending;
      expect(reply).toHaveBeenLastCalledWith({
        error: expect.stringMatching(/changed/),
      });
      expect(await db.readData(keys.myCoins)).toMatchObject([{ tag: 'fresh' }]);
      expect(await db.readData(keys.lastCheckedSetIndex)).toBe(0);
      expect(await syncCoinSetsOnce()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not commit partial sets on a truncated sector', async () => {
    remote(set('new', 'b'), set('changed', 'd', 'c'));
    wallet.fetchAnonymitySetSector.mockResolvedValue({ coins: [] });
    wallet.getUsedCoinsTagsTxHashes.mockResolvedValue({
      tagsandtxids: [['x', '1']],
    });
    await expect(syncCoinSetsOnce()).rejects.toThrow();
    expect(await db.readData(keys.usedCoinsTags)).toBeUndefined();
    expect(await db.readData(keys.sets)).toEqual(original);
    expect(await db.readData(keys.lastCheckedSetIndex)).toBe(1);
  });
});

describe('spent tag synchronization', () => {
  const old = {
    tags: ['a', 'b'],
    txHashes: [
      ['a', '1'],
      ['b', '2'],
    ],
  };
  beforeEach(async () => {
    await db.saveData(keys.usedCoinsTags, old);
    const set = { blockHash: 'hash', setHash: 'set' };
    await db.saveData(keys.sets, [
      { ...set, coins: [['coin', 'tx', 'context']] },
    ]);
    wallet.getAllSparkAnonymitySetMeta.mockResolvedValue([{ ...set, size: 1 }]);
    wallet.getUsedSparkCoinsTags.mockResolvedValue(old);
  });

  it('fetches only the overlap and new pairs and skips unchanged writes', async () => {
    wallet.getUsedCoinsTagsTxHashes.mockResolvedValueOnce({
      tagsandtxids: [['b', '2']],
    });
    await syncCoinSetsOnce();
    expect(wallet.getUsedCoinsTagsTxHashes).toHaveBeenCalledWith(1);
    expect(wallet.getUsedSparkCoinsTags).not.toHaveBeenCalled();
    expect(await db.readData(keys.usedCoinsTags)).toEqual(old);
    expect(await db.readData(keys.sparkSync)).toMatchObject({
      revision: 'initial',
    });
    wallet.getUsedCoinsTagsTxHashes.mockResolvedValueOnce({
      tagsandtxids: [
        ['b', '2'],
        ['c', '3'],
      ],
    });
    await syncCoinSetsOnce();
    expect(await db.readData(keys.usedCoinsTags)).toEqual({
      tags: ['a', 'b', 'c'],
      txHashes: [...old.txHashes, ['c', '3']],
    });
  });

  it('replaces spent tags when a reorganization preserves the overlap', async () => {
    wallet.getTipHeader.mockResolvedValue({ ...tip, hex: 'cd'.repeat(80) });
    const txHashes = [
      ['x', '3'],
      ['b', '2'],
      ['c', '4'],
    ];
    wallet.getUsedCoinsTagsTxHashes.mockImplementation(
      async (offset: number) => ({ tagsandtxids: txHashes.slice(offset) }),
    );
    await syncCoinSetsOnce();
    expect(await db.readData(keys.usedCoinsTags)).toEqual({
      tags: ['x', 'b', 'c'],
      txHashes,
    });
    expect(wallet.getUsedCoinsTagsTxHashes).toHaveBeenCalledWith(0);
  });

  it('reloads from zero when the overlap changed without a length change', async () => {
    const txHashes = [
      ['a', '1'],
      ['x', '3'],
    ];
    wallet.getUsedCoinsTagsTxHashes.mockImplementation(
      async (offset: number) => ({ tagsandtxids: txHashes.slice(offset) }),
    );
    await syncCoinSetsOnce();
    expect(wallet.getUsedCoinsTagsTxHashes).toHaveBeenLastCalledWith(0);
    expect(await db.readData(keys.usedCoinsTags)).toEqual({
      tags: ['a', 'x'],
      txHashes,
    });
  });

  it.each([false, true])(
    'reconciles detached spends after replacement (empty %s)',
    async empty => {
      const output = { coin: ['mint'], setHash: 'h', setId: 1 };
      const scanned = [
        { ...output, tag: 'a', value: 30n, isUsed: true },
        { ...output, tag: 'b', value: 50n, isUsed: false },
      ];
      await db.saveData(keys.myCoins, scanned);
      const { coins: saved, revision } = await markCoinsAsUsed(
        'wallet',
        resetId,
      );
      expect(revision).toBe('initial');
      expect(sumSparkCoins(saved)).toBe('0');
      const txHashes = empty ? [] : [['x', '3']];
      wallet.getUsedCoinsTagsTxHashes.mockImplementation(
        async (offset: number) => ({ tagsandtxids: txHashes.slice(offset) }),
      );
      await syncCoinSetsOnce();
      if (!empty)
        await db.saveData(keys.myCoins, keepSpentFlags(saved, scanned));
      const { coins: updated } = await markCoinsAsUsed('wallet', resetId);
      expect(updated[0]).toMatchObject({ isUsed: true, txHash: null });
      expect(updated[1]).toMatchObject({ isUsed: false, txHash: null });
      expect(sumSparkCoins(await db.readData(keys.myCoins))).toBe('50');
    },
  );

  it('retains valid data after a malformed response', async () => {
    wallet.getUsedCoinsTagsTxHashes.mockResolvedValue({
      tagsandtxids: [['c']],
    });
    await expect(syncCoinSetsOnce()).rejects.toThrow();
    expect(await db.readData(keys.usedCoinsTags)).toEqual(old);
    expect(await db.readData(keys.sparkSync)).toMatchObject({
      revision: 'initial',
    });
  });
});
