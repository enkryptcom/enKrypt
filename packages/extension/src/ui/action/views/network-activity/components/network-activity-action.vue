<template>
  <!-- Deposit / Buy-Sell / Send / Swap, under the network views in App.vue. -->
  <div class="fixed bottom-0 w-full box-border pb-3 pt-1">
    <div
      class="box-border flex h-[72px] w-full items-center justify-between gap-2 rounded-[14px] border border-border-subtle bg-background-alternative p-1.5 shadow-container"
    >
      <button
        type="button"
        :class="ITEM_CLASS"
        @click="$emit('toggle:deposit')"
      >
        <Deposit />Deposit
      </button>
      <button
        type="button"
        :class="ITEM_CLASS"
        @click="$emit('open:buyAction')"
      >
        <Buy />Buy/Sell
      </button>
      <router-link
        :to="{
          name: 'send-transaction',
          params: { id: route.params.id, isToken: 'true' },
        }"
        :class="ITEM_CLASS"
      >
        <Send />Send
      </router-link>
      <router-link
        :to="{ name: 'swap', params: { id: route.params.id } }"
        :class="ITEM_CLASS"
      >
        <Swap />Swap
      </router-link>
    </div>
  </div>
</template>

<script setup lang="ts">
import Deposit from '@action/icons/actions/deposit.vue';
import Buy from '@action/icons/actions/buy.vue';
import Send from '@action/icons/actions/send.vue';
import Swap from '@action/icons/actions/swap.vue';
import { useRoute } from 'vue-router';

const route = useRoute();

defineEmits<{
  (e: 'toggle:deposit'): void;
  (e: 'open:buyAction'): void;
}>();

const ITEM_CLASS = [
  'flex h-[60px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center rounded-[10px]',
  'border-none bg-background-default text-center text-text-sm font-medium tracking-[0.3px] text-text-default no-underline outline-none',
  'transition-colors duration-200 hover:bg-background-brand-subtle-hover active:bg-background-brand-subtle-pressed',
  'focus-visible:ring-2 focus-visible:ring-border-focus',
  '[&_svg]:mb-1 [&_svg]:opacity-85',
].join(' ');
</script>
