import sendUsingInternalMessengers from '@/libs/messenger/internal-messenger';
import { InternalMethods } from '@/types/messenger';
import { hexToBuffer } from '@enkryptcom/utils';
import { FiroSecretsRequiredError } from './errors';

// Only the popup can contact the unlocked keyring. Workers receive the
// fixed Spark child key for their current task, never the wallet seed.
export async function getSparkSpendKey(): Promise<Buffer> {
  const { result } = await sendUsingInternalMessengers({
    method: InternalMethods.getSparkSpendKey,
  });
  const key = result && JSON.parse(result);
  if (typeof key !== 'string' || !/^0x[0-9a-f]{64}$/i.test(key)) {
    throw new FiroSecretsRequiredError();
  }
  return hexToBuffer(key);
}

export async function hasSparkSpendKey(): Promise<boolean> {
  try {
    const { result } = await sendUsingInternalMessengers({
      method: InternalMethods.isLocked,
    });
    return result === 'false';
  } catch {
    return false;
  }
}
