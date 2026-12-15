<template>
  <!-- Opened in the browser side panel, or a full tab where there's none
       (see libs/utils/open-action). -->
  <div
    class="flex h-screen w-full flex-col bg-background-alternative max-w-[360px]"
  >
    <div
      class="app restricted-container flex-1"
      v-if="isAddressRestricted.isRestricted || geoRestricted"
    >
      <restricted
        :isInitialized="isWalletInitialized"
        :is-address-restricted="isAddressRestricted.isRestricted"
        :restricted-address="isAddressRestricted.address"
        @restricted:switch-account="switchToUnrestrictedAddress"
      />
    </div>
    <div
      :class="[{ locked: isLocked }, 'app flex min-h-0 flex-1 flex-col']"
      v-else
    >
      <div v-if="isLoading" class="app__loading flex-1">
        <swap-looking-animation />
      </div>
      <!-- Header + tabs stay on top; the view fills the rest and scrolls;
           the action bar sits at the bottom. -->
      <div v-show="!isLoading" class="relative flex min-h-0 flex-1 flex-col">
        <div class="shrink-0 bg-background-alternative pt-2">
          <the-accounts-header
            v-show="showNetworkMenu"
            :account-info="accountHeaderData"
            :network="currentNetwork"
            :show-deposit="showDepositWindow"
            @update:init="init"
            @address-changed="onSelectedAddressChanged"
            @select:subnetwork="onSelectedSubnetworkChange"
            @toggle:deposit="toggleDepositWindow"
            @update:network="setNetwork"
            @action:lock-enkrypt="lockAction"
            @show:updates-dialog="setShowUpdatesDialog(true)"
          />
          <the-network-menu
            v-show="showNetworkMenu"
            :selected="route.params.id as string"
            :network="currentNetwork"
          />
        </div>

        <div
          class="min-h-0 flex-1 bg-background-default pb-[57px] overscroll-y-auto px-1"
        >
          <router-view v-slot="{ Component }" name="view">
            <!-- No mode="out-in": after leaving DApps / NFTs the swap got
                 stuck and the next view never appeared. view-leave-active
                 hides the old view at once, so the two never stack. -->
            <transition :name="transitionName">
              <component
                :is="Component"
                :key="route.fullPath"
                :network="currentNetwork"
                :subnetwork="currentSubNetwork"
                :account-info="accountHeaderData"
                @update:init="init"
                @refresh:balances="updateBalances()"
                @toggle:deposit="toggleDepositWindow"
                @open:buy-action="openBuyPage"
              />
            </transition>
          </router-view>
        </div>

        <the-network-actions-menu
          v-if="showActions"
          class="shrink-0"
          @toggle:deposit="toggleDepositWindow"
          @open:buy-action="openBuyPage"
        />
      </div>

      <modal-rate v-model="isRatePopupOpen" />
      <modal-new-version
        v-if="updateShow"
        :current-version="currentVersion"
        :latest-version="latestVersion"
        @close:popup="updateShow = !updateShow"
      />
      <modal-updates
        v-if="updatesIsLoaded && showUpdatesDialog"
        :current-version="currentVersion"
        :current-network="currentNetwork.name"
        @close:popup="setShowUpdatesDialog(false)"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import DomainState from '@/libs/domain-state';
import PublicKeyRing from '@/libs/keyring/public-keyring';
import { sendToBackgroundFromAction } from '@/libs/messenger/extension';
import {
  getAccountsByNetworkName,
  getOtherSigners,
} from '@/libs/utils/accounts';
import ModalNewVersion from './views/modal-new-version/index.vue';
import { DEFAULT_EVM_NETWORK, getNetworkByName } from '@/libs/utils/networks';
import openOnboard from '@/libs/utils/open-onboard';
import BTCAccountState from '@/providers/bitcoin/libs/accounts-state';
import EVMAccountState from '@/providers/ethereum/libs/accounts-state';
import SolAccountState from '@/providers/solana/libs/accounts-state';
import { MessageMethod } from '@/providers/ethereum/types';
import { EvmNetwork } from '@/providers/ethereum/types/evm-network';
import { MessageMethod as KadenaMessageMethod } from '@/providers/kadena/types';
import { BaseNetwork } from '@/types/base-network';
import { InternalMethods } from '@/types/messenger';
import { EnkryptAccount, NetworkNames } from '@enkryptcom/types';
import { fromBase } from '@enkryptcom/utils';
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Browser from 'webextension-polyfill';
import TheAccountsHeader from './components/accounts-header/TheAccountsHeader.vue';
import TheNetworkMenu from './components/TheNetworkMenu.vue';
import TheNetworkActionsMenu from './components/TheNetworkActionsMenu.vue';
import { AccountsHeaderData } from './types/account';
import ModalRate from './views/modal-rate/index.vue';
import ModalUpdates from './modules/updates/ModalUpdates.vue';
import Restricted from './views/restricted/ViewRestricted.vue';
import { EnkryptProviderEventMethods, ProviderName } from '@/types/provider';
import RateState from '@/libs/rate-state';
import SwapLookingAnimation from '@action/icons/swap/swap-looking-animation.vue';
import { trackBuyEvents, trackNetwork } from '@/libs/metrics';
import { getLatestEnkryptVersion } from '@action/utils/browser';
import { gt as semverGT } from 'semver';
import { useUpdatesStore } from './store/updates-store';
import { useNetworksStore } from './store/networks-store';
import { storeToRefs } from 'pinia';
import { BuyEventType, NetworkChangeEvents } from '@/libs/metrics/types';
import BackupState from '@/libs/backup-state';
import { useMenuStore } from './store/menu-store';
import { useCurrencyStore, type Currency } from './store/currency-store';
import { useRateStore } from './store/rate-store';
import { isGeoRestricted, isWalletRestricted } from '@/libs/utils/screening';

