import { computed, ref } from 'vue';
import KeyRingBase from '@/libs/keyring/keyring';
import openOnboard from '@/libs/utils/open-onboard';
import { withSparkHistoryLock } from '@/libs/utils/spark-history';

// Both reset dialogs can be opened over an active Firo account.
export const resettingWallet = ref(false);
export const walletCleared = ref(false);

// An expanded action page can still be scanning when another tab resets.
const resets = new BroadcastChannel('enkrypt-wallet-reset');
resets.onmessage = () => {
  resettingWallet.value = true;
  walletCleared.value = true;
  window.close();
};

export const useResetWallet = () => {
  const reset = ref('');
  const resetFailed = ref(false);
  const isDisabled = computed(
    () => reset.value !== 'Reset' || resettingWallet.value,
  );

  const resetAction = async () => {
    if (isDisabled.value) return;
    resettingWallet.value = true;
    resetFailed.value = false;
    try {
      await withSparkHistoryLock(() => new KeyRingBase().reset());
    } catch {
      resettingWallet.value = false;
      resetFailed.value = true;
      return;
    }
    walletCleared.value = true;
    resets.postMessage('reset');
    try {
      await openOnboard();
    } catch {
      // Leave the setup link visible if the browser refuses a new tab.
      return;
    }
    window.close();
  };

  return { reset, resetFailed, isDisabled, resetAction };
};
