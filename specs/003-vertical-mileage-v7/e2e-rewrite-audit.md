# E2E／測試改寫稽核（T080，SC-007）

- 稽核日期：2026-12-14（Polish 第 3 批）
- 範圍：`git diff 0.2.0 -- frontend/e2e frontend/tests backend/tests`（含 working tree 未 commit 的 Polish 第 1、2 批變更）
- 依據：research.md R-8（行號以 research.md 的 R-8 小節為準）、spec.md「對 001／002 的影響」表（spec.md:468-494）、spec.md SC-007、各 story 實作／審查留下的改寫註解（測試檔內「0.2.0 <檔>:<行> →」標記）
- 方法：
  1. 逐檔統計 `expect`／`assert` 數（0.2.0 → 現況）與被刪除的斷言行（`-` 行含 `expect`／`assert`）。
  2. 逐一核對每個刪除行在新檔的對應斷言（多數有「0.2.0 <檔>:<行>」註解）。
  3. 檢查降級：`toHaveText`→`toContainText`（對每個新增的 `toContainText` 比對同一 hunk 的刪除行，0 件）、`toBeVisible` 取代逐字比對（0 件）、`expect` 數減少（只有已刪除的檔案，見下）。
- 判定代碼：**R-8**＝落在 R-8 具名行號；**影響表**＝落在 spec 影響表條目但 R-8 未逐行列出（「R-8 漏列」，需登記）；**T006**＝快照重產逐案登記；**T084**＝後端 fixture 路徑顯式化；**新增**＝只新增、不動既有斷言。

## 1. 統計

| 檔案 | 0.2.0 expect／assert | 現況 | 被刪斷言行 | 判定 |
|---|---|---|---|---|
| backend/tests/integration/test_fixture_end_to_end.py | 28 | 28 | 0 | T084 |
| backend/tests/unit/test_fake_tdx.py | 15 | 15 | 0 | T084 |
| backend/tests/integration/test_transport.py | 64 | 70 | 0 | 新增（T005 情境 J／K 2 個測試） |
| backend/tests/integration/test_fixture_v7_end_to_end.py | — | 24 | 0 | 新檔 |
| frontend/tests/unit/ahead.spec.ts | 82 | 83 | 5 | 影響表（R-8 漏列） |
| frontend/tests/unit/components/base.spec.ts | 52 | 59 | 2 | 影響表（R-8 漏列） |
| frontend/tests/unit/components/eventCard.spec.ts | 19 | 58 | 1 | R-8 |
| frontend/tests/unit/components/mileStrip.spec.ts | 9 | 刪檔 | 9 | R-8 |
| frontend/tests/unit/filter.spec.ts | 42 | 55 | 4 | 影響表（R-8 漏列） |
| frontend/tests/unit/queryStore.spec.ts | 36 | 61 | 1 | R-8 |
| frontend/tests/unit/route.spec.ts | 102 | 112 | 16 | T006（1 件）＋影響表（R-8 漏列） |
| frontend/tests/unit/segments.spec.ts | 30 | 31 | 3 | R-8 |
| frontend/tests/unit/useEventCards.spec.ts | 14 | 刪檔（改名） | 14 | 影響表（R-8 漏列；全數移至 useResultUi.spec.ts） |
| frontend/tests/unit/favorites.spec.ts、favoritesStore、km、locateMachine、stores、updateCycle | — | 增 | 0 | 新增 |
| frontend/e2e/compare.spec.ts | 7 | 9 | 2 | R-8 |
| frontend/e2e/helpers/screens.ts | 72 | 165 | 30 | R-8（v3 56 列索引整份換為 v7 102 列） |
| frontend/e2e/responsive.spec.ts | 26 | 42 | 5 | R-8 |
| frontend/e2e/smoke.spec.ts | 23 | 23 | 5 | R-8（:57）＋影響表（:21、:41、:70、:94） |
| frontend/e2e/us1.spec.ts | 74 | 113 | 17 | R-8 |
| frontend/e2e/us2.spec.ts | 151 | 262 | 17 | R-8＋影響表 |
| frontend/e2e/us3.spec.ts | 105 | 333 | 20 | R-8＋影響表 |
| frontend/e2e/us4.spec.ts | 65 | 190 | 8 | R-8＋影響表 |
| frontend/e2e/us5.spec.ts | 56 | 99 | 18 | R-8 |
| frontend/e2e/us6.spec.ts | 89 | 99 | 1 | 影響表（R-8 漏列） |
| frontend/e2e/us7.spec.ts | 145 | 306 | 8 | R-8＋影響表 |
| frontend/e2e/helpers/apiRoute.ts、fixture.ts | 0／3 | 0／3 | 0 | 測試基礎設施（teardown 錯誤忽略，不影響斷言） |

