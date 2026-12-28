import { ref, watch, Ref } from 'vue';
import { NetworkNames } from '@enkryptcom/types';
import { BaseNetwork } from '@/types/base-network';
import { AccountsHeaderData } from '@action/types/account';
import type { SparkHistorySnapshot } from './synchronize-spark-state';
import { rebuildSparkHistory } from '@/libs/utils/updateAndSync/rebuildSparkHistory';

export const useUpdateActivityState = (
  networkRef: Ref<BaseNetwork>,
  sparkUnusedTxDetails: Ref<SparkHistorySnapshot | null>,
  accountHeaderData: Ref<AccountsHeaderData>,
) => {
  // Bumped after each sync so an open activity page shows the new rows
  // (see useMergeSparkHistory).
  const sparkHistoryVersion = ref(0);

  watch(
    [
      sparkUnusedTxDetails,
      networkRef,
      () => accountHeaderData.value.selectedAccount?.address,
    ],
    async ([snapshot]) => {
      const network = networkRef.value;
      const selectedAccount = accountHeaderData.value.selectedAccount;

      if (network.name !== NetworkNames.Firo || !selectedAccount || !snapshot) {
        return;
      }

      // Private history belongs to the whole wallet and is rebuilt from its
      // coins, so it comes back after the extension is reinstalled.
      try {
        await rebuildSparkHistory({
          ...snapshot,
          network,
          sparkAddress: accountHeaderData.value.sparkAccount?.defaultAddress,
        });
        sparkHistoryVersion.value++;
      } catch (error) {
        console.error('Failed to rebuild Spark history', error);
      }
    },
    { deep: true },
  );

  return { sparkHistoryVersion };
};
