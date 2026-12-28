// @vitest-environment node
import * as ecc from '@bitcoinerlab/secp256k1';
import { networks, payments } from 'bitcoinjs-lib';
import { describe, expect, it, vi } from 'vitest';
import { getMintTxData } from '../getMintTxData';
import { prepareMint } from '../prepareMint';

vi.mock('../getMintTxData', () => ({
  getMintTxData: vi.fn(async () => [{ scriptPubKey: 'd1'.repeat(300) }]),
}));
vi.mock('@/providers/bitcoin/libs/firo-wallet/base-firo-wallet', () => ({
  validator: (key: Buffer, hash: Buffer, signature: Buffer) =>
    ecc.verify(hash, key, signature),
}));

const network = { ...networks.bitcoin, pubKeyHash: 0x52 };
const secret = Buffer.alloc(32, 1);
const publicKey = Buffer.from(ecc.pointFromScalar(secret)!);
const address = payments.p2pkh({ pubkey: publicKey, network }).address!;
const input = { txid: 'aa'.repeat(32), vout: 2, satoshis: 100000, address };
const options = () => ({
  wasmModule: {} as WasmModule,
  network,
  address: 'spark-address',
  amount: '50000',
  dust: 10000,
  feeRate: 10,
  spendableUtxos: [input],
  addressKeyPairs: {
    [address]: {
      publicKey,
      sign: vi.fn(async (hash: Buffer) => Buffer.from(ecc.sign(hash, secret))),
    },
  },
});

describe('Spark mint confirmation', () => {
  it.each([5, 10, 20, 25])(
    'uses the real mint script for Max at %i sat/B',
    async feeRate => {
      const args = options();
      const mint = await prepareMint({ ...args, isMax: true, feeRate });
      expect(args.addressKeyPairs[address]!.sign).not.toHaveBeenCalled();
      expect(getMintTxData).toHaveBeenLastCalledWith(
        expect.objectContaining({
          amount: mint.amount,
          utxos: [
            {
              txHash: Buffer.from(input.txid, 'hex').reverse(),
              txHashLength: 32,
              vout: input.vout,
            },
          ],
        }),
      );
      const tx = await mint.sign();
      expect(tx.outs).toHaveLength(1);
      expect(tx.outs[0]!.value).toBe(Number(mint.amount));
      expect(Number(mint.fee)).toBe(input.satoshis - tx.outs[0]!.value);
      expect(Number(mint.fee)).toBe(470 * feeRate);
      expect(Number(mint.fee)).toBeGreaterThanOrEqual(
        tx.virtualSize() * feeRate,
      );
    },
  );

  it.each([
    ['84960', 10000, '5040'],
    ['84961', 0, '15039'],
  ])(
    'shows the actual fee and avoids dust change for %s',
    async (amount, change, fee) => {
      const mint = await prepareMint({ ...options(), amount });
      const tx = await mint.sign();
      expect(tx.outs[0]!.value).toBe(Number(amount));
      expect(tx.outs[1]?.value ?? 0).toBe(change);
      expect(mint.fee).toBe(fee);
      expect(
        tx.outs.reduce((sum, output) => sum + output.value, Number(mint.fee)),
      ).toBe(input.satoshis);
    },
  );

  it.each(['0', '9999', '10000.5', '95301', '100001', 'NaN'])(
    'rejects an invalid or unaffordable mint of %s',
    async amount => {
      await expect(prepareMint({ ...options(), amount })).rejects.toThrow();
    },
  );

  it('rejects a Max mint that would fall below dust after fees', async () => {
    await expect(
      prepareMint({
        ...options(),
        isMax: true,
        spendableUtxos: [{ ...input, satoshis: 14699 }],
      }),
    ).rejects.toThrow('Not enough balance after fees');
  });

  it('refuses to sign with another account', async () => {
    const args = options();
    args.addressKeyPairs[address]!.publicKey = Buffer.from(
      ecc.pointFromScalar(Buffer.alloc(32, 2))!,
    );
    const mint = await prepareMint(args);
    await expect(mint.sign()).rejects.toThrow('Invalid signing key');
    expect(args.addressKeyPairs[address]!.sign).not.toHaveBeenCalled();
  });
});