const domainState = new DomainState();
const rateState = new RateState();
const backupState = new BackupState();
const showDepositWindow = ref(false);
const accountHeaderData = ref<AccountsHeaderData>({
  activeAccounts: [],
  inactiveAccounts: [],
  selectedAccount: null,
  activeBalances: [],
});

const router = useRouter();
const route = useRoute();
const transitionName = 'view';
const defaultNetwork = DEFAULT_EVM_NETWORK;
const currentNetwork = ref<BaseNetwork>(defaultNetwork);
const currentSubNetwork = ref<string>('');
const kr = new PublicKeyRing();
const updateShow = ref(false);
const isLoading = ref(true);
const currentVersion = __PACKAGE_VERSION__;
const latestVersion = ref('');
const geoRestricted = ref(false);
const isWalletInitialized = ref(false);
const isAddressRestricted = ref<{ isRestricted: boolean; address: string }>({
  isRestricted: false,
  address: '',
});

/** -------------------
 * Rate
 -------------------*/
const rateStore = useRateStore();
const { isRatePopupOpen } = storeToRefs(rateStore);
const { toggleRatePopup } = rateStore;
/** -------------------
 * Exapnded Menu
 -------------------*/
const menuStore = useMenuStore();
const { isExpanded } = storeToRefs(menuStore);

/** -------------------
 * Currency
 -------------------*/
const currencyStore = useCurrencyStore();
const { setCurrencyList } = currencyStore;

/** -------------------
 * Updates
 -------------------*/
const updatesStore = useUpdatesStore();
const { updatesIsLoaded } = storeToRefs(updatesStore);
const showUpdatesDialog = ref<boolean>(false);
const setShowUpdatesDialog = (show: boolean) => {
  showUpdatesDialog.value = show;
  if (show) {
    updatesStore.setLastVersionViewed(currentVersion);
  }
};

/**  -------------------
 * Networks
 -------------------*/

const networksStore = useNetworksStore();

/** -------------------
 * Core
 -------------------*/

const toggleDepositWindow = () => {
  showDepositWindow.value = !showDepositWindow.value;
};
const openBuyPage = () => {
  const buyLink = (() => {
    switch (currentNetwork.value.name) {
      case NetworkNames.Massa:
        return 'https://www.massa.net/get-mas';
      default:
        return `https://ccswap.myetherwallet.com/?to=${currentNetwork.value.displayAddress(
          accountHeaderData.value.selectedAccount!.address,
        )}&network=${currentNetwork.value.name}&crypto=${
          currentNetwork.value.currencyName
        }&platform=enkrypt`;
    }
  })();
  Browser.tabs.create({ url: buyLink });
  trackBuyEvents(BuyEventType.BuyClick, { network: currentNetwork.value.name });
};

const isKeyRingLocked = async (): Promise<boolean> => {
  return await sendToBackgroundFromAction({
    message: JSON.stringify({ method: InternalMethods.isLocked, params: [] }),
    provider: currentNetwork.value.provider,
    tabId: await domainState.getCurrentTabId(),
  }).then(res => JSON.parse(res.result || 'true'));
};

const init = async () => {
  const curNetwork = await domainState.getSelectedNetWork();
  if (curNetwork) {
    const savedNetwork = await getNetworkByName(curNetwork);
    if (savedNetwork) setNetwork(savedNetwork);
    else setNetwork(defaultNetwork);
  } else {
    setNetwork(defaultNetwork);
  }
  await networksStore.setActiveNetworks();
  backupState.backup(true).catch(console.error);
  isLoading.value = false;
};

