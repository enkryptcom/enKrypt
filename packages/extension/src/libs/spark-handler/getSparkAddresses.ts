import { NetworkNames } from '@enkryptcom/types';
import { getAccountsByNetworkName } from '@/libs/utils/accounts';
import { getSparkState } from './generateSparkWallet';

// Each Firo account has its own receiving address in the same Spark wallet.
export const getSparkAddresses = async (key: Buffer): Promise<Set<string>> => {
  const accounts = await getAccountsByNetworkName(NetworkNames.Firo);
  const addresses = new Set<string>();
  for (const account of accounts) {
    const state = await getSparkState(key, account.pathIndex);
    if (state?.defaultAddress) addresses.add(state.defaultAddress);
  }
  return addresses;
};
