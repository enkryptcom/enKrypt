import * as bitcoin from 'bitcoinjs-lib';
import { isSparkAddress } from '@/providers/bitcoin/libs/utils';
import { createAsyncLock } from '@/libs/utils/async-mutex';
import { BaseFiroWallet } from '@/providers/bitcoin/libs/firo-wallet/base-firo-wallet';
import { getSparkAddresses } from './getSparkAddresses';
import { getSparkWalletId } from '@/libs/utils/updateAndSync/activateSparkWallet';
import { getSparkSpendKey } from '@/providers/bitcoin/libs/firo-wallet/spark-key';
// Type-only: the build code itself runs in the spend worker.
import type {
  BuildSparkSpendMessage,
  BuildSparkSpendRequest,
  SendFromSparkAddressResult,
  SparkSpendProgress,
} from '@/libs/spark-handler/build-spark-spend';

export type { SparkSpendProgress } from '@/libs/spark-handler/build-spark-spend';

export type PreparedSparkSpend = SendFromSparkAddressResult & {
  walletId: string;
  isSelfSend: boolean;
};

// A long proof may outlive an unlock or even a wallet reset in another tab.
// Re-derive from the unlocked keyring, never from the cached scan identity.
export const isCurrentSparkSpend = async (spend: PreparedSparkSpend) =>
  spend.walletId === (await getSparkWalletId(await getSparkSpendKey()));

export type SendFromSparkAddressOptions = {
  sender: BuildSparkSpendRequest['sender'];
  isMax?: boolean;
  dust: number;
  onProgress?: (progress: SparkSpendProgress) => void;
  /** Aborting stops the worker and rejects with the abort reason. */
  signal?: AbortSignal;
};

export const sparkSendLock = createAsyncLock();

/** Builds a spend in a worker so the popup stays responsive; proofs can take
 * minutes when many coins are spent. */
export async function sendFromSparkAddress(
  networkInfo: bitcoin.Network,
  to: string,
  amount: string,
  {
    sender,
    isMax = false,
    dust,
    onProgress,
    signal,
  }: SendFromSparkAddressOptions,
): Promise<PreparedSparkSpend> {
  signal?.throwIfAborted();
  const isSparkTransaction = await isSparkAddress(to);
  signal?.throwIfAborted();
  // The worker cannot access the background keyring.
  // Throws FiroSecretsRequiredError when locked, so the page can ask for the
  // password before any work starts.
  const wallet = new BaseFiroWallet();
  const lockTime = await wallet.getTipHeight();
  signal?.throwIfAborted();
  const key = await getSparkSpendKey();
  const walletId = await getSparkWalletId(key);
  // Spark accepts uppercase encodings. Compare against the lowercase
  // addresses derived by the wallet without changing the payment destination.
  const recipient = isSparkTransaction ? to.toLowerCase() : to;
  const isSelfSend =
    isSparkTransaction &&
    (recipient === sender.address ||
      recipient === walletId ||
      (await getSparkAddresses(key)).has(recipient));
  const seed = new Uint8Array(key);
  signal?.throwIfAborted();

  const worker = new Worker(
    new URL('../../ui/action/workers/sparkSpendWorker.ts', import.meta.url),
    { type: 'module' },
  );

  return new Promise<PreparedSparkSpend>((resolve, reject) => {
    const finish = () => {
      worker.terminate();
      signal?.removeEventListener('abort', onAbort);
    };
    const onAbort = () => {
      finish();
      reject(signal?.reason);
    };
    signal?.addEventListener('abort', onAbort);

    worker.onmessage = (event: MessageEvent<BuildSparkSpendMessage>) => {
      const message = event.data;
      if (message.type === 'progress') {
        onProgress?.(message.progress);
        return;
      }
      finish();
      if (message.type === 'result') {
        resolve({ ...message.result, walletId, isSelfSend });
      } else {
        reject(new Error(message.error));
      }
    };
    worker.onerror = event => {
      finish();
      reject(new Error(event.message || 'Spark spend worker failed.'));
    };

    const request: BuildSparkSpendRequest = {
      // Callers often pass a Vue reactive proxy, which cannot be cloned.
      networkInfo: JSON.parse(JSON.stringify(networkInfo)),
      sender,
      to,
      amount,
      isMax,
      dust,
      isSparkTransaction,
      seed,
      lockTime,
    };
    worker.postMessage(request, [seed.buffer]);
  });
}
