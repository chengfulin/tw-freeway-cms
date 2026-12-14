# Research：需求來源升版 v7（003-vertical-mileage-v7）

**日期**：2026-12-14　**基準**：tag `0.2.0`（`git diff 0.2.0` 至本 feature 開始時只含 `.specify/context/freeway-cms-web/v7/**` 與 `specs/003-*/**`，程式碼與 0.2.0 相同）

**取證方式**：
- 0.2.0 程式：codegraph／原始碼閱讀，結論附檔案:行號。
- Prototype v7：`python3 -m http.server 8765 -d prototype` 本機開啟，以 Playwright（chromium headless、1440×900，另測 375×812）操作後讀 DOM 結構、`innerText`、`aria-*` 與 computed style；常數 `HW／EV／BOARDS／SCN／PRESET` 以 001 `tools/extract_prototype_fixtures.mjs` 同法（`route.fulfill` 注入讀取鉤子）讀出。版面演算法（`vmapHTML`、`icNodes`、`anchorSnap／anchorRestore`）以限量 grep 讀片段，未整份 Read。
- 所有 NEEDS CLARIFICATION：無（技術選型已於 2026-12-14 經決策確認，見 R-1）。

---

## R-1 技術選型（沿用 0.2.0，新增一個 devDependency）

- **Decision**：完全沿用 0.2.0 技術棧：Python 3.12／FastAPI／pydantic v2；TypeScript 5.9／Vue 3.5／Vite 7／Pinia／Vue Router；Vitest＋Vue Test Utils＋fast-check；pytest＋hypothesis；Playwright；Cloud Run 單映像。沿用 001 Complexity Tracking C-1～C-6，不新增偏離。唯一新增依賴：`@axe-core/playwright`（devDependency，只在 E2E 使用，SC-008）。
- **Rationale**：v7 是同一產品的版面改版，主體在前端呈現；換棧只會擴大回歸面。axe-core 是 WCAG 自動化檢查的事實標準，Playwright 官方文件即以此套件示範。
- **Alternatives**：圖表庫（ECharts、D3）畫縱向示意——示意是「依交流道順序的格狀列表」而非座標圖，間距依內容撐開（FR-016），圖表庫反而要自行處理卡片插位；虛擬捲動套件——FR-028 明定不做虛擬化。Lighthouse CI 做無障礙——只能整頁跑、無法對指定互動狀態檢查。

## R-2 後端與 API：不需變更

- **Decision**：後端程式與 `/api/v1` 契約不變（契約沿用 `specs/002-requirement-refinement/contracts/openapi.yaml`）。只更新 fixture（R-9）。
- **查證**（`backend/app/transport/schemas.py:23-42、89-108`）：
  - `HighwayOut`：`id、label、shortLabel、directions、incDirection、minKm、maxKm、interchanges[{name,km}]、elevatedRanges[{fromKm,toKm}]`。交流道清單經 `domain/places.py:16,19` `is_menu_interchange` 過濾（排除服務區、休息站、轉接、`^高架.*端$`），**已含系統交流道與國道端點**（fixture：國 1「基隆端」「汐止系統」「機場系統」「新竹系統」「高雄端」；國 2「機場端」「機場系統」「鶯歌系統」；國 5「南港系統」…「蘇澳」）→ FR-007、FR-016、HO Q16 不需擴充。
  - `EventOut`：`id、category、highway、direction(null 可)、level(surface|elevated|null)、kmFrom、kmTo、nearFrom、nearTo、segments[{kmFrom,kmTo,nearFrom,nearTo}]、summary、sources[]`；`messages[]` 帶 `boardId、direction、level、km、text、category、eventId`。縱向示意需要的資訊（方向→側、層別→子車道、各段→色段、最近交流道→替代文字與位置文字）皆已具備。
  - Prototype 節點只分 `ic／end／me` 三種，**不區分系統交流道**，故不需「系統交流道旗標」。
