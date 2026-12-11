<template>
  <!-- NFT detail: name, image with favorite and hide toggles, and Send /
       View actions. An NFT is either a favorite or hidden, never both. The
       choices are saved when the modal closes, so toggling back and forth
       costs nothing. -->
  <AppModal v-model="model" :title="nftTitle" :buttons="buttons">
    <div class="relative pb-2">
      <img
        :src="item.image"
        alt=""
        class="block max-h-[296px] w-full rounded-12 bg-background-default object-contain"
        @error="imageLoadError"
      />
      <div class="absolute top-2 right-2 flex gap-1">
        <AppTooltip :text="hideLabel" placement="bottom">
          <AppBtnIcon
            :icon="localIsHidden ? 'eye-slash' : 'eye'"
            variant="filled"
            :label="hideLabel"
            :aria-pressed="localIsHidden"
            @click="toggleHidden"
          />
        </AppTooltip>
        <AppTooltip :text="favoriteLabel" placement="bottom">
          <AppBtnIcon
            icon="star"
            variant="filled"
            :label="favoriteLabel"
            :aria-pressed="localIsFavorite"
            :class="localIsFavorite ? 'text-icon-brand' : ''"
            @click="toggleFavorite"
          />
        </AppTooltip>
      </div>
    </div>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, PropType, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { NFTItem } from '@/types/nft';
import AppModal from '@common/components/modal/AppModal.vue';
import type { ModalButtons } from '@common/components/modal/types';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppTooltip from '@common/components/tooltip/AppTooltip.vue';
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

const model = defineModel<boolean>({ default: false });

const route = useRoute();
const router = useRouter();

// Reset to the saved state on open; save changes on close, however it
// closes (close button, backdrop, Esc, or Send).
const localIsFavorite = ref(props.isFavorite);
const localIsHidden = ref(props.isHidden);
watch(model, open => {
  if (open) {
    localIsFavorite.value = props.isFavorite;
    localIsHidden.value = props.isHidden;
    return;
  }
  // Clear the old state before setting the new one.
  if (!localIsFavorite.value && props.isFavorite)
    emit('update:favClicked', false, props.item);
  if (!localIsHidden.value && props.isHidden)
    emit('update:hideClicked', false, props.item);
  if (localIsFavorite.value && !props.isFavorite)
    emit('update:favClicked', true, props.item);
  if (localIsHidden.value && !props.isHidden)
    emit('update:hideClicked', true, props.item);
});

// Button names, also shown as their tooltips.
const hideLabel = computed(() =>
  localIsHidden.value ? 'Show NFT' : 'Hide NFT',
);
const favoriteLabel = computed(() =>
  localIsFavorite.value ? 'Remove from favorites' : 'Add to favorites',
);

// Favorite and hidden are exclusive: turning one on turns the other off.
const toggleFavorite = () => {
  localIsFavorite.value = !localIsFavorite.value;
  if (localIsFavorite.value) localIsHidden.value = false;
};
const toggleHidden = () => {
  localIsHidden.value = !localIsHidden.value;
  if (localIsHidden.value) localIsFavorite.value = false;
};

// Very long names would push the modal past the popup's height.
const nftTitle = computed(() => {
  const name = props.item.name;
  if (!name) return `NFT #${props.item.id}`;
  return name.length > 118 ? `${name.slice(0, 118)}...` : name;
});

const openSend = () => {
  model.value = false;
  router.push({
    name: 'send-transaction',
    params: {
      id: route.params.id,
      isToken: 'false',
      tokenData: JSON.stringify(props.item),
    },
  });
};

const openLink = () => {
  if (props.item.url) window.open(props.item.url, '_blank');
};

const buttons = computed<ModalButtons>(() => ({
  primary: { label: 'Send NFT', onClick: openSend },
  ...(props.item.url
    ? { secondary: { label: 'View NFT', onClick: openLink } }
    : {}),
}));
</script>
