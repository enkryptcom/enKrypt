<template>
  <!-- One NFT: square image (opens the detail view, where it can be
       favorited or hidden) with the name under it. -->
  <div class="group relative flex min-w-0 flex-col gap-1">
    <button
      type="button"
      class="relative block aspect-square w-full cursor-pointer overflow-hidden rounded-12 bg-background-default p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-brand"
      :aria-label="`Open ${displayName}`"
      @click="isDetail = true"
    >
      <img
        :src="item.image"
        alt=""
        class="size-full object-cover transition-transform duration-300 group-hover:scale-105"
        @error="imageLoadError"
      />
    </button>
    <p
      class="truncate px-1 text-label-sm text-text-default"
      :title="displayName"
    >
      {{ displayName }}
    </p>

    <network-nfts-detail
      v-model="isDetail"
      :item="item"
      :is-favorite="isFavorite"
      :is-hidden="isHidden"
      @update:fav-clicked="
        (isFav, nft) => emit('update:favClicked', isFav, nft)
      "
      @update:hide-clicked="
        (hidden, nft) => emit('update:hideClicked', hidden, nft)
      "
    />
  </div>
</template>

<script setup lang="ts">
import { computed, PropType, ref } from 'vue';
import { NFTItem } from '@/types/nft';
import NetworkNftsDetail from './network-nfts-detail.vue';
import { imageLoadError } from '@action/utils/misc';

const props = defineProps({
  item: {
    type: Object as PropType<NFTItem>,
    default: () => ({}),
  },
  isFavorite: {
    type: Boolean,
    default: false,
  },
  isHidden: {
    type: Boolean,
    default: false,
  },
});

const emit = defineEmits<{
  (e: 'update:favClicked', isFav: boolean, item: NFTItem): void;
  (e: 'update:hideClicked', isHidden: boolean, item: NFTItem): void;
}>();

const isDetail = ref(false);
const displayName = computed(() => props.item.name || 'Unknown');
</script>