- **差異需決策（已定）**：國 1 平面／高架重疊段。Prototype v7 寫死 `OV=[130,710]`（13.0–71.0K，標籤「平面／高架重疊（13.0–71.0K）」）；API `elevatedRanges` 由真實高架折線推得（fixture 11.7–69.3K）。依 001 D-14「交流道名稱與里程以 TDX 為準」的同一原則，**以 API `elevatedRanges` 為準**，標籤文字由資料組出。此差異影響 spec US3 情境 15「13.0K 起拆成平面｜高架子道」與 S3-13、S4-12 版面比對文字 → 已於 spec 偏離登記為 D-5（plan 閘門 2026-12-14）。
- **Alternatives**：照 Prototype 寫死 13.0–71.0——違反「真實資料不遷就 fixture」（001 R-11）且與前方模式重疊註記（001 FR-060，用 `elevatedRanges`）不一致。

## R-3 縱向示意的版面模型與實作方式

- **Decision**：以 domain 純函式 `verticalLayout()`（新檔 `frontend/src/domain/vertical.ts`）產生「列」的檢視模型，元件只負責把列畫成 CSS Grid；不使用 canvas／SVG 繪整張圖（色段與車道為 HTML 元素＋CSS，圖示沿用 `AppIcon` SVG sprite）。演算法比照 Prototype `vmapHTML`（取證如下），差異只在多段卡（G-1）與資料來源（主資料、`elevatedRanges`）。
- **Prototype 取證的演算法要點**：
  1. 座標 `t`：國 1／3／5 `t = km`，國 2 `t = −km`；`t` 小者在上（FR-014）。
  2. 節點：路段交流道查詢取 `lo ≤ km ≤ hi` 的交流道，起迄兩端 `fixed`；里程查詢取 `lo < km < hi` 的交流道＋兩個端點節點（`{km}K`／`（近{最近交流道}）`）；前方取 `lo < km < hi` 的交流道＋「目前位置／約 xx.xK」與「前方 N 公里／約 xx.xK」。
  3. 列：節點列與「區間列」交錯；區間列放卡片欄與色段片段；摺疊列取代連續被摺的節點與其間區間列，鄰接摺疊列的區間列車道以虛線呈現。
  4. 卡片所在區間：`node[i].t ≤ ta < node[i+1].t`，否則最後一個區間。
  5. 排序（兩欄各自）：`ta` → 類別優先序 → 平面先於高架。
  6. 同一車道同層互相重疊的色段並排（slot）。
  7. 事件相鄰節點：`ta` 上方（含）最近節點到 `tb` 下方（含）最近節點之間全部。
  8. 摺疊候選：`k='ic'`、非 fixed、非事件相鄰、未被使用者展開；連續 ≥ 3 才摺。
  9. 色段片段：區間列內依 `(t−t0)/(t1−t0)` 線性比例定位；單點事件畫成色點，放在其卡片所在區間列；跨越節點列的色段在節點列畫滿高。
- **Rationale**：純函式可用 fast-check 對「排序、摺疊、相鄰、截斷」做性質測試（§CP-4）；CSS Grid 列模型讓「間距依內容撐開」自然成立（卡片撐高區間列），不需量測 DOM。
- **Alternatives**：沿用 0.2.0 `MileStrip.vue`＋`mileStripLayout.ts` 的「依里程比例定位」模型改成縱向——比例定位與「間距依內容撐開、卡片插在區間」衝突。0.2.0 的 `stripSegments()`（各段取捨，002 R-07）與 `formatPosition()` 保留重用。

## R-4 捲動位置穩定（FR-022、SC-004）

- **Decision**：顯式錨點補償為主，CSS `overflow-anchor` 僅輔助。新 composable `useScrollAnchor()`：
  1. 每個節點列與摺疊列帶 `data-anc`（節點：`n-<名稱>`；摺疊列：`f-<第一個被摺交流道名稱>`）。PR #4 review 後補（比照 Prototype）：事件卡帶 `ev-<id>`（雙向同 id 兩張卡 key 相同，`capture()` 另記同 key 中的序號 `nth`，restore 取第 nth 個）；示意下方區塊帶 `r-beyond`（更前方）、`r-messages`（其他看板訊息）、`r-passed`（已通過），讓視窗頂端落在卡片欄中段或示意下方時仍有錨點。`ev-`／`r-` 不做名稱對映，消失即改用備援。
  2. 觸發點（自動更新套用新資料、手動重新整理完成、類別篩選切換、前方距離切換、摺疊列展開）**改動資料前** `capture()`：`window.scrollY > 0` 時取文件順序第一個 `rect.bottom > 8` 的錨點，記 `{key, top}`。
  3. 資料改動後 `await nextTick()`＋`requestAnimationFrame` 一次，找回同 key 元素，`Δ = rect.top − top`，`|Δ| > 1` 則 `window.scrollBy(0, Δ)`；同 key 已消失時先做**名稱對映**：節點錨點 `n-X` 消失（被摺入）→ 找 `names` 含 X 的摺疊列 `f-*`；摺疊列錨點 `f-X` 消失（被展開）→ 找其原先第一個交流道 `n-*`；對映後的元素以其新位置補償。對映不到才依序改用快照中後續 2 個備援錨點，皆無則不補償（plan 閘門補強，避免錨點本身被摺或被展開時失效）。摺疊列成員名稱的來源（實作約定 2026-12-14）：`FoldRow` 元素輸出 `data-names="名1|名2|…"`，`useScrollAnchor` 由此對映；元件內檔名原沿用 `composables/useEventCards.ts`，PR #4 review 後改名為 `composables/useResultUi.ts`。觸發點統一呼叫 `useScrollAnchor().keep(change)`（capture → change → restore）。
  4. 點色段的「卡片未完整入鏡才捲動」（FR-021）不經此機制。
