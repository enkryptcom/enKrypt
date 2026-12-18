<template>
  <!-- From / To address field: identicon, label and the address, shortened
       with an ellipsis until focused. Shown in red when the address is
       invalid. An editable field with text gets a clear button, and an
       "Address required" / "Invalid address" message once the user leaves
       it. -->
  <div class="mx-6 my-2">
    <div
      :class="[
        'flex min-h-15 cursor-text items-center gap-3 rounded-16 bg-background-default px-4 py-3 ring-inset transition-shadow',
        isFocus
          ? 'ring-2 ring-border-focus'
          : 'hover:ring-1 hover:ring-border-hover',
        disableDirectInput && 'cursor-pointer',
      ]"
      @click="addressInput?.focus()"
    >
      <AppAvatar
        type="account"
        size="m"
        class="shrink-0"
        :background="true"
        :url="isValid ? identicon : null"
      />
      <span class="flex min-w-0 flex-1 flex-col">
        <span class="text-label-xs text-text-subtle">{{
          from ? 'From' : 'To'
        }}</span>
        <input
          ref="addressInput"
          v-model="address"
          type="text"
          :readonly="disableDirectInput"
          :placeholder="placeholder"
          :aria-label="from ? 'From address' : 'To address'"
          :class="[
            'w-full truncate border-0 bg-transparent p-0 text-text-base outline-none placeholder:text-text-placeholder read-only:cursor-pointer',
            value && !isValid ? 'text-text-error' : 'text-text-default',
          ]"
          :aria-invalid="!!errorMessage || undefined"
          :aria-describedby="errorMessage ? feedbackId : undefined"
          @focus="changeFocus"
          @blur="changeFocus"
        />
      </span>
      <AppBtnIcon
        v-if="value && !disableDirectInput"
        icon="x-mark"
        label="Clear address"
        class="shrink-0"
        @click.stop="clear"
      />
    </div>
    <AppInputFeedback :id="feedbackId" type="error" :message="errorMessage" />
  </div>
</template>

<script setup lang="ts">
import { computed, PropType, ref, useId } from 'vue';
import AppAvatar from '@common/components/avatar/AppAvatar.vue';
import AppBtnIcon from '@common/components/buttons/AppBtnIcon.vue';
import AppInputFeedback from '@common/components/input/AppInputFeedback.vue';
import { BaseNetwork } from '@/types/base-network';
import { replaceWithEllipsis } from '@/ui/action/utils/filters';

const props = defineProps({
  value: {
    type: String,
    default: '',
  },
  network: {
    type: Object as PropType<BaseNetwork>,
    default: () => ({}),
  },
  from: {
    type: Boolean,
    default: false,
  },
  disableDirectInput: Boolean,
  placeholder: {
    type: String,
    default: 'address',
  },
  /**
   * Network-specific address check. It receives the formatted address
   * (see `formatAddress`). Supplied by the provider's send page.
   */
  isValidAddress: {
    type: Function as PropType<(address: string) => boolean>,
    required: true,
  },
  /**
   * Turns the raw value (an address or a public key) into the address to show.
   * Defaults to `network.displayAddress`; if that throws, the raw value is shown.
   */
  formatAddress: {
    type: Function as PropType<(value: string) => string>,
    default: undefined,
  },
  /** Don't emit when the field is cleared (Polkadot). */
  ignoreEmptyInput: Boolean,
});

const emit = defineEmits<{
  (e: 'update:inputAddress', address: string): void;
  (e: 'toggle:showContacts', show: boolean): void;
}>();

const isFocus = ref(false);
const addressInput = ref<HTMLInputElement>();

const pasteFromClipboard = () => {
  addressInput.value?.focus();
  // Clear the field so the pasted address replaces it instead of being appended.
  if (addressInput.value) addressInput.value.value = '';
  document.execCommand('paste');
};
defineExpose({ addressInput, pasteFromClipboard });

const formatted = computed(() => {
  if (!props.value) return '';
  try {
    return props.formatAddress
      ? props.formatAddress(props.value)
      : props.network.displayAddress(props.value);
  } catch {
    return props.value;
  }
});

const isValid = computed(() => {
  if (!formatted.value) return false;
  try {
    return props.isValidAddress(formatted.value);
  } catch {
    return false;
  }
});

const identicon = computed(() => {
  try {
    return props.network.identicon(formatted.value);
  } catch {
    return '';
  }
});

const address = computed({
  get: () => {
    const value = formatted.value;
    if (isFocus.value || value.length < 13) return value;
    return replaceWithEllipsis(value, 6, 6);
  },
  set: value => {
    if (!value && props.ignoreEmptyInput) return;
    emit('update:inputAddress', value);
  },
});

// Clears the field and focuses it, which also opens the contacts list. An
// explicit clear always emits, even with `ignoreEmptyInput`.
const clear = () => {
  emit('update:inputAddress', '');
  addressInput.value?.focus();
};

// Messages wait until the user has left the field once, and hide while it is
// focused, so they don't flash while an address is being typed or pasted.
// The read-only From field never shows them.
const feedbackId = useId();
const touched = ref(false);
const errorMessage = computed(() => {
  if (props.disableDirectInput || isFocus.value) return '';
  if (!props.value) return touched.value ? 'Address required' : '';
  return isValid.value ? '' : 'Invalid address';
});

const changeFocus = (val: FocusEvent) => {
  isFocus.value = val.type === 'focus';
  if (!isFocus.value) touched.value = true;
  if (isFocus.value) emit('toggle:showContacts', isFocus.value);
};
</script>