`expect` 數減少的只有兩個刪除檔（mileStrip.spec.ts、useEventCards.spec.ts），兩者的處置見 §3。

## 2. 後端

| 檔案:行 | 0.2.0 原內容 | 改後 | 依據 | 判定 |
|---|---|---|---|---|
| backend/tests/integration/test_fixture_end_to_end.py:52-55 | `FakeTdxTransport(include_late=…)` | `FakeTdxTransport(FIX, include_late=…)` | R-8「不改」段、影響表「0.2.0 後端測試」列 | 合規：只顯式化 v3 路徑，斷言未動 |
| backend/tests/unit/test_fake_tdx.py:17-23、:60 | `FakeTdxTransport()`、`HW` 讀 v3 | `V3` 常數＋`FakeTdxTransport(V3…)` | 同上 | 合規 |
| backend/tests/integration/test_transport.py:230-255 | — | 新增情境 J／K 接受／拒絕 2 個測試（T005） | R-8「`test_transport.py:24` 維持預設（v7，情境 J／K 需要）」 | 合規：只新增；T080 原文「只有 T084 的路徑顯式化與新增檔」——此為既有檔內新增測試，既有斷言未改，登記於此 |

## 3. 前端單元測試

| 檔案:行（0.2.0） | 0.2.0 原斷言 | 改後（現況） | 依據 | 判定 |
|---|---|---|---|---|
| tests/unit/components/mileStrip.spec.ts（整檔，9 個 expect） | ResizeObserver、標籤 top、點色段 emit select | 刪檔；`verticalMap.spec.ts:136-148` 點色段 emit select＋`.hl`、全檔 64 個 expect | R-8 單元「mileStrip.spec.ts（刪除，改 verticalMap.spec.ts）」；R-7 FR-039（MileStrip.vue 刪除） | 合規（元件移除；ResizeObserver／標籤 top 為橫向版面專屬，縱向示意不依量測寬度） |
| tests/unit/useEventCards.spec.ts（整檔，4 案例 14 expect） | 展開保留、flashKey 分區、fresh、bannerText | `useResultUi.spec.ts:30-84`「0.2.0 原案例」區塊 4 案例原樣保留（只把 `cards` 改名 `ui`，flashKey 案例加 `placeAt` 讓卡片在視窗外以維持 scrollIntoView 1 次的原斷言） | 影響表 001 FR-040（useEventCards 改版，R-7 FR-040 列）；T012 | **R-8 漏列**；不放寬（斷言逐條保留） |
| segments.spec.ts:62-70 | `zones[0].segments` part `[0,1]`、l／r 比例 | `items[].parts` 段序 `[[0,1]]`＋里程 `[15,17.5]`、`[26,29.5]` | R-8 單元 segments.spec.ts；002 R-07 | 合規（等價：比例 → 里程） |
| segments.spec.ts:94-97 US3-7a | `ahead(20,1)` 更前方＝JAM、6 | 先排除 E18 驗原意圖（JAM、6），再以完整 fixture 驗 AC-U4（E18、6） | T061；AC-U4；v7 E18 | 合規（斷言加嚴，原斷言保留於排除 E18 的資料） |
| segments.spec.ts:116-119 | segments part `[1]` | items parts 段序 `[1]` | R-8 | 合規 |
| eventCard.spec.ts:46 | `btn.text()` 含「收合原文」 | `aria-label` 為「收合原文」 | R-8 單元 eventCard.spec.ts；FR-020（展開鈕只留 chevron） | 合規（逐字比對改為 aria-label 逐字） |
| queryStore.spec.ts:113 | `resetForRouteQuery` 後 `q.km` 全清空 | 里程子模式不動（FR-004），另增 6 案例 | R-8 單元 queryStore.spec.ts（FR-035）；R-6 | 合規（行為依 003 FR-004 變更） |
| route.spec.ts:299-301 | 國 5 南向 15–30K：障礙 0、visible〔事故,壅塞〕 | 障礙 1、visible〔事故,障礙,壅塞〕 | **T006**（R-8「實際登記 1 件」） | 合規 |
| route.spec.ts:72-76、81-86、145、179、197-205、307-330 | 橫向刻度 `ticks`（名稱、f=0／1、起／迄）、色段 `l`／`r` | 縱向節點（`verticalLayout` rows，名稱、里程、fixed／end、sub「（近坪林）」）、`items[].parts` 里程、卡片 `ta`／`tb` | 影響表 001 FR-039（R-7：`StripTick` 刪除）、FR-016（間距不依公里比例，故 :324 坪林 f 比例無對應）、FR-023 | **R-8 漏列**；不放寬（每個原斷言皆有等價或更嚴的縱向斷言，註解逐行標原行號） |
| ahead.spec.ts:194-202 | `startKm`／`endKm`／`segments`／`l≈0.8`／10 公里刻度〔中和〕 | `axis.meKm`／`axis.endKm`／方向、`items`、段距 0.8、`verticalLayout` 節點〔中和〕 | 影響表 001 FR-039；T016 | **R-8 漏列**；不放寬 |
| filter.spec.ts:79、81 | `zones[i].segments` 類別 | `items` 依方向篩 | 影響表 001 FR-039 | **R-8 漏列**；等價 |
| filter.spec.ts:121、126 | `aheadEmptyText()`＝「前方 1 公里內，篩選的類別目前沒有狀況」／「未選擇任何類別」 | 函式移除（003 US5，無呼叫端）；文案改由方向小標列：本檔新增「direction bar sub」4 案例（`dirCells.sub` 逐字）＋`vertical.spec.ts` 前方四種情形；「未選擇任何類別」由 `us5.spec.ts:157、173、243、286` E2E 逐字守住 | 影響表 001 FR-041、FR-044（FR-024、FR-031） | **R-8 漏列**；不放寬（文案逐字斷言移到新輸出位置） |
| base.spec.ts:90-94 | SkeletonLoader `aria-busy`、`aria-label` 載入中 | 元件刪除；`verticalMap.spec.ts:242-245` VerticalSkeleton 同兩個斷言；E2E `us3.spec.ts:831-832` | 影響表 001 FR-042（R-7：改 VerticalSkeleton） | **R-8 漏列**；等價 |

