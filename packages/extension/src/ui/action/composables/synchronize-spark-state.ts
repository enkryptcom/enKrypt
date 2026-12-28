import { ref, watch, Ref } from 'vue';
import { NetworkNames } from '@enkryptcom/types';
import { startCoinSetSync } from '@/libs/utils/updateAndSync/updateCoinSet';
import { BaseNetwork } from '@/types/base-network';
import {
  markCoinsAsUsed,
  SyncedSparkCoin,
} from '@/libs/utils/updateAndSync/markCoinsAsUsed';
import { handleFiroSecretsError } from '@action/utils/firo-secrets-guard';
import { loadSparkWallet } from '@/libs/utils/updateAndSync/activateSparkWallet';
import { getSparkAddresses } from '@/libs/spark-handler/getSparkAddresses';
import {
  getSparkHistoryOptions,
  type SparkHistoryOptions,
} from '@/libs/utils/spark-history';

export type SparkHistorySnapshot = {
  coins: SyncedSparkCoin[];
  ownedAddresses: Set<string>;
  history: SparkHistoryOptions;
};

export const useSynchronizeSparkState = (
  networkRef: Ref<BaseNetwork | null>,
  onBalanceCalculated?: () => void | Promise<void>,
) => {
  const isCoinFetchPending = ref(false);
  const isTagFetchPending = ref(false);
  const isSyncFailed = ref(false);
  const sparkUnusedTxDetails = ref<SparkHistorySnapshot | null>(null);

  watch(
    () => networkRef.value?.name,
    (name, _, onCleanup) => {
      if (name !== NetworkNames.Firo) return;

      isCoinFetchPending.value = true;
      isTagFetchPending.value = true;
      const controller = new AbortController();
      let needsScan = true;
      let worker: Worker | undefined;
      let walletId: string;
      let resetId: string | undefined;
      let ownedAddresses = new Set<string>();

      const scanCoins = async () => {
        const wallet = await loadSparkWallet(controller.signal);
        const { key } = wallet;
        walletId = wallet.walletId;
        resetId = wallet.resetId;
        if (controller.signal.aborted) return;
        if (!ownedAddresses.has(walletId)) {
          ownedAddresses = await getSparkAddresses(key);
          ownedAddresses.add(walletId);
          if (controller.signal.aborted) return;
        }
        const seed = new Uint8Array(key);

        const scanner = new Worker(
          new URL('../workers/sparkCoinInfoWorker.ts', import.meta.url),
          { type: 'module' },
        );
        worker = scanner;
        try {
          await new Promise<void>((resolve, reject) => {
            scanner.onmessage = event => {
              if (event.data?.error) reject(new Error(event.data.error));
              else resolve();
            };
            scanner.onerror = reject;
            scanner.onmessageerror = reject;
            scanner.postMessage({ seed, walletId, resetId }, [seed.buffer]);
          });
        } finally {
          scanner.terminate();
          worker = undefined;
        }
      };

      const stop = startCoinSetSync({
        onUpdate: async changed => {
          if (needsScan || changed) {
            isCoinFetchPending.value = true;
            isTagFetchPending.value = true;
            isSyncFailed.value = false;
            await scanCoins();
            if (controller.signal.aborted) return;
            needsScan = false;
            isCoinFetchPending.value = false;
          }

          // Spends can confirm without a new set being downloaded.
          const { coins, revision } = await markCoinsAsUsed(walletId, resetId);
          if (controller.signal.aborted) return;
          await onBalanceCalculated?.();
          if (controller.signal.aborted) return;
          sparkUnusedTxDetails.value = {
            coins,
            ownedAddresses,
            history: {
              ...getSparkHistoryOptions(name, walletId, resetId),
              revision,
            },
          };
          isTagFetchPending.value = false;
          isSyncFailed.value = false;
        },
        onError: error => {
          needsScan = true;
          isSyncFailed.value = true;
          isCoinFetchPending.value = false;
          isTagFetchPending.value = false;
          handleFiroSecretsError(error);
        },
      });

      onCleanup(() => {
        controller.abort();
        stop();
        worker?.terminate();
        isCoinFetchPending.value = false;
        isTagFetchPending.value = false;
        isSyncFailed.value = false;
        sparkUnusedTxDetails.value = null;
      });
    },
    { immediate: true },
  );

  return {
    isCoinFetchPending,
    isTagFetchPending,
    isSyncFailed,
    sparkUnusedTxDetails,
  };
};