- **Rationale**：與 Prototype `anchorSnap／anchorRestore` 同法（HO Q15 明示「比照 prototype 以錨點補償」）；Safari 不支援 `overflow-anchor`，只靠 CSS 在 iOS 無效。
- **驗證**：Playwright 讀 `scrollY` 與錨點元素 `getBoundingClientRect().top`（方法見 quickstart §5.3）。

## R-5 無障礙（SC-008、FR-021、FR-037）

- **Decision**：
  - E2E 新增 `frontend/e2e/a11y.spec.ts`：`new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa'])`，`impact ∈ {critical, serious}` 的違規數須為 0；狀態清單依 SC-008（S1 交流道／里程含紅框、S2 未定位與例外、S3 單向／雙向含展開卡與摺疊列、S4 情境 A、S5 收藏與刪除確認）。
  - 色段為 `<button>`，`aria-label`＝`{類別} {位置文字}`（例「壅塞 106–100K（頭份–新竹系統）」、層別時加「（平面）」，逐字依 Prototype）；Enter／Space 為原生 button 行為。
  - 「已收藏」：`AppButton` 新增 `ariaDisabled` 屬性——輸出 `aria-disabled="true"`、不輸出 `disabled`，攔截 click／Enter／Space（`preventDefault`），可聚焦；外觀沿用 disabled 樣式。
  - 摺疊列為 `<button>`（文字即名稱）；展開鈕 `aria-label`「展開原文」／「收合原文」＋`aria-expanded`。
- **Alternatives**：pa11y——需另起 CLI 與瀏覽器；只做人工檢查——SC-008 要求自動化。

## R-6 0.2.0 符合度判定（spec Assumptions 交 plan 判定）

