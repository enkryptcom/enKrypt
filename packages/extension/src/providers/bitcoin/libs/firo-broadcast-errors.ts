const ALREADY_BROADCAST_PATTERN =
  /txn-already-in-mempool|txn-already-known|already in block chain/i;

const getErrorText = (error: unknown): string => {
  if (typeof error === 'string') return error;
  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return '';
};

/** True when a node rejected a broadcast because it already has the
 * transaction, which means an earlier broadcast of it went through.
 * Electrum rejects with a plain string, so strings are checked too. */
export const isAlreadyBroadcastError = (error: unknown): boolean =>
  ALREADY_BROADCAST_PATTERN.test(getErrorText(error));
