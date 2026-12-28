// @vitest-environment node
// (the bitcoinjs ecc check rejects jsdom's typed arrays)
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { BrowserStorageArea } from '@enkryptcom/types';
import BrowserStorage from '@/libs/common/browser-storage';
import { InternalStorageNamespace } from '@/types/provider';
import { InternalMethods } from '@/types/messenger';
import sendUsingInternalMessengers from '@/libs/messenger/internal-messenger';
import { clearLegacyFiroStorage } from '../libs/firo-wallet/session-storage';
import {
  getSparkSpendKey,
  hasSparkSpendKey,
} from '../libs/firo-wallet/spark-key';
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

vi.mock('@/libs/messenger/internal-messenger', () => ({ default: vi.fn() }));

const send = vi.mocked(sendUsingInternalMessengers);
const namespace = InternalStorageNamespace.firoWallet;
const diskStorage = new BrowserStorage(namespace);
const secret = { secret: 'legacy mnemonic', seed: 'legacy seed' };

describe('Firo secret lifecycle', () => {
  let session: ReturnType<typeof createMemoryArea>;

  beforeEach(async () => {
    session = createMemoryArea();
    vi.stubGlobal('chrome', { storage: { session } });
    await diskStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('removes both legacy copies on startup', async () => {
    await diskStorage.set('firo_wallet_secret', secret);
    await session.set({ [namespace]: { firo_wallet_secret: secret } });
    await clearLegacyFiroStorage();
    expect(session.data[namespace]).toBeUndefined();
    expect(diskArea.data[namespace]).toBeUndefined();
  });

  it('ignores stale secrets and checks the background on every request', async () => {
    await diskStorage.set('firo_wallet_secret', secret);
    await session.set({ [namespace]: { firo_wallet_secret: secret } });
    send.mockResolvedValueOnce({ result: 'true' }).mockResolvedValueOnce({});
    expect(await hasSparkSpendKey()).toBe(false);
    expect(
      isFiroSecretsRequiredError(await getSparkSpendKey().catch(e => e)),
    ).toBe(true);
    expect(send.mock.calls.map(([req]) => req.method)).toEqual([
      InternalMethods.isLocked,
      InternalMethods.getSparkSpendKey,
    ]);
  });

  it.each([true, false])(
    'never writes a secret with session support %s',
    async hasSession => {
      if (!hasSession) vi.stubGlobal('chrome', undefined);
      await clearLegacyFiroStorage();
      const key = Buffer.alloc(32, 1);
      send
        .mockResolvedValueOnce({ result: 'false' })
        .mockResolvedValueOnce({
          result: JSON.stringify('0x' + key.toString('hex')),
        });
      expect(await hasSparkSpendKey()).toBe(true);
      expect(await getSparkSpendKey()).toEqual(key);
      expect(session.data[namespace]).toBeUndefined();
      expect(diskArea.data[namespace]).toBeUndefined();
      send.mockResolvedValueOnce({});
      await expect(getSparkSpendKey()).rejects.toThrow(/FIRO_SECRETS_REQUIRED/);
    },
  );
});
