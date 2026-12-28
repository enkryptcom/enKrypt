<template>
  <a v-if="walletCleared" href="onboard.html" target="_blank">Set up wallet</a>
  <div v-else>
    <div
      :class="['app', 'restricted-container', 'expanded']"
      v-if="isAddressRestricted.isRestricted || geoRestricted"
    >
      <restricted
        :isInitialized="isWalletInitialized"
        :is-address-restricted="isAddressRestricted.isRestricted"
        :restricted-address="isAddressRestricted.address"
        @restricted:switch-account="switchToUnrestrictedAddress"
      />
    </div>
    <div :class="[{ locked: isLocked }, 'app']" v-else>
      <div
        v-if="isLoading"
        :class="['app__loading', isExpanded ? 'expanded' : 'collapsed']"
      >
        <swap-looking-animation />
      </div>
      <div v-show="!isLoading">
        <app-menu
          :active-network="currentNetwork"
          @update:network="setNetwork"
          @show:updates-dialog="setShowUpdatesDialog(true)"
          @show:settings-dialog="settingsShow = true"
          @show:other-networks-dialog="addNetworkShow = true"
          @action:lock-enkrypt="lockAction"
        />
      </div>

      <div
        v-show="!isLoading"
        :class="[
          isExpanded ? 'app__content-expand' : 'app__content-collapse',
          'app__content',
        ]"
      >
        <accounts-header
          v-show="showNetworkMenu"
          :account-info="accountHeaderData"
          :network="currentNetwork"
          :show-deposit="showDepositWindow"
          @update:init="init"
          @address-changed="onSelectedAddressChanged"
          @select:subnetwork="onSelectedSubnetworkChange"
          @toggle:deposit="toggleDepositWindow"
        />
        <router-view v-slot="{ Component }" name="view">
          <transition :name="transitionName" mode="out-in">
            <component
              :is="Component"
              :key="route.name === 'lock-screen' ? lockVersion : route.fullPath"
              :is-coin-syncing="isCoinFetchPending"
              :is-tag-syncing="isTagFetchPending"
              :is-sync-failed="isSyncFailed"
              :spark-history-version="sparkHistoryVersion"
              :network="currentNetwork"
              :subnetwork="currentSubNetwork"
              :account-info="accountHeaderData"
              @update:init="init"
              @toggle:deposit="toggleDepositWindow"
              @open:buy-action="openBuyPage"
              @update:spark-state-changed="getSparkAccountState"
            />
          </transition>
        </router-view>

        <network-menu
          v-show="showNetworkMenu"
          :selected="route.params.id as string"
          :network="currentNetwork"
        />
      </div>

      <add-network
        v-if="addNetworkShow"
        @close:popup="addNetworkShow = !addNetworkShow"
      />
      <settings
        v-if="settingsShow"
        @close:popup="settingsShow = !settingsShow"
        @action:lock="lockAction"
      />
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
import { lockBackgroundKeyring } from '@/libs/messenger/internal-messenger';
import { BuyEventType, NetworkChangeEvents } from '@/libs/metrics/types';
import RateState from '@/libs/rate-state';
import {
  getAccountsByNetworkName,
  getOtherSigners,
} from '@/libs/utils/accounts';
import { DEFAULT_EVM_NETWORK, getNetworkByName } from '@/libs/utils/networks';
import { createAsyncLock } from '@/libs/utils/async-mutex';
import openOnboard from '@/libs/utils/open-onboard';
import BTCAccountState from '@/providers/bitcoin/libs/accounts-state';
import EVMAccountState from '@/providers/ethereum/libs/accounts-state';
import { MessageMethod } from '@/providers/ethereum/types';
import { EvmNetwork } from '@/providers/ethereum/types/evm-network';
import { MessageMethod as KadenaMessageMethod } from '@/providers/kadena/types';
import SolAccountState from '@/providers/solana/libs/accounts-state';
import { BaseNetwork } from '@/types/base-network';
import { InternalMethods } from '@/types/messenger';
import { EnkryptAccount, NetworkNames } from '@enkryptcom/types';
import { fromBase } from '@enkryptcom/utils';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Browser from 'webextension-polyfill';
import AccountsHeader from './components/accounts-header/index.vue';
import AppMenu from './components/app-menu/index.vue';
import NetworkMenu from './components/network-menu/index.vue';
import Restricted from './views/restricted/index.vue';
import { AccountsHeaderData } from './types/account';
import AddNetwork from './views/add-network/index.vue';
import ModalNewVersion from './views/modal-new-version/index.vue';
import ModalRate from './views/modal-rate/index.vue';
import Settings from './views/settings/index.vue';
import { firoElectrum } from '@/providers/bitcoin/libs/electrum-client/electrum-client';
import { resettingWallet, walletCleared } from '@action/composables/reset-wallet';
import { useSynchronizeSparkState } from '@action/composables/synchronize-spark-state';
import ModalUpdates from './views/updates/index.vue';
import { EnkryptProviderEventMethods, ProviderName } from '@/types/provider';
import SwapLookingAnimation from '@action/icons/swap/swap-looking-animation.vue';
import { trackBuyEvents, trackNetwork } from '@/libs/metrics';
import { getLatestEnkryptVersion } from '@action/utils/browser';
import { gt as semverGT } from 'semver';
import { useUpdatesStore } from './store/updates-store';
import { useNetworksStore } from './store/networks-store';
import { storeToRefs } from 'pinia';
import BackupState from '@/libs/backup-state';
import { useMenuStore } from './store/menu-store';
import { useCurrencyStore, type Currency } from './views/settings/store';
import { useRateStore } from './store/rate-store';
import { isGeoRestricted, isWalletRestricted } from '@/libs/utils/screening';
import { useUpdateActivityState } from '@action/composables/update-activity-state';
import { getSparkAddress } from '@action/composables/get-spark-address';
import { calculateCurrentSparkBalance } from '@/libs/utils/updateAndSync/calculateCurrentSparkBalance';

