<script setup lang="ts">
// 結果頁載入中骨架（ui-contracts §1 VerticalSkeleton、§3.1；Prototype `div.vskel`；FR-030、G-3）：
// 中軸佔位（.vsk-ax）＋卡片佔位（.vsk-c）；無文字，aria-busy＋aria-label「載入中」。
</script>

<template>
  <div
    class="vskel"
    aria-busy="true"
    aria-label="載入中"
    data-region="loading"
  >
    <div class="vsk-ax" />
    <div class="vsk-c">
      <i class="sk sk--h80" />
      <i class="sk sk--h60" />
      <i class="sk sk--h80" />
      <i class="sk sk--h60" />
    </div>
  </div>
</template>

<style scoped>
.vskel {
  display: grid;
  grid-template-columns: calc(var(--ds-w-lane) * 2 + var(--ds-w-axis)) minmax(0, 1fr);
  column-gap: var(--ds-space-5);
  margin-top: var(--ds-space-5);
}
.vsk-ax {
  position: relative;
  min-height: 240px;
}
.vsk-ax::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--line);
}
.vsk-c {
  display: flex;
  flex-direction: column;
  gap: var(--ds-space-7);
}
.sk {
  display: block;
  border-radius: var(--ds-space-5);
  background: linear-gradient(90deg, var(--chip) 25%, var(--line) 50%, var(--chip) 75%);
  background-size: 200% 100%;
  animation: vsk-sh 1.2s linear infinite;
}
.sk--h60 {
  height: 60px;
}
.sk--h80 {
  height: 80px;
}
@keyframes vsk-sh {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .sk {
    animation: none;
  }
}
</style>
