<template>
  <!-- One featured DApp: logo, name and description on a white card; opens
       the DApp in a new tab. The arrow shows on hover / keyboard focus. -->
  <a
    :href="app.link"
    target="_blank"
    rel="noopener noreferrer"
    class="group relative box-border flex w-full flex-col gap-3 rounded-16 bg-background-alternative p-3 no-underline transition-colors hover:bg-background-alternative-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-brand"
  >
    <img
      :src="app.image"
      alt=""
      class="block size-12 rounded-12 object-cover"
    />
    <div class="flex flex-col gap-1">
      <h4 class="text-label-base text-text-default">{{ app.title }}</h4>
      <p v-if="!!app.description" class="text-text-sm text-text-subtle">
        {{ app.description }}
      </p>
    </div>
    <AppIcon
      name="arrow-up-right"
      size="s"
      class="absolute top-3 right-3 text-icon-default opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
    />
  </a>
</template>

<script setup lang="ts">
import { DAppsItem } from '@/types/ui';
import { PropType } from 'vue';
import AppIcon from '@common/components/icon/AppIcon.vue';

defineProps({
  app: {
    type: Object as PropType<DAppsItem>,
    default: () => ({}),
  },
});
</script>
