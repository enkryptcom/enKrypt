<template>
  <!-- Token detail, opened from a row on the Assets tab: price + 24h chart,
       the account's balance and Buy/Send/Swap. A custom token shows a
       delete warning and a Delete button instead of balance and actions. -->
  <AppModal v-model="model" :title="token.name" @close="close">
    <template #header>
      <div class="flex w-full flex-col items-center gap-2 px-12 pt-6 pb-4">
        <AppAvatar
          type="cryptoAsset"
          size="l"
          :url="token.icon"
          :symbol="token.symbol.toUpperCase()"
        />
        <div class="flex w-full min-w-0 flex-col items-center gap-0.5">
          <h2 class="w-full truncate text-center text-heading-lg">
            {{ token.name }}
          </h2>
          <p class="text-text-sm uppercase text-text-subtle">
            {{ token.symbol.toUpperCase() }}
          </p>
        </div>
      </div>
    </template>

    <div class="flex flex-col gap-3 pb-4">
      <!-- Price and 24h change, with the sparkline when there is one. -->
      <div
        v-if="hasChange"
        class="flex items-center justify-between gap-4 rounded-16 bg-background-default p-4"
      >
        <div class="flex min-w-0 flex-col gap-1">
          <p class="text-text-xs uppercase text-text-subtle">Price</p>
          <p class="truncate text-heading-base text-text-default">
            {{ $filters.parseCurrency(token.valuef) }}
          </p>
          <p
            class="flex items-center gap-1 text-label-sm"
            :class="isUp ? 'text-text-success' : 'text-text-error'"
          >
            <AppIcon
              :name="isUp ? 'arrow-trending-up' : 'arrow-trending-down'"
              size="xxs"
            />
            {{ isUp ? '+' : '' }}{{ token.priceChangePercentage.toFixed(2) }}%
            <span class="text-text-subtle">24h</span>
          </p>
        </div>
        <div v-if="token.sparkline !== ''" class="h-16 w-[120px] shrink-0">
          <v-chart :option="chartOption" />
        </div>
      </div>

      <template v-if="!isCustomToken">
        <!-- The account's balance of this token. -->
        <div class="flex flex-col gap-1 rounded-16 bg-background-default p-4">
          <p class="text-text-xs uppercase text-text-subtle">Your balance</p>
          <p class="truncate text-heading-2xl text-text-default">
            {{ token.balancef }}
            <span class="text-heading-base text-text-subtle">{{
              token.symbol.toUpperCase()
            }}</span>
          </p>
          <p class="text-text-sm text-text-subtle">
            ≈ {{ $filters.parseCurrency(token.balanceUSDf) }}
          </p>
        </div>

        <asset-detail-action :token="token" @open:buy-action="openBuySell" />
      </template>

      <AppBanner
        v-else
        type="warning"
        surface="alternative"
        description="Deleting removes this token for the entire network."
      />
    </div>

    <template v-if="isCustomToken" #footer>
      <AppBtn
        type="primary"
        tone="danger"
        surface="alternative"
        class="w-full"
        @click="removeToken()"
      >
        Delete token
      </AppBtn>
    </template>
  </AppModal>
</template>

<script setup lang="ts">
import { PropType, computed } from 'vue';
import { AssetsType } from '@/types/provider';
import { use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { LineChart } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import VChart from 'vue-echarts';
import AppModal from '@common/components/modal/AppModal.vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBanner from '@common/components/banner/AppBanner.vue';
import AppBtn from '@common/components/buttons/AppBtn.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AssetDetailAction from './components/asset-detail-action.vue';

const props = defineProps({
  token: {
    type: Object as PropType<AssetsType>,
    default: () => ({}),
  },
  isCustomToken: {
    type: Boolean,
    default: false,
  },
  removeToken: {
    type: Function,
    default: () => {},
  },
});

use([SVGRenderer, LineChart, GridComponent]);

const hasChange = computed(() => props.token.priceChangePercentage !== 0);
const isUp = computed(() => props.token.priceChangePercentage >= 0);

// ECharts needs real colours: read the success / error text tokens so the
// line matches the change label (and the theme).
const tokenColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
  fallback;

const chartOption = computed(() => {
  const color = isUp.value
    ? tokenColor('--text-success', '#16a34a')
    : tokenColor('--text-error', '#dc2626');
  return {
    width: 120,
    height: 64,
    color: [color],
    grid: { show: false, left: 0, top: 4, right: 0, bottom: 4 },
    xAxis: [{ show: false, type: 'category', boundaryGap: false }],
    yAxis: [{ show: false, type: 'value', min: 'dataMin', max: 'dataMax' }],
    series: [
      {
        type: 'line',
        smooth: true,
        lineStyle: { width: 2, cap: 'round' },
        areaStyle: { opacity: 0.12, color },
        showSymbol: false,
        emphasis: { focus: 'none' },
        data:
          props.token.sparkline !== '' ? JSON.parse(props.token.sparkline) : [],
      },
    ],
  };
});

const emit = defineEmits<{
  (e: 'close:popup'): void;
  (e: 'open:buy-action', token: AssetsType): void;
}>();

const model = defineModel<boolean>({ default: false });

const openBuySell = () => {
  emit('open:buy-action', props.token);
  model.value = false;
  emit('close:popup');
};

const close = () => {
  emit('close:popup');
};
</script>
