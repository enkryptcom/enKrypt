<template>
  <!-- One token on the Assets tab: avatar, name and balance; sparkline, fiat
       value and 24h change on the right (MEW Cell with a balance-performance
       accessory). Clicking it opens the token's detail view. -->
  <div class="px-2">
    <AppCell
      inset="px-2"
      :title="token.name"
      :description="`${token.balancef} ${token.symbol.toUpperCase()}`"
      @click="toggleDetail"
    >
      <template #avatar="{ size }">
        <AppAvatar
          type="cryptoAsset"
          :size="size"
          :url="token.icon"
          :symbol="token.symbol.toUpperCase()"
        />
      </template>

      <template #accessory>
        <div class="flex items-center gap-3">
          <v-chart
            v-if="hasChange && token.sparkline !== ''"
            class="h-6 w-14"
            :option="option"
          />
          <div class="flex min-h-10 flex-col items-end justify-center">
            <p class="text-label-base text-text-default">
              {{ $filters.parseCurrency(token.balanceUSD) }}
            </p>
            <p
              v-if="hasChange"
              :class="[
                'text-text-sm',
                isUp ? 'text-text-success' : 'text-text-error',
              ]"
            >
              {{ formatChange(token.priceChangePercentage) }}
            </p>
            <p v-else class="text-text-sm text-text-subtle">
              @{{ $filters.parseCurrency(token.value) }}
            </p>
          </div>
        </div>
      </template>
    </AppCell>

    <asset-detail-view
      v-model="isDetail"
      :token="token"
      :is-custom-token="isCustomToken"
      :remove-token="removeToken"
      @open:buy-action="openBuySell"
    />
  </div>
</template>

<script setup lang="ts">
import { PropType, ref, computed, onMounted } from 'vue';
import { CustomErc20Token } from '@/libs/tokens-state/types';
import { BaseNetwork } from '@/types/base-network';
import AssetDetailView from '@action/views/asset-detail-view/index.vue';
import { AssetsType } from '@/types/provider';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import { formatChange } from '@common/components/cell/cellSizes';
import { use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';
import { LineChart } from 'echarts/charts';
import { TooltipComponent, GridComponent } from 'echarts/components';
import { TokensState } from '@/libs/tokens-state';
import VChart from 'vue-echarts';

const isDetail = ref(false);

const props = defineProps({
  token: {
    type: Object as PropType<AssetsType>,
    default: () => ({}),
  },
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
});
use([SVGRenderer, LineChart, TooltipComponent, GridComponent]);

const hasChange = computed(() => props.token.priceChangePercentage !== 0);
const isUp = computed(() => props.token.priceChangePercentage >= 0);

// ECharts needs real colours: read the success / error text tokens so the
// line matches the change text (and the theme).
const tokenColor = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
  fallback;

const option = computed(() => {
  const color = isUp.value
    ? tokenColor('--text-success', '#16a34a')
    : tokenColor('--text-error', '#dc2626');
  return {
    width: 56,
    height: 24,
    color: [color],
    grid: { show: false, left: 0, top: 0, right: 0, bottom: 0 },
    xAxis: [
      {
        show: false,
        type: 'category',
        boundaryGap: false,
        splitLine: { show: false },
      },
    ],
    yAxis: [{ show: false, type: 'value', splitLine: { show: false } }],
    series: [
      {
        type: 'line',
        smooth: true,
        lineStyle: { width: 1.5 },
        areaStyle: { opacity: 0.1, color },
        showSymbol: false,
        emphasis: { focus: 'none' },
        data:
          props.token.sparkline !== '' ? JSON.parse(props.token.sparkline) : [],
      },
    ],
  };
});

const customTokens = ref<CustomErc20Token[]>([]);

const tokenState = new TokensState();
const fetchCustomTokens = async () => {
  try {
    return await tokenState.getTokensByNetwork(props.network.name).then(res => {
      customTokens.value = res.filter(
        (token): token is CustomErc20Token => 'address' in token,
      );
    });
  } catch {
    customTokens.value = [];
  }
};

onMounted(async () => {
  await fetchCustomTokens();
});

const isCustomToken = computed(() => {
  if (!props.token.contract) return false;
  return customTokens.value.some(
    token =>
      token.address.toLowerCase() === props.token.contract?.toLowerCase(),
  );
});

const emit = defineEmits<{
  (e: 'update:tokens'): void;
  (e: 'open:buy-action', token: AssetsType): void;
}>();

const openBuySell = () => {
  emit('open:buy-action', props.token);
};

const removeToken = () => {
  if (props.token.contract) {
    tokenState
      .removeErc20Token(props.network.name, props.token.contract)
      .then(() => {
        isDetail.value = !isDetail.value;
        emit('update:tokens');
      });
  }
};

const toggleDetail = () => {
  isDetail.value = !isDetail.value;
};
</script>