| 項目 | 判定 | 證據 | 處置 |
|---|---|---|---|
| FR-033（FR-A1）名稱去空白、全空白不可存、20 字於去空白後計算 | **已符合** | `domain/favorites.ts:78-86` `normalizeName＝trim`、`isValidName` 以 trim 後 1–20 判；`FavoriteNameDialog.vue:345,368`；store `add／rename` 同規則。輸入框 `maxlength=20` 與 Prototype `#s5in maxlength="20"` 相同（AC-P16「輸入框上限 20 字」），去空白後長度必 ≤ 20 | 只補測試 |
| FR-034（FR-A2）新收藏排最後、改名刪除不改序 | 已符合 | `stores/favorites.ts:262、273、293` | 只補測試 |
| FR-035（FR-A3）名稱可重複 | 已符合 | `stores/favorites.ts:258` 只比查詢條件 | 只補測試 |
| FR-036（FR-A4）已收藏優先於已滿 | 已符合 | `domain/favorites.ts:54-57` | 只補測試 |
| FR-007（FR-A5）最近交流道絕對距離、等距取小、含系統與端點 | 已符合 | `domain/km.ts:64-75`（升冪、`d < bestD`）；候選＝`hw.interchanges`（R-2） | 只補測試；軸端點（FR-023）共用 `nearestInterchange` |
| FR-008（FR-A6）範圍含端點 | 已符合 | `domain/km.ts:54-56` | 只補測試 |
| FR-009（FR-A7）7 字元、多餘小數點、只有「.」未填 | 已符合 | `domain/km.ts:40-49` | 只補測試 |
| FR-004 紅框時機、各子模式獨立國道 | 已符合 | `HomeRouteView.vue:297,307`、`km.ts:87`、`stores/query.ts:48` | — |
| FR-004「改用路段查詢」不重置里程子模式 | **不符合** | `stores/query.ts:192-199` `resetForRouteQuery()` 呼叫 `resetKm()`（呼叫端 `stores/locate.ts:241`） | 移除 `resetKm()`，改註解與 `queryStore.spec.ts` |
| FR-005 超出範圍優先於起迄相同 | 已符合 | `km.ts:105-106` | 只補測試 |
| FR-037 已收藏 `aria-disabled`、儲存後焦點 | **不符合** | `RouteResultView.vue:268` 用 `:disabled`；`AppButton.vue:18` 原生 disabled → 儲存後焦點落 BODY | R-5 `ariaDisabled`；`us7.spec.ts:78,143,152,187,224` 改斷言 |
| FR-037 刪除後焦點落「新的第一筆」 | **部分符合** | `HomeRouteView.vue:171-178` `focusItem(index)`（同位置下一筆）；0 筆落標題已符合 | 改 `focusItem(0)` |
| FR-037 其餘（對話框焦點回開啟鈕、刪除確認初始焦點「取消」、改名全選、改名後回同列） | 已符合 | `AppDialog.vue:21,29,35`、`ConfirmDialog.vue:34`、`FavoriteNameDialog.vue:347-355` | 補 E2E |
| FR-038 收藏 schema 版本 | **部分符合** | 寫入已帶 `{version:1,items}`、key `freeway.favorites.v1`（`domain/favorites.ts:160`、`stores/favorites.ts:188`）；讀取不看版本、無遷移、無「版本高於現行」處置（`favorites.ts:139-158`） | data-model §5 |
| FR-025 其他看板訊息預設收合＋則數 | 不符合（屬〔變更〕） | `BoardMessageList.vue:19-33` 一律展開、無則數 | ui-contracts §3 |
| FR-026 事件卡展開跨自動／手動更新、篩選保留 | 已符合 | `useEventCards.ts` `retainIds`；手動重新整理不 reset | 補 E2E（手動） |
| FR-013 前方其他看板訊息隨距離增減 | 已符合（則數部分）；展開保留需隨 FR-025 新做 | `domain/ahead.ts:134-136` | — |
| 〔回歸〕AC-01、02、04～08、14、15、16～23、AC-P10～P16、US6 全部 | 0.2.0 已有對應 E2E／單元測試；版面相依斷言需改寫（R-8） | `e2e/us1～us7.spec.ts` | 斷言改寫，行為不改 |

**spec 用語（已修正）**：0.2.0 寫入即帶 `version:1`；spec FR-038、US7 情境 13 已於 plan 閘門前改為「第 1 版照常讀取；無版本欄位（手動或更早格式）才視為第 0 版」。測試含「0.2.0 實際格式原樣讀取」與「人工構造的無版本資料」兩種。

## R-7 對 001／002 既有行為的影響（逐列落到檔案）

