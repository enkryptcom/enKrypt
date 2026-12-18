<template>
  <!-- Send form error. Plain text through `errorMsg`, or rich content (links,
       line breaks) through the default slot, as the Bitcoin and Polkadot
       alerts do. -->
  <AppBanner
    type="alert"
    class="mx-6 mb-2 w-auto! [&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-2 [&_p]:m-0"
  >
    <slot>{{ errorMsg }}</slot>
  </AppBanner>
</template>

<script setup lang="ts">
import AppBanner from '@common/components/banner/AppBanner.vue';

defineProps<{
  errorMsg?: string;
}>();
</script>