前端快照重產（T006）造成的單元測試期望值差異：僅 route.spec.ts 國 5 南向 15–30K 1 件，已具名登記於 R-8；其餘單元測試差異皆為版面改版（影響表條目）造成的改寫或新增，非快照差異。

## 4. E2E

| 檔案:行（現況） | 0.2.0 原斷言（檔:行） | 改後 | 依據 | 判定 |
|---|---|---|---|---|
| compare.spec.ts:17、22-30 | v3 screens、56 張 | v7 screens、105 列扣 3＝102 張（`toHaveLength(105)`、`(102)`） | R-8「Prototype 並列比對」 | 合規 |
| helpers/screens.ts（全檔） | v3 56 列索引與各列斷言 | v7 102 列索引，每列區塊序列＋逐字文案 | R-8 同上；compare.spec.ts:38 區塊順序 | 合規（索引整份換版，非逐條改寫） |
| us1.spec.ts:92-117 | :61 events article 3；:62-73 區塊順序；:74-78 `.lb`／示意條文字；:79-81 卡片與 `.ev-pos` | vertical-map 卡 3；v7 區塊順序；方向小標列、`.nlab` 逐字、色段 aria；右欄卡、收合無 `.ev-pos`（位置於展開後逐字比對） | R-8 us1:62-69、74-77、80-81；FR-002 | 合規 |
| us1.spec.ts:126-131 | :86 heading「其他看板訊息」 | `button.boards-h`「其他看板訊息（2）」、展開後原文列逐字 | R-8 us1:85-87 | 合規 |
| us1.spec.ts:152-167 | :107-115 兩區 `.zone` | 方向小標列兩格、單一示意 mode d、左右車道色段逐字、左右欄卡逐字 | R-8 us1:99-115 | 合規 |
| us1.spec.ts:258-260 | :124-125 `.lyr` 順序 | 依上緣里程的層別順序 | R-8 us1:125（類別優先序） | 合規 |
| us1.spec.ts:286-289 | :150 events 文字「此範圍目前沒有狀況」 | 方向小標列 `.dtx` 逐字＋無卡 | 影響表 001 FR-041（FR-024） | **R-8 漏列**；等價 |
| us2.spec.ts:38 | `events` locator | `vmap`／`vcards` | 影響表 001 FR-039 | **R-8 漏列**；locator 改址 |
| us2.spec.ts:136-150 | :109-116 區塊順序 | v7 區塊順序 | R-8 us2:109-116 | 合規 |
| us2.spec.ts:156-183 | :130-132 前方距離在頁首；:133-135 `.lb`；:136 main-heading；:137-141 卡 | 前方距離在左欄（逐字 4 鍵、aria-pressed）；`.nlab` 兩端逐字、`.vcar`；方向小標列 sub；示意旁卡、展開後 `.ev-pos` 逐字 | R-8 us2:133-135；影響表 001 FR-031／FR-032（FR-012）、FR-019（FR-027） | 合規（:130-132、:136 為 R-8 漏列） |
| us2.spec.ts:184-187 | :146 other-messages li | 先展開再逐字 | R-8 us2:146 | 合規 |
| us2.spec.ts:205-215 | :163、:167 main-heading；:165 卡類別（原即 `toContainText`）；:168 `.lb` | 方向小標列 sub 逐字；`vcards` 類別（`toContainText` 沿用，未降級）；`.nlab` 逐字 | R-8 us2:168；影響表 FR-012 | 合規 |
| us2.spec.ts:242-244、415-417 | :194、:343 events 文字「前方 1 公里內沒有狀況」 | 方向小標列 `.dtx` 逐字＋`vcards` 0 | 影響表 001 FR-041（FR-024） | **R-8 漏列**；等價（加嚴） |
| us2.spec.ts:292、325、408、442、546 | :241、:272、:338、:367、:464 `events article .dist`／`.lyr` | `vcards` 同斷言逐字 | 影響表 001 FR-039 | **R-8 漏列**；locator 改址 |
| us2.spec.ts:435-436、451-452 | :361、:373 `banners toBeEmpty()` | `banners toHaveCount(0)`（無橫幅時整區不輸出） | 影響表 001 FR-038（FR-029、G-2；ui-contracts §4.1） | **R-8 漏列**；等價（區塊不存在即無內容） |
| us3.spec.ts:40-56 | :20-21 events locator | vertical-map `article.ev` | 影響表 001 FR-039 | **R-8 漏列**；locator 改址 |
| us3.spec.ts:117-130 | :53-54 `labelOverlaps(strip)` 讀 `.lb` | 傳入任意元素集合（節點標籤＋卡片） | R-8 us3:53-54 | 合規 |
| us3.spec.ts:172-213 | :78-85 `.seg`、`.ev-pos` 收合即顯示 | `.vseg` 右車道、收合 `.ev-pos` 0、展開後逐字；另加節點順序、`.hl`、3 則原文逐字 | R-8 us3:78；FR-002 | 合規（加嚴） |
| us3.spec.ts:238-241 | :123 `.seg` 2；:124 banners `toBeEmpty()` | `.vseg` 2；`banners getByRole('alert') toHaveCount(0)` | R-8 us3:123；影響表 FR-038 | 合規（:124 為 R-8 漏列，等價） |
| us3.spec.ts:305、352、367、508 | :186、:232、:245、:317 banners `toBeEmpty()` | `banners getByRole('alert') toHaveCount(0)` | 影響表 001 FR-038（FR-029、G-2） | **R-8 漏列**；等價：無標示時 banners 區不輸出（ui-contracts §3.1），斷言「無任何 alert」 |
| us3.spec.ts:397-416 | :271-285 390px 雙向兩區標籤不重疊、只高亮所屬區、`toBeInViewport` | 一張示意；左右欄各自與節點標籤不重疊；點左車道色段只左欄卡 flash 且 `toBeInViewport`、右欄 0 | R-8 us3:271-285 | 合規（`toBeInViewport` 保留） |
| us3.spec.ts:527-539 | :335-343 `.lb--me`「目前位置31.2K／32.0K」 | `.nlab` 第一個「目前位置約 31.2K／約 32.0K」逐字 | R-8 us3:335-353 | 合規 |
| us3.spec.ts:541-562 | :345-359 頁首 6 鍵、`.lb--me`、`.car svg`、`.seg` 點擊、main-heading | 頁首 2 鍵＋左欄距離 4 鍵（逐字、順序同）、`.vcar`、`.vseg`、方向小標列 sub | R-8 us3:335-353；影響表 FR-019（FR-027） | 合規 |
| us4.spec.ts:113-127 | :57 卡類別；:59-62 `.lb`、`.tk`、按鈕 3；:63-65 卡位置 `toContainText`（原即 contain） | 左欄類別（含 v7 E18）；`.nlab` 逐字「15K（近坪林）」「30K（近頭城）」、節點 2、`.vseg` 4；展開後 `toContainText` 同字串 | R-8 us4:57、59-60；FR-023；FR-002；v7 E18（T006 同因） | 合規（:61-65 為 R-8 漏列，等價） |
| us4.spec.ts:186-190 | :123-125 卡 2、類別〔事故,壅塞〕 | 卡 3、〔壅塞,事故,障礙〕 | R-8 us4:125；v7 E18 | 合規 |
| us5.spec.ts:31-41 | :23 `.zone`；:24-25 events；:26 `.seg` | 左右欄／車道／方向小標列格；vertical-map 卡；`.vseg` | R-8 us5:23、26 | 合規 |
| us5.spec.ts:107-114、119 | :66-69、:74 zone N／S 卡、`.seg`、文字 | 右欄卡逐字、右車道無 jam、左格 sub 逐字、左車道 0 | R-8 us5:66-74 | 合規 |
| us5.spec.ts:129-141、163 | :82 類別順序；:83、:90、:108 `segs toHaveCount(4／5／2)` | 依上緣順序逐字；色段件數以不重複 `data-id` 計（`segEvents` poll 4／5／2） | R-8 us5:82（類別序）；us5:83、90、108 為 R-8 漏列 | **R-8 漏列**（色段計數）；不放寬：一件跨多區間列會有多個 `.vseg`，以 data-id 去重後與原「每件一段」同義；每件段數另由 `vertical.spec.ts` 每件段數單元測試補強（Polish 修正輪） |
| us5.spec.ts:149-160 | :98-105 events 文字、全選 0、`p` 文案、點全選 | 方向小標列 sub、全頁「全選」0、none-selected `p` 逐字、點其中全選 | 影響表 001 FR-041、FR-044（FR-024、FR-031） | **R-8 漏列**；等價 |
| us5.spec.ts:167-177 | :111-121 每區各一組全選 | 單一 none-selected（數量 1、逐字、全選 1） | 影響表 001 FR-044（FR-031 取代） | **R-8 漏列**；行為依 003 變更 |
| us5.spec.ts:236-246 | :175-182 前方 events 文字、`.seg` 0、`p`、全選 | 方向小標列 sub 逐字、`.vseg` 0、none-selected | R-8 us5:177；影響表 FR-041、FR-044 | 合規 |
| us6.spec.ts:50、88-89、169-170 | :43 events card；:80 左欄〔category-tags,broadcast,mile-strip〕；:134 events 內全選 | vertical-map card；左欄〔category-tags,broadcast〕；none-selected 內全選 | 影響表 001 FR-039、FR-044 | **R-8 漏列**；等價 |
| us7.spec.ts:39-52 | :38 `RESULT_REGIONS`（含 banners、mile-strip、events） | v7 區塊序列（:79、:145 兩處整列比對沿用） | 影響表 001 FR-039（R-8 區塊順序未列 us7） | **R-8 漏列**；強度不變（整列 `toEqual`） |
| us7.spec.ts:92-94、169-171、206-208、245-247 | :78、:152、:187、:224 `toBeDisabled()` | `toHaveAttribute('aria-disabled','true')`＋`not.toHaveAttribute('disabled')` | R-8 us7:78、152、187、224 | 合規 |
| us7.spec.ts:159-160 | :143 `toBeDisabled()`（滿 10 筆未收藏） | 維持 `toBeDisabled()` | R-8 列 :143，但 FR-036／S3-39 該情境仍為原生不可按 | 合規（未改） |
| us7.spec.ts:303-304 | :280-281 刪除後焦點在「回家」（下一筆） | 焦點在「通勤」（新的第一筆） | 影響表 001 FR-050～053（FR-037 取代審查 R3） | **R-8 漏列**；行為依 003 變更 |
| us7.spec.ts:325-326、361-362 | :302、:337 events article 3 | vertical-map `article.ev` 3 | 影響表 001 FR-039 | **R-8 漏列**；locator 改址 |
| smoke.spec.ts:25-26 | :21 events 可見 | vertical-map 可見 | 影響表 001 FR-039 | **R-8 漏列**；等價 |
| smoke.spec.ts:46、78、103 | :41、:70、:94 events article | vertical-map `article.ev` | 影響表 001 FR-039 | **R-8 漏列**；locator 改址 |
| smoke.spec.ts:63-65 | :57 〔事故,壅塞〕 | 左欄〔壅塞,事故,障礙〕 | R-8 smoke:57；v7 E18 | 合規 |
| responsive.spec.ts:23-28 | :19-22 v3 Prototype、寬度〔420,960〕、S1-02 | v7、〔360,375,960,1440,1728〕、S1-03 | 影響表 001 FR-019（SC-005） | **R-8 漏列**；加嚴（寬度增加） |
| responsive.spec.ts:159-176 | :119 events 3；:120-127 區塊順序；:130 左欄 440 | vertical-map 3；v7 序列；左欄 320（R-10） | R-8 responsive:120-127；R-7 FR-019 列 | 合規（:119 locator 改址） |
| responsive.spec.ts:200-213 | :154 前方堆疊順序；:161 main-heading | v7 序列；方向小標列 sub 逐字 | R-8 responsive:154；影響表 FR-012 | 合規 |

