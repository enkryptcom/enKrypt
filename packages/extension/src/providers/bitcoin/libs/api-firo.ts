import { BTCRawInfo } from '@/types/activity';
import { ProviderAPIInterface } from '@/types/provider';
import { BitcoinNetworkInfo, FiroTxType, FiroUnspentType } from '../types';
import { getAddress as getBitcoinAddress } from '../types/bitcoin-network';
import { BaseFiroWallet } from './firo-wallet/base-firo-wallet';
import { UnspentTxOutputModel } from '@/providers/bitcoin/libs/electrum-client/abstract-electrum';
import { address, type SignerAsync } from 'bitcoinjs-lib';
import type { EnkryptAccount } from '@enkryptcom/types';
import { Transaction as FTransaction } from 'bitcoinjs-lib-firo';
import { validateFiroInputs } from './validate-firo-inputs';
import {
  FiroBroadcastPendingError,
  FiroBroadcastRejectedError,
  FiroElectrumUnavailableError,
  isAlreadyBroadcastError,
} from './firo-broadcast-errors';

class API implements ProviderAPIInterface {
  node: string;
  networkInfo: BitcoinNetworkInfo;
  #wallet: BaseFiroWallet;

  constructor(node: string, networkInfo: BitcoinNetworkInfo) {
    this.node = node;
    this.networkInfo = networkInfo;
    this.#wallet = new BaseFiroWallet();
  }

  public get api() {
    return this;
  }

  private getAddress(pubkey: string) {
    const value = getBitcoinAddress(pubkey, this.networkInfo);
    if (
      address.fromBase58Check(value).version !== this.networkInfo.pubKeyHash
    ) {
      throw new Error('Invalid Firo account address');
    }
    return value;
  }

  async init(): Promise<void> {}

  async getRawTransaction(hash: string): Promise<string | null> {
    return fetch(`${this.node}/insight-api-zcoin/rawtx/${hash}`)
      .then(res => res.json())
      .then((tx: { rawtx: string; error: unknown }) => {
        if (tx.error) return null;
        if (!tx.rawtx) return null;
        return tx.rawtx;
      })
      .catch(() => null);
  }
  async getTransactionStatus(hash: string): Promise<BTCRawInfo | null> {
    return fetch(`${this.node}/insight-api-zcoin/tx/${hash}`)
      .then(res => res.json())
      .then((tx: FiroTxType) => {
        if ((tx as any).message) return null;
        if (tx.blockheight < 0) return null;
        const rawInfo: BTCRawInfo = {
          blockNumber: tx.blockheight,
          fee: Number(tx.fees),
          inputs: tx.vin
            .filter(t => t.addresses && t.addresses.length)
            .map(input => ({
              address: input.addresses![0],
              value: Number(input.value),
            })),
          outputs: tx.vout
            .filter(
              t => t.scriptPubKey.addresses && t.scriptPubKey.addresses.length,
            )
            .map(output => ({
              address: output.scriptPubKey.addresses![0],
              value: Number(output.value),
              pkscript: output.scriptPubKey.hex,
            })),
          transactionHash: tx.txid,
          timestamp: tx.time * 1000,
        };
        return rawInfo;
      })
      .catch(() => null);
  }

