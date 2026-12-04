<template>
  <AppCell
    size="medium"
    inset="px-2"
    class="group"
    :title="name"
    :description="$filters.replaceWithEllipsis(address, 6, 4)"
    :right-accessory="balance"
    :selected="isChecked"
    :aria-current="isChecked ? 'true' : undefined"
    :disabled="!active"
    @click="select(address)"
  >
    <template #avatar>
      <AppAvatar
        type="account"
        :address="address"
        :url="identiconElement(address)"
      />
    </template>

    <!-- The action slot stops click propagation, so neither the button nor
         the menu selects the row. Hidden until hover / focus, but it keeps
         its space so the balance doesn't shift. -->
    <template v-if="showEdit" #action>
      <accounts-list-item-menu
        v-model:open="openEdit"
        :selected="isChecked"
        :deletable="deletable"
        :class="{ 'opacity-100': openEdit }"
        v-bind="$attrs"
      />
    </template>
  </AppCell>
</template>

<script setup lang="ts">
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import type { CellRightAccessory } from '@common/components/cell/cellSizes';
import { formatFloatingPointValue } from '@/libs/utils/number-formatter';
import AccountsListItemMenu from './accounts-list-item-menu.vue';
import { computed, PropType, ref } from 'vue';

// $attrs carries the menu's action listeners; they belong on the menu, not
// on the cell root.
defineOptions({ inheritAttrs: false });

/** Menu open state; keeps the "more" button visible while the menu is up. */
const openEdit = ref(false);

const props = defineProps({
  name: {
    type: String,
    default: '',
  },
  address: {
    type: String,
    default: '',
  },
  amount: {
    type: String,
    default: '',
  },
  symbol: {
    type: String,
    default: '',
  },
  isChecked: Boolean,
  select: {
    type: Function,
    default: () => {
      return {};
    },
  },
  identiconElement: {
    type: Function as PropType<(address: string, options?: any) => string>,
    default: () => ({}),
  },
  active: Boolean,
  showEdit: Boolean,
  deletable: Boolean,
});

// Inactive (incompatible) accounts come without a balance.
const balance = computed<CellRightAccessory | undefined>(() =>
  props.amount
    ? {
        kind: 'balance',
        primary: `${formatFloatingPointValue(props.amount).value} ${props.symbol}`,
      }
    : undefined,
);
</script>
