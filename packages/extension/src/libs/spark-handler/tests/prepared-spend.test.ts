// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { networks } from 'bitcoinjs-lib';
import { getSparkSpendKey } from '@/providers/bitcoin/libs/firo-wallet/spark-key';
import { isCurrentSparkSpend, sendFromSparkAddress } from '..';

vi.mock('@/providers/bitcoin/libs/firo-wallet/spark-key', () => ({
  getSparkSpendKey: vi.fn(),
}));
vi.mock('@/providers/bitcoin/libs/firo-wallet/base-firo-wallet', () => ({
  BaseFiroWallet: class {
    async getTipHeight() {
      return 1;
    }
  },
}));
vi.mock('@/providers/bitcoin/libs/utils', () => ({
  isSparkAddress: async (to: string) => to.includes('-'),
}));
vi.mock('../getSparkAddresses', () => ({
  getSparkAddresses: async (key: Buffer) => new Set(['sm1-' + key[0] + '-4']),
}));
vi.mock('../generateSparkWallet', () => ({
  getSparkState: async (key: Buffer, index: number) => ({
    defaultAddress: `sm1-${key[0]}-${index}`,
  }),
}));

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['public', false],
  ['SM1-2-4', false],
  ['sm1-1-3', true],
  ['SM1-1-3', true],
  ['sm1-1-4', true],
  ['SM1-1-4', true],
  ['sm1-1-0', true],
  ['SM1-1-0', true],
] as const)(
  'binds the preview and ownership of %s to the worker key',
  async (recipient, isSelfSend) => {
    const key = vi.mocked(getSparkSpendKey);
    key.mockResolvedValue(Buffer.alloc(32, 1));
    vi.stubGlobal(
      'Worker',
      class {
        onmessage!: (event: unknown) => void;
        terminate() {}
        postMessage({ seed, dust }: { seed: Uint8Array; dust: number }) {
          expect(seed[0]).toBe(1);
          expect(dust).toBe(10000);
          key.mockResolvedValue(Buffer.alloc(32, 2));
          this.onmessage({ data: { type: 'result', result: { hex: '00' } } });
        }
      },
    );

    const spend = await sendFromSparkAddress(networks.bitcoin, recipient, '1', {
      dust: 10000,
      sender: { address: 'sm1-1-3', diversifier: 3 },
    });
    expect(spend.walletId).toBe('sm1-1-0');
    expect(spend.isSelfSend).toBe(isSelfSend);
    expect(await isCurrentSparkSpend(spend)).toBe(false);
    key.mockRejectedValueOnce(new Error('locked'));
    await expect(isCurrentSparkSpend(spend)).rejects.toThrow('locked');
    key.mockResolvedValue(Buffer.alloc(32, 1));
    expect(await isCurrentSparkSpend(spend)).toBe(true);
  },
);
