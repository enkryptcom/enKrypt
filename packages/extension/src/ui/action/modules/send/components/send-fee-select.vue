<template>
  <!-- Network fee in fiat and native currency, with the confirmation time.
       Opens the fee tiers when selectable; `readonly` only shows the fee. -->
  <component
    :is="readonly ? 'div' : 'button'"
    :type="readonly ? undefined : 'button'"
    :class="[
      'send-fee-select flex min-h-12 items-center justify-between gap-3 rounded-16 bg-background-default px-4 py-3 text-left',
      inSwap ? 'w-full' : 'mx-6 mt-1 mb-2 w-[calc(100%-48px)]',
      !readonly &&
        'cursor-pointer outline-none transition-colors hover:bg-background-default-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-border-brand',
    ]"
    @click="!readonly && emit('openPopup')"
  >
    <span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span class="text-label-sm text-text-default">
        Fee{{
          fee.fiatValue ? `: ${$filters.parseCurrency(fee.fiatValue)}` : ''
        }}
      </span>
      <span class="text-text-sm text-text-subtle">
        {{
          fee.nativeValue
            ? $filters.formatFloatingPointValue(fee.nativeValue).value
            : '~'
        }}
        {{ fee.nativeSymbol }}
      </span>
    </span>

    <span v-if="etaText || !readonly" class="flex shrink-0 items-center gap-1">
      <span
        v-if="etaText"
        class="flex items-center gap-1 rounded-8 bg-background-success-subtle px-2 py-1 text-label-xs text-text-success"
      >
        <AppIcon name="clock" size="xxs" />
        {{ etaText }}
      </span>
      <AppIcon
        v-if="!readonly"
        name="chevron-up-down"
        size="m"
        class="text-icon-subtle"
      />
    </span>
  </component>
</template>

<script setup lang="ts">
import { computed, PropType } from 'vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import { GasFeeInfo, GasPriceTypes } from '@/providers/common/types';
import { FeeDescriptions } from '@/providers/common/libs/fee-descriptions';

const emit = defineEmits<{
  (e: 'openPopup'): void;
}>();

const props = defineProps({
  fee: {
    type: Object as PropType<Partial<GasFeeInfo>>,
    default: () => ({}),
  },
  selected: {
    type: String as PropType<GasPriceTypes>,
    default: GasPriceTypes.REGULAR,
  },
  inSwap: {
    type: Boolean,
    default: false,
  },
  /** Show the fee only: no arrow, not clickable (networks with a single fee tier). */
  readonly: {
    type: Boolean,
    default: false,
  },
  /**
   * Fixed confirmation time to show. When left out, a selectable fee shows the
   * selected tier's ETA and a read-only fee shows none.
   */
  eta: {
    type: String,
    default: undefined,
  },
});

const etaText = computed(() => {
  if (props.eta !== undefined) return props.eta;
  return props.readonly ? '' : FeeDescriptions[props.selected].eta;
});
</script>
