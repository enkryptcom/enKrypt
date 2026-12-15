<template>
  <!-- A view inside ModalAccounts: the modal owns the title and back button;
       the form owns its Cancel / submit buttons. -->
  <div ref="root" class="flex flex-col gap-3 px-2 pb-2 sm:px-4">
    <p class="text-text-sm text-text-subtle">
      Name your account something that makes sense to you! Main account, dapp
      account, yolo account, etc.
    </p>
    <AppInput
      v-model="accountName"
      label="Account name"
      surface="alternative"
      :error-message="isValidName ? undefined : errorMessage"
      :submit-disabled="!canSubmit"
      @enter="submit"
    >
      <template #leading>
        <!-- 24px: the Large input's leading-avatar box. -->
        <AppAvatar
          type="account"
          size="s"
          :address="account.address"
          :url="network.identicon(network.displayAddress(account.address))"
        />
      </template>
    </AppInput>

    <div class="mt-3 flex flex-col w-full gap-2">
      <AppBtn
        type="primary"
        surface="alternative"
        class="w-full"
        :disabled="!canSubmit"
        :is-loading="isProcessing"
        @click="submit"
      >
        Rename account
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
import { computed, onMounted, PropType, ref } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppInput from '@common/components/input/AppInput.vue';
import { NodeType } from '@/types/provider';
import { EnkryptAccount } from '@enkryptcom/types';
import KeyRing from '@/libs/keyring/keyring';
import BackupState from '@/libs/backup-state';

const emit = defineEmits<{
  (e: 'update:init'): void;
  /** The account was renamed; the modal goes back to the list. */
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

const root = ref<HTMLElement | null>(null);
const accountName = ref(props.account.name);
const currentNames = ref<string[]>([]);
const isProcessing = ref(false);
const keyring = new KeyRing();

const errorMessage = computed(() =>
  accountName.value.trim().length < 3
    ? 'Use at least 3 characters'
    : 'An account with this name already exists',
);

const isValidName = computed(() => {
  const name = accountName.value.trim();
  if (name === props.account.name) return true;
  if (name.length < 3) return false;
  return !currentNames.value.includes(name);
});

// Unchanged name: nothing to save.
const canSubmit = computed(
  () =>
    isValidName.value &&
    accountName.value.trim() !== props.account.name &&
    !isProcessing.value,
);

const submit = async () => {
  if (!canSubmit.value) return;
  isProcessing.value = true;
  try {
    await keyring.renameAccount(
      props.account.address,
      accountName.value.trim(),
    );
    new BackupState().backup(false).catch(() => {
      console.error('Failed to backup');
    });
    emit('update:init');
    emit('done');
  } finally {
    isProcessing.value = false;
  }
};

onMounted(() => {
  keyring.getKeysArray().then(accounts => {
    currentNames.value = accounts.map(acc => acc.name);
  });
  // AppModal only autofocuses on open, not when the view switches.
  root.value?.querySelector('input')?.focus();
});
</script>
