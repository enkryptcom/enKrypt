import BrowserStorage from '@/libs/common/browser-storage';
import { InternalStorageNamespace } from '@/types/provider';
import type { BrowserStorageArea } from '@enkryptcom/types';

type ExtensionGlobal = {
  browser?: { storage?: { session?: BrowserStorageArea } };
  chrome?: { storage?: { session?: BrowserStorageArea } };
};

/** Older builds cached a mnemonic and seed (plus a now unused balance)
 * in this dedicated namespace. Delete both copies on background startup. */
export const clearLegacyFiroStorage = async () => {
  const extension = globalThis as ExtensionGlobal;
  const session =
    extension.browser?.storage?.session ?? extension.chrome?.storage?.session;
  const namespace = InternalStorageNamespace.firoWallet;
  await Promise.all([
    new BrowserStorage(namespace).clear(),
    session?.remove(namespace),
  ]);
};