| spec 影響表條目 | 現行實作（0.2.0） | 003 處置 |
|---|---|---|
| 001 FR-010 排序 | `domain/route.ts:256`（`CATS.indexOf … ‖ ord`）、`domain/categoryMeta.ts:47` | 卡片欄排序移入 `domain/vertical.ts`；`route.ts` 事件清單保留類別序供播報（FR-032）；前方 `domain/ahead.ts:126` 不變（002 R-07） |
| 001 FR-035 | `stores/query.ts:192-199`、`stores/locate.ts:241` | 移除 `resetKm()`（R-6） |
| 001 FR-054 | `stores/masterData.ts`、`RouteResultView.vue:104,200`、`AheadResultView.vue` | 結果頁主資料取不到依 FR-039／G-4：從未取得→錯誤狀態、重試同時重載主資料；已有結果沿用（data-model §4） |
| 001 FR-018 | `domain/format.ts:54 segmentsOf、:62 formatPosition`；`EventCard.vue:90 .ev-pos` 收合也顯示 | 格式不變；`EventCard` 依 `variant`（`beside`／`beyond`）與展開狀態決定是否顯示位置（FR-002） |
| 001 FR-003 分層 | `MileStrip.vue`（平面／高架兩列）、`domain/route.ts` 層別 | `LaneTrack` 子車道 `split`＋`OverlapLabel`（`elevatedRanges`，D-5）；窄螢幕雙向不標字（FR-018） |
| 001 FR-006 其他看板訊息 | `BoardMessageList.vue:19-33` | 改可收合、標題含則數、展開保留（FR-025） |
| 001 FR-038 定位失敗標示 | `AheadResultView.vue` `banners`、`StatusBanner.vue` | 與更新失敗、資料可能過舊同區同樣式、排最前（FR-029、G-2） |
| 001 FR-042 結果頁狀態 | `SkeletonLoader.vue`（結果頁載入中） | 改 `VerticalSkeleton`（FR-030、G-3）；狀態機不變 |
| 001 FR-021 雙向兩區 | `RouteResultView.vue:330 .zone`、`useEventCards.ts`（zone 高亮）、`domain/summary.ts:155` | 改單一縱向示意兩側卡片欄；`summary.ts` 不變（FR-032） |
| 001 FR-027 | `domain/km.ts:84`、`stores/query.ts:114`、`KmInput.vue`、`HomeRouteView.vue:88,294-307` | 已符合 FR-004，僅改 FR-035 那處 |
| 001 FR-028 | `domain/km.ts:64` | 不變；軸端點共用 |
| 001 FR-031、FR-032 | `BoardMessageList.vue`、`domain/ahead.ts:131-136` | `BoardMessageList` 改可收合、標題含則數；主區小標移方向小標列 |
| 001 FR-039 | `MileStrip.vue`、`StripSegment.vue`、`mileStripLayout.ts`、`domain/route.ts:134-279`（`StripTick`、`StripSegmentModel`）、`domain/ahead.ts:92,144-172` | 以 `VerticalMap` 系列元件＋`domain/vertical.ts` 取代；`MileStrip.vue`、`mileStripLayout.ts`、`StripTick` 刪除；`stripSegments()` 保留重用（各段取捨） |
| 001 FR-040 | `EventCard.vue`、`useEventCards.ts`、`eventDiff.ts` | `EventCard` 收合／展開內容改版、方向標籤、展開鈕只留 chevron |
| 001 FR-041、FR-044 | `domain/filter.ts:62-64`、`EmptyState.vue`、`RouteResultView.vue:6`、`CategoryTagBar.vue` | 空狀態文字改到 `DirectionBar`；全部取消只一組 `none-selected` |
| 001 FR-019 | `styles/tokens.css:150-157`、`tokens.ts BREAKPOINTS`、兩個結果 view CSS | 960 斷點沿用；`--ds-w-res-left` 改 320px（v7 值，R-10）；新增 360px 無橫捲驗證 |
| 001 FR-050～FR-053 | `domain/favorites.ts`、`stores/favorites.ts`、`FavoriteNameDialog.vue`、`FavoritesPanel.vue`、`AppDialog.vue`、`AppButton.vue`、`HomeRouteView.vue:140-185`、`RouteResultView.vue:204-280` | R-5、R-6、data-model §5 |
| 001 SC-007 | `e2e/compare.spec.ts:15`（指向 v3 screens、斷言 56 張）、`e2e/helpers/screens.ts`（v3 檔名） | 改指 v7、102 張（R-8） |
| 001 AC-P 系列 e2e | 見 R-8 | 斷言改寫 |
| 002 R-07 | `format.ts segmentsOf`、`route.ts:224 stripSegments`、`ahead.ts:49-56` | `stripSegments` 的各段取捨餵給 `verticalLayout`；插卡／摺疊依 G-1（data-model §3） |
| 002 R-03、R-07 vs S3-26 | 後端合併 | 不變（D-1） |

## R-8 既有測試改寫範圍（SC-007）

