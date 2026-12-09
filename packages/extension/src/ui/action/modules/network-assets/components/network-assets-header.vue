<template>
  <!-- Column labels above the asset list. Lines up with network-assets-item:
       px-4 matches its wrapper + Cell inset, and the Token label starts after
       the 40px avatar + 12px gap. -->
  <div
    class="flex items-end justify-between px-4 pt-2.5 pb-0.5 text-text-xs uppercase text-text-subtle"
  >
    <p class="min-w-0 flex-1 pl-[52px]">Token</p>
    <p class="shrink-0 text-right">Value</p>
  </div>
</template>

<script setup lang="ts"></script>
