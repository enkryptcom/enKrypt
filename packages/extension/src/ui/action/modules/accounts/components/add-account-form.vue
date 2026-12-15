<template>
  <!-- A view inside ModalAccounts: the modal owns the title and back button;
       the form owns its Cancel / submit buttons. -->
  <div ref="root" class="flex flex-col gap-3 px-2 pb-2 sm:px-4">
    <p class="text-text-sm text-text-subtle">
      Name your account something that makes sense to you! Main account, dapp
      account, yolo account, etc.
    </p>
    <!-- Preview of the account about to be added: the next address derived
         from the recovery phrase, its identicon, and the name as it's typed.
         Skeleton until the background returns the address. -->
    <AppCell
      :interactive="false"
      :loading="!displayAddress && !previewError"
      surface="alternative"
      inset="px-2"
      :title="accountName.trim() || 'New account'"
      :description="
        displayAddress
          ? $filters.replaceWithEllipsis(displayAddress, 6, 4)
          : previewError
      "
    >
      <template #avatar="{ size }">
        <AppAvatar
          type="account"
          :size="size"
          :address="newAccount?.address"
          :url="displayAddress ? network.identicon(displayAddress) : undefined"
        />
      </template>
    </AppCell>

    <AppInput
      v-model="accountName"
      label="Account name"
      surface="alternative"
      :error-message="submitError || undefined"
      :submit-disabled="!canSubmit"
      @enter="submit"
    />

    <div class="mt-3 flex flex-col w-full gap-2">
      <AppBtn
        type="primary"
        surface="alternative"
        class="w-full"
        :disabled="!canSubmit"
        :is-loading="isProcessing"
        @click="submit"
      >
        Add account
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
import { computed, onMounted, PropType, ref, watch } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppCell from '@common/components/cell/AppCell.vue';
import AppInput from '@common/components/input/AppInput.vue';
import { NodeType } from '@/types/provider';
import { sendToBackgroundFromAction } from '@/libs/messenger/extension';
import { InternalMethods } from '@/types/messenger';
import { EnkryptAccount, KeyRecordAdd, WalletType } from '@enkryptcom/types';
import Keyring from '@/libs/keyring/public-keyring';
import BackupState from '@/libs/backup-state';

const emit = defineEmits<{
  (e: 'update:init'): void;
  /** The account was added; the modal goes back to the list. */
  (e: 'done'): void;
  /** Back to the list without changes. */
  (e: 'cancel'): void;
}>();
const props = defineProps({
  network: {
    type: Object as PropType<NodeType>,
    default: () => ({}),
  },
});

const root = ref<HTMLElement | null>(null);
const accountName = ref('');
const newAccount = ref<EnkryptAccount | null>(null);
const isNameValid = ref(false);
const isProcessing = ref(false);
/** Shown in the preview card when the next address can't be derived. */
const previewError = ref('');
/** Shown under the name field when saving the account fails. */
const submitError = ref('');
const canSubmit = computed(
  () => isNameValid.value && !isProcessing.value && !!newAccount.value,
);

/** The new address in the network's own format (e.g. SS58 for Polkadot). */
const displayAddress = computed(() =>
  newAccount.value?.address
    ? props.network.displayAddress(newAccount.value.address)
    : '',
);

const kr = new Keyring();

const keyRequest = (name: string): KeyRecordAdd => ({
  name,
  basePath: props.network.basePath,
  signerType: props.network.signer[0],
  walletType: WalletType.mnemonic,
});

// The background answers failures with `{ error: ProviderError }` (an object,
// not a JSON string) rather than rejecting, so both paths are checked.
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong';

// The next account derived from the recovery phrase, for the preview card.
const setNewAccountInfo = async () => {
  previewError.value = '';
  try {
    const res = await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.getNewAccount,
        params: [keyRequest('')],
      }),
    });
    if (res.error) throw new Error(res.error.message);
    if (!res.result) throw new Error('No account returned');
    newAccount.value = JSON.parse(res.result) as EnkryptAccount;
  } catch (e) {
    console.error('Failed to get the new account', e);
    previewError.value = `Couldn't load the new address: ${errorText(e)}`;
  }
};

watch(accountName, async name => {
  isNameValid.value = false;
  submitError.value = '';
  if (name.trim().length < 3) return;
  const allNames = await kr.getAccounts().then(all => all.map(a => a.name));
  // Ignore a stale check if the name changed while it ran.
  if (name !== accountName.value) return;
  isNameValid.value = !allNames.includes(name.trim());
});

const submit = async () => {
  if (!canSubmit.value) return;
  isProcessing.value = true;
  submitError.value = '';
  try {
    const res = await sendToBackgroundFromAction({
      message: JSON.stringify({
        method: InternalMethods.saveNewAccount,
        params: [keyRequest(accountName.value.trim())],
      }),
    });
    if (res.error) throw new Error(res.error.message);
    new BackupState().backup(false).catch(() => {
      console.error('Failed to backup');
    });
    emit('update:init');
    emit('done');
  } catch (e) {
    // Stay on the form so the user can retry; nothing was added.
    console.error('Failed to add the account', e);
    submitError.value = `Couldn't add the account: ${errorText(e)}`;
  } finally {
    isProcessing.value = false;
  }
};

onMounted(() => {
  setNewAccountInfo();
  // AppModal only autofocuses on open, not when the view switches.
  root.value?.querySelector('input')?.focus();
});
</script>