## 5. R-8 漏列登記（建議回補 research.md R-8；本稽核不改設計文件）

以下改寫皆落在 spec 影響表條目，斷言數未減、無 `toHaveText`→`toContainText`／`toBeVisible` 降級，但 R-8 未逐行列出：

1. **us7.spec.ts** :38 `RESULT_REGIONS`；:302、:337 事件卡區塊名；:280-281 刪除後焦點（FR-037，取代 001 審查 R3）。
2. **us5.spec.ts** :83、:90、:108 色段件數改以不重複 `data-id` 計（每件段數由 `vertical.spec.ts` 單元測試補強）；:98-121、:175-182 空狀態／全選位置（FR-024、FR-031）。
3. **us3.spec.ts** :124、:186、:232、:245、:317 與 **us2.spec.ts** :361、:373 banners `toBeEmpty()` → `toHaveCount(0)`／`getByRole('alert') toHaveCount(0)`（FR-029、G-2：無標示時整區不輸出）。
4. **us2.spec.ts** :130-132、:136、:163、:167、:194、:241、:272、:338、:343、:367、:464；**us1.spec.ts** :150；**us6.spec.ts** :43、:80、:134；**smoke.spec.ts** :21、:41、:70、:94；**responsive.spec.ts** :19-22、:119：`events`／`mile-strip`／`main-heading` 區塊移除造成的 locator 改址或文字移位（FR-012、FR-024、FR-027、FR-039）。
5. **us4.spec.ts** :61-65：端點節點數與位置展開後才顯示（FR-002、FR-023）。
6. **segments.spec.ts** US3-7a（:94-97）：v7 E18 使原資料下同距離取件改為障礙優先；以排除 E18 驗原意圖＋完整 fixture 驗 AC-U4（T061）。R-8 已列 segments.spec.ts，但未說明此案例。
7. **route.spec.ts** 國 5 南向 15–30K（T006，R-8 已具名，列此僅為完整）。
8. 前端單元：**useEventCards.spec.ts → useResultUi.spec.ts**（4 案例原樣保留）、**route.spec.ts** 刻度改節點、**ahead.spec.ts** :194-202、**filter.spec.ts** :79、:81、:121、:126（`aheadEmptyText` 移除）、**base.spec.ts** SkeletonLoader 案例（移至 verticalMap.spec.ts:242）。T080 原文「前端單元測試差異只限 T006 逐案具名登記者」與 R-8 單元清單（已列 mileStrip／segments／eventCard／queryStore／favorites）不一致：上列 5 檔是版面改版（影響表 001 FR-039、FR-040、FR-041、FR-042）的必要改寫，非快照差異，建議於 R-8 單元清單補列。
9. 後端 **test_transport.py** 新增 T005 情境 J／K 2 個測試（既有檔內新增，既有斷言未動）。

