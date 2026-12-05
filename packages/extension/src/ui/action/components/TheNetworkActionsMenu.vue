<template>
  <!-- Deposit / Buy-Sell / Send / Swap, under the network views in App.vue.
       Same buttons as MEW's ActionBar (LayoutWallet), laid out in a row:
       brand filled icon over an overline label, grey on hover. -->
  <nav
    aria-label="Wallet actions"
    class="fixed bottom-0 box-border flex w-full items-center border-t border-border-default bg-background-alternative pt-1 max-w-[360px]"
  >
    <button type="button" :class="ITEM_CLASS" @click="$emit('toggle:deposit')">
      <AppIcon
        name="arrow-down-tray"
        variant="filled"
        class="text-icon-brand"
      />
      <span :class="LABEL_CLASS">Deposit</span>
    </button>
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
        params: { id: route.params.id, isToken: 'true' },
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
import { useRoute } from 'vue-router';
import AppIcon from '@common/components/icon/AppIcon.vue';

const route = useRoute();

defineEmits<{
  (e: 'toggle:deposit'): void;
  (e: 'open:buyAction'): void;
}>();

// MEW AppActionBarButton, but sharing the row's width instead of a fixed 72px.
const ITEM_CLASS =
  'flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-2 rounded-12 no-underline transition-colors hover:bg-background-default focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-brand';

const LABEL_CLASS =
  'line-clamp-2 w-full break-words text-center text-overline  text-text-default';
</script>
