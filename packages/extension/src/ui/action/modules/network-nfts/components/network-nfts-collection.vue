<template>
  <!-- One NFT collection: name and a sort menu (A–Z / recently added) over a
       two-column grid of its items. -->
  <section class="flex flex-col gap-3">
    <div class="flex items-center justify-between gap-2 px-1">
      <h3
        class="truncate text-heading-lg text-text-default"
        :title="collectionName"
      >
        {{ collectionName }}
      </h3>
      <AppDropdown size="s" menu-align="end" menu-role="listbox">
        <template #trigger="{ props: triggerProps }">
          <AppTooltip text="Sort" placement="bottom">
            <AppBtnIcon
              v-bind="triggerProps"
              icon="bars-arrow-down"
              class="shrink-0"
              :label="`Sort ${collectionName}`"
            />
          </AppTooltip>
        </template>

        <template #default="{ close }">
          <AppCell
            v-for="option in SORT_OPTIONS"
            :key="option.id"
            size="small"
            inset="px-2"
            role="option"
            :aria-selected="option.isAbc === isAbcSort"
            :selected="option.isAbc === isAbcSort"
            :title="option.label"
            @click="
              isAbcSort = option.isAbc;
              close();
            "
          />
        </template>
      </AppDropdown>
    </div>

    <div class="grid grid-cols-2 gap-x-2 gap-y-3">
      <network-nfts-item
        v-for="item in sortedItems"
        :key="`${item.contract}-${item.id}`"
        :item="item"
        @update:fav-clicked="
          (isFav, nft) => emit('update:favClicked', isFav, nft)
        "
        @update:hide-clicked="
          (isHidden, nft) => emit('update:hideClicked', isHidden, nft)
        "
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, PropType, ref } from 'vue';
import { NFTCollection, NFTItem } from '@/types/nft';
import AppDropdown from '@common/components/dropdown/AppDropdown.vue';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppTooltip from '@common/components/tooltip/AppTooltip.vue';
import NetworkNftsItem from './network-nfts-item.vue';

const SORT_OPTIONS = [
  { id: 'abc', label: 'Name: A — Z', isAbc: true },
  { id: 'recent', label: 'Recently added', isAbc: false },
];

const props = defineProps({
  collection: {
    type: Object as PropType<NFTCollection>,
    default: () => ({}),
  },
});

const emit = defineEmits<{
  (e: 'update:favClicked', isFav: boolean, item: NFTItem): void;
  (e: 'update:hideClicked', isHidden: boolean, item: NFTItem): void;
}>();

const isAbcSort = ref(true);
const collectionName = computed(() => props.collection.name || 'Unknown');

// A–Z by name; otherwise the order the NFT handler returned (recent first).
const sortedItems = computed(() => {
  const items = [...(props.collection.items ?? [])];
  if (isAbcSort.value)
    items.sort((a, b) => (a.name > b.name ? 1 : b.name > a.name ? -1 : 0));
  return items;
});
</script>