- **需改寫（依 v3 版面的斷言）**：
  - 橫向示意 `.lb`／`.seg`／標籤不重疊：`us1.spec.ts:74-77`、`us2.spec.ts:133-135,168`、`us3.spec.ts:53-54,78,123,271-285,335-353`、`us4.spec.ts:59-60`、`us5.spec.ts:26,67,69,177`。
  - 類別優先序排列：`us1.spec.ts:80-81,112,125`、`us4.spec.ts:57,125`、`us5.spec.ts:66,74,82,86`、`smoke.spec.ts:57`。
  - 雙向兩區 `.zone`：`us1.spec.ts:99-115`、`us3.spec.ts:271-285`、`us5.spec.ts:23,66-74,115-118`。
  - 區塊順序：`us1.spec.ts:62-69`、`us2.spec.ts:109-116`、`responsive.spec.ts:120-127,154`、`compare.spec.ts:38`。
  - 收藏 `toBeDisabled`：`us7.spec.ts:78,143,152,187,224` → `toHaveAttribute('aria-disabled','true')`。
  - 其他看板訊息預設收合（FR-025，補充 001 FR-006）：`us1.spec.ts:85-87`（標題 `heading`「其他看板訊息」→ `button.boards-h`「其他看板訊息（2）」，原文列需先展開再斷言，兩列逐字不變）、`us2.spec.ts:146`（先展開再斷言原文列，逐字不變）；`us1.spec.ts:114` 已含於雙向兩區。
  - 單元：`tests/unit/components/mileStrip.spec.ts`（刪除，改 `verticalMap.spec.ts`）、`segments.spec.ts`（保留 `stripSegments` 部分）、`eventCard.spec.ts`、`queryStore.spec.ts`（FR-035）、`favorites.spec.ts`（版本遷移）。
- **實作期補登（T080 稽核，2026-12-14）**：下列改寫皆落在 spec「對 001／002 的影響」表條目、斷言數未減、無降級，實作時未逐行列入本節，於此補登；逐列依據見 `e2e-rewrite-audit.md` §5、§5a：
  - `us7.spec.ts:38,280-281,302,337`；`us5.spec.ts:83,90,98-121,108,175-182`；`us3.spec.ts:124,186,232,245,317` 與 `us2.spec.ts:361,373`（banners 無標示時整區不輸出）；`us2.spec.ts:130-132,136,163,167,194,241,272,338,343,367,464`、`us1.spec.ts:150`、`us6.spec.ts:43,80,134`、`smoke.spec.ts:21,41,70,94`、`responsive.spec.ts:19-22,119`（區塊改址）；`us4.spec.ts:61-65`（端點展開後顯示）；`no-credentials.spec.ts:76,78,89`（區塊改址；:89 因 E18 2→3）。
  - 單元：`segments.spec.ts` US3-7a（AC-U4，T061）、`useEventCards.spec.ts`→`useResultUi.spec.ts`（改名、案例保留）、`route.spec.ts` 刻度改節點、`ahead.spec.ts:194-202`、`filter.spec.ts:79,81,121,126`（`aheadEmptyText` 移除）、`base.spec.ts` SkeletonLoader 案例移除；後端 `test_transport.py` 新增 J／K 測試。
- **不改**：後端測試斷言全部不改，只把 fixture 路徑顯式化——`FakeTdxTransport` 預設改讀 v7 後，以預設值建構的 `tests/unit/test_fake_tdx.py:22`、`:59` 與 `tests/integration/test_fixture_end_to_end.py:53` 改為顯式傳入 `fixtures/prototype-v3`（其期望值本即讀 v3 檔）；`test_transport.py:24` 維持預設（v7，情境 J／K 需要）；`test_events`、`test_interpret`、`test_summarize`、`differential/` 已顯式讀 v3，不動。前端 `summary／autoSpeak／filter／ahead（距離與取件）／locateMachine／resultMachine／updateCycle` 單元測試不改。
- **前端快照重產**：`api-snapshots` 改由 v7 重產（T006）後執行 `npm run test`，列出實際失敗案例逐案具名登記（預期 0 件），不做概括容許（SC-007）。
  - **實際登記（T006，2026-12-14）1 件**：`frontend/tests/unit/route.spec.ts`「routeView 國 5 南向 15–30K」— v7 新增 E18（國 5 南向 26K 障礙，S3-26 來源即為「障礙 1」），`counts.obstacle` 0→1、`visible` 序列加入 `obstacle`；斷言改為 v7 期望值，案例數與斷言數不變。
- **Prototype 並列比對**：`compare.spec.ts` 改指 `.specify/context/freeway-cms-web/v7/prototype/screens`；`helpers/screens.ts` 改為 v7 截圖索引 105 列扣除 S2-05（展示控制）、S3-40、S4-25（375px，只作 AC-P25～P28 對照）＝ **102 列**；`package.json` `e2e:compare` 檢查數改 102。

