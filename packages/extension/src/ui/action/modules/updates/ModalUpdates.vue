<template>
  <!-- Mounted by App with v-if; `isOpen` lets the close transition play
       before App unmounts it (`@closed`). -->
  <AppModal
    v-model="isOpen"
    title="What's New"
    class="w-full"
    @close="trackClosed"
    @closed="emit('close:popup')"
  >
    <div class="flex flex-col gap-6 pb-6 text-text-sm text-text-default">
      <template
        v-for="(version, index) in displayVersions"
        :key="version.version"
      >
        <AppDivider v-if="index > 0" aria-hidden="true" />
        <article class="flex flex-col gap-3">
          <a
            :href="version.release_link"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Release notes"
            class="flex items-baseline gap-2 text-text-default no-underline hover:underline"
          >
            <h3 class="m-0 text-heading-base">v{{ version.version }}</h3>
            <span class="text-text-xs text-text-subtle">
              {{ getTimeAgo(version) }}
            </span>
          </a>

          <p v-if="version.description" class="m-0">
            {{ version.description }}
          </p>

          <section v-if="hasChainsAdded(version)" class="flex flex-col gap-1">
            <h4 class="m-0 text-label-sm">{{ getChainsTitle(version) }}</h4>
            <updates-network
              v-for="chain in version.chains_added"
              :key="chain"
              :network-id="chain"
            />
          </section>

          <section v-if="hasSwapAdded(version)" class="flex flex-col gap-1">
            <h4 class="m-0 text-label-sm">{{ getSwapTitle(version) }}</h4>
            <updates-network
              v-for="chain in version.swap_added"
              :key="chain"
              :network-id="chain"
            />
          </section>

          <p class="m-0">
            Bug fixes and improvements. <br />
            With love from MEW Team.
          </p>
          <a
            :href="version.release_link"
            target="_blank"
            rel="noopener noreferrer"
            class="self-start text-text-brand hover:underline"
          >
            Full release notes
          </a>
        </article>
      </template>
    </div>

    <!-- Shown once, pinned below the scrolling release list. -->
    <template #footer>
      <p class="m-0 text-text-sm text-text-subtle">
        Make sure you follow MEW on Twitter (X....ugh) and let us know how we
        can build a better crypto product for you
        <a
          href="https://x.com/myetherwallet"
          target="_blank"
          rel="noopener noreferrer"
          class="text-text-brand hover:underline"
          >@myetherwallet</a
        >
      </p>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { computed, onMounted, PropType, ref } from 'vue';
import AppDivider from '@common/components/divider/AppDivider.vue';
import AppModal from '@common/components/modal/AppModal.vue';
import UpdatesNetwork from './components/updates-network.vue';
import { useTimeAgo } from '@vueuse/core';
import { Version } from '@/ui/action/types/updates';
import { trackUpdatesEvents } from '@/libs/metrics';
import { UpdatesEventType } from '@/libs/metrics/types';
import { NetworkNames } from '@enkryptcom/types';
import { useUpdatesStore } from '@/ui/action/store/updates-store';
import { storeToRefs } from 'pinia';

const emit = defineEmits<{
  (e: 'close:popup'): void;
}>();

const props = defineProps({
  currentVersion: {
    required: true,
    type: String,
  },
  currentNetwork: {
    type: String as PropType<NetworkNames>,
    required: true,
  },
});
const updatesStore = useUpdatesStore();
const { releases } = storeToRefs(updatesStore);

/** -------------------
 * Versions
 ------------------- */

const displayVersions = computed(() => {
  if (!releases.value) return [];
  const versions = releases.value.versions;
  const index = versions.findIndex(
    version => version.version === props.currentVersion,
  );
  if (index === -1) {
    return versions.slice(0, 10);
  } else {
    return versions.slice(index, index + 10);
  }
});

const getTimeAgo = (version: Version) => {
  return useTimeAgo(new Date(version.release_date));
};

/** -------------------
 * Chains Added
 * ------------------- */
const hasChainsAdded = (version: Version) => {
  return version.chains_added && version.chains_added.length > 0;
};

const getChainsTitle = (version: Version) => {
  return version.chains_added && version.chains_added.length > 1
    ? 'New chains added:'
    : 'New chain added:';
};
/** -------------------
 * Swap Added
 * ------------------- */
const hasSwapAdded = (version: Version) => {
  return version.swap_added && version.swap_added.length > 0;
};

const getSwapTitle = (version: Version) => {
  return version.swap_added && version.swap_added.length > 1
    ? 'Swap added to chains:'
    : 'Swap added to chain:';
};

/** -------------------
 * Close
 * ------------------- */
const isOpen = ref(true);
const timeOpen = ref<number>(0);

onMounted(() => {
  timeOpen.value = Date.now();
});

// AppModal's `close` fires for ×, Esc and backdrop: the user dismissed it.
const trackClosed = () => {
  trackUpdatesEvents(UpdatesEventType.UpdatesClosed, {
    network: props.currentNetwork,
    duration: Date.now() - timeOpen.value,
  });
};
</script>