const fetchAndSetRates = async () => {
  const rates = await fetch(
    'https://mainnet.mewwallet.dev/v2/prices/exchange-rates?includeImages=true',
  );
  const ratesJson = await rates.json();
  setCurrencyList(
    ratesJson.filter((currency: Currency) => {
      if (
        currency.fiat_currency !== 'XAG' &&
        currency.fiat_currency !== 'XAU' &&
        currency.fiat_currency !== 'XDR' &&
        currency.fiat_currency !== 'BTC'
      ) {
        return currency;
      }
    }),
  );
};

onMounted(async () => {
  geoRestricted.value = await isGeoRestricted();
  const isInitialized = await kr.isInitialized();
  isWalletInitialized.value = isInitialized;
  if (geoRestricted.value) return;
  if (isInitialized) {
    const _isLocked = await isKeyRingLocked();
    if (_isLocked) {
      router
        .push({ name: 'lock-screen' })
        .then(() => (isLoading.value = false));
    } else {
      init();
      setTimeout(() => {
        rateState.showPopup().then(show => {
          if (show) {
            toggleRatePopup(true);
          } else {
            getLatestEnkryptVersion().then(version => {
              if (
                currentVersion &&
                version &&
                semverGT(version, currentVersion)
              ) {
                latestVersion.value = version;
                updateShow.value = true;
              }
            });
          }
        });
      }, 2000);
    }
    updatesStore.init();
    menuStore.init();
    fetchAndSetRates();
  } else {
    openOnboard().then(() => {
      window.close();
    });
  }
});

/**
 * Update the gradient of the app menu on the active network change
 */

const setNetwork = async (network: BaseNetwork) => {
  trackNetwork(NetworkChangeEvents.NetworkChangePopup, {
    provider: network.provider,
    network: network.name,
  });
  if (!network.subNetworks) {
    currentSubNetwork.value = '';
  }
  const activeAccounts = await getAccountsByNetworkName(network.name);
  const inactiveAccounts = await kr.getAccounts(
    getOtherSigners(network.signer),
  );

  const selectedAddress = await domainState.getSelectedAddress();

  let selectedAccount = activeAccounts[0];
  if (selectedAddress) {
    const found = activeAccounts.find(acc => acc.address === selectedAddress);
    if (found) selectedAccount = found;
  }

  accountHeaderData.value = {
    activeAccounts,
    inactiveAccounts,
    selectedAccount,
    activeBalances: activeAccounts.map(() => '~'),
  };

  currentNetwork.value = network;
  checkAddress(selectedAccount);
  router.push({ name: 'assets', params: { id: network.name } });
  const tabId = await domainState.getCurrentTabId();
  const curSavedNetwork = await domainState.getSelectedNetWork();

  if (
    curSavedNetwork !== network.name &&
    (currentNetwork.value as EvmNetwork).chainID
  ) {
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.changeNetwork,
        params: [currentNetwork.value.name],
      }),
      provider: currentNetwork.value.provider,
      tabId,
    });
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: MessageMethod.changeChainId,
            params: [(currentNetwork.value as EvmNetwork).chainID],
          },
        ],
      }),
      provider: currentNetwork.value.provider,
      tabId,
    });
  }

  if (
    curSavedNetwork !== network.name &&
    currentNetwork.value.provider === ProviderName.kadena
  ) {
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: KadenaMessageMethod.changeNetwork,
            params: [currentNetwork.value.name],
          },
        ],
      }),
      provider: currentNetwork.value.provider,
      tabId,
    });
  }

  await sendToBackgroundFromAction({
    message: JSON.stringify({
      method: InternalMethods.sendToTab,
      params: [
        {
          method: EnkryptProviderEventMethods.chainChanged,
          params: [network.name],
        },
      ],
    }),
    provider: currentNetwork.value.provider,
    tabId,
  });
  domainState.setSelectedNetwork(network.name);

  updateBalances(network, activeAccounts);
};

/**
 * Native balance of every active account on `network`. Called on network
 * change and by the balance card's refresh button (`refresh:balances` from
 * the Assets / Activity views). A response for a network the user has
 * already left is dropped.
 */
const updateBalances = async (
  network: BaseNetwork = currentNetwork.value,
  activeAccounts: EnkryptAccount[] = accountHeaderData.value.activeAccounts,
) => {
  if (!network.api) return;
  const thisNetworkName = network.name;
  try {
    const api = await network.api();
    const balances = await Promise.all(
      activeAccounts.map(acc => api.getBalance(acc.address)),
    );
    if (thisNetworkName === currentNetwork.value.name)
      accountHeaderData.value.activeBalances = balances.map(bal =>
        fromBase(bal, network.decimals),
      );
  } catch (e) {
    console.error(e);
  }
};

