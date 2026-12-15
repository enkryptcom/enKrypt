import * as ecc from '@bitcoinerlab/secp256k1';
import { Storage } from '@enkryptcom/storage';
import { NetworkNames } from '@enkryptcom/types';
import BigNumber from 'bignumber.js';
import type { BIP32Interface } from 'bip32';
import * as bip32 from 'bip32';
import * as bip39 from 'bip39';
import * as bitcoin from 'bitcoinjs-lib';
import ECPairFactory, { ECPairInterface } from 'ecpair';
import { PaymentType } from '../../types/bitcoin-network';
import {
  AnonymitySetMetaModel,
  AnonymitySetModel,
  UnspentTxOutputModel,
} from '../electrum-client/abstract-electrum';
import { firoElectrum } from '../electrum-client/electrum-client';
import configs from './configs';
import { FiroSecretsRequiredError } from './errors';
import { getSessionStorageArea } from './session-storage';
import { getSparkState } from '@/libs/spark-handler/generateSparkWallet';
import BrowserStorage from '@/libs/common/browser-storage';
import { InternalStorageNamespace } from '@/types/provider';

bitcoin.initEccLib(ecc);

// Initialize ECPair
const ECPair = ECPairFactory(ecc);

export const validator = (
  pubkey: Buffer,
  msghash: Buffer,
  signature: Buffer,
): boolean => ECPair.fromPublicKey(pubkey).verify(msghash, signature);

const EXTERNAL_INDEX = 0;
const INTERNAL_INDEX = 1;

export const SATOSHI = new BigNumber(100000000);
export const FIRO_BASE_PATH = "m/44'/136'/0'/0";

const NETWORK = {
  name: NetworkNames.Firo,
  messagePrefix: '\x18Zcoin Signed Message:\n',
  bech32: 'bc',
  bip32: {
    public: 0x0488b21e,
    private: 0x0488ade4,
  },
  pubKeyHash: 0x52,
  scriptHash: 0x07,
  wif: 0xd2,
  dustThreshold: null,
  paymentType: PaymentType.P2PKH,
  maxFeeRate: 5000 * 2,
};

export class BaseFiroWallet {
  #storage: Storage;
  #secretStorage: Storage | undefined;
  secret: string | undefined = undefined;
  seed: string = '';
  network = NETWORK;
  balance: number = 0;
  private addresses2Check: string[] | null = null;

  next_free_address_index = 0;
  next_free_change_address_index = 0;
  internal_addresses_cache: {
    [index: number]: string;
  } = {};
  external_addresses_cache: {
    [index: number]: string;
  } = {};
  _xPub: string = ''; // cache
  _node0: BIP32Interface | undefined = undefined;
  _node1: BIP32Interface | undefined = undefined;

  constructor() {
    this.#storage = new BrowserStorage(InternalStorageNamespace.firoWallet);
  }

