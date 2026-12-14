# Build v6-b01

- 模式：revise｜base：v5-b01（sha256 940ae388）
- 產出：builds/v6-b01/index.html（84217 bytes，sha256 928b5a27）
- artifact-design：沿用 base（改動限於焦點與 aria 屬性，base 已符合頁面契約，未載入）
- JS 語法：通過（`check-js.sh`：1 段）
- 未做視覺與實機鍵盤實測：只做語法檢查與程式碼推演；焦點落點（尤其 Safari／Firefox 滑鼠點擊）需於瀏覽器以實際鍵盤確認（BG10）

## 變更項處理

| C | 結果 | 位置 | 說明 |
|---|------|------|------|
| C01 | 完成 | S3 `favBtnHTML()` 第 988 行；CSS 第 61 行 `.btn[aria-disabled="true"]` | 「已收藏」由 `disabled` 改為 `aria-disabled="true"`＋`data-fk="fav"`，外觀同不可按樣式（opacity .5、not-allowed）。按鈕沒有 `data-act`，點擊、Enter、Space 皆不進 click 委派、不開 S5；仍可 Tab 聚焦。收藏儲存後 `saveDlg()`→`closeDlg()` 以 `openerSel()` 的 `[data-fk="fav"]` 找到重繪後的按鈕並聚焦（該按鈕無 `.disabled` 屬性，不被 `closeDlg()` 的 disabled 判斷排除）。「已滿」維持原 `disabled` |
| C02 | 完成 | S1 `<h2 id="favTitle" tabindex="-1">`（第 357 行）；`closeDlg()` 第 1222 行附近；CSS 第 62–63 行 | 確認刪除後原列已不存在，`closeDlg()` 回退鏈改為：開啟按鈕→同 selector→`#favList .fav-main`（第一筆主按鈕）→`#favTitle`（0 筆時）。標題只供程式聚焦、不進 Tab 順序；僅鍵盤聚焦時（`:focus-visible`）顯示外框 |
| C03 | 完成 | `openDlg()` 第 1198–1199 行 | 刪除模式開啟後以 `setTimeout` 聚焦 `#s5del [data-act="s5cancel"]`（取消）；名稱對話框維持聚焦輸入框（原邏輯未動）。「取消」關閉時焦點回該列「刪除」圖示鈕（一般規則，未動） |
| C04 | 完成（核對，未改動） | S1 `bindS1()` 第 664–672 行（`ta`／`tb` blur 設旗標、`#kmHw` change 重置、`draftFromQ()` 還原時重置）、`syncS1()` `field()` 第 637 行起 | 更換國道重置兩欄旗標；「修改查詢」還原里程條件時重置；切換交流道／里程子模式（`case 'mode'`）與 S2「改用路段查詢」（`case 'toS1'` 只改 `draft.ic`）皆不動 `km` 旗標與欄位值。引導表優先序（含相同且超出範圍顯示「里程超出範圍，請修正」）與 brief 一致。S3、S4 `cardHTML()`：示意旁卡片收合顯示類別、`dirtag`（雙向）、層別、「n 面看板」、摘要，位置由 `.vc .ev:not(.open) .ev-pos{display:none}` 隱藏；「更前方」卡不在 `.vc` 內故照常顯示位置。無須修正 |

## data-page 對照
- brief 畫面清單 vs 產出：一致（S1–S5）

## 自行決定：呈現
| P | 畫面 | 內容 |
|---|------|------|
| P01 | S1 | 「常用路段」標題程式聚焦時只在 `:focus-visible` 顯示 2px 強調色外框（滑鼠操作後不顯示），一般狀態無外框 |

## 自行決定：互動行為
| B | 畫面 | 內容 | 位置 |
|---|------|------|------|
| B01 | S3 | 「已收藏」按鈕為 aria-disabled：被點擊或按 Enter／Space 時無任何回饋（不顯示提示、不開對話框） | `favBtnHTML()` |

## 偏離 brief
- 無

## 待確認
- 無
