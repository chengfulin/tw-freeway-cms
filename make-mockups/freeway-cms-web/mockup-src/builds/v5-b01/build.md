# Build v5-b01

- 模式：revise｜base：v4-b03（sha256 b02aa180）
- 產出：builds/v5-b01/index.html（83753 bytes，sha256 940ae388）
- artifact-design：沿用 base（base 已符合頁面契約，未載入）
- JS 語法：通過（`check-js.sh`：1 段）
- 未做視覺實測：只做語法檢查與程式碼推演，375px／≥960px 的實際排版未在瀏覽器目視確認（本版只減少卡片內容與隱藏字樣，不增加寬度）

## 變更項處理

| C | 結果 | 位置 | 說明 |
|---|------|------|------|
| C01 | 完成 | CSS 第 208 行 `.vc .ev:not(.open) .ev-pos{display:none}`（取代 v4 的 `.ev.dual:not(.open) .ev-pos`） | 所有在示意旁卡片欄（`.vc`）內的事件卡收合時不顯示位置，展開才顯示：S3 單向、S3 雙向、S4 前方模式皆同。「更前方」卡在 `<section class="ahead">`，不在 `.vc` 內，位置照常顯示（`render4()` 的 `cardHTML(D.ahead[0],…)` 未動）。「n 面看板」、層別、距離、摘要收合展開皆維持原樣 |
| C02 | 完成 | S3、S4 `vmapHTML()` 的 `items.sort(...)`（第 830 行） | 排序鍵改為上緣 `ta` → 類別 `ci` → 平面先於高架 `ly`，移除 `sd`（左欄先於右欄）。卡片依 `side` 分到左右欄，兩欄各自依此序排列（T4 雙向：左欄 E17；右欄 E2、E1、E3）。播報用排序未動 |
| C03 | 完成（核對，未改動） | `focusCard()`（只有任何部分在視窗外才 `scrollIntoView`；高亮 2 秒與展開獨立）、`anchorSnap()`／`anchorRestore()`（render3／render4 重繪補償）、`case 'fold'`（不可再摺回）、`case 'retry'`／`startQuery()`／`back3`／`end4`（清除摺疊與看板展開狀態） | v4-b01#B01–B04 現況符合 brief，無須修正 |
| C04 | 完成 | S3 `segHTML()`、CSS `.vmap.m-d .vseg .lt{display:none}`（<960px 區塊內） | 「平」「高」字改包在 `<span class="lt">`；手機（<960px）雙向（`.m-d`）隱藏該字，子車道仍並列畫出（平面左、高架右），層別由事件卡的層別標籤呈現。桌機與單向（含 S4）不受影響 |
| C05 | 完成（核對，未改動） | S1 `syncS1()` 第 645–648 行 | 現有優先序已與 brief S1 引導表一致：國道未選 → 未選方向 → 里程未填齊（含一欄超出、另一欄未填）→ 兩欄皆填且任一超出（含相同且同時超出，不顯示「起迄里程需不同」）→ 相同且在範圍內 |
| C06 | 完成（核對，未改動） | S3、S4 `cardHTML()` 的 `.ev-x`、CSS `.ev-x` | 只有 chevron；`aria-label` 隨展開狀態同步（`case 'exp'`、`focusCard()`）；`min-width/min-height:44px` |
| C07 | 完成（核對，未改動） | CSS `@media (max-width:959px)` 的 `.vmap.m-d`；`.vr.vi.dash`；`emptyHTML`；`focusCard()` | 手機雙向左右車道欄 28px＋中軸 58px、卡片欄約 109px，節點與卡片字級 12px；摺疊相鄰區間 `min-height:30px`；全選訊息位置、高亮 2 秒、手機雙向摘要單行截斷與展開恢復皆與 brief 一致，未發現不一致 |
| C08 | 完成 | `openDlg()`、`closeDlg()`、`openerSel()`、click 委派開頭 `S.trig=t` | 原寫法用 `document.activeElement` 記開啟按鈕，Safari／Firefox（macOS）以滑鼠點按鈕時按鈕不會取得焦點，焦點會落回 body；改以點擊目標記錄，並在呼叫端重繪（改名、收藏後 `renderFavs()`／`renderCur()`）後再還原焦點。鍵盤（Tab＋Enter／Space）與滑鼠皆回到開啟的按鈕 |

## data-page 對照
- brief 畫面清單 vs 產出：一致（S1–S5）

## 自行決定：呈現
| P | 畫面 | 內容 |
|---|------|------|
| P01 | S3 | 手機雙向隱藏「平」「高」字後，子車道為純色條（無字、無圖示），色段仍可點、點擊區不變 |

## 自行決定：互動行為
| B | 畫面 | 內容 | 位置 |
|---|------|------|------|
| B01 | S5、S3、S1 | 關閉 S5 後焦點還原至開啟它的按鈕；按鈕被重繪則以 `data-act`＋`data-id`／`data-fk` 重找；刪除確認後該列已不存在，焦點落到常用路段第一筆的主按鈕（無則不移動）；S3「收藏」存成功後按鈕變「已收藏」（不可按），焦點同樣落到常用路段第一筆（S3 上該元素不可見時不移動） | `closeDlg()`、`openerSel()` |

## 偏離 brief
- 無

## 待確認
- 無
