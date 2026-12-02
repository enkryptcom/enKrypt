<template>
  <!-- AppDropdown owns open state, placement (flips up near the bottom of the
       list), outside click, Escape, focus hand-off and close-on-select.
       `.stop` keeps Escape from also closing the surrounding AppModal. -->
  <AppDropdown
    v-model:open="open"
    size="s"
    menu-align="end"
    menu-role="menu"
    @keydown.esc.stop
  >
    <template #trigger="{ props }">
      <AppBtnIcon
        v-bind="props"
        label="Account options"
        size="s"
        :variant="selected ? 'naked' : 'filled'"
      >
        <AppIcon name="ellipsis-vertical" size="m" />
      </AppBtnIcon>
    </template>

    <AppCell
      size="small"
      inset
      role="menuitem"
      title="Rename"
      @click="emit('action:rename')"
    >
      <template #prefix>
        <AppIcon name="pencil" size="s" class="text-icon-default" />
      </template>
    </AppCell>
    <AppCell
      v-if="deletable"
      size="small"
      inset
      role="menuitem"
      @click="emit('action:delete')"
    >
      <template #prefix>
        <AppIcon name="trash" size="s" class="text-icon-error" />
      </template>
      <template #title>
        <span class="text-text-error">Delete</span>
      </template>
    </AppCell>
  </AppDropdown>
</template>

<script setup lang="ts">
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppDropdown from '@common/components/dropdown/AppDropdown.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';

const emit = defineEmits<{
  (e: 'action:rename'): void;
  (e: 'action:delete'): void;
}>();
defineProps({
  deletable: Boolean,
  selected: Boolean,
});

/** Open state, exposed so the row can keep the trigger visible while open. */
const open = defineModel<boolean>('open', { default: false });
</script>
