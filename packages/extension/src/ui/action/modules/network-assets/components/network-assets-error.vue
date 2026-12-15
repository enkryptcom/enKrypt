<template>
  <!-- Shown in the asset list card when the token fetch fails. The card is
       white, so the banner uses the alternative (grey) surface. -->
  <div class="p-3">
    <AppBanner
      type="alert"
      surface="alternative"
      title="Could not load assets"
      description="Please try again later."
    >
      <template #actions>
        <AppBtn type="secondary" size="small" @click="updateAssets?.()">
          Try again
        </AppBtn>
      </template>
    </AppBanner>
  </div>
</template>

<script setup lang="ts">
import AppBanner from '@common/components/banner/AppBanner.vue';
import AppBtn from '@common/components/buttons/AppBtn.vue';

defineProps<{
  updateAssets?: () => void;
}>();
</script>
