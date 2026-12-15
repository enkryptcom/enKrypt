<template>
  <!-- Settings → Other networks (was the add-network overlay): your custom
       networks and the test networks, with search and "add custom". -->
  <div class="flex flex-col gap-4">
    <p class="text-text-base text-text-subtle">
      Add custom networks and turn test networks on or off.
    </p>

    <div class="flex items-center gap-2">
      <AppSearchbar
        v-model="searchInput"
        variant="default"
        placeholder="Search networks"
        class="min-w-0 flex-1"
      />
      <AppTooltip text="Add custom network">
        <AppBtnIcon
          icon="plus"
          size="m"
          variant="filled"
          label="Add custom network"
          @click="emit('add-custom')"
        />
      </AppTooltip>
    </div>

    <div v-if="!isLoaded" class="flex justify-center py-16">
      <AppSpinner :size="32" />
    </div>

    <template v-else>
      <section v-if="showCustomSection" class="flex flex-col gap-1">
        <h3 class="text-label-base text-text-default">My custom networks</h3>
        <settings-network-row
          v-for="network in displayCustomNetworks"
          :key="network.chainID"
          :network="network"
          :is-pinned="isPinned(network.name)"
          is-custom
          @update:pinned="setPinned(network.name, $event)"
          @delete="deleteNetwork(network)"
        />
        <p
          v-if="!hasCustomNetworks && !query"
          class="flex flex-wrap items-center justify-center gap-1 py-4 text-center text-text-sm text-text-subtle"
        >
          You can add your own custom networks. Just press
          <AppIcon name="plus" size="xxs" class="text-icon-default" />
          above.
        </p>
      </section>

      <section v-if="displayTestNetworks.length" class="flex flex-col gap-1">
        <h3 class="text-label-base text-text-default">Test networks</h3>
        <settings-network-row
          v-for="network in displayTestNetworks"
          :key="network.name"
          :network="network"
          :is-pinned="isPinned(network.name)"
          :is-enabled="isEnabled(network.name)"
          @update:pinned="setPinned(network.name, $event)"
          @update:enabled="setEnabled(network.name, $event)"
        />
      </section>

      <p
        v-if="
          query && !displayTestNetworks.length && !displayCustomNetworks.length
        "
        class="flex flex-wrap items-center justify-center gap-1 py-4 text-center text-text-sm text-text-subtle"
      >
        Network "{{ query }}" not found. Want to add it as a custom network?
        Press
        <AppIcon name="plus" size="xxs" class="text-icon-default" />
        above.
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeMount, ref } from 'vue';
import { storeToRefs } from 'pinia';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppSearchbar from '@common/components/input/AppSearchbar.vue';
import AppSpinner from '@common/components/spinner/AppSpinner.vue';
import AppTooltip from '@common/components/tooltip/AppTooltip.vue';
import SettingsNetworkRow from '../components/settings-network-row.vue';
import { NodeType } from '@/types/provider';
import CustomNetworksState from '@/libs/custom-networks-state';
import { CustomEvmNetwork } from '@/providers/ethereum/types/custom-evm-network';
import { NetworkNames } from '@enkryptcom/types';
import { useNetworksStore } from '@action/store/networks-store';
import { trackNetwork } from '@/libs/metrics';
import { NetworkChangeEvents } from '@/libs/metrics/types';

const emit = defineEmits<{
  /** Open the "Custom network" form. */
  (e: 'add-custom'): void;
}>();

const customNetworksState = new CustomNetworksState();
const networkStore = useNetworksStore();
const { pinnedNetworkNames, enabledTestNetworks, allNetworks } =
  storeToRefs(networkStore);

const allTestNets = ref<NodeType[]>([]);
const allCustomNetworks = ref<CustomEvmNetwork[]>([]);
const isLoaded = ref(false);

const loadNetworks = async () => {
  await networkStore.setActiveNetworks();
  const customs = await customNetworksState.getAllCustomEVMNetworks();
  allCustomNetworks.value = customs.map(
    options => new CustomEvmNetwork(options),
  );
  allTestNets.value = allNetworks.value
    .filter(({ isTestNetwork }) => isTestNetwork)
    .sort((a, b) => a.name_long.localeCompare(b.name_long));
};

onBeforeMount(async () => {
  await loadNetworks();
  isLoaded.value = true;
});

/*
  ========================
    Search
  ========================
*/
const searchInput = ref('');
const query = computed(() => searchInput.value.trim());

const matches = (network: NodeType) =>
  network.name_long.toLowerCase().startsWith(query.value.toLowerCase());

const displayTestNetworks = computed(() => allTestNets.value.filter(matches));
const displayCustomNetworks = computed(() =>
  allCustomNetworks.value.filter(matches),
);
const hasCustomNetworks = computed(() => allCustomNetworks.value.length > 0);

// While searching, hide the section unless something in it matches.
const showCustomSection = computed(
  () => !query.value || displayCustomNetworks.value.length > 0,
);

/*
  ========================
    Actions
  ========================
*/
const isPinned = (name: string) => pinnedNetworkNames.value.includes(name);
const isEnabled = (name: NetworkNames) =>
  enabledTestNetworks.value.includes(name);

// Pinning a test network also switches it on.
const setPinned = async (name: string, pinned: boolean) => {
  try {
    if (pinned && allTestNets.value.some(net => net.name === name)) {
      await networkStore.setTestNetStatus(name, true);
    }
    await networkStore.setIsPinnedNetwork(name, pinned);
    await loadNetworks();
  } catch (e) {
    console.error(e);
  }
};

// Switching a test network off also unpins it.
const setEnabled = async (name: NetworkNames, enabled: boolean) => {
  await networkStore.setTestNetStatus(name, enabled);
  if (!enabled && isPinned(name)) {
    await networkStore.setIsPinnedNetwork(name, false);
  }
  await loadNetworks();
};

const deleteNetwork = async (network: CustomEvmNetwork) => {
  trackNetwork(NetworkChangeEvents.NetworkDeleteCustomNetwork, {
    customChainId: network.chainID,
  });
  if (isPinned(network.name)) {
    await networkStore.setIsPinnedNetwork(network.name, false);
  }
  await customNetworksState.deleteEVMNetwork(network.chainID);
  await loadNetworks();
};
</script>