const checkAddress = async (activeAccount: EnkryptAccount) => {
  isAddressRestricted.value = {
    isRestricted: false,
    address: '',
  };
  const isRestricted = await isWalletRestricted(
    currentNetwork.value.displayAddress(activeAccount.address),
  );
  if (isRestricted) {
    isAddressRestricted.value = {
      isRestricted,
      address: currentNetwork.value.displayAddress(activeAccount.address),
    };
  }
};

const onSelectedSubnetworkChange = async (id: string) => {
  await domainState.setSelectedSubNetwork(id);
  currentSubNetwork.value = id;
  setNetwork(currentNetwork.value);
};

const onSelectedAddressChanged = async (newAccount: EnkryptAccount) => {
  accountHeaderData.value.selectedAccount = newAccount;
  await checkAddress(newAccount);
  if (!isAddressRestricted.value.isRestricted) {
    const accountStates = {
      [ProviderName.ethereum]: EVMAccountState,
      [ProviderName.bitcoin]: BTCAccountState,
      [ProviderName.solana]: SolAccountState,
    };
    if (Object.keys(accountStates).includes(currentNetwork.value.provider)) {
      const AccountState = new accountStates[
        currentNetwork.value.provider as keyof typeof accountStates
      ]();
      const domain = await domainState.getCurrentDomain();
      AccountState.addApprovedAddress(newAccount.address, domain);
    }
    await domainState.setSelectedAddress(newAccount.address);
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: MessageMethod.changeAddress,
            params: [currentNetwork.value.displayAddress(newAccount.address)],
          },
        ],
      }),
      provider: currentNetwork.value.provider,
      tabId: await domainState.getCurrentTabId(),
    });
  }
};
/** Deposit / Buy / Send / Swap, on the Assets and Activity tabs only. */
// The actions bar (Deposit / Buy / Send / Swap) shows on every network tab:
// Assets, Activity, NFTs and DApps.
const showActions = computed(() => showNetworkMenu.value);
const showNetworkMenu = computed(() => {
  const selected = route.params.id as string;
  return (
    !!selected &&
    (route.name == 'activity' ||
      route.name == 'assets' ||
      route.name == 'nfts' ||
      route.name == 'dapps')
  );
});

const switchToUnrestrictedAddress = () => {
  const newAccount = accountHeaderData.value.activeAccounts.find(
    aa =>
      currentNetwork.value.displayAddress(aa.address) !==
      isAddressRestricted.value.address,
  );
  if (newAccount) onSelectedAddressChanged(newAccount);
};

const isLocked = computed(() => {
  return route.name == 'lock-screen';
});

/** -------------------
 * Menu Actions
 * ------------------- */

const lockAction = async () => {
  sendToBackgroundFromAction({
    message: JSON.stringify({ method: InternalMethods.lock }),
    provider: currentNetwork.value.provider,
    tabId: await domainState.getCurrentTabId(),
  });
  router.push({ name: 'lock-screen' });
};
</script>

<style lang="less">
@import './styles/theme.less';
@import (css)
  url('https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,300;0,400;0,500;0,700;1,400&display=swap');

body {
  margin: 0;
  padding: 0;
  overflow: auto;
  font-family: 'Roboto', sans-serif;
}

.app {
  overflow: hidden;
  position: relative;
  background: var(--background-alternative);
  -webkit-transition:
    width 0.3s ease-in,
    height 0.3s ease-in;
  -moz-transition:
    width 0.3s ease-in,
    height 0.3s ease-in;
  -ms-transition:
    width 0.3s ease-in,
    height 0.3s ease-in;
  -o-transition:
    width 0.3s ease-in,
    height 0.3s ease-in;
  transition:
    width 0.3s ease-in,
    height 0.3s ease-in;

  &__loading {
    width: 100%;
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: center;
    position: relative;
    background: radial-gradient(
        100% 50% at 100% 50%,
        rgba(250, 250, 250, 0.92) 0%,
        rgba(250, 250, 250, 0.98) 100%
      )
      @primary;

    svg {
      width: 132px;
      position: relative;
      z-index: 2;
    }
  }

  &__content {
    width: 460px;
    height: 600px;
    position: relative;

    &-expand {
      padding-left: 0px;
    }

    &-collapse {
      padding-left: 0px;
    }
  }
}

.slide-left-enter-active,
.slide-left-leave-active,
.slide-right-enter-active,
.slide-right-leave-active {
  transition-duration: 0.3s;
  transition-property: height, opacity, transform;
  transition-timing-function: cubic-bezier(0.55, 0, 0.1, 1);
  overflow: hidden;
}

.slide-left-enter,
.slide-right-leave-active {
  opacity: 0;
  transform: translate(2em, 0);
}

.slide-left-leave-active,
.slide-right-enter {
  opacity: 0;
  transform: translate(-2em, 0);
}
</style>
