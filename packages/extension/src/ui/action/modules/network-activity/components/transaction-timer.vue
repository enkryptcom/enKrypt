<template>
  <div
    class="inline-flex items-center gap-1 rounded-full bg-background-default px-2 py-0.5"
  >
    <AppIcon
      name="arrow-path"
      size="xxs"
      class="animate-spin text-text-success"
    />
    <span class="text-label-sm text-text-success">
      {{ $filters.formatDuration(timer, date) }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import moment from 'moment';
import AppIcon from '@common/components/icon/AppIcon.vue';

const props = defineProps({
  date: {
    type: Number,
    default: 0,
  },
});

const timer = ref(moment.duration(moment(props.date).diff(Date.now())));
let interval: ReturnType<typeof setInterval> | undefined;

onMounted(() => {
  interval = setInterval(() => {
    timer.value = moment.duration(moment(props.date).diff(Date.now()));
  }, 1000);
});

onUnmounted(() => {
  if (interval) clearInterval(interval);
});
</script>
