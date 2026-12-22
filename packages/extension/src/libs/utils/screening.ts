const isGeoRestricted = async (): Promise<boolean> => {
  return fetch('https://partners.mewapi.io/o/ipcomply/enkrypt')
    .then(async res => {
      if (res.ok) {
        const json = await res.json();
        return json.isRestricted;
      }
      return true;
    })
    .catch(() => true);
};

const WALLET_SCREENING_TIMEOUT_MS = 10_000;
const walletCache: Record<string, boolean> = {};
const isWalletRestricted = async (walletAddress: string): Promise<boolean> => {
  if (walletCache[walletAddress] !== undefined)
    return walletCache[walletAddress];
  // Callers wait for this answer before enabling actions, so it must not hang.
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    WALLET_SCREENING_TIMEOUT_MS,
  );
  const result = await fetch(
    `https://partners.mewapi.io/o/walletscreen?address=${walletAddress}`,
    { signal: controller.signal },
  )
    .then(async res => {
      if (res.ok) {
        const { isRestricted } = await res.json();
        return isRestricted;
      }
      return false;
    })
    .catch(() => false)
    .finally(() => clearTimeout(timeout));
  walletCache[walletAddress] = result;
  return result;
};

export { isGeoRestricted, isWalletRestricted };