const domainState = new DomainState();
const rateState = new RateState();
const backupState = new BackupState();

const defaultNetwork = DEFAULT_EVM_NETWORK;
const currentVersion = __PACKAGE_VERSION__;

const showDepositWindow = ref(false);
const accountHeaderData = ref<AccountsHeaderData>({
  activeAccounts: [],
  inactiveAccounts: [],
  selectedAccount: null,
  activeBalances: [],
  sparkAccount: null,
});

const router = useRouter();
const route = useRoute();
const transitionName = 'fade';
const currentNetwork = ref<BaseNetwork>(defaultNetwork);
const currentSubNetwork = ref<string>('');
const kr = new PublicKeyRing();
const addNetworkShow = ref(false);
const settingsShow = ref(false);
const updateShow = ref(false);
const isLoading = ref(true);
const latestVersion = ref('');
const geoRestricted = ref(false);
const isWalletInitialized = ref(false);
const isAddressRestricted = ref<{ isRestricted: boolean; address: string }>({
  isRestricted: false,
  address: '',
});

const manuallyLocked = ref(false);
// A fresh lock also discards any password still in the lock-screen form.
const lockVersion = ref(0);
const isLocked = computed(
  () => manuallyLocked.value || route.name === 'lock-screen',
);
const syncNetwork = computed(() =>
  isLocked.value || resettingWallet.value ? null : currentNetwork.value,
);

const { sparkUnusedTxDetails, isCoinFetchPending, isTagFetchPending, isSyncFailed } =
  useSynchronizeSparkState(syncNetwork, async () => {
    // Money sent to a public address only counts after it confirms; refresh the
    // public balance with each sync so it shows without reopening the popup.
    if (currentNetwork.value.name === NetworkNames.Firo) {
      updateActiveBalances(
        currentNetwork.value,
        accountHeaderData.value.activeAccounts,
      );
    }

    const account = accountHeaderData.value.sparkAccount;
    if (account) {
      account.sparkBalance.availableBalance =
        await calculateCurrentSparkBalance();
    } else if (currentNetwork.value.name === NetworkNames.Firo) {
      await loadSparkAccountInfo(
        currentNetwork.value,
        accountHeaderData.value.selectedAccount?.address,
      );
    }
  });

const { sparkHistoryVersion } = useUpdateActivityState(
  currentNetwork,
  sparkUnusedTxDetails,
  accountHeaderData,
);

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
  if (route.name === 'lock-screen') {
    const version = lockVersion.value;
    if ((await isKeyRingLocked()) || version !== lockVersion.value) {
      isLoading.value = false;
      return;
    }
    manuallyLocked.value = false;
  }
  const request = networkRequestId;
  const curNetwork = await domainState.getSelectedNetWork();
  const savedNetwork = curNetwork && (await getNetworkByName(curNetwork));
  if (request === networkRequestId) setNetwork(savedNetwork || defaultNetwork);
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

