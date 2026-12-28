// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { BitcoinSigner } from '@enkryptcom/signer-bitcoin';
import type { EnkryptAccount } from '@enkryptcom/types';
import { address } from 'bitcoinjs-lib';
import { Transaction } from 'bitcoinjs-lib-firo';
import API from '../libs/api-firo';
import firo from '../networks/firo';
import { FiroTransactionSigner } from '../ui/libs/signer';
import AccountState from '../libs/accounts-state';
import getBalance from '../methods/btc_getBalance';
import { InternalMethods } from '@/types/messenger';

const { sign, electrum } = vi.hoisted(() => ({
  sign: vi.fn(),
  electrum: vi.fn(),
}));
vi.mock('@/libs/messenger/internal-messenger', () => ({ default: sign }));
vi.mock('@enkryptcom/hw-wallets', () => ({ default: vi.fn() }));
vi.mock('../libs/electrum-client/electrum-client', () => ({
  firoElectrum: { multiGetUnspentTransactions: electrum },
}));
vi.mock('@/libs/spark-handler/generateSparkWallet', () => ({}));

const signer = new BitcoinSigner();
const mnemonic = {
  mnemonic:
    'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  extraWord: 'test',
};
const key = await signer.generate(mnemonic, "m/44'/136'/0'/0/1");
const account = { address: key.address } as EnkryptAccount;
const first = firo.displayAddress(account.address);
const other = firo.displayAddress(
  (await signer.generate(mnemonic, "m/44'/136'/0'/0/2")).address!,
);
const previous = new Transaction();
previous.addInput(Buffer.alloc(32), 0);
previous.addOutput(address.toOutputScript(first, firo.networkInfo), 100000);
previous.addOutput(address.toOutputScript(other, firo.networkInfo), 200000);
const txid = previous.getId();
const raw = previous.toHex();
const utxos = [
  { address: first, satoshis: 100000, confirmations: 1, txid, raw, vout: 0 },
  { address: other, satoshis: 200000, confirmations: 1, txid, raw, vout: 1 },
  { address: first, satoshis: 50000, confirmations: 0 },
];
const api = new API('https://example.org', firo.networkInfo);
const fetch = vi.fn(async (url: string) => ({
  ok: true,
  json: async () => (url.endsWith('/utxo') ? utxos : { rawtx: raw }),
}));

describe('Firo account isolation', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('keeps concurrent raw public key and displayed address balances separate', async () => {
    vi.stubGlobal('fetch', fetch);
    await expect(
      Promise.all([api.getBalance(account.address), api.getBalance(other)]),
    ).resolves.toEqual(['100000', '200000']);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      [first, other].map(
        a => `https://example.org/insight-api-zcoin/addrs/${a}/utxo`,
      ),
    );
  });

  it('returns only the approved account to a dapp', async () => {
    vi.stubGlobal('fetch', fetch);
    const approved = vi.spyOn(AccountState.prototype, 'getApprovedAddresses');
    const request = {
      method: 'btc_getBalance',
      options: { domain: 'example.org' },
    };
    const read = () =>
      new Promise((resolve, reject) =>
        getBalance.call(
          { network: firo },
          request,
          (err, balance) => (err ? reject(err) : resolve(balance)),
          vi.fn(),
        ),
      );
    approved.mockResolvedValueOnce([]);
    await expect(read()).resolves.toBe('');
    expect(fetch).not.toHaveBeenCalled();
    approved.mockResolvedValueOnce([account.address]);
    await expect(read()).resolves.toMatchObject({ total: 100000 });
    expect(fetch.mock.calls[0][0]).toContain(`/${first}/utxo`);
  });

  it('uses only the selected address on Electrum fallback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    electrum.mockResolvedValue(utxos);
    await expect(api.getBalance(first)).resolves.toBe('100000');
    await expect(api.getUTXOs(other)).resolves.toMatchObject([
      { address: other },
    ]);
    expect(electrum.mock.calls.map(([addresses]) => addresses)).toEqual([
      [first],
      [other],
    ]);
  });

  it('rejects inputs belonging to another account before signing', async () => {
    await expect(
      FiroTransactionSigner({
        account,
        network: firo,
        payload: {
          inputs: [{ address: other, hash: txid, raw, index: 1 }],
          outputs: [],
        },
      }),
    ).rejects.toThrow(/account/);
    expect(sign).not.toHaveBeenCalled();
  });

  it('signs only the selected account through the keyring for public sends and mints', async () => {
    vi.stubGlobal('fetch', fetch);
    sign.mockImplementation(async ({ method, params }) => {
      expect(method).toBe(InternalMethods.sign);
      expect(params[1]).toEqual(account);
      return { result: JSON.stringify(await signer.sign(params[0], key)) };
    });
    const { spendableUtxos, addressKeyPairs } =
      await api.getSpendableUtxosWithKeyPairs(account);
    expect(spendableUtxos).toMatchObject([{ address: first }]);
    expect(Object.keys(addressKeyPairs)).toEqual([first]);
    expect(sign).not.toHaveBeenCalled();
    const tx = await FiroTransactionSigner({
      account,
      network: firo,
      payload: {
        inputs: spendableUtxos.map(u => ({ ...u, hash: u.txid })),
        outputs: [{ address: other, value: 99000 }],
      },
    });
    expect(tx.ins[0].script.length).toBeGreaterThan(0);
    expect(sign).toHaveBeenCalledTimes(1);
  });
});
