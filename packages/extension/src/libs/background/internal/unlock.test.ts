import { describe, expect, it, vi } from 'vitest';
import type KeyRingBase from '@/libs/keyring/keyring';
import { initAccounts } from '@/libs/utils/initialize-wallet';
import { InternalMethods } from '@/types/messenger';
import unlock from './unlock';

vi.mock('@/libs/utils/initialize-wallet', () => ({ initAccounts: vi.fn() }));

describe('unlock', () => {
  it.each([true, false])(
    'rejects stale initialization even if locked = %s',
    async locked => {
      const keyring = {
        unlock: vi.fn().mockResolvedValue(undefined),
        lock: vi.fn(),
        lockVersion: 0,
        isLocked: () => locked,
      };
      vi.mocked(initAccounts).mockImplementationOnce(async () => {
        keyring.lockVersion++;
      });
      const response = await unlock(keyring as unknown as KeyRingBase, {
        method: InternalMethods.unlock,
        params: ['test', true],
      });
      expect(response.result).toBeUndefined();
      expect(response.error?.message).toContain('locked');
      expect(keyring.lock).not.toHaveBeenCalled();
    },
  );

  it('accepts initialization while the same unlock is active', async () => {
    const keyring = {
      unlock: vi.fn().mockResolvedValue(undefined),
      isLocked: () => false,
      lockVersion: 0,
    };
    const response = await unlock(keyring as unknown as KeyRingBase, {
      method: InternalMethods.unlock,
      params: ['test', true],
    });
    expect(response.result).toBe('true');
  });

  it('locks again if account initialization fails after authentication', async () => {
    const keyring = {
      unlock: vi.fn().mockResolvedValue(undefined),
      lock: vi.fn(),
    };
    vi.mocked(initAccounts).mockRejectedValueOnce(new Error('init failed'));
    const response = await unlock(keyring as unknown as KeyRingBase, {
      method: InternalMethods.unlock,
      params: ['test', true],
    });
    expect(response.error?.message).toContain('init failed');
    expect(keyring.lock).toHaveBeenCalledOnce();
  });
});