const getSparkAccountState = async (network: BaseNetwork) => {
  if (network.name === NetworkNames.Firo) {
    // A mint or spend just moved public funds; without this the public
    // balance stays stale until the popup is reopened.
    updateActiveBalances(network, accountHeaderData.value.activeAccounts);

    await loadSparkAccountInfo(
      network,
      accountHeaderData.value.selectedAccount?.address,
    );
  }
};

const loadSparkAccountInfo = async (
  network: BaseNetwork,
  selectedAddress?: string,
) => {
  if (network.name !== NetworkNames.Firo || !selectedAddress) return;
  try {
    const [defaultAddress, availableBalance] = await Promise.all([
      getSparkAddress(network, selectedAddress),
      calculateCurrentSparkBalance(),
    ]);

    if (
      !defaultAddress ||
      isLocked.value ||
      currentNetwork.value.name !== NetworkNames.Firo ||
      accountHeaderData.value.selectedAccount?.address !== selectedAddress
    ) {
      return;
    }

    accountHeaderData.value.sparkAccount = {
      defaultAddress,
      sparkBalance: { availableBalance },
    };
  } catch (error) {
    console.error('Failed to load spark account info:', error);
  }
};

const networkUpdates = createAsyncLock();
let networkRequestId = 0;
const setNetwork = async (network: BaseNetwork) => {
  const request = ++networkRequestId;
  const isCurrent = () =>
    request === networkRequestId &&
    !manuallyLocked.value &&
    !resettingWallet.value &&
    !walletCleared.value;
  trackNetwork(NetworkChangeEvents.NetworkChangePopup, {
    provider: network.provider,
    network: network.name,
  });
  const activeAccounts = await getAccountsByNetworkName(network.name);
  const inactiveAccounts = await kr.getAccounts(
    getOtherSigners(network.signer),
  );

  // Read the selection after earlier account writes finish, then keep the
  // header initialization and provider publication in that same order.
  await networkUpdates.run(async () => {
    if (!isCurrent()) return;
    const selectedAddress = await domainState.getSelectedAddress();
    if (!isCurrent()) return;
    if (!network.subNetworks) currentSubNetwork.value = '';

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
      sparkAccount: null,
    };

    if (network.name === NetworkNames.Firo) firoElectrum.initialize();
    else if (currentNetwork.value.name === NetworkNames.Firo)
      firoElectrum.disconnect();

    currentNetwork.value = network;
    checkAddress(selectedAccount);
    router.push({ name: 'assets', params: { id: network.name } });

    if (network.name === NetworkNames.Firo) {
      // Spark address derivation needs the WASM module and key material;
      // fill it in after the UI is on screen instead of gating first paint.
      loadSparkAccountInfo(network, selectedAccount?.address);
    }
    const tabId = await domainState.getCurrentTabId();
    if (isCurrent()) await publishNetwork(network, tabId);
  });
  if (isCurrent()) await updateActiveBalances(network, activeAccounts);
};

const publishNetwork = async (network: BaseNetwork, tabId: number) => {
  const curSavedNetwork = await domainState.getSelectedNetWork();

  if (curSavedNetwork !== network.name && (network as EvmNetwork).chainID) {
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.changeNetwork,
        params: [network.name],
      }),
      provider: network.provider,
      tabId,
    });
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: MessageMethod.changeChainId,
            params: [(network as EvmNetwork).chainID],
          },
        ],
      }),
      provider: network.provider,
      tabId,
    });
  }

  if (
    curSavedNetwork !== network.name &&
    network.provider === ProviderName.kadena
  ) {
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: KadenaMessageMethod.changeNetwork,
            params: [network.name],
          },
        ],
      }),
      provider: network.provider,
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
    provider: network.provider,
    tabId,
  });
  await domainState.setSelectedNetwork(network.name);
};

let balanceRequestId = 0;
const updateActiveBalances = async (
  network: BaseNetwork,
  activeAccounts: EnkryptAccount[],
) => {
  const addresses = activeAccounts.map(account => account.address);
  // Balances are positional, so a deletion or reorder invalidates the list.
  const isCurrent = () => {
    const accounts = accountHeaderData.value.activeAccounts;
    return (
      network.name === currentNetwork.value.name &&
      addresses.length === accounts.length &&
      addresses.every((address, i) => address === accounts[i]?.address)
    );
  };
  if (!network.api || !isCurrent()) return;
  const requestId = ++balanceRequestId;
  try {
    const api = await network.api();
    const balances = await Promise.all(
      addresses.map(address => api.getBalance(address)),
    );
    if (requestId !== balanceRequestId || !isCurrent()) return;
    accountHeaderData.value.activeBalances = balances.map(bal =>
      fromBase(bal, network.decimals),
    );
  } catch (e) {
    console.error(e);
  }
};

