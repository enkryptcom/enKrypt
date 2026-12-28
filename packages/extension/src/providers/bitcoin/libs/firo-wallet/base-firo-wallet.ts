import * as ecc from '@bitcoinerlab/secp256k1';
import BigNumber from 'bignumber.js';
import * as bitcoin from 'bitcoinjs-lib';
import {
  AnonymitySetMetaModel,
  AnonymitySetModel,
} from '../electrum-client/abstract-electrum';
import { firoElectrum } from '../electrum-client/electrum-client';

bitcoin.initEccLib(ecc);

export const validator = (
  pubkey: Buffer,
  msghash: Buffer,
  signature: Buffer,
): boolean => ecc.verify(msghash, pubkey, signature);

export const SATOSHI = new BigNumber(100000000);
export const FIRO_BASE_PATH = "m/44'/136'/0'/0";

export class BaseFiroWallet {
  async getOnlySpendableUtxos(address: string, fetchRaw = true) {
    const utxos = await firoElectrum.multiGetUnspentTransactions(
      [address],
      fetchRaw,
    );
    return utxos.filter(u => u.address === address && u.confirmations > 0);
  }

  async getSetsMeta() {
    return this.getAllSparkAnonymitySetMeta();
  }

  async fetchAllAnonymitySets() {
    const setsMeta = await this.getSetsMeta();

    const setsPromises = setsMeta.map(async (metaItem, i) => {
      console.debug(`starting to fetch setId: ${i + 1}`);
      const [firstChunk, secondChunk] = await Promise.all([
        this.fetchAnonymitySetSector(
          i + 1,
          metaItem.blockHash,
          0,
          Math.floor(metaItem.size / 2),
        ),
        this.fetchAnonymitySetSector(
          i + 1,
          metaItem.blockHash,
          Math.floor(metaItem.size / 2),
          metaItem.size,
        ),
      ]);

      return {
        blockHash: metaItem.blockHash,
        setHash: metaItem.setHash,
        coins: [...firstChunk.coins, ...secondChunk.coins],
      };
    });

    return (await Promise.all(setsPromises)) as AnonymitySetModel[];
  }

  async getUsedSparkCoinsTags(startPoint: number) {
    return await firoElectrum.getUsedCoinsTags(startPoint);
  }

  async getUsedCoinsTagsTxHashes(startNumber: number) {
    return await firoElectrum.getUsedCoinsTagsTxHashes(startNumber);
  }

  async fetchAnonymitySetSector(
    setId: number,
    latestBlockHash: string,
    startIndex: number,
    endIndex: number,
  ): Promise<{ coins: string[][] }> {
    return firoElectrum.getSparkAnonymitySetSector([
      String(setId),
      latestBlockHash,
      String(startIndex),
      String(endIndex),
    ]);
  }

  async getAllSparkAnonymitySetMeta(): Promise<AnonymitySetMetaModel[]> {
    return firoElectrum.getAllSparkAnonymitySetMeta();
  }

  async getTipHeight(): Promise<number> {
    return firoElectrum.getTipHeight();
  }

  async getTipHeader() {
    return firoElectrum.getTipHeader();
  }

  async getBlockHeader(height: number) {
    return firoElectrum.getBlockHeader(height);
  }

  async broadcastTransaction(hex: string): Promise<string> {
    return firoElectrum.broadcast(hex);
  }

  /** Fetches full raw transactions (including vExtraPayload of special
   * transactions such as Spark spends) by txid via electrum. */
  async getRawTransactions(txids: string[]): Promise<Record<string, string>> {
    const result = await firoElectrum.multiGetTransactionByTxid(
      txids,
      45,
      false,
    );
    return result as unknown as Record<string, string>;
  }
}
