<template>
  <div class="h-full">
    <div class="box-border h-full w-full">
      <!-- Native scrolling; the view fills the space under the header. -->
      <div class="relative box-border h-full w-full overflow-y-auto">
        <div
          v-if="!!selected"
          class="box-border h-full w-full py-3 px-2 flex flex-col gap-3"
        >
          <network-activity-total
            :crypto-amount="cryptoAmount"
            :fiat-amount="fiatAmount"
            :total-value="totalPortfolioValue"
            :tokens-count="otherTokensCount"
            :token-price="tokenPrice"
            :price-change-percentage="priceChangePercentage"
            :sparkline="sparkline"
            :symbol="network.currencyName"
            :subnetwork="props.subnetwork"
          />
          <div
            class="bg-background-alternative rounded-16 w-full flex flex-col py-3"
          >
            <!-- All / Crypto / Stocks. Stocks are tokenized stocks on MEW's
                 list (libs/stocks); everything else is crypto. -->
            <div
              v-if="hasStockTabs && !isLoading && assets.length > 0"
              class="px-3 mb-3"
            >
              <AppTabBar
                v-model="assetCategory"
                :items="ASSET_CATEGORY_TABS"
                label="Asset categories"
              />
            </div>

            <!-- Filters the list by token name or symbol. -->
            <div v-if="!isLoading && assets.length > 0" class="px-3 mb-2">
              <AppSearchbar
                v-model="searchInput"
                variant="default"
                placeholder="Search assets"
              />
            </div>

            <network-assets-header
              v-if="!isLoading && filteredAssets.length > 0"
            />
            <network-assets-error
              v-if="isFetchError"
              :update-assets="updateAssets"
            />
            <network-assets-item
              v-for="item in filteredAssets"
              :key="`${item.contract ?? ''}-${item.symbol}`"
              :token="item"
              :network="network"
              @update:tokens="updateAssets"
              v-bind="$attrs"
            />
            <p
              v-if="
                !isLoading && assets.length > 0 && filteredAssets.length === 0
              "
              class="px-4 pt-6 text-center text-text-sm text-text-subtle"
            >
              {{ emptyMessage }}
            </p>
            <div
              v-show="network.customTokens && assets.length !== 0"
              class="flex justify-end px-3"
            >
              <div class="w-[156px]">
                <base-button
                  title="Add custom token"
                  :click="toggleShowAddCustomTokens"
                  :no-background="true"
                />
              </div>
            </div>
          </div>
        </div>

        <network-assets-loading v-if="isLoading" />
      </div>

      <deposit-modal
        v-if="!!props.accountInfo.selectedAccount"
        :account="props.accountInfo.selectedAccount"
        :show-deposit="showDeposit"
        :network="network"
        @toggle:deposit="toggleDeposit"
      />
    </div>
    <!-- prettier-ignore -->
    <custom-evm-token v-if="showAddCustomTokens && isEvmNetwork" :address="props.accountInfo.selectedAccount?.address!"
      :network="(props.network as EvmNetwork)" @update:token-added="addCustomAsset"
      @update:close="toggleShowAddCustomTokens"></custom-evm-token>
    <!-- prettier-ignore -->
    <custom-massa-token v-if="showAddCustomTokens && isMassaNetwork" :address="props.accountInfo.selectedAccount?.address!"
      :network="props.network" @update:token-added="addCustomAsset"
      @update:close="toggleShowAddCustomTokens"></custom-massa-token>
  </div>
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router';
import NetworkActivityTotal from '@action/views/network-activity/components/network-activity-total.vue';
import NetworkAssetsItem from './components/network-assets-item.vue';
import NetworkAssetsHeader from './components/network-assets-header.vue';
import NetworkAssetsLoading from './components/network-assets-loading.vue';
import NetworkAssetsError from './components/network-assets-error.vue';
import AppSearchbar from '@common/components/input/AppSearchbar.vue';
import { NetworkNames } from '@enkryptcom/types';
import AppTabBar from '@common/components/tabs/AppTabBar.vue';
import type { TabBarItem } from '@common/components/tabs/types';
import {
  getStockAddresses,
  isStockAddress,
  stockAlias,
  type StockAddresses,
} from '@/libs/stocks';
import { computed, onMounted, type PropType, ref, toRef, watch } from 'vue';
import type { AssetsType } from '@/types/provider';
import type { AccountsHeaderData } from '@action/types/account';
import accountInfoComposable from '@action/composables/account-info';
import { BaseNetwork } from '@/types/base-network';
import DepositModal from '@action/components/DepositModal.vue';
import BaseButton from '@action/components/base-button/index.vue';
import CustomEvmToken from './components/custom-evm-token.vue';
import CustomMassaToken from './components/custom-massa-token.vue';
import { EvmNetwork } from '@/providers/ethereum/types/evm-network';
import { ProviderName } from '@/types/provider';
import BannersState from '@/libs/banners-state';

const showDeposit = ref(false);

