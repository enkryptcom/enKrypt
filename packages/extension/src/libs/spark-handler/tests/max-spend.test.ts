// @vitest-environment node
import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { networks, payments } from 'bitcoinjs-lib';
import { DB_DATA_KEYS, IndexedDBHelper } from '@action/db/indexedDB';
import { wasmInstance } from '@/libs/utils/wasm-loader';
import { buildSparkSpend } from '../build-spark-spend';
import { getSparkState } from '../generateSparkWallet';
import { getMintScript } from '../getMintScript';
import { getMintTxData } from '../getMintTxData';
import { serializeMintContext } from '../serializeMintContext';

vi.mock('@/providers/bitcoin/libs/utils', () => ({}));

const db = new IndexedDBHelper();
const wasm = await wasmInstance.getInstance();
const seed = Buffer.alloc(32, 7);
const { defaultAddress: address } = (await getSparkState(seed, 0))!;
const networkInfo = { ...networks.bitcoin, pubKeyHash: 0x52 };
const transparent = payments.p2pkh({
  hash: Buffer.alloc(20, 3),
  network: networkInfo,
}).address!;

// Mint a local test coin and use it as its own cover set.
const fund = async (value: number, transparentFeePerInput?: number) => {
  const txHash = Buffer.alloc(32, 1);
  const hash = txHash.toString('base64');
  const utxos = [{ txHash, txHashLength: 32, vout: 0 }];
  const script = getMintScript(
    await getMintTxData({
      wasmModule: wasm,
      address,
      amount: String(value),
      utxos,
    }),
  );
  const coin = [
    script.subarray(1).toString('base64'),
    hash,
    serializeMintContext(utxos).context.toString('base64'),
  ];
  await db.saveData(DB_DATA_KEYS.myCoins, [
    { coin, setId: 1, tag: 'one', value: BigInt(value), isUsed: false },
  ]);
  await db.saveData(DB_DATA_KEYS.sets, [
    { coins: [coin], setHash: hash, blockHash: hash },
  ]);
  await db.saveData(DB_DATA_KEYS.sparkSpendStats, { transparentFeePerInput });
};

const build = (amount: string, to: string, isMax = true) =>
  buildSparkSpend(
    wasm,
    {
      networkInfo,
      sender: { address, diversifier: 0 },
      to,
      amount,
      isMax,
      dust: 10000,
      isSparkTransaction: to === address,
      seed,
      lockTime: 1,
    },
    vi.fn(),
  );

it.each([undefined, 4500])(
  'rejects a stale Max balance with cached rate %s',
  async rate => {
    await fund(5_000_000, rate);
    await expect(build('0.02', transparent)).rejects.toThrow(/balance changed/);
    await expect(build('0.02', address)).rejects.toThrow(/balance changed/);
    await expect(build('0.06', transparent)).rejects.toThrow(/balance changed/);
    const sent = await build('0.05', transparent);
    expect(sent.recipientAmount).toBeGreaterThan(4_990_000);
    expect(sent.recipientAmount + sent.fee).toBeLessThanOrEqual(5_000_000);
  },
);

it('still sends typed amounts and private Max from the current balance', async () => {
  await fund(5_000_000);
  const typed = await build('0.02', transparent, false);
  expect(typed.recipientAmount).toBe(2_000_000);
  const sent = await build('0.05', address);
  expect(sent.recipientAmount + sent.fee).toBe(5_000_000);
});

it.each([
  [address, undefined],
  [transparent, undefined],
  [transparent, 3500],
] as const)('rejects Max below dust after fees (%s, %s)', async (to, rate) => {
  await fund(10_000, rate);
  await expect(build('0.0001', to)).rejects.toThrow(
    'Not enough balance after fees',
  );
});

it('allows exact dust, probing when a cached fee would undershoot', async () => {
  await fund(13_403);
  expect((await build('0.00013403', address)).recipientAmount).toBe(10_000);
  await fund(14_471, 4500);
  expect((await build('0.00014471', transparent)).recipientAmount).toBe(10_000);
});