## 5a. 未改寫而失效的 0.2.0 E2E（T081 發現）

`git diff 0.2.0` 只列出有改動的檔案。T081 全量回歸另外發現一個**完全沒改寫**的 0.2.0 檔案，仍依 v3 版面斷言，在 chromium 失敗：

| 檔案:行 | 0.2.0 原斷言（未改） | 現況結果 | 建議改寫（同其他檔慣例） | 判定 |
|---|---|---|---|---|
| frontend/e2e/no-credentials.spec.ts:76、:78 | `[data-region="events"] article` 數為 3 | 失敗（取得 0：v7 已移除 `events` 區塊） | `[data-region="vertical-map"] article.ev` 數為 3（影響表 001 FR-039） | **漏改寫**（R-8 未列；SC-007 不符） |
| frontend/e2e/no-credentials.spec.ts:89 | 國 5 南向 15–30K `events article` 數為 2 | :76 已先失敗，未執行到 | `vertical-map article.ev` 數為 3（v7 E18 障礙，同 us4.spec.ts:188 的處置） | **漏改寫** |

本批允許寫入的檔案不含 no-credentials.spec.ts，所以未修改，交回主對話處理。

**處置（主對話，2026-12-14）**：已改寫 `no-credentials.spec.ts:76、:78、:89` 為 `[data-region="vertical-map"] article.ev` 數 3（各標 0.2.0 原行號；:89 因 E18 2→3），chromium 2/2 通過；並回補 research.md R-8「實作期補登」。

## 6. 結論

- **放寬或刪除的斷言：0 件。** 被刪除的斷言行皆有對應的等價或更嚴的改寫（多數附「0.2.0 <檔>:<行>」註解）；兩個刪除檔（mileStrip.spec.ts、useEventCards.spec.ts）的元件已移除或改名，案例已移轉。
- 無 `toHaveText`→`toContainText` 降級（新增的 `toContainText` 在同 hunk 均無對應的 `toHaveText` 刪除行；us2:165、us4:63-65 原本即為 `toContainText`）。
- 後端既有斷言未改，只有 T084 路徑顯式化與新增測試／新檔。
- **不符 1 件（已處置）**：`no-credentials.spec.ts` 未改寫（§5a），在 chromium 失敗；主對話已改寫並通過。需補改寫（3 行，只換 locator 與件數，不放寬），並登記到 R-8。
- 不符 R-8「逐行列出」的改寫共 §5 9 類，皆落在影響表條目，判定為**登記不足，不是放寬**；已由主對話回補 research.md R-8「實作期補登」，並同步 T080 措辭。