  async getBalance(pubkey: string): Promise<string> {
    try {
      const address = this.getAddress(pubkey);
      const utxos = await this.#fetchUtxos(address).catch(() =>
        this.#wallet.getOnlySpendableUtxos(address, false),
      );
      return utxos.reduce((sum, u) => sum + u.satoshis, 0).toString();
    } catch {
      return '0';
    }
  }

  async #fetchUtxos(address: string): Promise<FiroUnspentType[]> {
    const res = await fetch(
      `${this.node}/insight-api-zcoin/addrs/${address}/utxo`,
    );
    const utxos = await res.json();
    if (!res.ok || !Array.isArray(utxos))
      throw new Error('Invalid UTXO response');
    return utxos.filter(u => u.address === address && u.confirmations > 0);
  }

  async #getUTXOsViaHTTP(address: string): Promise<UnspentTxOutputModel[]> {
    const utxos = await this.#fetchUtxos(address);
    if (!utxos.length) return [];

    const uniqueTxids = [...new Set(utxos.map(u => u.txid))];
    const rawTxs = await Promise.all(
      uniqueTxids.map(txid => this.getRawTransaction(txid)),
    );
    const rawByTxid = new Map(uniqueTxids.map((txid, i) => [txid, rawTxs[i]]));

    const isValidRaw = (raw: string | null | undefined, txid: string) => {
      if (!raw) return false;
      try {
        return FTransaction.fromHex(raw).getId() === txid;
      } catch {
        return false;
      }
    };

    // The insight API strips vExtraPayload from special transactions
    // (e.g. Spark spends), so their raw hex no longer hashes to the txid;
    // refetch those complete via electrum.
    const invalidTxids = uniqueTxids.filter(
      txid => !isValidRaw(rawByTxid.get(txid), txid),
    );
    if (invalidTxids.length) {
      const electrumRaws = await this.#wallet.getRawTransactions(invalidTxids);
      for (const txid of invalidTxids) {
        rawByTxid.set(txid, electrumRaws[txid] ?? null);
      }
    }

    return utxos.map(u => {
      const raw = rawByTxid.get(u.txid);
      if (!raw) throw new Error(`Missing raw tx for ${u.txid}`);
      return {
        txid: u.txid,
        vout: u.vout,
        index: u.vout,
        satoshis: u.satoshis,
        amount: u.amount,
        height: u.height ?? 0,
        confirmations: u.confirmations,
        address: u.address,
        scriptPubKey: u.scriptPubKey,
        raw,
      };
    });
  }

  async broadcastTx(rawtx: string): Promise<{ txid: string }> {
    const txid = FTransaction.fromHex(rawtx).getId();
    let rejected = false;
    try {
      const res = await fetch(`${this.node}/insight-api-zcoin/tx/send`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ rawtx }),
      });
      // Insight often answers a rejection with plain text, not JSON.
      const text = await res.text();
      let response;
      try {
        response = JSON.parse(text);
      } catch {
        response = text;
      }
      if (res.ok && response?.txid === txid) return { txid };
      if (
        !response?.txid &&
        [response, response?.error].some(isAlreadyBroadcastError)
      ) {
        return { txid };
      }
      rejected = res.status === 400 || res.status === 422;
    } catch {
      // A lost reply does not tell us whether the transaction was accepted.
    }

    try {
      if ((await this.#wallet.broadcastTransaction(rawtx)) === txid) {
        return { txid };
      }
    } catch (error) {
      if (isAlreadyBroadcastError(error)) return { txid };
      // Electrum reports node rejections as strings and socket failures as
      // Errors. Only fail when neither transport could have accepted the tx.
      if (
        rejected &&
        (typeof error === 'string' ||
          error instanceof FiroElectrumUnavailableError)
      ) {
        throw new FiroBroadcastRejectedError('Firo transaction rejected');
      }
    }

    if ((await this.getRawTransaction(txid)) === rawtx) return { txid };
    throw new FiroBroadcastPendingError(txid);
  }

  async getSpendableUtxosWithKeyPairs(account: EnkryptAccount): Promise<{
    spendableUtxos: UnspentTxOutputModel[];
    addressKeyPairs: Record<string, SignerAsync>;
  }> {
    const address = this.getAddress(account.address);
    const spendableUtxos = await this.getUTXOs(address);
    // Only the extension UI has access to the internal signing bridge.
    const { PSBTSigner } = await import('./psbt-signer');
    return {
      spendableUtxos,
      addressKeyPairs: { [address]: PSBTSigner(account, this) },
    };
  }

  async getUTXOs(pubkey: string): Promise<UnspentTxOutputModel[]> {
    const address = this.getAddress(pubkey);
    let spendableUtxos: UnspentTxOutputModel[];
    try {
      spendableUtxos = await this.#getUTXOsViaHTTP(address);
    } catch (err) {
      console.error(
        'Firo getUTXOs via HTTP failed, falling back to electrum:',
        err,
      );
      spendableUtxos = await this.#wallet.getOnlySpendableUtxos(address);
    }

    if ((spendableUtxos as any).message || !spendableUtxos.length) return [];
    validateFiroInputs(spendableUtxos, this.networkInfo);
    spendableUtxos.sort((a, b) => a.satoshis - b.satoshis);

    return spendableUtxos.map(el => ({
      ...el,
      index: el.vout,
      value: el.satoshis,
    }));
  }
}
export default API;
