<script setup lang="ts">
import { computed } from 'vue'
import { ICONS, type IconName } from './icons'

const props = defineProps<{ name: IconName }>()
const shapes = computed(() => ICONS[props.name])
</script>

<template>
  <svg
    class="icon"
    viewBox="0 0 24 24"
    aria-hidden="true"
    focusable="false"
  >
    <component
      :is="s.tag"
      v-for="(s, i) in shapes"
      :key="i"
      v-bind="s.attrs"
    />
  </svg>
</template>

<style scoped>
.icon {
  width: 1.3em;
  height: 1.3em;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
  vertical-align: -0.25em;
}
</style>
