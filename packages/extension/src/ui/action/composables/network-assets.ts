import { computed, onMounted, ref, watch, type Ref } from 'vue';
import type { AssetsType } from '@/types/provider';
import type { BaseNetwork } from '@/types/base-network';
import type { AccountsHeaderData } from '../types/account';

/**
 * The selected account's assets on a network (native coin included), as
 * `network.getAllTokenInfo` returns them. Refetches when the account,
 * network or subnetwork changes; a response for a network the user has
 * already left is dropped.
 *
 * Shared by the Assets and Activity tabs so their balance cards (via
 * account-info's `totalPortfolioValue` / `otherTokensCount`) match.
 */
export default (
  network: Ref<BaseNetwork>,
  accountInfo: Ref<AccountsHeaderData>,
  subnetwork?: Ref<string>,
) => {
  const assets = ref<AssetsType[]>([]);
  const isLoading = ref(false);
  const isFetchError = ref(false);

  const selectedAddress = computed(
    () => accountInfo.value.selectedAccount?.address || '',
  );
  const selectedNetworkName = computed(() => network.value.name);

  const updateAssets = () => {
    isFetchError.value = false;
    isLoading.value = true;
    assets.value = [];
    const currentNetwork = selectedNetworkName.value;
    if (selectedAddress.value) {
      network.value
        .getAllTokenInfo(selectedAddress.value)
        .then(_assets => {
          if (selectedNetworkName.value !== currentNetwork) return;
          assets.value = _assets;
          isLoading.value = false;
        })
        .catch(e => {
          console.error(e);
          if (selectedNetworkName.value !== currentNetwork) return;
          isFetchError.value = true;
          isLoading.value = false;
          assets.value = [];
        });
    }
  };

  // For account-info's total: null while the list loads, so the balance
  // card shows a skeleton instead of a partial total.
  const assetsForTotal = computed(() =>
    isLoading.value ? null : assets.value,
  );

  watch(
    [selectedAddress, selectedNetworkName, () => subnetwork?.value],
    updateAssets,
  );
  onMounted(updateAssets);

  return { assets, isLoading, isFetchError, updateAssets, assetsForTotal };
};
