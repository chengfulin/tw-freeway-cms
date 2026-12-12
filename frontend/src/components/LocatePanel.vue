<script setup lang="ts">
// S2 定位面板（ui-contracts §1 LocatePanel、§S2 狀態表逐字；FR-030、FR-034～FR-037、FR-062）。
// 純呈現：依 LocateState 顯示文案與按鈕，操作以事件交給 view（HomeAheadView）。
// 例外版面（denied／unavailable／geometryError／unsupported／offRoad）同 S2-03（D-1、D-7）。
import { computed } from 'vue'
import AppButton from './AppButton.vue'
import AppIcon from './AppIcon.vue'
import Spinner from './Spinner.vue'
import { pickDirectionText } from '@/domain/ahead'
import { directionLabel } from '@/domain/format'
import type { LocateState } from '@/domain/locateMachine'
import type { Direction, Highway } from '@/domain/types'

const props = defineProps<{
  state: LocateState
  /** pickDirection 時該國道（方向鍵與「國 3」）；未載入時以 id 退回 */
  highway?: Pick<Highway, 'shortLabel' | 'directions'>
}>()
const emit = defineEmits<{
  start: []
  retryGeometry: []
  pick: [d: Direction]
  switchToRoute: []
}>()

interface Exception {
  message: string
  note: string | null
  /** 主要動作：重新定位／重試；null＝只有「改用路段查詢」 */
  action: { label: string; event: 'start' | 'retryGeometry' } | null
}

const exception = computed<Exception | null>(() => {
  switch (props.state.kind) {
    case 'denied':
      return { message: '無法取得位置：你未允許定位權限', note: '請先於瀏覽器允許定位', action: { label: '重新定位', event: 'start' } }
    case 'unavailable':
      return { message: '無法取得位置：目前無法取得位置', note: null, action: { label: '重新定位', event: 'start' } }
    case 'offRoad':
      return { message: '目前不在支援的國道上', note: null, action: { label: '重新定位', event: 'start' } }
    case 'geometryError':
      return { message: '無法載入國道資料', note: null, action: { label: '重試', event: 'retryGeometry' } }
    case 'unsupported':
      return { message: '此瀏覽器不支援定位', note: null, action: null }
    default:
      return null
  }
})

const stageText = computed(() =>
  props.state.kind === 'acquiring' && props.state.step === 'direction' ? '正在判定行進方向…' : '正在取得位置…',
)

const pick = computed(() => {
  const s = props.state
  if (s.kind !== 'pickDirection') return null
  const hw = props.highway ?? { shortLabel: `國 ${s.highway}`, directions: [] as Direction[] }
  return { text: pickDirectionText(hw, s.km), directions: hw.directions }
})

function onAction(e: 'start' | 'retryGeometry'): void {
  if (e === 'start') emit('start')
  else emit('retryGeometry')
}
</script>

<template>
  <div
    class="panel"
    data-region="locate-panel"
    :data-state="state.kind"
  >
    <div
      v-if="state.kind === 'idle'"
      class="center"
    >
      <AppIcon
        name="pin"
        class="big"
      />
      <p>按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向</p>
      <AppButton
        variant="primary"
        block
        @click="emit('start')"
      >
        開始定位
      </AppButton>
    </div>

    <div
      v-else-if="state.kind === 'acquiring' || state.kind === 'located'"
      class="center"
    >
      <Spinner label="定位中" />
      <p
        class="stage"
        aria-live="polite"
      >
        {{ stageText }}
      </p>
    </div>

    <div
      v-else-if="exception"
      class="center"
    >
      <p class="exc">
        {{ exception.message }}
      </p>
      <p
        v-if="exception.note"
        class="exc-note"
      >
        {{ exception.note }}
      </p>
      <div class="acts">
        <AppButton
          v-if="exception.action"
          variant="primary"
          block
          @click="onAction(exception.action.event)"
        >
          {{ exception.action.label }}
        </AppButton>
        <AppButton
          :variant="exception.action ? 'default' : 'primary'"
          block
          @click="emit('switchToRoute')"
        >
          改用路段查詢
        </AppButton>
      </div>
    </div>

    <div
      v-else-if="pick"
      class="center"
    >
      <p class="exc">
        {{ pick.text }}
      </p>
      <div class="pick">
        <AppButton
          v-for="d in pick.directions"
          :key="d"
          variant="primary"
          @click="emit('pick', d)"
        >
          {{ directionLabel(d) }}
        </AppButton>
      </div>
      <AppButton
        block
        @click="emit('switchToRoute')"
      >
        改用路段查詢
      </AppButton>
    </div>
  </div>
</template>

<style scoped>
.panel {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-panel);
  padding: var(--ds-space-9);
  margin-bottom: var(--ds-space-9);
  box-shadow: var(--shadow);
}
.center {
  text-align: center;
  padding: var(--ds-space-12) var(--ds-space-9);
}
.center p {
  margin: var(--ds-space-6) 0 var(--ds-space-10);
}
.big {
  width: 56px;
  height: 56px;
  color: var(--accent);
}
.stage {
  font-weight: var(--ds-fw-bold);
  font-size: var(--ds-fs-h2);
}
.center .exc {
  font-size: var(--ds-fs-h2);
  font-weight: var(--ds-fw-bold);
  margin-bottom: var(--ds-space-9);
}
.center .exc-note {
  font-size: var(--ds-fs-control);
  color: var(--muted);
  margin: calc(-1 * var(--ds-space-5)) 0 var(--ds-space-10);
}
.acts {
  display: flex;
  flex-direction: column;
  gap: var(--ds-space-6);
}
.pick {
  display: flex;
  gap: var(--ds-space-7);
  justify-content: center;
  margin: var(--ds-space-7) 0 var(--ds-space-10);
}
.pick > * {
  flex: 1;
  max-width: 180px;
}
</style>
