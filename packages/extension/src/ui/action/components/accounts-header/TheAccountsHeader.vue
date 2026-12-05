<template>
  <!-- The accounts list, deposit and settings are modals teleported to
       #app, so their position doesn't depend on this header. -->
  <header class="flex w-full items-center gap-2">
    <!-- Account row: `relative` anchors the copy notification and the
         subnetwork list; z-[104] keeps that list above the page content. -->
    <div
      v-if="accountInfo.selectedAccount"
      class="relative z-[104] flex h-14 min-w-0 flex-1 items-center justify-between rounded-12 p-1.5"
    >
      <!-- Account switcher -->
      <button
        type="button"
        :aria-expanded="showAccounts"
        :aria-label="`Switch account, current: ${accountInfo.selectedAccount.name} on ${network.name_long}`"
        class="inline-flex h-10 min-w-0 shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded-full border border-border-default bg-background-alternative pr-2.5 pl-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-border-focus"
        :class="{ 'hover:bg-background-default': !showAccounts }"
        @click="toggleAccounts"
      >
        <AppAvatar
          type="account"
          size="s"
          :address="address"
          :url="network.identicon(address)"
          :badge-bottom="!!network.icon"
          class="shrink-0"
        >
          <template #badge>
            <AppAvatarBadge type="network">
              <img
                :src="network.icon"
                :alt="`Active network: ${network.name}`"
                class="size-full object-contain"
              />
            </AppAvatarBadge>
          </template>
        </AppAvatar>

        <span class="flex min-w-0 flex-col items-start gap-0.5">
          <span
            v-if="isBalanceLoading"
            class="my-0.5 inline-block h-3 w-12 animate-pulse rounded-4 bg-background-default-hover"
          />
          <span v-else class="text-label-sm leading-3.5 text-text-default">
            {{ cryptoAmount }} {{ network.currencyName }}
          </span>
          <span class="flex min-w-0 items-center gap-1">
            <!-- 10/12 per Figma; the type scale has no 10px style. -->
            <span
              class="max-w-[160px] truncate text-[10px] leading-3 text-text-subtle"
              :title="accountInfo.selectedAccount.name"
            >
              {{ accountInfo.selectedAccount.name }}
            </span>
            <span
              v-if="isConnectedDomain"
              aria-label="Connected to current dapp"
              class="size-1.5 shrink-0 rounded-full bg-background-success"
            />
          </span>
        </span>

        <AppIcon
          name="chevron-down"
          variant="filled"
          size="s"
          class="shrink-0 text-icon-default transition-transform"
          :class="{ 'rotate-180': showAccounts }"
        />
      </button>

      <div class="flex h-full items-center">
        <!-- Subnetwork picker -->
        <div
          v-if="network.subNetworks"
          class="relative flex h-11 cursor-pointer items-center rounded-[10px] p-1.5 pr-8 transition-colors duration-300 hover:bg-background-default-hover"
          :class="{ 'bg-background-default-hover': showChains }"
          @click="showChains = !showChains"
        >
          <p class="m-0 text-label-sm font-medium text-text-default">
            {{ currentSubNetwork.name }}
          </p>

          <subnet-list
            :sub-nets="network.subNetworks"
            :selected-id="currentSubNetwork.id"
            :show-chains="showChains"
            v-bind="$attrs"
            @select:subnetwork="setSubNetwork"
          />
          <AppIcon
            name="chevron-down"
            size="xxs"
            class="absolute top-1/2 right-2 -translate-y-1/2 text-icon-subtle"
          />
        </div>

        <notification
          v-if="isCopied"
          :hide="toggleNotification"
          text="Address copied"
          class="absolute top-[52px] right-2 z-[141]"
        />

        <AppTooltip
          v-if="isConnectedDomain"
          text="Disconnect from current dapp"
          placement="bottom"
        >
          <AppBtnIcon
            icon="link-slash"
            label="Disconnect from current dapp"
            @click="disconnectFromDapp"
          />
        </AppTooltip>
        <AppTooltip text="Copy address" placement="bottom">
          <AppBtnIcon icon="copy" label="Copy address" @click="copy(address)" />
        </AppTooltip>
        <AppTooltip text="Account's QR code" placement="bottom">
          <AppBtnIcon
            icon="qr-code"
            label="Account's QR code"
            @click="$emit('toggle:deposit')"
          />
        </AppTooltip>
        <!-- View: side panel / popup over the page / new tab. The current one
             is selected; picking another opens the wallet there. -->
        <AppDropdown size="s" menu-align="end" menu-role="menu">
          <template #trigger="{ props: triggerProps }">
            <AppTooltip text="Open wallet in" placement="bottom">
              <AppBtnIcon
                v-bind="triggerProps"
                icon="computer-desktop"
                label="Open wallet in"
              />
            </AppTooltip>
          </template>

          <AppCell
            v-for="option in viewOptions"
            :key="option.mode"
            size="small"
            inset="px-2"
            role="menuitemradio"
            :aria-checked="option.mode === currentView"
            :selected="option.mode === currentView"
            :title="option.label"
            @click="switchViewMode(option.mode)"
          >
            <template #prefix>
              <AppIcon :name="option.icon" size="s" class="text-icon-default" />
            </template>
          </AppCell>
        </AppDropdown>
        <!-- App menu: Explorer / Lock / Updates / Settings. -->
        <AppDropdown size="s" menu-align="end" menu-role="menu">
          <template #trigger="{ props: triggerProps, open: isMenuOpen }">
            <AppTooltip text="Menu" placement="bottom">
              <span class="relative inline-flex">
                <AppBtnIcon
                  v-bind="triggerProps"
                  icon="bars-3"
                  size="m"
                  label="Menu"
                  class="shrink-0"
                />
                <!-- New release not seen yet (the old "updated" badge).
                     Hidden while the menu is open: the Updates row shows it. -->
                <span
                  v-if="updatesIsLoaded && showUpdatesBtn && !isMenuOpen"
                  aria-hidden="true"
                  class="pointer-events-none absolute top-2 right-1 size-2 rounded-full bg-background-brand animate-pulse -translate-y-1/3"
                />
              </span>
            </AppTooltip>
          </template>

          <AppCell
            size="small"
            inset="px-2"
            role="menuitem"
            title="View on Blockchain Explorer"
            @click="openExplorer"
          >
            <template #prefix>
              <AppIcon
                name="arrow-top-right-on-square"
                size="s"
                class="text-icon-default"
              />
            </template>
          </AppCell>
          <AppCell
            size="small"
            inset="px-2"
            role="menuitem"
            title="Lock Enkrypt"
            @click="emit('action:lock-enkrypt')"
          >
            <template #prefix>
              <AppIcon name="lock-closed" size="s" class="text-icon-default" />
            </template>
          </AppCell>
          <AppCell
            v-if="updatesIsLoaded"
            size="small"
            inset="px-2"
            role="menuitem"
            title="Updates"
            :aria-label="showUpdatesBtn ? 'Updates, new release' : undefined"
            @click="openUpdates"
          >
            <template #prefix>
              <div class="relative">
                <AppIcon name="gift" size="s" class="text-icon-default" />
                <span
                  v-if="updatesIsLoaded && showUpdatesBtn"
                  class="absolute top-0 right-0 size-2 rounded-full bg-background-brand animate-pulse translate-x-1/2 -translate-y-1/2"
                />
              </div>
            </template>
            <!-- New release not seen yet: same dot as on the menu button.
                 `indicator` (not `suffix`) so clicks still reach the row. -->
            <!-- <template v-if="showUpdatesBtn" #indicator>
            </template> -->
          </AppCell>
          <AppCell
            size="small"
            inset="px-2"
            role="menuitem"
            title="Settings"
            @click="isSettingsOpen = true"
          >
            <template #prefix>
              <AppIcon name="cog-6-tooth" size="s" class="text-icon-default" />
            </template>
          </AppCell>
        </AppDropdown>
      </div>
    </div>

    <ModalAccounts
      :network="network"
      :account-info="accountInfo"
      :show-accounts="showAccounts"
      :toggle="toggleAccounts"
      v-bind="$attrs"
      @update:network="changeNetwork"
    />

    <deposit-modal
      v-if="accountInfo.selectedAccount"
      :account="accountInfo.selectedAccount"
      :show-deposit="showDeposit"
      :network="network"
      @toggle:deposit="$emit('toggle:deposit')"
    />

    <modal-settings v-model="isSettingsOpen" />
  </header>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, toRef, watch, type PropType } from 'vue';
