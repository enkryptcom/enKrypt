<template>
  <!-- Send page title with a close button. On networks with NFTs the title is
       a menu that switches between sending a token and an NFT. -->
  <header class="flex items-center justify-between gap-2 px-6 pt-4 pb-2">
    <AppSelect
      v-if="isNftAvailable"
      v-model:selected="selectedOption"
      :options="OPTIONS"
      placeholder="Send type"
      position="-left-2"
    >
      <template #select-button="{ toggleSelect, openSelect }">
        <button
          type="button"
          aria-haspopup="listbox"
          :aria-expanded="openSelect"
          class="-ml-2 flex items-center gap-1 rounded-full px-3 py-2 text-heading-lg text-text-default outline-none transition-colors hover:bg-background-default-hover active:bg-background-default-hover aria-expanded:bg-background-default-hover focus-visible:ring-2 focus-visible:ring-border-brand"
          @click="toggleSelect"
        >
          {{ title }}
          <AppIcon name="chevron-down" size="s" class="ml-2" />
        </button>
      </template>
    </AppSelect>
    <h2 v-else class="text-heading-lg text-text-default">{{ title }}</h2>

    <AppBtnIcon icon="x-mark" label="Close" @click="emit('close')" />
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import AppSelect from '@common/components/select/AppSelect.vue';
import type { AppSelectOption } from '@common/components/select/types';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';

const OPTIONS: AppSelectOption[] = [
  { label: 'Send token', value: 'token' },
  { label: 'Send NFT', value: 'nft' },
];

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'toggleType', val: boolean): void;
}>();

const props = defineProps({
  isSendToken: {
    type: Boolean,
    default: false,
  },
  isNftAvailable: {
    type: Boolean,
    default: false,
  },
});

const title = computed(() => (props.isSendToken ? 'Send token' : 'Send NFT'));

// The page owns the send type; the select shows it and reports changes.
const selectedOption = computed<AppSelectOption>({
  get: () => OPTIONS[props.isSendToken ? 0 : 1],
  set: option => {
    const isTokenSend = option.value === 'token';
    if (isTokenSend !== props.isSendToken) emit('toggleType', isTokenSend);
  },
});
</script>
