<template>
  <div
    class="skel"
    aria-busy="true"
    aria-label="載入中"
  >
    <i class="sk sk--w60" />
    <i class="sk" />
    <i class="sk sk--h60" />
    <i class="sk sk--h80" />
    <i class="sk sk--h80" />
  </div>
</template>

<style scoped>
.skel {
  display: flex;
  flex-direction: column;
  gap: var(--ds-space-7);
}
.sk {
  display: block;
  height: 28px;
  border-radius: var(--ds-space-5);
  background: linear-gradient(90deg, var(--chip) 25%, var(--line) 50%, var(--chip) 75%);
  background-size: 200% 100%;
  animation: sk-sh 1.2s linear infinite;
}
.sk--w60 {
  width: 60%;
}
.sk--h60 {
  height: 60px;
}
.sk--h80 {
  height: 80px;
}
@keyframes sk-sh {
  to {
    background-position: -200% 0;
  }
}
</style>
