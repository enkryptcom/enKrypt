<template>
  <div v-if="isLoaded" class="flex items-center gap-2 px-1 py-1.5">
    <AppAvatar
      type="cryptoAsset"
      size="s"
      :url="resolvedImg"
      :symbol="symbol"
    />
    <p class="m-0">{{ networkName }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import { getNetworkByName } from '@/libs/utils/networks';

const props = defineProps({
  networkId: {
    type: String,
    required: true,
  },
});

const resolvedImg = ref('');
const symbol = ref('');
const isLoaded = ref(false);
const networkName = ref('Unknown');

getNetworkByName(props.networkId)
  .then(network => {
    if (network) {
      isLoaded.value = true;
      resolvedImg.value = network.icon;
      symbol.value = network.currencyName;
      networkName.value = network.name_long;
    }
  })
  .catch((error: unknown) => {
    console.error(
      `Failed to load image in news for: ${props.networkId}`,
      error,
    );
    isLoaded.value = false;
  });
</script>
