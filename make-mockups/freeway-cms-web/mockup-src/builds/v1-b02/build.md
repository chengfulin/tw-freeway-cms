# Build v1-b02

- 模式：patch｜base：v1-b01（sha256 c0c34c85）
- 產出：builds/v1-b02/index.html（68412 bytes，sha256 8676f894）
- artifact-design：沿用 base
- JS 語法：通過（`check-js.sh`：通過，1 段）

## 變更項處理

| C | 結果 | 位置 | 說明 |
|---|------|------|------|
| C01 | 完成 | S2 `renderS2()` 的 `st==='error'` 分支（約第 602–609 行）；樣式 `.exc-note`、`.acts`（約第 101–102 行） | 引用的 storyboard US-03 邊界情況第 6 條（storyboard.md 第 127 行）原文與 request 抄錄一致。定位被拒、不在國道上兩種例外加「重新定位」按鈕（主按鈕，與「改用路段查詢」上下並列）；定位被拒加註記「請先於瀏覽器允許定位」；不支援定位維持只有「改用路段查詢」（此時它為主按鈕樣式）。「重新定位」沿用 `data-act="locate"`，重走 `startLocate()`。 |

## data-page 對照
- brief 畫面清單 vs 產出：一致（S1–S5）

## 自行決定：呈現
| P | 畫面 | 內容 |
|---|------|------|
| P01 | S2 | 例外區塊按鈕改為上下堆疊，「重新定位」為主按鈕、「改用路段查詢」為次按鈕；註記文字用灰色 15px 置於原因說明下方。 |

## 自行決定：互動行為
| B | 畫面 | 內容 | 位置 |
|---|------|------|------|
| B01 | S2 | 按「重新定位」依目前展示控制「定位結果」重跑一次完整定位流程（含「正在取得位置…」階段）；若展示控制已改回成功情境則進入 S4。 | `data-act="locate"`、`startLocate()` |

## 偏離 brief
- 無（brief S2 文字尚未含此規則，依 storyboard 更正辦理；brief 與 storyboard 的差異需由 orchestrator 決定是否回寫 brief）

## 待確認
- 無