const route = useRoute();
const props = defineProps({
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  subnetwork: {
    type: String,
    default: '',
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
});
const assets = ref<AssetsType[]>([]);
const isLoading = ref(false);
const isFetchError = ref(false);

// Search: name or symbol, case-insensitive.
const searchInput = ref('');
const searchQuery = computed(() => searchInput.value.trim().toLowerCase());

// Category tabs. Stock addresses come from MEW's API; until they load (or if
// the request fails) every token counts as crypto.
type AssetCategory = 'all' | 'crypto' | 'stocks';
const ASSET_CATEGORY_TABS: TabBarItem<AssetCategory>[] = [
  { id: 'all', label: 'All' },
  { id: 'crypto', label: 'Crypto' },
  { id: 'stocks', label: 'Stocks' },
];
const assetCategory = ref<AssetCategory>('all');

// Tokenized stocks exist only on these chains; elsewhere the tabs are hidden
// and the list shows everything.
const STOCK_NETWORKS: string[] = [
  NetworkNames.Ethereum,
  NetworkNames.Binance,
  NetworkNames.Solana,
];
const hasStockTabs = computed(() =>
  STOCK_NETWORKS.includes(props.network.name),
);
watch(hasStockTabs, show => {
  if (!show) assetCategory.value = 'all';
});

const stockAddresses = ref<StockAddresses>(new Map());
getStockAddresses().then(addresses => (stockAddresses.value = addresses));

// Stocks show their company name from MEW's list ("Apple Inc." rather than
// the token's on-chain name); list rows, search and the detail view use it.
const displayAssets = computed(() =>
  assets.value.map(asset => {
    const alias = stockAlias(stockAddresses.value, asset.contract);

    return alias ? { ...asset, name: alias } : asset;
  }),
);

const categoryAssets = computed(() => {
  if (assetCategory.value === 'all') return displayAssets.value;
  const wantStocks = assetCategory.value === 'stocks';
  return displayAssets.value.filter(
    asset =>
      isStockAddress(stockAddresses.value, asset.contract) === wantStocks,
  );
});

const filteredAssets = computed(() =>
  searchQuery.value
    ? categoryAssets.value.filter(
        asset =>
          asset.name.toLowerCase().includes(searchQuery.value) ||
          asset.symbol.toLowerCase().includes(searchQuery.value),
      )
    : categoryAssets.value,
);

const emptyMessage = computed(() => {
  if (searchQuery.value)
    return `No assets match '${searchInput.value.trim()}'.`;
  return assetCategory.value === 'stocks'
    ? 'No stocks on this network yet.'
    : 'No crypto on this network yet.';
});

// null while the asset list loads, so the total shows a skeleton.
const assetsForTotal = computed(() => (isLoading.value ? null : assets.value));

const {
  cryptoAmount,
  fiatAmount,
  totalPortfolioValue,
  otherTokensCount,
  tokenPrice,
  priceChangePercentage,
  sparkline,
} = accountInfoComposable(
  toRef(props, 'network'),
  toRef(props, 'accountInfo'),
  assetsForTotal,
);
const selected: string = route.params.id as string;

const updateAssets = () => {
  isFetchError.value = false;
  isLoading.value = true;
  assets.value = [];
  const currentNetwork = selectedNetworkName.value;
  if (props.accountInfo.selectedAccount?.address) {
    props.network
      .getAllTokenInfo(props.accountInfo.selectedAccount?.address || '')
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
const selectedAddress = computed(
  () => props.accountInfo.selectedAccount?.address || '',
);
const selectedNetworkName = computed(() => props.network.name);
const selectedSubnetwork = computed(() => props.subnetwork);
const showAddCustomTokens = ref(false);

const isSolanaStakingBanner = ref(false);
const bannersState = new BannersState();

// Network type checks
const isEvmNetwork = computed(
  () => props.network.provider === ProviderName.ethereum,
);
const isMassaNetwork = computed(
  () => props.network.provider === ProviderName.massa,
);

watch([selectedAddress, selectedNetworkName, selectedSubnetwork], updateAssets);
onMounted(async () => {
  updateAssets();
  if (await bannersState.showNetworkAssetsSolanaStakingBanner()) {
    isSolanaStakingBanner.value = true;
  }
});

const toggleDeposit = () => {
  showDeposit.value = !showDeposit.value;
};

const toggleShowAddCustomTokens = () => {
  showAddCustomTokens.value = !showAddCustomTokens.value;
};

const addCustomAsset = (asset: AssetsType) => {
  const existingAsset = assets.value.find(a => {
    if (
      a.contract &&
      asset.contract &&
      a.contract.toLowerCase() === asset.contract.toLowerCase()
    ) {
      return true;
    }

    return false;
  });

  if (!existingAsset) {
    // refetches assets to update the custom token
    updateAssets();
  }
};

const closeSolanaStakingBanner = () => {
  isSolanaStakingBanner.value = false;
  bannersState.hideNetworkAssetsSolanaStakingBanner();
};
</script>
