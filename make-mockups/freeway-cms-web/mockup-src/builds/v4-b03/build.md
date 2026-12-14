# Build v4-b03

- 模式：patch｜base：v4-b02（sha256 a00b663d）
- 產出：builds/v4-b03/index.html（82852 bytes，sha256 b02aa180）
- artifact-design：沿用 base
- JS 語法：通過（`check-js.sh`：1 段）

## 變更項處理

| C | 結果 | 位置 | 說明 |
|---|------|------|------|
| C01 | 完成 | S3 `cardHTML()`（雙向時加 `.dual`）、CSS `.ev.dual:not(.open) .ev-pos{display:none}` | 雙向時收合卡片隱藏位置行，展開後顯示（位置行本就在原文清單之前）；單向與 S4 不加 `.dual`，不變 |
| C02 | 完成 | S3、S4 `cardHTML()` 的 `.ev-x`、`focusCard()`、`case 'exp'`、CSS `.ev-x` | 展開鈕只留 chevron（展開時翻轉）；`aria-label` 為「展開原文」／「收合原文」，展開狀態變更時同步更新（取代原本改文字節點的寫法）；`min-width:44px`＋`min-height:44px` |
| C03 | 完成 | — | 「平面」「高架」badge（`.lyr`）未改動 |

## data-page 對照
- brief 畫面清單 vs 產出：一致（S1–S5）

## 自行決定：呈現
| P | 畫面 | 內容 |
|---|------|------|
| P01 | S3、S4 | 只留 chevron 的展開鈕靠左、寬 44px，維持原本在摘要下方的位置 |

## 自行決定：互動行為
無

## 偏離 brief
- 無（brief 仍寫「展開原文」按鈕文字，依 request C02 改為純圖示；brief 該處需同步）

## 待確認
- 無
