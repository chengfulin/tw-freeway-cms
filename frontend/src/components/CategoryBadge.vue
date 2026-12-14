<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { CATEGORY_META } from '@/domain/categoryMeta'
import type { Category } from '@/domain/types'

const props = defineProps<{ category: Category }>()
const meta = computed(() => CATEGORY_META[props.category])
</script>

<template>
  <span
    :class="['cat-badge', `cat-${meta.key}`]"
    aria-hidden="true"
  >
    <AppIcon :name="meta.icon" />
  </span>
</template>

<style scoped>
.cat-badge {
  width: 30px;
  height: 30px;
  border-radius: var(--ds-radius-round);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ds-c-on-cat);
}
.cat-badge :deep(.icon) {
  width: 18px;
  height: 18px;
}
.cat-acc {
  background: var(--c-acc);
}
.cat-obs {
  background: var(--c-obs);
  color: var(--ds-c-obs-ink);
}
.cat-jam {
  background: var(--c-jam);
  color: var(--ds-c-jam-ink);
}
.cat-con {
  background: var(--c-con);
}
.cat-wx {
  background: var(--c-wx);
}
</style>
