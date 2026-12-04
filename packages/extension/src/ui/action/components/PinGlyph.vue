<template>
  <!-- pin-icon.svg has a hard-coded blue fill, so it's used as a mask over
       `bg-current`: the glyph takes the text colour of its parent (brand when
       pinned, subtle when not). -->
  <span
    class="inline-block size-4 shrink-0 bg-current"
    :style="PIN_MASK"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import pinIconUrl from '@/assets/icons/pin-icon.svg';

const PIN_MASK = {
  maskImage: `url("${pinIconUrl}")`,
  maskSize: 'contain',
  maskRepeat: 'no-repeat',
  maskPosition: 'center',
};
</script>
