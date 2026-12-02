<template>
  <!-- AppMenuList is only the panel: this wrapper owns the trigger, open
       state, placement, outside click and Escape (as MEW's AppDropdown does). -->
  <div ref="root" @keydown.esc.stop="close(true)" @focusout="onFocusOut">
    <AppBtnIcon
      ref="trigger"
      label="Account options"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? menuId : undefined"
      size="s"
      :variant="selected ? 'naked' : 'filled'"
      @click="toggle"
    >
      <AppIcon name="ellipsis-vertical" size="m" />
    </AppBtnIcon>

    <AppMenuList
      v-if="open"
      ref="menu"
      role="menu"
      aria-label="Account options"
      :list-id="menuId"
      :searchable="false"
      :scrollbar="false"
      list-class=""
      class="absolute top-full right-0 z-[4] mt-1 w-[220px]"
    >
      <AppCell
        size="small"
        inset
        role="menuitem"
        title="Rename"
        @click="pick('action:rename')"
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
        @click="pick('action:delete')"
      >
        <template #prefix>
          <AppIcon name="trash" size="s" class="text-icon-error" />
        </template>
        <template #title>
          <span class="text-text-error">Delete</span>
        </template>
      </AppCell>
    </AppMenuList>
  </div>
</template>

<script setup lang="ts">
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppIcon from '@common/components/icon/AppIcon.vue';
import AppMenuList from '@common/components/menu_list/AppMenuList.vue';
import { onClickOutside } from '@vueuse/core';
import { nextTick, ref, useId } from 'vue';

type Action = 'action:rename' | 'action:delete';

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

const root = ref<HTMLElement | null>(null);
const trigger = ref<InstanceType<typeof AppBtnIcon> | null>(null);
const menu = ref<InstanceType<typeof AppMenuList> | null>(null);
const menuId = useId();

const triggerEl = () => trigger.value?.$el as HTMLElement | undefined;

// Opened from the keyboard, focus moves to the first row; a pointer open
// leaves it on the trigger.
const show = async (moveFocus: boolean) => {
  open.value = true;
  if (!moveFocus) return;
  await nextTick();
  menu.value?.focusRow(0);
};

const close = (refocusTrigger: boolean) => {
  if (!open.value) return;
  open.value = false;
  if (refocusTrigger) triggerEl()?.focus();
};

// Enter / Space on a button fire a click with detail 0; a pointer click is ≥ 1.
const toggle = (event: MouseEvent) =>
  open.value ? close(true) : show(event.detail === 0);

// A Cell picked by keyboard emits `click` without a DOM click, so close here
// rather than on the menu's click event.
const pick = (action: Action) => {
  close(true);
  if (action === 'action:rename') emit('action:rename');
  else emit('action:delete');
};

onClickOutside(root, () => close(false));

const onFocusOut = (event: FocusEvent) => {
  const next = event.relatedTarget as Node | null;
  if (next && !root.value?.contains(next)) close(false);
};
</script>
