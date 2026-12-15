import type { BrowserStorageArea } from '@enkryptcom/types';

type ExtensionGlobal = {
  browser?: { storage?: { session?: BrowserStorageArea } };
  chrome?: { storage?: { session?: BrowserStorageArea } };
};

/** The extension's session storage: kept in memory and never written to disk.
 * Read from globalThis, not webextension-polyfill, because the polyfill throws
 * when imported in the Spark workers, which load the Firo wallet. Undefined in
 * a worker and on Firefox before 115. */
export const getSessionStorageArea = (): BrowserStorageArea | undefined => {
  const extension = globalThis as ExtensionGlobal;
  return (
    extension.browser?.storage?.session ?? extension.chrome?.storage?.session
  );
};
