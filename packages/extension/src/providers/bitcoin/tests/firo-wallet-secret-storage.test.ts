// @vitest-environment node
// (the bitcoinjs ecc check rejects jsdom's typed arrays)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BrowserStorageArea } from '@enkryptcom/types';
import BrowserStorage from '@/libs/common/browser-storage';
import { InternalStorageNamespace } from '@/types/provider';
import configs from '@/providers/bitcoin/libs/firo-wallet/configs';
import { BaseFiroWallet } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';
import { isFiroSecretsRequiredError } from '@/providers/bitcoin/libs/firo-wallet/errors';

const { createMemoryArea, diskArea } = vi.hoisted(() => {
  /** In-memory stand-in for a browser storage area. */
  const createMemoryArea = () => {
    const data: Record<string, any> = {};
    return {
      data,
      async get(key: string) {
        return key in data ? { [key]: structuredClone(data[key]) } : {};
      },
      async set(items: Record<string, any>) {
        Object.assign(data, structuredClone(items));
      },
      async remove(keys: string | string[]) {
        [keys].flat().forEach(k => delete data[k]);
      },
      async clear() {
        Object.keys(data).forEach(k => delete data[k]);
      },
    };
  };
  return { createMemoryArea, diskArea: createMemoryArea() };
});

// Stands in for localforage (IndexedDB), the non-secret Firo storage.
vi.mock('@/libs/common/browser-storage', async () => {
  const { Storage } = await import('@enkryptcom/storage');
  return {
    default: class extends Storage {
      constructor(namespace: string, storage?: BrowserStorageArea) {
        super(namespace, { storage: storage ?? diskArea });
      }
    },
  };
});

vi.mock('@/providers/bitcoin/libs/electrum-client/electrum-client', () => ({
  firoElectrum: {},
}));
vi.mock('@/libs/spark-handler/generateSparkWallet', () => ({
  getSparkState: vi.fn(),
}));

const MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const SECRET_KEY = configs.STORAGE_KEYS.FIRO_WALLET_SECRET;

const diskStorage = new BrowserStorage(InternalStorageNamespace.firoWallet);

describe('BaseFiroWallet secret storage', () => {
  let session: ReturnType<typeof createMemoryArea>;

  beforeEach(async () => {
    session = createMemoryArea();
    vi.stubGlobal('chrome', { storage: { session } });
    await diskStorage.remove(SECRET_KEY);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the secret in session storage, not on disk', async () => {
    await new BaseFiroWallet().setSecret(MNEMONIC);

    const stored = session.data[InternalStorageNamespace.firoWallet];
    expect(stored[SECRET_KEY].secret).toBe(MNEMONIC);
    expect(await diskStorage.get(SECRET_KEY)).toBeNull();
  });

  it('reads the secret from session storage in another instance', async () => {
    await new BaseFiroWallet().setSecret(MNEMONIC);
    const wallet = new BaseFiroWallet();

    expect(await wallet.hasSecret()).toBe(true);
    expect((await wallet.getSecret()).length).toBe(64);
  });

  it('removes a copy an earlier version left on disk', async () => {
    await diskStorage.set(SECRET_KEY, { secret: MNEMONIC, seed: 'old' });

    await new BaseFiroWallet().clearSecret();
    expect(await diskStorage.get(SECRET_KEY)).toBeNull();

    await diskStorage.set(SECRET_KEY, { secret: MNEMONIC, seed: 'old' });
    await new BaseFiroWallet().setSecret(MNEMONIC);
    expect(await diskStorage.get(SECRET_KEY)).toBeNull();
  });

  it('does not use a copy left on disk', async () => {
    await diskStorage.set(SECRET_KEY, { secret: MNEMONIC, seed: 'old' });
    expect(await new BaseFiroWallet().hasSecret()).toBe(false);
  });

  it('asks for the password after the secret is cleared', async () => {
    const wallet = new BaseFiroWallet();
    await wallet.setSecret(MNEMONIC);
    await wallet.clearSecret();

    expect(await wallet.hasSecret()).toBe(false);
    const error = await wallet.getSecret().catch(e => e);
    expect(isFiroSecretsRequiredError(error)).toBe(true);
  });

  it('keeps the secret on disk as before without session storage', async () => {
    // Firefox before 115 has no session storage.
    vi.unstubAllGlobals();
    vi.stubGlobal('chrome', undefined);
    vi.stubGlobal('browser', undefined);
    const wallet = new BaseFiroWallet();

    await wallet.setSecret(MNEMONIC);
    expect((await diskStorage.get(SECRET_KEY)).secret).toBe(MNEMONIC);
    expect(await wallet.hasSecret()).toBe(true);

    await wallet.clearSecret();
    expect(await diskStorage.get(SECRET_KEY)).toBeNull();
    expect(await wallet.hasSecret()).toBe(false);
  });
});
