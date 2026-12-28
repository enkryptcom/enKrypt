import { InternalStorageNamespace } from '@/types/provider';
import KeyRing from '@enkryptcom/keyring';
import {
  EnkryptAccount,
  Errors,
  HWWalletAdd,
  KeyPairAdd,
  KeyRecordAdd,
  MnemonicWithExtraWord,
  SignerType,
  SignOptions,
  WalletType,
} from '@enkryptcom/types';
import BrowserStorage from '../common/browser-storage';

const WALLET_LOCK = 'enkrypt-wallet';

export class KeyRingBase {
  #keyring: KeyRing;
  #lockVersion = 0;
  #walletVersion?: string;
  constructor() {
    const browserStorage = new BrowserStorage(InternalStorageNamespace.keyring);
    this.#keyring = new KeyRing(browserStorage);
  }
  async init(options: {
    mnemonic: string;
    password: string;
    extraWord?: string;
  }): Promise<void> {
    await navigator.locks.request(WALLET_LOCK, () =>
      this.#keyring.init(options.password, {
        mnemonic: options.mnemonic,
        extraWord: options.extraWord,
      }),
    );
  }
  // Each storage write replaces the entire keyring. Keep reads and writes
  // together and reject imports that outlived the wallet they unlocked.
  async #mutate<T>(write: () => Promise<T>): Promise<T> {
    return await navigator.locks.request(WALLET_LOCK, async () => {
      const current = await this.#keyring.getWalletVersion();
      if (!current || (this.#walletVersion && this.#walletVersion !== current))
        throw new Error(Errors.KeyringErrors.NotInitialized);
      return write();
    });
  }
  async reset(): Promise<void> {
    // Reset runs in the popup, separate from the unlocked background keyring.
    this.lock();
    const { lockBackgroundKeyring } =
      await import('../messenger/internal-messenger');
    // Queue deletion before signalling the background on the next microtask.
    // This cancels an ongoing unlock and keeps later unlocks behind deletion.
    const locked = Promise.resolve().then(lockBackgroundKeyring);
    const deletion = navigator.locks.request(WALLET_LOCK, async () => {
      await locked;
      // Keep the wallet available for retry until its private caches are gone.
      const { IndexedDBHelper } = await import('@action/db/indexedDB');
      await new IndexedDBHelper().resetDB();
      const remaining = Object.values(InternalStorageNamespace).filter(
        name => name !== InternalStorageNamespace.keyring,
      );
      await Promise.all(
        remaining.map(name => new BrowserStorage(name).clear()),
      );
      await new BrowserStorage(InternalStorageNamespace.keyring).clear();
    });
    await Promise.all([locked, deletion]);
  }
  getNewAccount(options: {
    basePath: string;
    signerType: SignerType;
  }): Promise<EnkryptAccount> {
    return this.#keyring.createKey({
      name: '',
      basePath: options.basePath,
      signerType: options.signerType,
      walletType: WalletType.mnemonic,
    });
  }
  saveNewAccount(options: KeyRecordAdd): Promise<EnkryptAccount> {
    return this.#mutate(() => this.#keyring.createAndSaveKey(options));
  }
  sign(
    hexMessage: `0x${string}`,
    options: SignOptions,
  ): Promise<`0x${string}`> {
    return this.#keyring
      .sign(hexMessage, options)
      .then((hex: string) => hex as `0x${string}`);
  }
  getEthereumEncryptionPublicKey(options: SignOptions): Promise<string> {
    return this.#keyring.getEthereumEncryptionPublicKey(options);
  }
  ethereumDecrypt(
    encryptedMessage: string,
    options: SignOptions,
  ): Promise<string> {
    return this.#keyring.ethereumDecrypt(encryptedMessage, options);
  }
  getKeysArray(): Promise<EnkryptAccount[]> {
    return this.#keyring.getKeysArray();
  }
  getKeysObject(): Promise<{ [key: string]: EnkryptAccount }> {
    return this.#keyring.getKeysObject();
  }
  getSparkSpendKey(): Promise<string> {
    return this.#keyring.getSparkSpendKey();
  }
  addHWAccount(account: HWWalletAdd): Promise<EnkryptAccount> {
    return this.#mutate(() => this.#keyring.addHWAccount(account));
  }
  addKeyPair(account: KeyPairAdd, password: string): Promise<EnkryptAccount> {
    return this.#mutate(() => this.#keyring.addKeyPair(account, password));
  }
  isLocked(): boolean {
    return this.#keyring.isLocked();
  }
  get lockVersion(): number {
    return this.#lockVersion;
  }
  async unlock(password: string): Promise<void> {
    const version = this.#lockVersion;
    // Import and restore also authenticate outside the background keyring.
    await navigator.locks.request(WALLET_LOCK, async () => {
      const walletVersion = await this.#keyring.getWalletVersion();
      if (version !== this.#lockVersion)
        throw new Error(Errors.KeyringErrors.Locked);
      await this.#keyring.unlockMnemonic(password);
      this.#walletVersion = walletVersion;
    });
  }
  lock(): void {
    this.#lockVersion++;
    return this.#keyring.lock();
  }
  getMnemonic(password: string): Promise<MnemonicWithExtraWord> {
    return this.#keyring.getMnemonic(password);
  }
  isInitialized(): Promise<boolean> {
    return this.#keyring.isInitialized();
  }
  renameAccount(address: string, newName: string): Promise<EnkryptAccount> {
    return this.#mutate(() => this.#keyring.renameAccount(address, newName));
  }
  deleteAccount(address: string): Promise<void> {
    return this.#mutate(() => this.#keyring.deleteAccount(address));
  }
}
export default KeyRingBase;
