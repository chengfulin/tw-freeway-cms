<script setup lang="ts">
// 類別標籤（ui-contracts §1 CategoryTag、§S3 `category-tags`；FR-043）：
// `button.tag[aria-pressed]`＝圖示＋類別名＋件數膠囊 `span.n`；選中時類別色底、件數膠囊底 `--ds-count-bg`，
// 未選時 chip 底、muted 字（Prototype `.tag[aria-pressed="false"]`）。
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { CATEGORY_META } from '@/domain/categoryMeta'
import type { Category } from '@/domain/types'

const props = defineProps<{ category: Category; count: number; pressed: boolean }>()
const emit = defineEmits<{ toggle: [category: Category] }>()
const meta = computed(() => CATEGORY_META[props.category])
</script>

<template>
  <button
    type="button"
    :class="['tag', `cat-${meta.key}`]"
    :data-cat="category"
    :aria-pressed="pressed ? 'true' : 'false'"
    @click="emit('toggle', category)"
  >
    <AppIcon :name="meta.icon" />{{ meta.name }}<span class="n">{{ count }}</span>
  </button>
</template>

<style scoped>
.tag {
  display: inline-flex;
  align-items: center;
  gap: var(--ds-space-4);
  min-height: 44px;
  padding: var(--ds-space-3) var(--ds-space-7);
  border-radius: var(--ds-radius-pill);
  border: 2px solid var(--c);
  background: var(--c);
  color: var(--ci);
  font-weight: var(--ds-fw-bold);
}
.tag .n {
  background: var(--ds-count-bg);
  border-radius: var(--ds-radius-count);
  min-width: 24px;
  text-align: center;
  padding: 0 var(--ds-space-4);
  font-size: var(--ds-fs-body-sm);
}
.tag[aria-pressed='false'] {
  background: var(--chip);
  color: var(--muted);
  border-color: var(--line);
}
.tag[aria-pressed='false'] .n {
  background: var(--surface);
}
.cat-acc {
  --c: var(--c-acc);
  --ci: var(--ds-c-on-cat);
}
.cat-obs {
  --c: var(--c-obs);
  --ci: var(--ds-c-obs-ink);
}
.cat-jam {
  --c: var(--c-jam);
  --ci: var(--ds-c-jam-ink);
}
.cat-con {
  --c: var(--c-con);
  --ci: var(--ds-c-on-cat);
}
.cat-wx {
  --c: var(--c-wx);
  --ci: var(--ds-c-on-cat);
}
@media (max-width: 420px) {
  .tag {
    padding: var(--ds-space-3) var(--ds-space-6);
  }
}
</style>
