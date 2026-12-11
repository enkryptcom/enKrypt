<template>
  <!-- The account's NFTs on the selected network: Favorites, then one section
       per collection, then Hidden (collapsed). Favorites and hidden items are
       kept in NFTState and pulled out of their collections. pb-20 keeps the
       last row clear of the fixed actions bar. -->
  <div class="h-full w-full overflow-y-auto bg-background-default">
    <div
      v-if="!!selected"
      class="flex min-h-full flex-col gap-3 px-2 py-3 pb-20"
    >
      <!-- Loading: a skeleton grid. -->
      <div
        v-if="isLoading"
        class="flex flex-col gap-3 rounded-16 bg-background-alternative p-3"
        aria-busy="true"
      >
        <AppSkeleton class="h-6 w-[140px]" />
        <div class="grid grid-cols-2 gap-2">
          <AppSkeleton
            v-for="n in 4"
            :key="`nft-skeleton-${n}`"
            class="aspect-square w-full rounded-12"
          />
        </div>
      </div>

      <div
        v-else-if="isEmpty"
        class="flex flex-col items-center gap-2 rounded-16 bg-background-alternative px-4 py-10 text-center"
      >
        <AppIcon name="cube-transparent" size="l" class="text-icon-subtle" />
        <p class="text-text-base text-text-subtle">
          Your NFTs will be shown here.
        </p>
      </div>

      <template v-else>
        <div
          v-if="favoriteNFTs.length"
          class="overflow-hidden rounded-16 bg-background-alternative"
        >
          <network-nfts-group
            title="Favorites"
            kind="favorite"
            :items="favoriteNFTs"
            @update:fav-clicked="favClicked"
            @update:hide-clicked="hideClicked"
          />
        </div>

        <div
          v-for="collection in NFTs"
          :key="collection.contract"
          class="rounded-16 bg-background-alternative p-3"
        >
          <network-nfts-collection
            :collection="collection"
            @update:fav-clicked="favClicked"
            @update:hide-clicked="hideClicked"
          />
        </div>

        <div
          v-if="hiddenNFTs.length"
          class="overflow-hidden rounded-16 bg-background-alternative"
        >
          <network-nfts-group
            title="Hidden"
            kind="hidden"
            :items="hiddenNFTs"
            :default-open="false"
            @update:fav-clicked="favClicked"
            @update:hide-clicked="hideClicked"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, PropType, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { NodeType } from '@/types/provider';
import { AccountsHeaderData } from '@action/types/account';
import { NFTCollection, NFTItem } from '@/types/nft';
import NFTState from '@/libs/nft-state';
import { trackNFTEvents } from '@/libs/metrics';
import { NFTEventType } from '@/libs/metrics/types';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppSkeleton from '@common/components/skeleton/AppSkeleton.vue';
import NetworkNftsCollection from './components/network-nfts-collection.vue';
import NetworkNftsGroup from './components/network-nfts-group.vue';

const props = defineProps({
  network: {
    type: Object as PropType<NodeType>,
    default: () => ({}),
  },
  accountInfo: {
    type: Object as PropType<AccountsHeaderData>,
    default: () => ({}),
  },
});

const route = useRoute();
const selected: string = route.params.id as string;
const nftState = new NFTState();

const NFTs = ref<NFTCollection[]>([]);
const favoriteNFTs = ref<NFTItem[]>([]);
const hiddenNFTs = ref<NFTItem[]>([]);
const liveNFTCollection = ref<NFTCollection[]>([]);
const isLoading = ref(true);

const isEmpty = computed(
  () =>
    !NFTs.value.length &&
    !favoriteNFTs.value.length &&
    !hiddenNFTs.value.length,
);

// Split the live collections into favorites, hidden and the rest.
const localUpdate = async () => {
  const favs = await nftState.getFavoriteNFTs();
  const hidden = await nftState.getHiddenNFTs();
  const nextFavorites: NFTItem[] = [];
  const nextHidden: NFTItem[] = [];
  const collections = JSON.parse(
    JSON.stringify(liveNFTCollection.value),
  ) as NFTCollection[];
  collections.forEach(col => {
    if (favs[col.contract]) {
      col.items.forEach(item => {
        if (favs[col.contract].includes(item.id)) nextFavorites.push(item);
      });
      col.items = col.items.filter(
        item => !favs[col.contract].includes(item.id),
      );
    }
    if (hidden[col.contract]) {
      col.items.forEach(item => {
        if (hidden[col.contract].includes(item.id)) nextHidden.push(item);
      });
      col.items = col.items.filter(
        item => !hidden[col.contract].includes(item.id),
      );
    }
  });
  favoriteNFTs.value = nextFavorites;
  hiddenNFTs.value = nextHidden;
  NFTs.value = collections.filter(col => col.items.length);
};

// A response for an account or network the user has already left is dropped.
let request = 0;
const updateNFTInfo = async () => {
  const current = ++request;
  liveNFTCollection.value = [];
  NFTs.value = [];
  favoriteNFTs.value = [];
  hiddenNFTs.value = [];
  if (!props.network.NFTHandler) {
    isLoading.value = false;
    return;
  }
  isLoading.value = true;
  try {
    const collections = await props.network.NFTHandler(
      props.network,
      props.accountInfo.selectedAccount?.address || '',
    );
    if (current !== request) return;
    liveNFTCollection.value = collections;
    await localUpdate();
  } catch (e) {
    console.error(e);
  } finally {
    if (current === request) isLoading.value = false;
  }
};

watch(
  () => [props.accountInfo.selectedAccount?.address, props.network.name],
  updateNFTInfo,
);
onMounted(() => {
  updateNFTInfo();
  trackNFTEvents(NFTEventType.NFTOpen, { network: props.network.name });
});

const favClicked = async (isFav: boolean, item: NFTItem) => {
  if (isFav) await nftState.setFavoriteNFT(item.contract, item.id);
  else await nftState.deleteFavoriteNFT(item.contract, item.id);
  localUpdate();
};
const hideClicked = async (isHidden: boolean, item: NFTItem) => {
  if (isHidden) await nftState.setHiddenNFT(item.contract, item.id);
  else await nftState.deleteHiddenNFT(item.contract, item.id);
  localUpdate();
};
</script>
