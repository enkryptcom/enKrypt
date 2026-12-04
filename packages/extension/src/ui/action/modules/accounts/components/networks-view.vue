<template>
  <!-- A view inside ModalAccounts (replaces the old side app-menu): search,
       All / Pinned / New tabs, then the list. The modal owns the title and
       back button. -->
  <div class="flex flex-col gap-3">
    <AppSearchbar
      v-model="searchInput"
      variant="default"
      placeholder="Search networks"
    />

    <!-- Same tabs as the old app-menu. A search query spans all networks,
         whichever tab is selected. -->
    <AppTabBar
      v-model="activeCategory"
      :items="CATEGORY_TABS"
      label="Network categories"
    />

    <div role="listbox" aria-label="Networks" class="flex flex-col">
      <!-- Pinned networks reorder by dragging the whole row (All / Pinned
           tabs, no search). Only `.is-draggable` rows move; the new order is
           saved to the networks store. Buttons (pin) don't start a drag, and
           `prevent-on-filter=false` keeps their clicks working. A plain click
           on the row still selects the network. -->
      <draggable
        v-model="listModel"
        item-key="name"
        tag="div"
        class="flex flex-col"
        draggable=".is-draggable"
        filter="button"
        :prevent-on-filter="false"
        :animation="200"
        :disabled="!canReorder"
      >
        <template #item="{ element: network }">
          <AppCell
            size="small"
            inset
            role="option"
            :class="{ 'is-draggable': canDrag(network) }"
            :aria-selected="network.name === activeNetwork.name"
            :selected="network.name === activeNetwork.name"
            :title="network.name_long"
            :description="rowTags(network)"
            @click="selectNetwork(network)"
          >
            <template #avatar="{ size }">
              <AppAvatar
                type="cryptoAsset"
                :size="size"
                :url="network.icon"
                :symbol="network.currencyName"
              />
            </template>

            <template v-if="canDrag(network)" #action>
              <!-- Visual cue only; the whole row is the drag target. -->
              <span
                class="flex size-6 cursor-grab items-center justify-center text-icon-subtle active:cursor-grabbing"
                aria-hidden="true"
                title="Drag to reorder"
              >
                <AppIcon name="bars-2" size="xxs" />
              </span>
            </template>

            <template #extra>
              <AppBtnIcon
                size="s"
                :label="
                  isPinned(network)
                    ? `Unpin ${network.name_long}`
                    : `Pin ${network.name_long}`
                "
                :aria-pressed="isPinned(network)"
                :class="
                  isPinned(network) ? 'text-icon-brand' : 'text-icon-subtle'
                "
                @click="togglePinned(network)"
              >
                <span
                  class="size-4 bg-current"
                  :style="PIN_MASK"
                  aria-hidden="true"
                />
              </AppBtnIcon>
            </template>
          </AppCell>
        </template>
      </draggable>

      <p
        v-if="emptyMessage"
        class="flex flex-wrap items-center justify-center gap-1 px-3 pt-6 text-center text-text-sm text-text-subtle"
      >
        <template v-if="showPinHint">
          Press
          <span
            class="inline-block size-4 bg-current text-icon-brand"
            :style="PIN_MASK"
            aria-label="pin"
          />
          to add your favorite network here.
        </template>
        <template v-else>{{ emptyMessage }}</template>
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, PropType, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import draggable from 'vuedraggable';
import pinIconUrl from '@/assets/icons/pin-icon.svg';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppSearchbar from '@common/components/input/AppSearchbar.vue';
import AppTabBar from '@common/components/tabs/AppTabBar.vue';
import type { TabBarItem } from '@common/components/tabs/types';
import { NetworksCategory } from '@action/types/network-category';
import { BaseNetwork } from '@/types/base-network';
import { NetworkNames } from '@enkryptcom/types';
import { useNetworksStore } from '@action/store/networks-store';
import { newNetworks, newSwaps } from '@/providers/common/libs/new-features';
import { trackNetwork } from '@/libs/metrics';
import { NetworkChangeEvents, NetworkType } from '@/libs/metrics/types';

type Network = BaseNetwork & { isCustomNetwork?: boolean };

const props = defineProps({
  activeNetwork: {
    type: Object as PropType<BaseNetwork>,
    required: true,
  },
});

const emit = defineEmits<{
  (e: 'select', network: BaseNetwork): void;
}>();

const networksStore = useNetworksStore();
const { orderedNetworks, pinnedNetworks, pinnedNetworkNames } =
  storeToRefs(networksStore);

const networkType = (network: Network) =>
  network.isTestNetwork
    ? NetworkType.Testnet
    : network.isCustomNetwork
      ? NetworkType.Custom
      : NetworkType.Regular;

/*
  ========================
    Pinned
  ========================
*/
// pin-icon.svg has a hard-coded blue fill, so it's used as a mask over
// `bg-current`: the glyph then takes the text colour (brand when pinned,
// subtle when not).
const PIN_MASK = {
  maskImage: `url("${pinIconUrl}")`,
  maskSize: 'contain',
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
};

const isPinned = (network: BaseNetwork) =>
  pinnedNetworkNames.value.includes(network.name);

const togglePinned = (network: Network) => {
  const pinned = !isPinned(network);
  trackNetwork(NetworkChangeEvents.NetworkPinnedStatusChanged, {
    network: network.name,
    networkType: networkType(network),
    isPinned: pinned,
  });
  networksStore.setIsPinnedNetwork(network.name, pinned);
};

