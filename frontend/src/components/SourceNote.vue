<!--
  007 CR-01（R-01、R-02）：依 TDX 資料授權規章標示資料來源，只放文字、不加連結
  （tdx.transportdata.tw 在 check-dist-secrets 與 no-credentials 的禁止清單中）。
  刻意不加 data-region：區塊順序斷言與截圖比對的 region 清單以 data-region 為準，
  來源行不屬任何既有區塊（結果頁位於 foot 之後、首頁位於 <main> 之後）。
-->
<template>
  <p class="source">
    資料來源：交通部運輸資料流通服務平臺（TDX）
  </p>
</template>

<style scoped>
.source {
  margin-block: 0;
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
  text-align: center;
  padding-block: 0 var(--ds-space-7);
  overflow-wrap: anywhere;
}
</style>
