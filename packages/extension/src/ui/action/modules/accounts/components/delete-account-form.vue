<template>
  <!-- A view inside ModalAccounts: the modal owns the title and back button;
       the form owns its Cancel / submit buttons. -->
  <div class="flex flex-col items-center gap-3 px-2 pb-2 text-center sm:px-4">
    <p class="text-text-sm text-text-subtle">You can add it again anytime.</p>

    <!-- Read-only summary of the account being deleted: grey `alternative`
         surface so it reads as a card on the white modal. -->
    <AppCell
      :interactive="false"
      surface="alternative"
      inset="px-2"
      class="text-left"
      :title="account.name"
      :description="$filters.replaceWithEllipsis(displayAddress, 6, 4)"
    >
      <template #avatar="{ size }">
        <AppAvatar
          type="account"
          :size="size"
          :address="account.address"
          :url="network.identicon(displayAddress)"
        />
      </template>
    </AppCell>
    <div class="mt-3 flex flex-col w-full gap-2">
      <AppBtn
        type="primary"
        surface="alternative"
        tone="danger"
        class="w-full"
        :disabled="!canSubmit"
        :is-loading="isProcessing"
        @click="submit"
      >
        Confirm
      </AppBtn>
      <AppBtn
        type="secondary"
        surface="alternative"
        class="w-full"
        @click="emit('cancel')"
      >
        Cancel
      </AppBtn>
    </div>
  </div>
</template>

<script setup lang="ts">
import AppBtn from '@common/components/buttons/AppBtn.vue';
import { computed, PropType, ref } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import KeyRingBase from '@/libs/keyring/keyring';
import { NodeType } from '@/types/provider';
import { EnkryptAccount } from '@enkryptcom/types';

const emit = defineEmits<{
  (e: 'update:init'): void;
  /** The account was deleted; the modal goes back to the list. */
  (e: 'done'): void;
  /** Back to the list without changes. */
  (e: 'cancel'): void;
}>();
const props = defineProps({
  network: {
    type: Object as PropType<NodeType>,
    default: () => ({}),
  },
  account: {
    type: Object as PropType<EnkryptAccount>,
    default: () => ({}),
  },
});

/** The address in the network's own format (e.g. SS58 for Polkadot). */
const displayAddress = computed(() =>
  props.network.displayAddress(props.account.address),
);

const isProcessing = ref(false);
const canSubmit = computed(() => !isProcessing.value);

const submit = async () => {
  if (!canSubmit.value) return;
  isProcessing.value = true;
  try {
    await new KeyRingBase().deleteAccount(props.account.address);
    emit('update:init');
    emit('done');
  } finally {
    isProcessing.value = false;
  }
};
</script>
