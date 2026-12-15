<template>
  <!-- Buy/Sell, Send and Swap for one token in the asset detail modal. Same
       buttons as TheNetworkActionsMenu (brand filled icon over a label), as
       grey tiles because they sit on the modal's white panel. -->
  <nav aria-label="Token actions" class="flex gap-2">
    <button type="button" :class="ITEM_CLASS" @click="$emit('open:buyAction')">
      <AppIcon
        name="currency-dollar"
        variant="filled"
        class="text-icon-brand"
      />
      <span :class="LABEL_CLASS">Buy/Sell</span>
    </button>
    <router-link
      :to="{
        name: 'send-transaction',
        params: {
          id: route.params.id,
          isToken: 'true',
          tokenData: JSON.stringify(token),
        },
      }"
      :class="ITEM_CLASS"
    >
      <AppIcon name="paper-airplane" variant="filled" class="text-icon-brand" />
      <span :class="LABEL_CLASS">Send</span>
    </router-link>
    <router-link
      :to="{ name: 'swap', params: { id: route.params.id } }"
      :class="ITEM_CLASS"
    >
      <AppIcon
        name="arrow-path-rounded-square"
        variant="filled"
        class="text-icon-brand"
      />
      <span :class="LABEL_CLASS">Swap</span>
    </router-link>
  </nav>
</template>

<script setup lang="ts">
import type { PropType } from 'vue';
import { useRoute } from 'vue-router';
import type { AssetsType } from '@/types/provider';
import AppIcon from '@common/components/icon/AppIcon.vue';

const route = useRoute();

defineEmits<{
  (e: 'open:buyAction'): void;
}>();

defineProps({
  token: {
    type: Object as PropType<AssetsType>,
    default: () => ({}),
  },
});

const ITEM_CLASS =
  'flex h-[72px] min-w-0 flex-1 flex-col items-center justify-center gap-2 rounded-12 bg-background-default no-underline transition-colors hover:bg-background-default-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-brand';

const LABEL_CLASS =
  'line-clamp-2 w-full break-words text-center text-overline text-text-default';
</script>