import { useRouter } from 'vue-router';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppAvatarBadge from '@common/components/avatar/AppAvatarBadge.vue';
import useAccountInfo from '@action/composables/account-info';
import AppTooltip from '@common/components/tooltip/AppTooltip.vue';
import ModalAccounts from '@action/modules/accounts/ModalAccounts.vue';
import DepositModal from '@action/components/DepositModal.vue';
import Notification from '@action/components/notification/index.vue';
import ModalSettings from '@action/modules/settings/ModalSettings.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppDropdown from '@common/components/dropdown/AppDropdown.vue';
import { useUpdatesStore } from '@action/store/updates-store';
import { storeToRefs } from 'pinia';
import { trackUpdatesEvents } from '@/libs/metrics';
import { UpdatesEventType, UpdatesOpenLocation } from '@/libs/metrics/types';
import SubnetList from './components/subnet-list.vue';
import {
  getCurrentView,
  hasSidePanel,
  switchViewMode,
  type ViewMode,
} from '@/libs/utils/open-action';
import type { IconName } from '@common/components/icon/icons';
import type { AccountsHeaderData } from '@action/types/account';
import { BaseNetwork, SubNetworkOptions } from '@/types/base-network';
import DomainState from '@/libs/domain-state';
import BtcAccountState from '@/providers/bitcoin/libs/accounts-state';
import EvmAccountState from '@/providers/ethereum/libs/accounts-state';
import KadenaAccountState from '@/providers/kadena/libs/accounts-state';
import SolanaAccountState from '@/providers/solana/libs/accounts-state';
import SubstrateAccountState from '@/providers/polkadot/libs/accounts-state';

const props = defineProps({
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
  showDeposit: Boolean,
});

