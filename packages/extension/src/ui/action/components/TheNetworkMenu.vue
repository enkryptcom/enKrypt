<template>
  <!-- Network tabs: Assets, Activity, NFTs (EVM with an NFT handler) and
       DApps (networks with a dapp list). Each tab is a route; selecting one
       navigates, and the current route marks the selected tab. -->
  <nav class="pt-1">
    <AppTabBar
      :model-value="activeTab"
      :items="tabs"
      label="Network sections"
      @update:model-value="openTab"
    />
  </nav>
</template>

<script setup lang="ts">
import { computed, PropType } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppTabBar from '@common/components/tabs/AppTabBar.vue';
import type { TabBarItem } from '@common/components/tabs/types';
import DappList from '@/libs/dapp-list';
import { BaseNetwork } from '@/types/base-network';
import { EvmNetwork } from '@/providers/ethereum/types/evm-network';

type TabName = 'assets' | 'activity' | 'nfts' | 'dapps';

const props = defineProps({
  selected: {
    type: String,
    default: '',
  },
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
});

const route = useRoute();
const router = useRouter();

const tabs = computed<TabBarItem<TabName>[]>(() => {
  const items: TabBarItem<TabName>[] = [];
  if (props.network) items.push({ id: 'assets', label: 'Assets' });
  items.push({ id: 'activity', label: 'Activity' });
  if ((props.network as EvmNetwork).NFTHandler)
    items.push({ id: 'nfts', label: 'NFTs' });
  if (DappList[props.network.name]) items.push({ id: 'dapps', label: 'DApps' });
  return items;
});

// Sub-routes (e.g. an NFT detail) leave no tab selected.
const activeTab = computed(() => route.name as TabName);

const openTab = (name: TabName) => {
  router.push({ name, params: { id: props.selected || null } });
};
</script>