  /** The secret lives in session storage, in memory only, never on disk.
   * Firefox before 115 has none and keeps it in #storage as before. Looked up
   * on first use: the Spark workers load this class but have no session
   * storage (see getSessionStorageArea). */
  #getSecretStorage(): Storage {
    if (!this.#secretStorage) {
      const sessionArea = getSessionStorageArea();
      this.#secretStorage = sessionArea
        ? new BrowserStorage(InternalStorageNamespace.firoWallet, sessionArea)
        : this.#storage;
    }
    return this.#secretStorage;
  }

  /** Earlier versions kept the secret in #storage (IndexedDB, on disk). */
  async #removeSecretFromDisk(): Promise<void> {
    if (this.#getSecretStorage() === this.#storage) return;
    await this.#storage.remove(configs.STORAGE_KEYS.FIRO_WALLET_SECRET);
  }

  async setSecret(secret: string): Promise<void> {
    this.secret = secret;
    this.seed = (await bip39.mnemonicToSeed(this.secret)).toString('hex');
    await this.#getSecretStorage().set(
      configs.STORAGE_KEYS.FIRO_WALLET_SECRET,
      {
        secret,
        seed: this.seed,
      },
    );
    await this.#removeSecretFromDisk();
  }

  async clearSecret(): Promise<void> {
    this.secret = undefined;
    this.seed = '';
    this._xPub = '';
    this._node0 = undefined;
    this._node1 = undefined;
    this.internal_addresses_cache = {};
    this.external_addresses_cache = {};
    this.addresses2Check = null;
    await this.#getSecretStorage().remove(
      configs.STORAGE_KEYS.FIRO_WALLET_SECRET,
    );
    // Also runs on every background start, so a copy an earlier version left
    // on disk is removed after updating.
    await this.#removeSecretFromDisk();
  }

  private async getStoredSecret(): Promise<{ secret: string; seed: string }> {
    const value = await this.#getSecretStorage().get(
      configs.STORAGE_KEYS.FIRO_WALLET_SECRET,
    );
    if (!value || !value.secret) {
      throw new FiroSecretsRequiredError();
    }
    return value;
  }

  async hasSecret(): Promise<boolean> {
    const value = await this.#getSecretStorage().get(
      configs.STORAGE_KEYS.FIRO_WALLET_SECRET,
    );
    return !!value?.secret;
  }

  async getSecret(): Promise<Buffer> {
    const { secret } = await this.getStoredSecret();
    return bip39.mnemonicToSeedSync(secret);
  }

  async getAddressKeyPairMapping(
    addresses: string[],
  ): Promise<Record<string, ECPairInterface>> {
    const iterationsLimit = Math.floor(addresses.length / 2);
    const addressKeyPairs: Record<string, ECPairInterface> = {};

    const { secret } = await this.getStoredSecret();

    const seed = bip39.mnemonicToSeedSync(secret);
    const root = bip32.fromSeed(seed, this.network);

    let dd = 0;
    let idx = 0;

    for (let index = 0; index < addresses.length; index++) {
      const address = addresses[index];

      let dPath = ``;

      if (index >= iterationsLimit) {
        dd = 1;
        dPath = `m/44'/136'/0'/${dd}/${idx}`;
        idx += 1;
      } else {
        dPath = `m/44'/136'/0'/${dd}/${index}`;
      }

      const child = root.derivePath(dPath);
      const keyPair = ECPair.fromPrivateKey(child.privateKey!, {
        network: this.network,
      });
      const { address: derivedAddress } = bitcoin.payments.p2pkh({
        pubkey: child.publicKey,
        network: this.network,
      });

      if (address !== derivedAddress) {
        throw new Error(
          `Firo key derivation mismatch for address ${address}: derived ${derivedAddress}`,
        );
      }

      addressKeyPairs[address!] = keyPair;
    }
    return addressKeyPairs;
  }

  async getSpendableUtxos(numAddresses: string[]) {
    const addressKeyPairMapping =
      await this.getAddressKeyPairMapping(numAddresses);
    const allUtxos = [];

    for (let index = 0; index < numAddresses.length; index++) {
      const address = numAddresses[index] as string;
      const keyPair = addressKeyPairMapping[address];
      try {
        const data =
          await firoElectrum.getUnspentTransactionsByAddress(address);

        if (data.length > 0) {
          // Filter for confirmed UTXOs
          const spendableUtxos = data.filter(utxo => utxo.confirmations > 0);

          allUtxos.push(...spendableUtxos.map(utxo => ({ ...utxo, keyPair })));
        }
      } catch (error) {
        console.error(
          `❌ Error fetching UTXOs for ${address}:`,
          (error as { message: string }).message,
        );
      }
    }
    console.debug(`🔹 Total Spendable UTXOs: ${allUtxos.length}`);
    return { spendableUtxos: allUtxos, addressKeyPairs: addressKeyPairMapping };
  }

  async getOnlySpendableUtxos() {
    const address2Check = await this.getTransactionsAddresses();

    const utxos = await firoElectrum.multiGetUnspentTransactions(address2Check);

    const filteredUtxos = utxos.filter(utxo => utxo.confirmations > 0);

    return filteredUtxos.map((utxo: UnspentTxOutputModel) => ({
      ...utxo,
      index: utxo.vout,
    }));
  }

  async getPublicBalance(): Promise<BigNumber> {
    const address2Check = await this.getTransactionsAddresses();

    const utxos = await firoElectrum.multiGetUnspentTransactions(
      address2Check,
      false,
    );
    const spendable = utxos.filter(el => el.confirmations > 0);

    let balanceSat = 0;

    spendable.forEach(el => {
      balanceSat += el.satoshis;
    });

    await this.#storage.set(configs.STORAGE_KEYS.FIRO_WALLET_PUBLIC_BALANCE, {
      balanceSat,
    });

    return new BigNumber(balanceSat);
  }

  async getXpub(): Promise<string> {
    if (this._xPub !== '') {
      return this._xPub;
    }

    const { seed } = await this.getStoredSecret();

    const root = bip32.fromSeed(Buffer.from(seed, 'hex'), this.network);
    this._xPub = root
      .deriveHardened(44)
      .deriveHardened(136)
      .deriveHardened(0)
      .neutered()
      .toBase58();
    return this._xPub;
  }

  private initAddresses2Check = async () => {
    if (this.addresses2Check?.length) {
      return this.addresses2Check;
    }
    const address2Check = await this.getTransactionsAddresses();
    this.addresses2Check = address2Check;
    return address2Check;
  };

  async getAddressIndex(address: string) {
    const address2Check = await this.initAddresses2Check();
    return address2Check.indexOf(address);
  }

  async getSparkAddressAsync(
    currentAddress: string,
  ): Promise<string | undefined> {
    const currentIndex = await this.getAddressIndex(currentAddress);

    if (currentIndex === -1) {
      return undefined;
    }

    const sparkState = await getSparkState(currentIndex);
    return sparkState?.defaultAddress;
  }

  async _getInternalAddressByIndex(index: number): Promise<string | undefined> {
    return this._getNodeAddressByIndex(INTERNAL_INDEX, index);
  }

  async _getExternalAddressByIndex(index: number): Promise<string | undefined> {
    return this._getNodeAddressByIndex(EXTERNAL_INDEX, index);
  }

  async _getNodeAddressByIndex(node: number, index: number) {
    index = index * 1; // cast to int
    if (node === EXTERNAL_INDEX) {
      if (this.external_addresses_cache[index]) {
        return this.external_addresses_cache[index]; // cache hit
      }
    }

    if (node === INTERNAL_INDEX) {
      if (this.internal_addresses_cache[index]) {
        return this.internal_addresses_cache[index]; // cache hit
      }
    }

    if (node === EXTERNAL_INDEX && !this._node0) {
      const xpub = await this.getXpub();
      const hdNode = bip32.fromBase58(xpub, this.network);
      this._node0 = hdNode.derive(node);
    }

    if (node === INTERNAL_INDEX && !this._node1) {
      const xpub = await this.getXpub();
      const hdNode = bip32.fromBase58(xpub, this.network);
      this._node1 = hdNode.derive(node);
    }

    let address;
    if (node === EXTERNAL_INDEX) {
      address = this._nodeToLegacyAddress(this._node0!.derive(index));
    }

    if (node === INTERNAL_INDEX) {
      address = this._nodeToLegacyAddress(this._node1!.derive(index));
    }

    if (node === EXTERNAL_INDEX) {
      return (this.external_addresses_cache[index] = address!);
    }

    if (node === INTERNAL_INDEX) {
      return (this.internal_addresses_cache[index] = address!);
    }
  }

  _nodeToLegacyAddress(hdNode: BIP32Interface) {
    return bitcoin.payments.p2pkh({
      pubkey: hdNode.publicKey,
      network: this.network,
    }).address;
  }

  async getTransactionsAddresses(): Promise<string[]> {
    await this.getXpub();
    const address2Fetch: string[] = [];
    // external addresses first
    for (let c = 0; c < this.next_free_address_index + 40; c++) {
      const extAddr = (await this._getExternalAddressByIndex(c)) as string;
      address2Fetch.push(extAddr);
    }

    for (let c = 0; c < this.next_free_change_address_index + 40; c++) {
      const intAddr = await this._getInternalAddressByIndex(c);
      address2Fetch.push(intAddr!);
    }

    return address2Fetch;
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
