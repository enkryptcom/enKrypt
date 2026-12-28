import { describe, it, expect, vi, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';

const { areas, multiGetTransactionByTxid, beforeWrite } = vi.hoisted(() => ({
  areas: new Map<string, Map<string, unknown>>(),
  multiGetTransactionByTxid: vi.fn(),
  beforeWrite: vi.fn(),
}));

vi.mock('@/types/provider', () => ({
  InternalStorageNamespace: {
    activityState: 'ActivityState',
    sparkActivityState: 'SparkActivityState',
  },
}));

vi.mock('@/providers/bitcoin/libs/electrum-client/electrum-client', () => ({
  firoElectrum: { multiGetTransactionByTxid },
}));

vi.mock('@/libs/common/browser-storage', async () => {
  const { Storage } = await import('@enkryptcom/storage');
  const tick = () => new Promise(resolve => setTimeout(resolve, 1));
  const clone = <T>(value: T): T =>
    value === undefined ? value : JSON.parse(JSON.stringify(value));
  class MemoryArea {
    constructor(private name: string) {}
    // The rebuild keeps one store for the whole module, so recreate the
    // area after a test clears it.
    private get items() {
      if (!areas.has(this.name)) areas.set(this.name, new Map());
      return areas.get(this.name)!;
    }
    async get(key: string) {
      await tick();
      const item = this.items.get(key);
      return item === undefined ? {} : { [key]: clone(item) };
    }
    async set(values: Record<string, unknown>) {
      await beforeWrite();
      await tick();
      Object.entries(values).forEach(([key, value]) =>
        this.items.set(key, clone(value)),
      );
    }
    async remove(key: string) {
      this.items.delete(key);
    }
    async clear() {
      this.items.clear();
    }
  }
  class BrowserStorage extends Storage {
    constructor(namespace: string) {
      super(namespace, { storage: new MemoryArea(namespace) as any });
    }
  }
  return { default: BrowserStorage };
});

import {
  buildSparkActivity,
  classifySparkHistory,
  rebuildSparkHistory,
} from '../updateAndSync/rebuildSparkHistory';
import SparkHistoryState from '../spark-history-state';
import { getSparkHistoryOptions } from '../spark-history';
import { SyncedSparkCoin } from '../updateAndSync/markCoinsAsUsed';
import { Activity, ActivityStatus, ActivityType } from '@/types/activity';
import { BaseNetwork } from '@/types/base-network';

const network = {
  name: 'Firo',
  decimals: 8,
  icon: 'firo.svg',
  currencyName: 'FIRO',
} as unknown as BaseNetwork;
const SPARK_ADDRESS = 'sm1myaddress';
vi.mock('../updateAndSync/activateSparkWallet', () => ({
  activateSparkWallet: async () => 'wallet-a',
}));
const sparkOptions = getSparkHistoryOptions('Firo', 'wallet-a');

const txid = (n: number) => n.toString(16).padStart(64, '0');
// The server sends tx ids as base64 of the reversed bytes.
const toServerId = (hex: string) =>
  Buffer.from(hex, 'hex').reverse().toString('base64');

const makeCoin = (
  value: number,
  createdTx: string,
  spentTx?: string,
): SyncedSparkCoin =>
  ({
    coin: ['serialized', toServerId(createdTx)],
    value,
    tag: `tag-${createdTx}-${value}`,
    isUsed: !!spentTx,
    txHash: spentTx ? toServerId(spentTx) : null,
    setId: 1,
    setHash: 'hash',
  }) as unknown as SyncedSparkCoin;

const makeTx = (overrides: Record<string, unknown> = {}) =>
  ({
    time: 1_700_000_000,
    height: 100,
    vin: [],
    vout: [],
    ...overrides,
  }) as any;

const sparkSpend = (nFees?: number) =>
  makeTx({
    vin: [{ nFees, lTags: [] }],
    vout: [{ value: 0, scriptPubKey: { type: 'sparksmint' } }],
  });

const findEntry = (coins: SyncedSparkCoin[], hash: string) =>
  classifySparkHistory(coins).find(entry => entry.txid === hash)!;

describe('classifySparkHistory', () => {
  it('finds a send and subtracts its change', () => {
    const coins = [makeCoin(1000, txid(1), txid(2)), makeCoin(300, txid(2))];
    const send = findEntry(coins, txid(2));
    expect(send.isIncoming).toBe(false);
    expect(send.spent.toFixed()).toBe('1000');
    expect(send.created.toFixed()).toBe('300');
  });

  it('keeps a receive that was later spent', () => {
    const coins = [makeCoin(1000, txid(1), txid(2))];
    const receive = findEntry(coins, txid(1));
    expect(receive.isIncoming).toBe(true);
    expect(receive.created.toFixed()).toBe('1000');
  });

  it('adds up several coins of one tx', () => {
    const coins = [
      makeCoin(100, txid(1), txid(3)),
      makeCoin(200, txid(1), txid(3)),
    ];
    expect(findEntry(coins, txid(1)).created.toFixed()).toBe('300');
    expect(findEntry(coins, txid(3)).spent.toFixed()).toBe('300');
  });

  it('skips only the coin whose tx id does not decode', () => {
    const bad = {
      ...makeCoin(999, txid(9)),
      coin: ['serialized', '%%%'],
    } as SyncedSparkCoin;
    const entries = classifySparkHistory([bad, makeCoin(500, txid(1))]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.txid).toBe(txid(1));
    expect(entries[0]?.created.toFixed()).toBe('500');
  });

  it('does not count a used coin without a spending tx as a send', () => {
    const coin = { ...makeCoin(500, txid(1)), isUsed: true, txHash: null };
    const entries = classifySparkHistory([coin as SyncedSparkCoin]);
    expect(entries.map(entry => entry.isIncoming)).toEqual([true]);
  });

  it('returns nothing for no coins', () => {
    expect(classifySparkHistory([])).toEqual([]);
  });
});

describe('buildSparkActivity', () => {
  it('shows a Spark send amount without change and fee', () => {
    const coins = [
      makeCoin(100_000, txid(1), txid(2)),
      makeCoin(30_000, txid(2)),
    ];
    const row = buildSparkActivity(
      findEntry(coins, txid(2)),
      sparkSpend(0.00009428),
      network,
      SPARK_ADDRESS,
    );
    expect(row).toMatchObject({
      type: ActivityType.transaction,
      isIncoming: false,
      from: SPARK_ADDRESS,
      to: 'Hidden',
      value: String(100_000 - 30_000 - 9428),
      status: ActivityStatus.success,
      timestamp: 1_700_000_000_000,
      transactionHash: txid(2),
    });
  });

  it('includes the fee when the tx has no fee field', () => {
    const coins = [makeCoin(100_000, txid(1), txid(2))];
    const row = buildSparkActivity(
      findEntry(coins, txid(2)),
      sparkSpend(),
      network,
      SPARK_ADDRESS,
    );
    expect(row.value).toBe('100000');
  });

  it('uses the exact transparent output for a Spark to transparent send', () => {
    const coins = [
      makeCoin(40_000_000_000, txid(1), txid(2)),
      makeCoin(4_999_996_885, txid(2)),
    ];
    const tx = makeTx({
      vin: [{ nFees: 0.00003115, lTags: [] }],
      vout: [
        {
          value: 350,
          scriptPubKey: {
            type: 'pubkeyhash',
            addresses: ['aLw4YetKZKD9DyifqNR1uqrK8nta6czQsT'],
          },
        },
        { value: 0, scriptPubKey: { type: 'sparksmint' } },
      ],
    });
    const row = buildSparkActivity(
      findEntry(coins, txid(2)),
      tx,
      network,
      SPARK_ADDRESS,
    );
    expect(row.to).toBe('aLw4YetKZKD9DyifqNR1uqrK8nta6czQsT');
    expect(row.value).toBe('35000000000');
  });

  it('shows the fee for a send to this wallet own Spark address', () => {
    const coins = [
      makeCoin(100_000, txid(1), txid(2)),
      makeCoin(60_000, txid(2)),
      makeCoin(30_000, txid(2)),
    ];
    // 100000 - 90000 = 10000 left, but the tx reports a larger fee field.
    const row = buildSparkActivity(
      findEntry(coins, txid(2)),
      sparkSpend(0.0001),
      network,
      SPARK_ADDRESS,
    );
    expect(row.value).toBe('10000');
  });

  it('shows a receive as incoming', () => {
    const row = buildSparkActivity(
      findEntry([makeCoin(5000, txid(1))], txid(1)),
      makeTx(),
      network,
      SPARK_ADDRESS,
    );
    expect(row).toMatchObject({
      isIncoming: true,
      from: 'Hidden',
      to: SPARK_ADDRESS,
      value: '5000',
    });
  });

  it('shows the transparent sender of a mint', () => {
    const row = buildSparkActivity(
      findEntry([makeCoin(5000, txid(1))], txid(1)),
      makeTx({ vin: [{ address: 'aSender', value: 1 }] }),
      network,
      SPARK_ADDRESS,
    );
    expect(row.from).toBe('aSender');
  });

  it('marks an unconfirmed tx as pending', () => {
    const row = buildSparkActivity(
      findEntry([makeCoin(5000, txid(1))], txid(1)),
      makeTx({ height: 0, time: undefined }),
      network,
      SPARK_ADDRESS,
    );
    expect(row.status).toBe(ActivityStatus.pending);
    expect(row.timestamp).toBeGreaterThan(0);
  });
});

describe('rebuildSparkHistory', () => {
  const coins = [
    makeCoin(100_000, txid(1), txid(2)),
    makeCoin(30_000, txid(2)),
  ];

  beforeEach(() => {
    areas.clear();
    multiGetTransactionByTxid.mockReset();
    multiGetTransactionByTxid.mockImplementation(async (ids: string[]) =>
      Object.fromEntries(
        ids.map(id => [id, id === txid(2) ? sparkSpend(0.0001) : makeTx()]),
      ),
    );
  });

  const getRows = () => new SparkHistoryState().getAllActivities(sparkOptions);

  it('uses local wallet debits and credits without revealing txids on sync', async () => {
    await rebuildSparkHistory({ coins, network, sparkAddress: SPARK_ADDRESS });
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
    const rows = await getRows();
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isIncoming: false,
          value: '70000',
          timestamp: 0,
        }),
        expect.objectContaining({
          isIncoming: true,
          value: '100000',
          timestamp: 0,
        }),
      ]),
    );
  });

  it('only sends IDs for missing details after opt-in, then keeps them locally', async () => {
    await rebuildSparkHistory({ coins, network });
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(multiGetTransactionByTxid).toHaveBeenCalledTimes(1);
    const enriched = await getRows();
    expect(enriched.find(a => !a.isIncoming)).toMatchObject({
      value: '60000',
      timestamp: 1_700_000_000_000,
    });
    await rebuildSparkHistory({ coins, network });
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(multiGetTransactionByTxid).toHaveBeenCalledTimes(1);
    expect(await getRows()).toEqual(enriched);
  });

  it('brings back sends and receives after a reinstall', async () => {
    await rebuildSparkHistory({ coins, network, sparkAddress: SPARK_ADDRESS });

    const rows = await getRows();
    expect(rows.map(row => [row.transactionHash, row.isIncoming])).toEqual(
      expect.arrayContaining([
        [txid(1), true],
        [txid(2), false],
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('removes detached receipts and spends, even after an empty scan', async () => {
    const state = new SparkHistoryState();
    const pending = {
      ...buildSparkActivity(findEntry(coins, txid(2)), undefined, network),
      status: ActivityStatus.pending,
      transactionHash: txid(3),
    };
    await state.addActivities([pending], sparkOptions);
    await rebuildSparkHistory({ coins, network });
    expect(await getRows()).toHaveLength(3);
    const replacement = [makeCoin(100_000, txid(1))];
    await rebuildSparkHistory({ coins: replacement, network });
    expect((await getRows()).map(row => row.transactionHash)).not.toContain(
      txid(2),
    );
    await rebuildSparkHistory({ coins: [], network });
    expect(await getRows()).toEqual([pending]);
    expect(await state.getSyncedSignatures(sparkOptions)).toEqual({});
    await rebuildSparkHistory({ coins, network });
    expect(await getRows()).toHaveLength(3);
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
  });

  it('ignores a full scan delayed behind a newer chain revision in another tab', async () => {
    await new IndexedDBHelper().saveData(DB_DATA_KEYS.sparkSync, {
      revision: 'new',
      pendingScan: false,
    });
    const current = { ...sparkOptions, revision: 'new' };
    await rebuildSparkHistory({
      coins: [makeCoin(500, txid(1))],
      network,
      history: current,
    });
    await rebuildSparkHistory({
      coins,
      network,
      history: { ...sparkOptions, revision: 'old' },
    });
    expect(await getRows()).toMatchObject([
      { transactionHash: txid(1), value: '500' },
    ]);
  });

  it.each([false, true])(
    'reconciles a replacement scan while the old tab is writing (empty %s)',
    async empty => {
      vi.resetModules();
      const other = await import('../updateAndSync/rebuildSparkHistory');
      const db = new IndexedDBHelper();
      const scan = async (revision: string) => {
        await db.saveData(DB_DATA_KEYS.sparkSync, {
          revision,
          pendingScan: false,
        });
        return { ...sparkOptions, revision };
      };
      let replacement: Promise<boolean> | undefined;
      beforeWrite.mockImplementationOnce(async () => {
        const lock = vi.spyOn(navigator.locks, 'request');
        try {
          replacement = other.rebuildSparkHistory({
            coins: empty ? [] : [makeCoin(500, txid(3))],
            network,
            history: await scan('new'),
          });
          // Let the new tab finish or queue behind the old writer.
          await Promise.race([
            replacement,
            vi.waitFor(() => expect(lock).toHaveBeenCalled()),
          ]);
        } finally {
          lock.mockRestore();
        }
      });
      await rebuildSparkHistory({ coins, network, history: await scan('old') });
      expect(replacement).toBeDefined();
      await replacement;
      expect((await getRows()).map(row => row.transactionHash)).toEqual(
        empty ? [] : [txid(3)],
      );
    },
  );

  it('discards details when another tab corrects a receipt and detaches a spend during lookup', async () => {
    await rebuildSparkHistory({ coins, network });
    vi.resetModules();
    const other = await import('../updateAndSync/rebuildSparkHistory');
    multiGetTransactionByTxid.mockImplementationOnce(async () => {
      await other.rebuildSparkHistory({
        coins: [makeCoin(50_000, txid(1))],
        network,
      });
      return { [txid(1)]: makeTx(), [txid(2)]: sparkSpend() };
    });
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(await getRows()).toMatchObject([
      { transactionHash: txid(1), value: '50000', timestamp: 0 },
    ]);
    expect(
      await new SparkHistoryState().getSyncedSignatures(sparkOptions),
    ).toEqual({
      [txid(1)]: 'in:0:50000',
    });
  });

  it('ignores old detail snapshots after a receipt changes or a spend detaches', async () => {
    await rebuildSparkHistory({ coins, network });
    const replacement = [makeCoin(50_000, txid(1))];
    await rebuildSparkHistory({ coins: replacement, network });
    const saved = await getRows();
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(await getRows()).toEqual(saved);
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();

    await rebuildSparkHistory({
      coins: replacement,
      network,
      fetchDetails: true,
    });
    expect(multiGetTransactionByTxid).toHaveBeenCalledWith([txid(1)]);
    expect(await getRows()).toMatchObject([
      { value: '50000', timestamp: 1_700_000_000_000 },
    ]);
  });

  it('keeps the local recipient and rolls back a removed confirmation', async () => {
    const sent = {
      ...buildSparkActivity(findEntry(coins, txid(2)), undefined, network),
      to: 'sm1recipient',
    };
    await new SparkHistoryState().addActivities([sent], sparkOptions);
    await rebuildSparkHistory({ coins: [], network, fetchDetails: true });
    expect(await getRows()).toEqual([sent]);
    await rebuildSparkHistory({ coins: [], network });
    expect(await getRows()).toEqual([
      { ...sent, status: ActivityStatus.dropped },
    ]);
    await rebuildSparkHistory({ coins, network });
    expect(await getRows()).toContainEqual(sent);
  });

  it('commits a late payment and its signature change in one write', async () => {
    const state = new SparkHistoryState();
    const sent = {
      ...buildSparkActivity(findEntry(coins, txid(2)), undefined, network),
      to: 'recipient',
      value: '60000',
      status: ActivityStatus.pending,
    };
    await rebuildSparkHistory({ coins, network });
    const scanned = await getRows();
    const signatures = await state.getSyncedSignatures(sparkOptions);
    beforeWrite.mockRejectedValueOnce(new Error('interrupted'));
    await expect(state.addActivities([sent], sparkOptions)).rejects.toThrow(
      'interrupted',
    );
    expect(await getRows()).toEqual(scanned);
    expect(await state.getSyncedSignatures(sparkOptions)).toEqual(signatures);

    beforeWrite.mockClear();
    await state.addActivities([sent], sparkOptions);
    expect(beforeWrite).toHaveBeenCalledTimes(1);

    await rebuildSparkHistory({ coins: [], network });
    await rebuildSparkHistory({ coins, network });
    expect(
      (await getRows()).find(row => row.transactionHash === txid(2)),
    ).toMatchObject({
      to: 'recipient',
      value: '60000',
      status: ActivityStatus.success,
    });
  });

  it('does not fetch again when nothing changed', async () => {
    await rebuildSparkHistory({ coins, network, sparkAddress: SPARK_ADDRESS });
    await rebuildSparkHistory({
      coins,
      network,
      sparkAddress: SPARK_ADDRESS,
      fetchDetails: true,
    });
    multiGetTransactionByTxid.mockClear();

    await rebuildSparkHistory({
      coins,
      network,
      sparkAddress: SPARK_ADDRESS,
      fetchDetails: true,
    });

    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
    expect(await getRows()).toHaveLength(2);
  });

  it('fixes a send amount when its change shows up later', async () => {
    await rebuildSparkHistory({ coins: [coins[0]!], network });
    await rebuildSparkHistory({
      coins: [coins[0]!],
      fetchDetails: true,
      network,
      sparkAddress: SPARK_ADDRESS,
    });
    expect((await getRows()).find(row => !row.isIncoming)?.value).toBe('90000');
    await rebuildSparkHistory({ coins, network });
    await rebuildSparkHistory({
      coins,
      network,
      sparkAddress: SPARK_ADDRESS,
      fetchDetails: true,
    });

    const send = (await getRows()).find(row => row.transactionHash === txid(2));
    expect(send?.value).toBe(String(100_000 - 30_000 - 10_000));
  });

  it.each([ActivityStatus.pending, ActivityStatus.success])(
    'corrects a %s self-send to the fee paid by the wallet',
    async status => {
      const self = [
        makeCoin(100_000, txid(1), txid(2)),
        makeCoin(90_000, txid(2)),
      ];
      const row = buildSparkActivity(
        findEntry(self, txid(2)),
        sparkSpend(0.0001),
        network,
        SPARK_ADDRESS,
      );
      await new SparkHistoryState().addActivities(
        [
          {
            ...row,
            to: SPARK_ADDRESS,
            isIncoming: true,
            value: '60000',
            status,
          },
        ],
        sparkOptions,
      );
      await rebuildSparkHistory({
        coins: self,
        network,
        sparkAddress: SPARK_ADDRESS,
      });
      expect(
        (await getRows()).find(r => r.transactionHash === txid(2)),
      ).toMatchObject({
        to: SPARK_ADDRESS,
        isIncoming: false,
        value: '10000',
        status: ActivityStatus.success,
      });
    },
  );

  it.each([
    [60_000, 'sm1second'],
    [5_000, 'SM1SECOND'],
  ] as const)(
    'updates a confirmed %d transfer to another owned Spark address to its fee',
    async (amount, to) => {
      const self = [
        makeCoin(100_000, txid(1), txid(2)),
        makeCoin(amount, txid(2)),
        makeCoin(90_000 - amount, txid(2)),
      ];
      const row = buildSparkActivity(
        findEntry(self, txid(2)),
        undefined,
        network,
        SPARK_ADDRESS,
      );
      await new SparkHistoryState().addActivities(
        [{ ...row, to, value: String(amount) }],
        sparkOptions,
      );
      await rebuildSparkHistory({
        coins: self,
        network,
        ownedAddresses: new Set([SPARK_ADDRESS, 'sm1second']),
      });
      expect(
        (await getRows()).find(r => r.transactionHash === txid(2)),
      ).toMatchObject({
        to,
        value: '10000',
        status: ActivityStatus.success,
        isIncoming: false,
      });
      expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
    },
  );

  it('keeps the recipient the send page saved', async () => {
    await new SparkHistoryState().addActivities(
      [
        {
          network: 'Firo',
          from: SPARK_ADDRESS,
          to: 'sm1recipient',
          isIncoming: false,
          status: ActivityStatus.pending,
          timestamp: 1,
          type: ActivityType.transaction,
          value: '60000',
          transactionHash: txid(2),
          token: { decimals: 8, icon: '', name: 'FIRO', symbol: 'FIRO' },
        } as Activity,
      ],
      sparkOptions,
    );

    await rebuildSparkHistory({ coins, network, sparkAddress: SPARK_ADDRESS });

    const send = (await getRows()).find(row => row.transactionHash === txid(2));
    expect(send).toMatchObject({
      to: 'sm1recipient',
      value: '60000',
      status: ActivityStatus.success,
    });
  });

  it('keeps the scanned rows when fetching details fails', async () => {
    multiGetTransactionByTxid.mockRejectedValue(new Error('offline'));
    await rebuildSparkHistory({ coins, network });
    const saved = await getRows();
    expect(
      await rebuildSparkHistory({ coins, network, fetchDetails: true }),
    ).toBe(false);
    expect(await getRows()).toEqual(saved);
  });

  it('enriches available rows when the server does not know one tx', async () => {
    multiGetTransactionByTxid.mockImplementation(async (ids: string[]) => {
      if (ids.includes(txid(2))) throw new Error('unknown tx');
      return Object.fromEntries(ids.map(id => [id, makeTx()]));
    });

    await rebuildSparkHistory({ coins, network });
    expect(
      await rebuildSparkHistory({ coins, network, fetchDetails: true }),
    ).toBe(false);
    const rows = await getRows();
    expect(
      rows.find(row => row.transactionHash === txid(1))?.timestamp,
    ).toBeGreaterThan(0);
    expect(rows.find(row => row.transactionHash === txid(2))?.timestamp).toBe(
      0,
    );
  });

  it.each([false, true])(
    'keeps a new undated receipt when 500 rows already exist (dated %s)',
    async dated => {
      const many = Array.from({ length: 500 }, (_, idx) =>
        makeCoin(1000, txid(idx + 1)),
      );
      await rebuildSparkHistory({ coins: many, network });
      if (dated)
        await rebuildSparkHistory({ coins: many, network, fetchDetails: true });
      multiGetTransactionByTxid.mockClear();
      many.push(makeCoin(1234, txid(501)));
      await rebuildSparkHistory({ coins: many, network });
      const rows = await getRows();
      expect(rows).toHaveLength(500);
      expect(rows[0]).toMatchObject({
        transactionHash: txid(501),
        timestamp: 0,
      });
      expect(multiGetTransactionByTxid).not.toHaveBeenCalled();

      await rebuildSparkHistory({ coins: many, network, fetchDetails: true });
      expect(multiGetTransactionByTxid).toHaveBeenCalledWith(
        expect.arrayContaining([txid(501)]),
      );
      expect(
        (await getRows()).find(row => row.transactionHash === txid(501))
          ?.timestamp,
      ).toBeGreaterThan(0);
    },
  );

  it('preserves a local payment at confirmation and after the receipt cache turns over', async () => {
    const many = Array.from({ length: 500 }, (_, i) =>
      makeCoin(1000, txid(i + 10)),
    );
    const send = {
      ...buildSparkActivity(findEntry(coins, txid(2)), undefined, network),
      to: 'recipient',
      value: '5',
      status: ActivityStatus.pending,
      timestamp: Date.now() - 5000,
    };
    await new SparkHistoryState().addActivities([send], sparkOptions);
    await rebuildSparkHistory({ coins: many, network });
    expect(await getRows()).toContainEqual(send);
    const confirmed = [
      makeCoin(1000, txid(10), txid(2)),
      makeCoin(993, txid(2)),
    ];
    const check = async () => {
      const rows = await getRows();
      expect(rows.length).toBeLessThanOrEqual(500);
      expect(rows.find(row => row.transactionHash === txid(2))).toMatchObject({
        to: 'recipient',
        value: '5',
        status: ActivityStatus.success,
      });
    };
    const paid = [...confirmed, ...many.slice(1), makeCoin(100, txid(510))];
    await rebuildSparkHistory({ coins: paid, network });
    await check();
    await rebuildSparkHistory({ coins: paid, network });
    await check();

    const newer = many.map((_, i) => makeCoin(1000, txid(i + 600)));
    await rebuildSparkHistory({ coins: [...paid, ...newer], network });
    expect(await getRows()).toHaveLength(500);
    await rebuildSparkHistory({ coins: confirmed, network });
    await check();
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
  });

  it('keeps the newest set and coin first when restoring more than 500 receipts', async () => {
    // The worker visits older sets first, newest coin first within each set.
    const older = Array.from({ length: 500 }, (_, i) =>
      makeCoin(1, txid(500 - i)),
    );
    const latest = [502, 501].map(id => ({
      ...makeCoin(1, txid(id)),
      setId: 2,
    }));
    const coins = [...older, ...latest];
    await rebuildSparkHistory({ coins, network });
    const hashes = (await getRows()).map(row => row.transactionHash);
    expect(hashes).toHaveLength(500);
    expect(hashes.slice(0, 3)).toEqual([txid(502), txid(501), txid(500)]);
    expect(hashes.at(-1)).toBe(txid(3));
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(multiGetTransactionByTxid).toHaveBeenCalledWith(hashes);
  });

  it('retains newer receipts ahead of 500 older sends on restore', async () => {
    const older = Array.from({ length: 500 }, (_, i) =>
      makeCoin(100, txid(i + 1000), txid(i + 2000)),
    );
    const latest = [
      makeCoin(40, txid(3)),
      makeCoin(10, txid(2)), // Change from spending the first receipt.
      makeCoin(20, txid(1), txid(2)),
    ].map(coin => ({ ...coin, setId: 2 }));
    const coins = [...older, ...latest];
    await rebuildSparkHistory({ coins, network });
    const rows = await getRows();
    expect(rows).toHaveLength(500);
    expect(rows.slice(0, 3).map(row => row.transactionHash)).toEqual([
      txid(3),
      txid(2),
      txid(1),
    ]);
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
    await rebuildSparkHistory({ coins, network, fetchDetails: true });
    expect(multiGetTransactionByTxid).toHaveBeenCalledWith(
      expect.arrayContaining([txid(3)]),
    );
  });

  it('restores evicted rows without promoting them when a reorg frees space', async () => {
    const many = Array.from({ length: 500 }, (_, idx) =>
      makeCoin(1000, txid(idx + 1)),
    );
    await rebuildSparkHistory({ coins: many, network });
    await rebuildSparkHistory({
      coins: [...many, makeCoin(1000, txid(501))],
      network,
    });
    const retained = (await getRows()).slice(1);
    expect(retained).toHaveLength(499);

    await rebuildSparkHistory({ coins: many, network });
    const restored = await getRows();
    expect(restored).toHaveLength(500);
    expect(restored.slice(0, 499)).toEqual(retained);
    expect(restored[499]?.transactionHash).toBe(txid(500));
    await rebuildSparkHistory({ coins: many, network });
    expect(await getRows()).toEqual(restored);
    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
  });

  it('does not fetch rows pushed out by the 500 entry limit again', async () => {
    const many = Array.from({ length: 502 }, (_, idx) =>
      makeCoin(1000, txid(idx + 1)),
    );
    multiGetTransactionByTxid.mockImplementation(async (ids: string[]) =>
      Object.fromEntries(
        ids.map(id => [id, makeTx({ time: parseInt(id, 16) })]),
      ),
    );
    await rebuildSparkHistory({ coins: many, network });
    await rebuildSparkHistory({
      fetchDetails: true,
      coins: many,
      network,
      sparkAddress: SPARK_ADDRESS,
    });
    expect(multiGetTransactionByTxid.mock.calls[0]?.[0]).toHaveLength(500);
    expect(await getRows()).toHaveLength(500);
    multiGetTransactionByTxid.mockClear();

    await rebuildSparkHistory({
      fetchDetails: true,
      coins: many,
      network,
      sparkAddress: SPARK_ADDRESS,
    });

    expect(multiGetTransactionByTxid).not.toHaveBeenCalled();
  });
});
