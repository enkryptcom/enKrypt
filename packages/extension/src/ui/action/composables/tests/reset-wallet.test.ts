import { afterEach, expect, it, vi } from 'vitest';
import {
  resettingWallet,
  useResetWallet,
  walletCleared,
} from '../reset-wallet';
import SparkHistoryState from '@/libs/utils/spark-history-state';
import {
  getActiveSparkHistoryOptions,
  withSparkHistoryLock,
} from '@/libs/utils/spark-history';
import { IndexedDBHelper } from '@action/db/indexedDB';
import 'fake-indexeddb/auto';
import type { Activity } from '@/types/activity';

vi.mock('@/libs/utils/updateAndSync/activateSparkWallet', () => ({
  activateSparkWallet: async () => 'wallet-a',
}));

const { lockAndReset, onboard } = vi.hoisted(() => ({
  lockAndReset: vi.fn(),
  onboard: vi.fn(),
}));
vi.mock('@/libs/keyring/keyring', () => ({
  default: class {
    reset = lockAndReset;
  },
}));
vi.mock('@/libs/utils/open-onboard', () => ({ default: onboard }));
afterEach(() => {
  walletCleared.value = false;
  resettingWallet.value = false;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('suspends sync during either reset and closes the action tab after clearing storage', async () => {
  const close = vi.spyOn(window, 'close').mockImplementation(() => {});
  const settings = useResetWallet();
  const forgot = useResetWallet();
  settings.reset.value = forgot.reset.value = 'Reset';
  const pending = forgot.resetAction();
  expect(resettingWallet.value).toBe(true);
  expect(settings.isDisabled.value).toBe(true);
  await pending;
  expect(lockAndReset).toHaveBeenCalledBefore(onboard);
  expect(onboard).toHaveBeenCalledBefore(close);
  expect(resettingWallet.value).toBe(true);
});

it('waits for an active history writer before clearing the wallet', async () => {
  vi.spyOn(window, 'close').mockImplementation(() => {});
  const settings = useResetWallet();
  settings.reset.value = 'Reset';
  let reset: Promise<void> | undefined;
  await withSparkHistoryLock(async () => {
    reset = settings.resetAction();
    await Promise.resolve();
    expect(lockAndReset).not.toHaveBeenCalled();
  });
  await reset;
  expect(lockAndReset).toHaveBeenCalled();
});

it('does not restore a recipient from a broadcast that finishes during reset', async () => {
  vi.spyOn(window, 'close').mockImplementation(() => {});
  const state = new SparkHistoryState();
  const options = await getActiveSparkHistoryOptions('Firo');
  const send = { transactionHash: 'old', to: 'private' } as Activity;
  let reply: Promise<void> | undefined;
  lockAndReset.mockImplementationOnce(async () => {
    await new IndexedDBHelper().resetDB();
    reply = state.addActivities([send], options);
  });
  const settings = useResetWallet();
  settings.reset.value = 'Reset';
  await settings.resetAction();
  expect(reply).toBeDefined();
  await reply;
  expect(await state.getAllActivities(options)).toEqual([]);
});

it('keeps storage and allows retry when the background did not lock', async () => {
  lockAndReset.mockRejectedValueOnce(new Error('offline'));
  const settings = useResetWallet();
  settings.reset.value = 'Reset';
  await settings.resetAction();
  expect(onboard).not.toHaveBeenCalled();
  expect(settings.resetFailed.value).toBe(true);
  expect(resettingWallet.value).toBe(false);
  expect(settings.isDisabled.value).toBe(false);
});

it('invalidates other action tabs even if opening onboarding fails', async () => {
  vi.spyOn(window, 'close').mockImplementation(() => {});
  vi.resetModules();
  const sibling = await import('../reset-wallet');
  onboard.mockRejectedValueOnce(new Error('tab blocked'));
  const settings = useResetWallet();
  settings.reset.value = 'Reset';
  await settings.resetAction();
  expect(walletCleared.value).toBe(true);
  await vi.waitFor(() => expect(sibling.walletCleared.value).toBe(true));
  expect(sibling.resettingWallet.value).toBe(true);
});
