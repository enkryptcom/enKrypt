<template>
  <!-- Balance header for the Assets and Activity tabs: total portfolio value,
       native balance and other-token count on the left; price, 24h change and
       sparkline on the right. MEW styles: design
       tokens, AppSkeleton while loading, AppBanner on error, and the price
       change as a trending icon + success / error text (AppAssetInfoHeader). -->
  <div class="bg-background-alternative rounded-16 w-full min-h-[160px]">
    <div
      v-if="isBalanceLoading && !assumedError"
      class="flex flex-col gap-2 px-4 py-4"
      aria-busy="true"
    >
      <AppSkeleton class="h-7 w-[150px]" />
      <AppSkeleton class="h-4 w-[100px]" />
    </div>

    <div v-else-if="assumedError" class="px-4 py-4">
      <AppBanner
        type="alert"
        description="Loading balance error. Please try again later"
      />
    </div>

    <div v-else class="flex items-center justify-between gap-4 px-4 pt-4 pb-2">
      <div class="flex w-full flex-row justify-between gap-1 align-center">
        <div>
          <div class="flex items-center gap-1">
            <p class="truncate text-heading-3xl text-text-default leading-snug">
              {{ $filters.parseCurrency(totalValue) }}
            </p>
            <!-- Re-fetches the balances; the card shows its skeleton until
                 the new values arrive. -->
            <AppBtnIcon
              icon="arrow-path"
              size="s"
              label="Refresh balance"
              class="shrink-0"
              @click="emit('refresh')"
            />
          </div>
          <!-- Change Today -->
          <div class="flex items-center justify-between">
            <p
              v-if="change24h"
              class="flex items-center gap-1 text-label-sm"
              :class="changeUp ? 'text-text-success' : 'text-text-error'"
            >
              {{ changeUp ? '+' : '-'
              }}{{ $filters.parseCurrency(Math.abs(change24h.fiat)) }} ({{
                changeUp ? '+' : '-'
              }}{{ Math.abs(change24h.percent).toFixed(2) }}%)
              <span class="text-text-default text-label-sm">today</span>
            </p>
          </div>
        </div>

        <div class="ml-auto text-right flex flex-col justify-center">
          <p class="truncate text-text-base text-text-subtle leading-normal">
            <span v-if="subnetwork !== ''"
              >Chain {{ subnetwork }} &middot;</span
            >
            {{ cryptoAmount }} {{ symbol }}
          </p>
          <p v-if="tokensCount > 0" class="text-text-base text-text-subtle">
            +{{ tokensCount }} {{ tokensCount === 1 ? 'token' : 'tokens' }}
          </p>
        </div>
      </div>
    </div>

    <!-- 7-day balance history (MEW legacy back-projection endpoint). -->
    <div
      v-if="historySupported && !isBalanceLoading && !assumedError"
      class="flex flex-col gap-2"
    >
      <AppSkeleton v-if="isHistoryLoading" class="h-20 w-full" />
      <div v-else-if="history.length > 1" class="h-20 w-full p-1">
        <v-chart :option="historyChartOption" autoresize />
      </div>
      <p v-else class="text-text-base text-text-subtle">
        No balance history yet.
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  onBeforeMount,
  ref,
  watchEffect,
  computed,
  toRef,
  type PropType,
} from 'vue';
import { use, color as echartsColor } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { LineChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import VChart from 'vue-echarts';
import AppBanner from '@common/components/banner/AppBanner.vue';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppSkeleton from '@common/components/skeleton/AppSkeleton.vue';
import { BaseNetwork } from '@/types/base-network';
import useBalanceHistory from '@action/composables/balance-history';
import { parseCurrency } from '@action/utils/filters';

use([SVGRenderer, LineChart, GridComponent, TooltipComponent]);

const props = defineProps({
  cryptoAmount: {
    type: String,
    default: '0',
  },
  // Total portfolio value in USD (native + tokens); '~' while loading.
  totalValue: {
    type: String,
    default: '0',
  },
  // Tokens held besides the native coin.
  tokensCount: {
    type: Number,
    default: 0,
  },
  symbol: {
    type: String,
    default: '',
  },
  subnetwork: {
    type: String,
    default: '',
  },
  tokenPrice: {
    type: String,
    default: '0',
  },
  priceChangePercentage: {
    type: Number,
    default: 0,
  },
  sparkline: {
    type: String,
    default: '',
  },
  // Portfolio change over the last 24h (account-info portfolioChange24h);
  // null while the total loads.
  change24h: {
    type: Object as PropType<{ fiat: number; percent: number } | null>,
    default: null,
  },
  // Network and account address for the balance history chart.
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  address: {
    type: String,
    default: '',
  },
});

const emit = defineEmits<{
  (e: 'refresh'): void;
}>();

let timer: NodeJS.Timeout | null = null;
const assumedError = ref(false);

const isBalanceLoading = computed(
  () => props.cryptoAmount == '~' || props.totalValue == '~',
);

// ECharts needs real colours: read the success / error text tokens so the
// line matches the change label (and the theme).
const tokenColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
  fallback;

const {
  history,
  isLoading: isHistoryLoading,
  isSupported: historySupported,
} = useBalanceHistory(toRef(props, 'network'), toRef(props, 'address'));

const changeUp = computed(() => (props.change24h?.fiat ?? 0) >= 0);

const historyChartOption = computed(() => {
  const color = tokenColor('--text-brand', '#005ae5');
  return {
    color: [color],
    grid: { show: false, left: 0, top: 4, right: 0, bottom: 0 },
    tooltip: {
      trigger: 'axis',
      confine: true,
      axisPointer: { type: 'line', lineStyle: { type: 'dashed' } },
      formatter: (params: { value: [number, number] }[]) => {
        const [timestamp, value] = params[0].value;
        const date = new Date(timestamp).toLocaleString('en-US', {
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit',
        });
        return `${date}<br/><b>${parseCurrency(value)}</b>`;
      },
    },
    xAxis: [{ show: false, type: 'time', boundaryGap: false }],
    yAxis: [{ show: false, type: 'value', min: 'dataMin', max: 'dataMax' }],
    series: [
      {
        type: 'line',
        smooth: true,
        lineStyle: { width: 1.5, cap: 'round' },
        // Fade from the line colour to transparent, like MEW's history chart.
        areaStyle: {
          color: {
            type: 'linear',
            x: 0,
            y: 0,
            x2: 0,
            y2: 1,
            colorStops: [
              { offset: 0, color: echartsColor.modifyAlpha(color, 0.2) },
              { offset: 0.3, color: echartsColor.modifyAlpha(color, 0.15) },
              { offset: 0.5, color: echartsColor.modifyAlpha(color, 0.05) },
              { offset: 1, color: echartsColor.modifyAlpha(color, 0) },
            ],
          },
        },
        showSymbol: false,
        data: history.value.map(p => [p.timestamp, p.value]),
      },
    ],
  };
});

watchEffect(() => {
  if (timer) {
    clearTimeout(timer);
  }
  // set the timer on initial change to blank
  if (props.cryptoAmount == '~') {
    timer = setTimeout(() => {
      assumedError.value = true;
    }, 30000);
  }
});

onBeforeMount(() => {
  if (timer) {
    clearTimeout(timer);
  }
});
</script>