/*
  ========================
    "New" tags
  ========================
*/
// Networks / swaps the user hasn't opened yet; cleared on first select.
const unusedNew = ref<{ networks: string[]; swap: string[] }>({
  networks: [],
  swap: [],
});

const isNew = (network: BaseNetwork) =>
  unusedNew.value.networks.includes(network.name);

/** Secondary line: Testnet · New / Swap added (New wins, as in app-menu). */
const rowTags = (network: BaseNetwork) =>
  [
    network.isTestNetwork && 'Testnet',
    isNew(network)
      ? 'New'
      : unusedNew.value.swap.includes(network.name) && 'Swap added',
  ]
    .filter(Boolean)
    .join(' · ');

onMounted(async () => {
  const used = await networksStore.networksState.getUsedFeatures();
  unusedNew.value = {
    networks: newNetworks.filter(net => !used.networks.includes(net)),
    swap: newSwaps.filter(net => !used.swap.includes(net)),
  };
});

/*
  ========================
    Tabs
  ========================
*/
const CATEGORY_TABS: TabBarItem<NetworksCategory>[] = [
  { id: NetworksCategory.All, label: 'All' },
  { id: NetworksCategory.Pinned, label: 'Pinned' },
  { id: NetworksCategory.New, label: 'New' },
];

const activeCategory = ref<NetworksCategory>(NetworksCategory.All);

watch(activeCategory, category => {
  trackNetwork(NetworkChangeEvents.NetworkTabsClicked, {
    networkTab: category,
  });
});

/*
  ========================
    Search + order
  ========================
*/
const searchInput = ref('');

const byName = (a: BaseNetwork, b: BaseNetwork) =>
  a.name_long.localeCompare(b.name_long);

// Same ranking as the old app-menu: name prefix, word prefix, name contains,
// then currency prefix, currency contains.
const searchNetworks = (query: string) => {
  const buckets: BaseNetwork[][] = [[], [], [], [], []];
  for (const network of orderedNetworks.value) {
    const name = network.name_long.toLowerCase();
    const currency = network.currencyName.toLowerCase();
    if (name.startsWith(query)) buckets[0].push(network);
    else if (name.includes(` ${query}`)) buckets[1].push(network);
    else if (name.includes(query)) buckets[2].push(network);
    else if (currency.startsWith(query)) buckets[3].push(network);
    else if (currency.includes(query)) buckets[4].push(network);
  }
  return buckets.flat();
};

// Pinned / New keep the current network in view even when it isn't in that
// category, as the old app-menu did.
const withActive = (networks: BaseNetwork[]) =>
  networks.some(net => net.name === props.activeNetwork.name)
    ? networks
    : [...networks, props.activeNetwork];

const displayedNetworks = computed<BaseNetwork[]>(() => {
  const query = searchInput.value.trim().toLowerCase();
  if (query) return searchNetworks(query);

  switch (activeCategory.value) {
    case NetworksCategory.Pinned:
      return withActive(pinnedNetworks.value);
    case NetworksCategory.New:
      return withActive(
        orderedNetworks.value.filter(net => newNetworks.includes(net.name)),
      );
    default: {
      const others = orderedNetworks.value
        .filter(net => !isPinned(net))
        .sort(byName);
      return [...pinnedNetworks.value, ...others];
    }
  }
});

/*
  ========================
    Reorder (drag)
  ========================
*/
// Same rule as app-menu: only pinned rows, only in an unfiltered All /
// Pinned list.
const canReorder = computed(
  () =>
    !searchInput.value.trim() && activeCategory.value !== NetworksCategory.New,
);

const canDrag = (network: BaseNetwork) => canReorder.value && isPinned(network);

const listModel = computed<BaseNetwork[]>({
  get: () => displayedNetworks.value,
  set: reordered => {
    if (!canReorder.value) return;
    const order = reordered.filter(isPinned).map(net => net.name);
    networksStore.updateNetworkOrder(order as NetworkNames[]);
  },
});

/** Pinned tab with nothing pinned: show how to pin instead. */
const showPinHint = computed(
  () =>
    !searchInput.value.trim() &&
    activeCategory.value === NetworksCategory.Pinned &&
    pinnedNetworkNames.value.length === 0,
);

const emptyMessage = computed(() => {
  if (searchInput.value.trim()) {
    return displayedNetworks.value.length
      ? ''
      : `Network not found: '${searchInput.value.trim()}'.`;
  }
  if (showPinHint.value) return 'pin-hint';
  if (
    activeCategory.value === NetworksCategory.New &&
    unusedNew.value.networks.length === 0
  ) {
    return 'There are no new networks.';
  }
  return displayedNetworks.value.length ? '' : 'Networks not available.';
});

/*
  ========================
    Select
  ========================
*/
const selectNetwork = async (network: Network) => {
  if (unusedNew.value.networks.includes(network.name)) {
    await networksStore.networksState.setUsedFeature('networks', network.name);
    unusedNew.value.networks = unusedNew.value.networks.filter(
      net => net !== network.name,
    );
  }
  if (unusedNew.value.swap.includes(network.name)) {
    await networksStore.networksState.setUsedFeature('swap', network.name);
    unusedNew.value.swap = unusedNew.value.swap.filter(
      net => net !== network.name,
    );
  }
  if (network.name !== props.activeNetwork.name) {
    trackNetwork(NetworkChangeEvents.NetworkActiveChanged, {
      network: network.name,
      networkType: networkType(network),
    });
  }
  emit('select', network);
};
</script>