let addressRequestId = 0;
const checkAddress = async (activeAccount: EnkryptAccount) => {
  const request = addressRequestId;
  const networkRequest = networkRequestId;
  const network = currentNetwork.value;
  isAddressRestricted.value = {
    isRestricted: false,
    address: '',
  };
  const isRestricted = await isWalletRestricted(
    network.displayAddress(activeAccount.address),
  );
  if (
    request !== addressRequestId ||
    networkRequest !== networkRequestId ||
    manuallyLocked.value ||
    resettingWallet.value ||
    walletCleared.value ||
    currentNetwork.value !== network ||
    accountHeaderData.value.selectedAccount?.address !== activeAccount.address
  )
    return false;
  if (isRestricted) {
    isAddressRestricted.value = {
      isRestricted,
      address: network.displayAddress(activeAccount.address),
    };
  }
  return !isRestricted;
};

const onSelectedSubnetworkChange = async (id: string) => {
  await domainState.setSelectedSubNetwork(id);
  currentSubNetwork.value = id;
  setNetwork(currentNetwork.value);
};

const onSelectedAddressChanged = async (newAccount: EnkryptAccount) => {
  const request = ++addressRequestId;
  const networkRequest = networkRequestId;
  const network = currentNetwork.value;
  const isCurrent = () =>
    request === addressRequestId &&
    networkRequest === networkRequestId &&
    !manuallyLocked.value &&
    !resettingWallet.value &&
    !walletCleared.value &&
    network === currentNetwork.value &&
    accountHeaderData.value.selectedAccount?.address === newAccount.address;
  accountHeaderData.value.sparkAccount = null;
  accountHeaderData.value.selectedAccount = newAccount;
  void loadSparkAccountInfo(network, newAccount.address);

  if (!(await checkAddress(newAccount))) return;
  // Finish each storage write before another selection publishes. A late
  // write must not overwrite the account chosen by a newer selection.
  await networkUpdates.run(async () => {
    if (!isCurrent()) return;
    const accountStates = {
      [ProviderName.ethereum]: EVMAccountState,
      [ProviderName.bitcoin]: BTCAccountState,
      [ProviderName.solana]: SolAccountState,
    };
    const { domain, tabId } = await domainState.getCurrentTabInfo();
    if (!isCurrent()) return;
    if (Object.keys(accountStates).includes(network.provider)) {
      const AccountState = new accountStates[
        network.provider as keyof typeof accountStates
      ]();
      await AccountState.addApprovedAddress(newAccount.address, domain);
    }
    if (!isCurrent()) return;
    await domainState.setSelectedAddress(newAccount.address);
    if (!isCurrent()) return;
    await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.sendToTab,
        params: [
          {
            method: MessageMethod.changeAddress,
            params: [network.displayAddress(newAccount.address)],
          },
        ],
      }),
      provider: network.provider,
      tabId,
    });
  });
};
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

/** -------------------
 * Menu Actions
 * ------------------- */

// Stop workers immediately in every action tab. A delayed network change
// must not restart a scan before the lock screen has been unlocked.
const locks = new BroadcastChannel('enkrypt-wallet-lock');
const showLockScreen = () => {
  lockVersion.value++;
  networkRequestId++;
  manuallyLocked.value = true;
  accountHeaderData.value.sparkAccount = null;
  router.replace({ name: 'lock-screen' });
};
locks.onmessage = showLockScreen;
const removeLockGuard = router.beforeEach(
  to => !manuallyLocked.value || to.name === 'lock-screen',
);
onUnmounted(() => {
  removeLockGuard();
  locks.close();
});

const lockAction = async () => {
  await lockBackgroundKeyring();
  locks.postMessage('lock');
  showLockScreen();
};
</script>

<style lang="less">
@import './styles/theme.less';
@import (css)
  url('https://fonts.googleapis.com/css2?family=Roboto:ital,wght@0,300;0,400;0,500;0,700;1,400&display=swap');

body {
  margin: 0;
  padding: 0;
  overflow: hidden;
  font-family: 'Roboto', sans-serif;
}

.collapsed {
  width: 516px;
}

.expanded {
  width: 800px;
}

.app {
  height: 600px;
  overflow: hidden;
  position: relative;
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
    height: 600px;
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
      padding-left: 340px;
    }

    &-collapse {
      padding-left: 56px;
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

.restricted-container {
  width: 800px;
  height: 600px;
}
</style>
