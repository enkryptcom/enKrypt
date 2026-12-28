import router from '@action/router';
import { hasSparkSpendKey } from '@/providers/bitcoin/libs/firo-wallet/spark-key';
import { isFiroSecretsRequiredError } from '@/providers/bitcoin/libs/firo-wallet/errors';

/**
 * Opens the password (lock) screen so the user can re-enter their password.
 * Unlocking allows the background to derive the Spark key on demand.
 */
export const openUnlockScreenToRestoreKeys = (): void => {
  const current = router.currentRoute.value.name;
  // The Spark send page asks for the password itself; leaving it would abort
  // a spend that may have been building for an hour.
  if (current !== 'lock-screen' && current !== 'verify-send-from-spark') {
    router.push({ name: 'lock-screen' });
  }
};

/**
 * Returns true when the Firo secret is available. Otherwise opens the
 * password screen so the user can restore it and returns false.
 */
export const ensureFiroSecrets = async (): Promise<boolean> => {
  if (await hasSparkSpendKey()) return true;
  openUnlockScreenToRestoreKeys();
  return false;
};

/**
 * If the given error means the Firo secret/pubkeys are missing, opens the
 * password screen and returns true. Returns false for any other error.
 */
export const handleFiroSecretsError = (error: unknown): boolean => {
  if (isFiroSecretsRequiredError(error)) {
    openUnlockScreenToRestoreKeys();
    return true;
  }
  return false;
};
