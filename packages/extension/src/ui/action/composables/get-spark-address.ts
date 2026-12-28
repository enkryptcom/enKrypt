import { unref, type MaybeRef } from 'vue';
import { BaseNetwork } from '@/types/base-network';
import { getCurrentContext } from '@/libs/messenger/extension';
import { getSparkSpendKey } from '@/providers/bitcoin/libs/firo-wallet/spark-key';
import { getAccountsByNetworkName } from '@/libs/utils/accounts';
import { getSparkState } from '@/libs/spark-handler/generateSparkWallet';
import { NetworkNames } from '@enkryptcom/types';
import { handleFiroSecretsError } from '@action/utils/firo-secrets-guard';

export async function getSparkAddress(
  network: MaybeRef<BaseNetwork>,
  selectedAddress: MaybeRef<string>,
) {
  const selectedNetwork = unref(network);
  const selectedAddressData = unref(selectedAddress);

  if (selectedNetwork?.name !== NetworkNames.Firo) {
    return null;
  }

  // The connection window authorizes the public account only.
  if (!selectedAddressData || getCurrentContext() !== 'popup') {
    return null;
  }

  const displayAddress = selectedNetwork.displayAddress(selectedAddressData);

  try {
    const accounts = await getAccountsByNetworkName(NetworkNames.Firo);
    const account = accounts.find(
      a => selectedNetwork.displayAddress(a.address) === displayAddress,
    );
    if (!account) return null;
    const state = await getSparkState(
      await getSparkSpendKey(),
      account.pathIndex,
    );
    return state?.defaultAddress;
  } catch (error) {
    if (!handleFiroSecretsError(error)) {
      console.error('Failed to get spark address:', error);
    }
    return null;
  }
}
