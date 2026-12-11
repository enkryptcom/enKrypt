<template>
  <AppBanner
    v-if="isEmpty"
    type="info"
    title="No activity yet"
    description="Account transactions will be displayed here."
    surface="default"
  />
  <div v-else class="flex flex-col gap-2" aria-busy="true">
    <AppCell
      v-for="item in 3"
      :key="`activity-skeleton-${item}`"
      loading
      :interactive="false"
      title="Transaction"
      description="Transaction status"
    >
      <template #avatar />
      <template #accessory />
    </AppCell>
  </div>
</template>
<script setup lang="ts">
import AppBanner from '@common/components/banner/AppBanner.vue';
import AppCell from '@common/components/cell/AppCell.vue';

defineProps<{
  isEmpty: boolean;
}>();
</script>