## R-9 Fixture（v7 假資料）

- **Decision**：新增 `fixtures/prototype-v7/`（`tools/extract_prototype_fixtures.mjs` 參數化版本：`--version v7`，驗 v7 sha256 `9d298e63…f401`），後端 `infrastructure/fake_tdx.py` `FIXTURE_DIR` 改指 v7，重產 `frontend/tests/fixtures/api-snapshots/`（`backend/tools/snapshot_api_fixtures.py`）。`fixtures/prototype-v3/` 保留不刪（0.2.0 可重現），僅 0.2.0 既有後端測試與 differential 讀取（`FakeTdxTransport` 預設改 v7，既有測試顯式傳 v3 路徑，R-8）；`backend/tools/snapshot_api_fixtures.py:73` manifest 的 `source` 字串改 v7。v7 端到端測試另開 `backend/tests/integration/test_fixture_v7_end_to_end.py`（獨立常數與 client，不動既有檔模組層級綁 v3 的 `FIX／EV／SCN`）。E18 原文不在 legacy differential（`legacy_expected.json`，綁 v3）涵蓋內，由該新檔承擔。
- **v7 與 v3 差異（實測）**：`HW`、`BOARDS`、`PRESET` 相同；`EV` 新增 **E18**（國 5 南向 26K 障礙「散落物」，來源看板南向 23.8K「國5南向26K 散落物 注意」）；`SCN` 新增情境 **J**（國 1 北向 106.4K，頭份，已通過 2 則）與 **K**（國 2 東向 9.2K，機場系統，已通過 1 則）。
- 情境 header `X-Fixture-Scenario` 允許值加 J、K（`transport/routers.py`、`e2e/helpers/fixture.ts ScenarioId`、`fake_tdx.py` scenario_boards 分組）。
- D-1（E14＋E15 合併）由後端判讀自然產生，不改 fixture。

## R-10 設計 token（設計系統模式 A：沿用 001 token，擴充 v7 新增）

取證：Prototype v7 `:root` 變數與 computed style（1440×900；`--lw／--aw` 另測 375×812）。v7 `:root` 色彩變數（`--bg`…`--c-wx`、深色值）與 001 `tokens.css` 組 P **逐一相同**，沿用不動。

### 沿用（對得到既有 token）

| v7 用途 | Prototype 值 | 對應 token |
|---|---|---|
| 車道底色 `.trk` | `--line` #d3dbe3、圓角 3px | `--line`、`--ds-radius-xs` |
| 軸線節點名 `.nlab b`／里程 `span` | `--accent`；14px bold／13px | `--accent`、`--ds-fs-body-sm`＋`--ds-fw-bold`、`--ds-fs-note` |
| 類別色段／色點 | `--c-acc`…`--c-wx`；壅塞字色 #2b1d00 | 組 P 類別色、`--ds-c-jam-ink`、`--ds-c-on-cat` |
| 方向小標列 `.dirbar` | surface、1px `--line`、圓角 12px、`--shadow` | `--surface`、`--line`、`--ds-radius-card`、`--shadow` |
| 方向小標 `b`／空狀態 `.dtx` | 16px bold／14px `--muted` | `--ds-fs-body`、`--ds-fs-body-sm`、`--muted` |
| 摺疊列 `.fold` | 1px dashed `--muted`、`--chip` 底、13px bold、min-height 44px | `--muted`、`--chip`、`--ds-fs-note`、`--ds-fw-bold` |
| 重疊標籤 `.ovl-l` | 11px、`--muted`、圓角 4px | `--ds-fs-xs`、`--muted`、`--ds-radius-sm` |
| 層別標籤 `.lyr`、方向標籤 `.dirtag`、面數 `.nb` | 12px；圓角 4px／10px；`--chip` | `--ds-fs-sm`、`--ds-radius-sm`、`--ds-radius-control`、`--chip` |
| 車輛標記 `.vcar` | `--accent` 底、`--btn-ink`、圓形 28px、`--shadow` | `--accent`、`--btn-ink`、`--ds-radius-round`、`--shadow` |
| 事件卡 `.ev`、展開鈕 `.ev-x` 44×44、距離 `.dist` | 同 001 | 既有 EventCard 樣式 |
| 新事件底色 | `@keyframes pop` 自 `--warn-bg` | `--ds-dur-new`、`--warn-bg` |
| 雙欄斷點 | 960px | `--ds-bp-wide` |

