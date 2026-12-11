<template>
  <!-- Favorites / Hidden: an AppAccordion (title + count) over a two-column
       grid. Items in it are marked as favorite or hidden, so their detail
       view offers the matching undo. -->
  <AppAccordion
    v-model:open="isOpen"
    :title="title"
    :description="`${items.length} ${items.length === 1 ? 'NFT' : 'NFTs'}`"
  >
    <div class="grid grid-cols-2 gap-x-2 gap-y-3 px-3 pb-3 pt-1">
      <network-nfts-item
        v-for="item in items"
        :key="`${item.contract}-${item.id}`"
        :item="item"
        :is-favorite="kind === 'favorite'"
        :is-hidden="kind === 'hidden'"
        @update:fav-clicked="
          (isFav, nft) => emit('update:favClicked', isFav, nft)
        "
        @update:hide-clicked="
          (isHidden, nft) => emit('update:hideClicked', isHidden, nft)
        "
      />
    </div>
  </AppAccordion>
</template>

<script setup lang="ts">
import { PropType, ref } from 'vue';
import { NFTItem } from '@/types/nft';
import AppAccordion from '@common/components/accordion/AppAccordion.vue';
import NetworkNftsItem from './network-nfts-item.vue';

const props = defineProps({
  title: {
    type: String,
    required: true,
  },
  kind: {
    type: String as PropType<'favorite' | 'hidden'>,
    required: true,
  },
  items: {
    type: Array as PropType<NFTItem[]>,
    default: () => [],
  },
  // Favorites start open, Hidden starts collapsed.
  defaultOpen: {
    type: Boolean,
    default: true,
  },
});

const emit = defineEmits<{
  (e: 'update:favClicked', isFav: boolean, item: NFTItem): void;
  (e: 'update:hideClicked', isHidden: boolean, item: NFTItem): void;
}>();

const isOpen = ref(props.defaultOpen);
</script>