const emit = defineEmits<{
  (e: 'toggle:deposit'): void;
  (e: 'select:subnetwork', id: string): void;
  /** From the accounts modal's Networks view. */
  (e: 'update:network', network: BaseNetwork): void;
  /** App menu → Lock Enkrypt; App runs `lockAction`. */
  (e: 'action:lock-enkrypt'): void;
  /** App menu → Updates; App opens the updates dialog. */
  (e: 'show:updates-dialog'): void;
}>();

const router = useRouter();

/*
  ========================
    View mode
  ========================
*/
// Side panel only where the browser has one (not Opera).
const viewOptions = (
  [
    {
      mode: 'side-panel',
      label: 'Side panel',
      icon: 'arrow-right-end-on-rectangle',
    },
    { mode: 'popup', label: 'Popup over page', icon: 'rectangle-group' },
    { mode: 'tab', label: 'New tab', icon: 'arrow-top-right-on-square' },
  ] satisfies { mode: ViewMode; label: string; icon: IconName }[]
).filter(option => option.mode !== 'side-panel' || hasSidePanel());

const currentView = ref<ViewMode>();
getCurrentView().then(view => (currentView.value = view));
const isSettingsOpen = ref(false);

/*
  ========================
    App menu
  ========================
*/
const updatesStore = useUpdatesStore();
const { updatesIsLoaded, showUpdatesBtn } = storeToRefs(updatesStore);

// Same as the old app-menu "Updates" item.
const openUpdates = () => {
  showUpdatesBtn.value = false;
  emit('show:updates-dialog');
  trackUpdatesEvents(UpdatesEventType.UpdatesOpen, {
    network: props.network.name,
    location: UpdatesOpenLocation.settings,
  });
};

/* Accounts list */
const showAccounts = ref(false);
const toggleAccounts = () => {
  showAccounts.value = !showAccounts.value;
};

// Picking a network in the accounts modal makes App push the new network's
// route. Any other navigation closes the modal (see `beforeEach` below); this
// one must not, so the user lands back on the accounts list.
let keepAccountsOnNextRoute = false;
const changeNetwork = (network: BaseNetwork) => {
  keepAccountsOnNextRoute = true;
  emit('update:network', network);
};

const address = computed(() =>
  props.accountInfo.selectedAccount
    ? props.network.displayAddress(props.accountInfo.selectedAccount.address)
    : '',
);

// Selected account's balance; '~' until the balances have loaded.
const { cryptoAmount } = useAccountInfo(
  toRef(props, 'network'),
  toRef(props, 'accountInfo'),
);
const isBalanceLoading = computed(() => cryptoAmount.value === '~');

const externalLink = computed(() =>
  props.network.blockExplorerAddr.replace('[[address]]', address.value),
);
const openExplorer = () => {
  window.open(externalLink.value, '_blank', 'noopener,noreferrer');
};

/* Copy address */
const isCopied = ref(false);
const toggleNotification = () => {
  isCopied.value = !isCopied.value;
};
const copy = (value: string) => {
  navigator.clipboard.writeText(value);
  toggleNotification();
};

/* Connected dapp */
const domainState = new DomainState();
const currentDomain = ref('');
const isConnectedDomain = ref(false);
const allAccountStates = [
  new EvmAccountState(),
  new BtcAccountState(),
  new SolanaAccountState(),
  new SubstrateAccountState(),
  new KadenaAccountState(),
];

const checkAndSetConnectedDapp = () => {
  Promise.all(
    allAccountStates.map(as => as.isConnected(currentDomain.value)),
  ).then(responses => {
    if (responses.some(Boolean)) isConnectedDomain.value = true;
  });
};

const disconnectFromDapp = async () => {
  await Promise.all(
    allAccountStates.map(as => as.deleteState(currentDomain.value)),
  );
  isConnectedDomain.value = false;
};

/* Subnetworks */
const showChains = ref(false);
const currentSubNetwork = ref<SubNetworkOptions>({ id: '', name: '' });

const setSubNetwork = async (id: string) => {
  const subnet = props.network.subNetworks!.find(net => net.id === id);
  if (subnet) currentSubNetwork.value = subnet;
  emit('select:subnetwork', id);
  setTimeout(() => {
    showChains.value = false;
  }, 100);
};

const checkAndSetSubNetwork = () => {
  if (!props.network.subNetworks) return;
  domainState.getSelectedSubNetWork().then(id => {
    if (id) {
      const subnet = props.network.subNetworks!.find(net => net.id === id);
      if (subnet) currentSubNetwork.value = subnet;
    } else {
      currentSubNetwork.value = props.network.subNetworks![0];
    }
    setSubNetwork(currentSubNetwork.value.id);
  });
};

watch(() => props.network, checkAndSetSubNetwork);

onMounted(async () => {
  router.beforeEach((to, from, next) => {
    if (keepAccountsOnNextRoute) keepAccountsOnNextRoute = false;
    else showAccounts.value = false;
    next();
  });

  currentDomain.value = await domainState.getCurrentDomain();
  checkAndSetConnectedDapp();
  checkAndSetSubNetwork();
});
</script>