### 擴充（加入 `tokens.css`／`tokens.ts`，命名延續組 D `--ds-` 前綴；色彩類加入組 P 三處主題區塊）

| 新 token | 淺色／深色或值 | 用途（Prototype 來源） |
|---|---|---|
| `--hl-bg`（組 P，沿用 Prototype 原名） | #e3f0ff／#1d3a57 | 點色段後卡片高亮底（`.flash`） |
| `--ds-glow` | #ffe58a（深色同值） | 點色段時色段光暈（`@keyframes glow`；Prototype 為行內色碼，plan 命名） |
| `--ds-w-lane` | 40px；≥960px 64px | 車道欄寬（`--lw`） |
| `--ds-w-axis` | 66px；≥960px 120px | 中軸寬（`--aw`） |
| `--ds-h-node-min` | 40px | 節點列最小高（`.vr.nd`） |
| `--ds-h-interval-min` | 56px | 區間列最小高（`.vr.vi`） |
| `--ds-h-seg-min` | 12px | 色段最小高（`.vseg`） |
| `--ds-w-car` | 28px | 車輛標記 |
| `--ds-radius-fold` | 8px | 摺疊列 |
| `--ds-radius-bar` | 5px | 色段（非點）圓角 |

### 數值調整（對齊 v7，非偏離）

| token | 0.2.0 | v7 | 說明 |
|---|---|---|---|
| `--ds-w-res-left` | 440px | 320px | v7 `.res-grid` `grid-template-columns: 320px minmax(0,760px)`；左欄只剩標籤、播報、距離切換；回歸影響由 102 張並列比對（SC-003）覆蓋 |
| （新增）`--ds-w-res-right-max` | — | 760px | 右欄最大寬 |

模式 A 允許在既有 token 檔擴充新 token；既有 token 數值改為與 v7 Prototype 一致不算偏離，只有對不到 Prototype 才登記（spec 設計系統模式，analyze 2026-12-14）。點色段高亮與光暈持續時間取既有 `--ds-dur-flash`（1.8s）。

**偏離**：無（v7 樣式全部對得到既有或擴充 token；`check-no-hardcoded-colors.mjs` 規則不變，色碼只出現在 `tokens.css`）。

## R-11 文案與 Prototype 並列比對

- 逐字文案以 Playwright 讀 Prototype DOM 取得，列於 `contracts/ui-contracts.md`；FR-020 收合鈕名稱逐字為「**展開原文**」（`aria-label="'+(open?'收合原文':'展開原文')+'"`）。
- 並列比對 E2E：見 R-8；每列斷言 `data-region` 序列與逐字文案，像素差不判失敗。

## R-12 效能量測（SC-006）

- **通過條件**（自動化）：`frontend/e2e/perf.spec.ts`（chromium、1440×900、不節流、`vite build --mode test` 產物由 FastAPI 提供、`TDX_MODE=fixture`）：
  1. 先以 `request.get('/api/v1/highways/1/status')` 與 `/api/v1/highways` 暖快取（「命中共用快取」前提，沿用 001 SC-002 量法）。
  2. `page.goto('/route?hw=1&from=基隆端&to=高雄端')`；`page.waitForFunction` 等到 `[data-region="vertical-map"]` 內最後一個節點列（`[data-anc]` 最末者）存在且 `document.fonts.status==='loaded'`，回傳當下 `performance.now()`（以 navigation start 為 0）。
  3. 連跑 3 次取中位數，≤ 2000 ms 通過；結果寫入 `test-results/perf/sc006.json`（含瀏覽器版本）。
- **觀察項**（不擋驗收）：同頁以 Chrome DevTools Performance 錄製捲動 10 秒（或 `perf.spec.ts` 的 `@observe` 案例：`PerformanceObserver('longtask')` 記最長任務、`requestAnimationFrame` 計最低 1 秒 fps，`window.scrollBy` 每 16ms 捲 40px 至底再回頂）；記錄機器、瀏覽器版本、最長任務 ms、最低 fps；> 200ms 或 < 30fps 登記效能問題另議。
- **限制**：fixture 國 1 只有 22 個交流道；真實 TDX 約 70 個。部署後以真實資料再做一次觀察項（quickstart §7）。
