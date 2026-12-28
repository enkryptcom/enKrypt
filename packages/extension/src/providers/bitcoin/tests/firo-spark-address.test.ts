// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnkryptAccount } from '@enkryptcom/types';
import { getCurrentContext } from '@/libs/messenger/extension';
import { getAccountsByNetworkName } from '@/libs/utils/accounts';
import { getSparkAddresses } from '@/libs/spark-handler/getSparkAddresses';
import { getSparkAddress } from '@action/composables/get-spark-address';
import { getSparkSpendKey } from '../libs/firo-wallet/spark-key';
import { buildSparkSpend } from '@/libs/spark-handler/build-spark-spend';
import { wasmInstance } from '@/libs/utils/wasm-loader';
import firo from '../networks/firo';

vi.mock('@/libs/messenger/extension', () => ({
  getCurrentContext: vi.fn(() => 'popup'),
}));
vi.mock('@/libs/utils/accounts', () => ({ getAccountsByNetworkName: vi.fn() }));
vi.mock('@action/utils/firo-secrets-guard', () => ({
  handleFiroSecretsError: () => false,
}));
vi.mock('../libs/firo-wallet/spark-key', () => ({ getSparkSpendKey: vi.fn() }));
vi.mock('../libs/electrum-client/electrum-client', () => ({
  firoElectrum: {},
}));

vi.mock('@action/db/indexedDB', () => ({
  DB_DATA_KEYS: {},
  IndexedDBHelper: class {
    async waitInit() {}
    async readData() {
      return undefined;
    }
  },
}));
vi.mock('@/libs/utils/updateAndSync/markCoinsAsPendingSpent', () => ({
  getActivePendingSpentTags: async () => [],
}));

describe('Spark receive and change addresses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Historical test vector, also exercised in keyring/tests/spark-key.test.ts.
  const seed = Buffer.from(
    'b0683c1e3c798a3d6171b3673a588e01fe7059e8ee41da5c908adbbaa3e518f5',
    'hex',
  );
  const expected =
    'sm1ns9kelrrcy9r90n5ghuqrwzk0ad24drvdf9x0jfpavrucjnnrp2e7mrdarzcsms2qvd3p42hzm3v9cng545ukzwhuddp6w2wf3n8vdphe5favm638yzq3pa2nwegwh5vmjjst0cl4fgle';
  it('leaves the public address in the connection window without requesting a Spark key', async () => {
    vi.mocked(getCurrentContext).mockReturnValueOnce('new-window');
    vi.mocked(getAccountsByNetworkName).mockResolvedValue([
      { address: 'public', pathIndex: 0 } as EnkryptAccount,
    ]);
    await expect(getSparkAddress(firo, 'public')).resolves.toBeNull();
    expect(getSparkSpendKey).not.toHaveBeenCalled();
  });

  it('uses the registered path index for raw and displayed addresses, including beyond the old scan window', async () => {
    const address =
      '0x021aa21d5f77b1be591d0a0a847cb7412a344f4e768b93d55b3eeab3b7e8a4a252';
    vi.mocked(getAccountsByNetworkName).mockResolvedValue([
      { address, pathIndex: 40 } as EnkryptAccount,
    ]);
    vi.mocked(getSparkSpendKey).mockResolvedValue(seed);
    await expect(getSparkAddress(firo, 'unknown')).resolves.toBeNull();
    expect(getSparkSpendKey).not.toHaveBeenCalled();
    await expect(getSparkAddress(firo, address)).resolves.toBe(expected);
    await expect(
      getSparkAddress(firo, firo.displayAddress(address)),
    ).resolves.toBe(expected);
  });

  it('recognizes all registered diversifiers using the same wallet key', async () => {
    vi.mocked(getAccountsByNetworkName).mockResolvedValue([
      { pathIndex: 0 } as EnkryptAccount,
      { pathIndex: 40 } as EnkryptAccount,
    ]);
    const owned = await getSparkAddresses(seed);
    expect(owned.size).toBe(2);
    expect(owned.has(expected)).toBe(true);
    expect((await getSparkAddresses(Buffer.alloc(32, 1))).has(expected)).toBe(
      false,
    );
  });

  it('checks the address shown for this account before using it for change', async () => {
    const wasm = await wasmInstance.getInstance();
    const build = (diversifier: number) =>
      buildSparkSpend(
        wasm,
        {
          networkInfo: firo.networkInfo,
          sender: { address: expected, diversifier },
          to: expected,
          isSparkTransaction: true,
          isMax: false,
          dust: 10000,
          amount: '1',
          seed,
          lockTime: 1,
        },
        vi.fn(),
      );
    await expect(build(1)).rejects.toThrow(/sender address/);
    // The matching address reaches coin selection against an empty wallet.
    await expect(build(40)).rejects.toThrow(/Not enough Spark balance/);
  });
});
