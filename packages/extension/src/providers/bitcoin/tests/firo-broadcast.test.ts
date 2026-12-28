// @vitest-environment node
import { Transaction } from 'bitcoinjs-lib-firo';
import { afterEach, describe, expect, it, vi } from 'vitest';
import API from '../libs/api-firo';
import FiroElectrum from '../libs/electrum-client/electrum-client';
import {
  FiroBroadcastPendingError,
  FiroBroadcastRejectedError,
} from '../libs/firo-broadcast-errors';

vi.mock('../types/bitcoin-network', () => ({ getAddress: vi.fn() }));
vi.mock('../libs/firo-wallet/base-firo-wallet', () => ({
  BaseFiroWallet: class {
    broadcastTransaction(raw: string) {
      return electrum.broadcast(raw);
    }
  },
  SATOSHI: 100000000,
}));

const electrum = new FiroElectrum();
const api = new API('https://example.org', {} as API['networkInfo']);
const tx = new Transaction();
tx.addInput(Buffer.alloc(32), 0xffffffff, 0xffffffff, Buffer.from('d3', 'hex'));
tx.addOutput(Buffer.from('d1', 'hex'), 0);
tx.setPayload(Buffer.alloc(300, 1));
const raw = tx.toHex();
const txid = tx.getId();
const other = 'aa'.repeat(32);

const insight = (status: number, response: string) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(response, { status })),
  );
};

describe('Firo broadcast acknowledgement', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('accepts the matching local id without a fallback', async () => {
    const fallback = vi.spyOn(electrum, 'broadcast');
    insight(200, JSON.stringify({ txid }));
    await expect(api.broadcastTx(raw)).resolves.toEqual({ txid });
    expect(fallback).not.toHaveBeenCalled();
  });

  it('retries the same transaction if Insight returns a different id', async () => {
    insight(200, JSON.stringify({ txid: other }));
    const fallback = vi.spyOn(electrum, 'broadcast').mockResolvedValue(txid);
    await expect(api.broadcastTx(raw)).resolves.toEqual({ txid });
    expect(fallback).toHaveBeenCalledWith(raw);
  });

  it('does not report success when Electrum is disconnected', async () => {
    insight(503, 'Service unavailable');
    await expect(electrum.broadcast(raw)).rejects.toThrow();
    await expect(api.broadcastTx(raw)).rejects.toBeInstanceOf(
      FiroBroadcastPendingError,
    );
  });

  it.each([other, '', undefined])(
    'keeps a local id for uncertain response %s',
    async result => {
      insight(200, '{}');
      vi.spyOn(electrum, 'broadcast').mockResolvedValue(result as string);
      await expect(api.broadcastTx(raw)).rejects.toMatchObject({ txid });
    },
  );

  it('keeps a possible submission pending even if fallback rejects', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timeout')));
    vi.spyOn(electrum, 'broadcast').mockRejectedValue('txn-mempool-conflict');
    await expect(api.broadcastTx(raw)).rejects.toBeInstanceOf(
      FiroBroadcastPendingError,
    );
  });

  it('uses the id including the extra payload for either duplicate response', async () => {
    insight(400, 'txn-already-known');
    await expect(api.broadcastTx(raw)).resolves.toEqual({ txid });
    insight(503, 'Service unavailable');
    vi.spyOn(electrum, 'broadcast').mockRejectedValue('txn-already-in-mempool');
    await expect(api.broadcastTx(raw)).resolves.toEqual({ txid });
  });

  it('reconciles a lost reply against the submitted transaction bytes', async () => {
    insight(503, 'Service unavailable');
    const lookup = vi
      .spyOn(api, 'getRawTransaction')
      .mockResolvedValueOnce(raw);
    await expect(api.broadcastTx(raw)).resolves.toEqual({ txid });
    expect(lookup).toHaveBeenCalledWith(txid);
    lookup.mockResolvedValueOnce('00');
    await expect(api.broadcastTx(raw)).rejects.toMatchObject({ txid });
  });

  it('still reports a definite rejection', async () => {
    insight(400, 'txn-mempool-conflict');
    vi.spyOn(electrum, 'broadcast').mockRejectedValue('txn-mempool-conflict');
    await expect(api.broadcastTx(raw)).rejects.toBeInstanceOf(
      FiroBroadcastRejectedError,
    );
  });
});
