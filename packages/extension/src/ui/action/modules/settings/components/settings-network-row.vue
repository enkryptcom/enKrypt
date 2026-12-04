<template>
  <!-- One network in Settings → Other networks: pin, delete (custom only) and
       the enable switch (test networks only). The row itself isn't clickable. -->
  <AppCell
    size="small"
    inset
    :interactive="false"
    :title="network.name_long"
    :description="isCustom ? 'Custom network' : undefined"
  >
    <template #avatar="{ size }">
      <AppAvatar
        type="cryptoAsset"
        :size="size"
        :url="isCustom ? undefined : network.icon"
        :symbol="network.currencyName"
      />
    </template>

    <template #extra>
      <div class="flex items-center gap-1">
        <AppTooltip :text="isPinned ? 'Unpin network' : 'Pin network'">
          <AppBtnIcon
            size="s"
            :label="
              isPinned
                ? `Unpin ${network.name_long}`
                : `Pin ${network.name_long}`
            "
            :aria-pressed="isPinned"
            :class="isPinned ? 'text-icon-brand' : 'text-icon-subtle'"
            @click="emit('update:pinned', !isPinned)"
          >
            <PinGlyph />
          </AppBtnIcon>
        </AppTooltip>

        <AppTooltip v-if="isCustom" text="Delete custom network">
          <AppBtnIcon
            size="s"
            icon="trash"
            :label="`Delete ${network.name_long}`"
            class="text-icon-subtle hover:text-text-error"
            @click="emit('delete')"
          />
        </AppTooltip>

        <AppToggle
          v-if="network.isTestNetwork"
          :model-value="isEnabled"
          :aria-label="`Enable ${network.name_long}`"
          class="ml-1"
          @update:model-value="emit('update:enabled', $event)"
        />
      </div>
    </template>
  </AppCell>
</template>

<script setup lang="ts">
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppToggle from '@common/components/buttons/AppToggle.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppTooltip from '@common/components/tooltip/AppTooltip.vue';
import PinGlyph from '@action/components/PinGlyph.vue';
import { NodeType } from '@/types/provider';
import { CustomEvmNetwork } from '@/providers/ethereum/types/custom-evm-network';

defineProps<{
  network: NodeType | CustomEvmNetwork;
  isPinned: boolean;
  /** Test networks: whether it's switched on. */
  isEnabled?: boolean;
  isCustom?: boolean;
}>();

const emit = defineEmits<{
  'update:pinned': [pinned: boolean];
  'update:enabled': [enabled: boolean];
  delete: [];
}>();
</script>
