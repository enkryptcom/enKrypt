import { describe, it, expect, vi, beforeEach } from 'vitest';
import 'fake-indexeddb/auto';
import { nextTick, ref } from 'vue';
import { NetworkNames } from '@enkryptcom/types';

const { getAllActivities } = vi.hoisted(() => ({
  getAllActivities: vi.fn(),
}));

vi.mock('@/libs/utils/spark-history-state', () => ({
  default: class {
    getAllActivities = getAllActivities;
  },
}));
vi.mock('@/libs/utils/updateAndSync/activateSparkWallet', () => ({
  activateSparkWallet: async () => 'wallet-a',
}));

import { useMergeSparkHistory } from '../merge-spark-history';
import { getSparkHistoryOptions } from '@/libs/utils/spark-history';
import { Activity } from '@/types/activity';

const shownRow = {
  transactionHash: 'tx',
  status: 'success',
  value: '1',
  type: 'spark_transaction',
  isIncoming: false,
  to: 'Hidden',
  timestamp: 1,
} as unknown as Activity;

const settle = async () => {
  await nextTick();
  await vi.waitFor(() => expect(getAllActivities).toHaveBeenCalled());
};

describe('useMergeSparkHistory', () => {
  beforeEach(() => {
    getAllActivities.mockReset();
  });

  const setup = (shown = shownRow, privateSource = true) => {
    const version = ref(0);
    const replaceActivity = vi.fn();
    const activitySources = new Map(
      privateSource
        ? [['tx', getSparkHistoryOptions(NetworkNames.Firo, 'wallet-a')]]
        : [],
    );
    const { isSparkActivity } = useMergeSparkHistory({
      networkName: () => NetworkNames.Firo,
      hasSelectedAccount: () => true,
      sparkHistoryVersion: () => version.value,
      getShownActivities: () => [shown],
      replaceActivity,
      addActivities: vi.fn(),
      activitySources,
    });
    return { version, replaceActivity, activitySources, isSparkActivity };
  };

  it('skips external status checks for recent private transactions only', () => {
    const { isSparkActivity } = setup();
    const recent = { ...shownRow, timestamp: Date.now() };
    expect(isSparkActivity(recent)).toBe(true);
    expect(isSparkActivity({ ...recent, transactionHash: 'public' })).toBe(
      false,
    );
  });

  it('updates a shown row whose amount was fixed', async () => {
    const { version, replaceActivity } = setup();
    getAllActivities.mockResolvedValue([
      { ...shownRow, type: 'transaction', value: '2' },
    ]);

    version.value++;
    await settle();

    expect(replaceActivity).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ type: 'transaction', value: '2' }),
    );
  });

  it('replaces an account placeholder and records its private source', async () => {
    const { version, replaceActivity, activitySources } = setup(
      shownRow,
      false,
    );
    const corrected = { ...shownRow, type: 'transaction', isIncoming: true };
    getAllActivities.mockResolvedValue([corrected]);
    version.value++;
    await settle();
    expect(replaceActivity).toHaveBeenCalledWith(0, corrected);
    expect(activitySources.get('tx')).toEqual(
      getSparkHistoryOptions(NetworkNames.Firo, 'wallet-a'),
    );
  });

  it('keeps a real public transaction for the selected account', async () => {
    const { version, replaceActivity } = setup(
      { ...shownRow, type: 'transaction' } as Activity,
      false,
    );
    getAllActivities.mockResolvedValue([{ ...shownRow, value: '2' }]);
    version.value++;
    await settle();
    expect(replaceActivity).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'removes a detached private row only (private %s)',
    async isPrivate => {
      const { version, replaceActivity, activitySources } = setup(
        shownRow,
        isPrivate,
      );
      getAllActivities.mockResolvedValue([]);
      version.value++;
      await settle();
      if (isPrivate) expect(replaceActivity).toHaveBeenCalledWith(0);
      else expect(replaceActivity).not.toHaveBeenCalled();
      expect(activitySources.has('tx')).toBe(false);
    },
  );

  it('leaves a shown row alone when nothing changed', async () => {
    const { version, replaceActivity } = setup();
    getAllActivities.mockResolvedValue([{ ...shownRow }]);

    version.value++;
    await settle();

    expect(replaceActivity).not.toHaveBeenCalled();
  });
});
