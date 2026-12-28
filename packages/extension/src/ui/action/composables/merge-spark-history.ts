import { watch } from 'vue';
import { NetworkNames } from '@enkryptcom/types';
import { Activity, ActivityType } from '@/types/activity';
import { ActivityOptions } from '@/libs/activity-state/types';
import {
  getActiveSparkHistoryOptions,
  isSparkHistoryOptions,
} from '@/libs/utils/spark-history';
import SparkHistoryState from '@/libs/utils/spark-history-state';

type MergeSparkHistoryOptions = {
  networkName: () => string;
  hasSelectedAccount: () => boolean;
  sparkHistoryVersion: () => number;
  getShownActivities: () => Pick<
    Activity,
    'transactionHash' | 'status' | 'value' | 'type' | 'isIncoming' | 'to'
  >[];
  replaceActivity: (index: number, activity?: Activity) => void;
  addActivities: (activities: Activity[]) => void;
  activitySources: Map<string, ActivityOptions>;
};

/**
 * Adds private (Spark) rows saved by a sync to the activity list already on
 * screen, and refreshes the status of the ones shown, without reloading the
 * whole list (see sparkHistoryVersion in useUpdateActivityState).
 */
export const useMergeSparkHistory = ({
  networkName,
  hasSelectedAccount,
  sparkHistoryVersion,
  getShownActivities,
  replaceActivity,
  addActivities,
  activitySources,
}: MergeSparkHistoryOptions) => {
  const sparkHistoryState = new SparkHistoryState();
  let pendingActivityLoads = 0;
  let isSparkMergeSkipped = false;

  // Status comes from the public sets and spent tags. Querying an explorer
  // for a private transaction would reveal its ID.
  const isSparkActivity = (act: Pick<Activity, 'transactionHash'>): boolean => {
    const source = activitySources.get(act.transactionHash);
    return !!source && isSparkHistoryOptions(source);
  };

  const mergeSparkHistory = async () => {
    if (networkName() !== NetworkNames.Firo || !hasSelectedAccount()) {
      return;
    }
    // A full load is in flight and would overwrite this merge; run it once
    // the load is done (see finishActivityLoad).
    if (pendingActivityLoads > 0) {
      isSparkMergeSkipped = true;
      return;
    }
    const sparkOptions = await getActiveSparkHistoryOptions(
      networkName(),
    ).catch(() => null);
    if (!sparkOptions) return;
    const sparkActivities =
      await sparkHistoryState.getAllActivities(sparkOptions);
    if (pendingActivityLoads > 0) {
      isSparkMergeSkipped = true;
      return;
    }

    const shownActivities = getShownActivities();
    const shownIndexes = new Map(
      shownActivities.map((act, idx) => [act.transactionHash, idx]),
    );
    const added: Activity[] = [];
    for (const act of sparkActivities) {
      if (!act.transactionHash) continue;
      const shownIndex = shownIndexes.get(act.transactionHash);
      if (shownIndex === undefined) {
        activitySources.set(act.transactionHash, sparkOptions);
        added.push(act);
        continue;
      }
      shownIndexes.delete(act.transactionHash);
      const source = activitySources.get(act.transactionHash);
      const shown = shownActivities[shownIndex];
      const replacesPlaceholder =
        shown?.type === ActivityType.spark_transaction &&
        act.type === ActivityType.transaction;
      // A sync can also fix a row's amount or direction, not just its status.
      const isChanged =
        !!shown &&
        (shown.status !== act.status ||
          shown.value !== act.value ||
          shown.type !== act.type ||
          shown.isIncoming !== act.isIncoming ||
          shown.to !== act.to);
      if (
        replacesPlaceholder ||
        (source && isSparkHistoryOptions(source) && isChanged)
      ) {
        activitySources.set(act.transactionHash, sparkOptions);
        replaceActivity(shownIndex, act);
      }
    }
    // Remove detached private rows from the bottom so indexes stay valid.
    for (const [transactionHash, index] of [...shownIndexes].reverse()) {
      if (!transactionHash || !isSparkActivity({ transactionHash })) continue;
      activitySources.delete(transactionHash);
      replaceActivity(index);
    }
    if (!added.length) return;

    addActivities(added);
  };

  const startActivityLoad = () => {
    pendingActivityLoads++;
  };

  const finishActivityLoad = () => {
    pendingActivityLoads--;
    if (pendingActivityLoads === 0 && isSparkMergeSkipped) {
      isSparkMergeSkipped = false;
      mergeSparkHistory();
    }
  };

  watch(sparkHistoryVersion, mergeSparkHistory);

  return {
    isSparkActivity,
    startActivityLoad,
    finishActivityLoad,
  };
};
