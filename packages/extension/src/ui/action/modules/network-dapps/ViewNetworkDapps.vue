<template>
  <!-- Featured DApps for the selected network, as cards in a masonry grid
       (one column in the popup, more in a wider window). pb-20 keeps the
       last cards clear of the fixed actions bar. -->
  <div class="h-full w-full overflow-y-auto bg-background-default">
    <div class="flex min-h-full flex-col gap-3 px-2 py-3 pb-20">
      <h2 class="px-2 text-heading-lg text-text-default">Featured DApps</h2>
      <masonry
        v-if="!!selected"
        :items="list"
        :ssr-columns="1"
        :column-width="202"
        :gap="12"
      >
        <template #default="{ item }">
          <network-dapps-item :app="item as DAppsItem" />
        </template>
      </masonry>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router';
import NetworkDappsItem from './components/network-dapps-item.vue';
import { onMounted, PropType, ref } from 'vue';
import { BaseNetwork } from '@/types/base-network';
import DappList from '@/libs/dapp-list';
import Masonry from '@action/components/masonry/index.vue';
import { DAppsItem } from '@/types/ui';
import cacheFetch from '@/libs/cache-fetch';
import { trackDAppsEvents } from '@/libs/metrics';
import { DAppsEventType } from '@/libs/metrics/types';

const route = useRoute();

const props = defineProps({
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
});

const selected: string = route.params.id as string;
const list = ref<DAppsItem[]>([]);

onMounted(async () => {
  if (DappList[props.network.name]) {
    try {
      const dappsList = await cacheFetch({
        url: DappList[props.network.name]!,
      });
      list.value = dappsList;
    } catch {
      console.error('Could not retrieve dapps list');
    }
  }
  trackDAppsEvents(DAppsEventType.DAppsOpen, { network: props.network.name });
});
</script>
