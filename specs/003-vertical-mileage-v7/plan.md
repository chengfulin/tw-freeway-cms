# Implementation Plan: 需求來源升版 v7（縱向里程示意與相關規則）

**Branch**: `003-vertical-mileage-v7` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/003-vertical-mileage-v7/spec.md`（規格來源：StoryBoard v7 ＋ Prototype v7，`.specify/context/freeway-cms-web/v7/`；使用者輸入「根據 handoff v7 實作」）

## Summary

以 tag 0.2.0（001＋002）為基準，把結果頁的橫向示意條改為**縱向里程示意**：固定地理方位（國 1／3／5 上北下南、左南右北；國 2 上東下西、左西右東）、雙向共用一張示意、無事件交流道摺疊、事件卡插在色段上緣所在區間並放在所屬車道外側、方向小標列承載空狀態、前方模式加車輛標記。另含里程欄紅框重置規則修正、收藏焦點與 `aria-disabled`、收藏 schema 版本遷移、其他看板訊息收合、960px 雙欄版面與視野維持。

技術做法：**後端與 API 不變**（research R-2：主資料已含系統交流道與端點，事件已帶層別與各段）；前端以 domain 純函式 `verticalLayout()` 產生列模型（比照 Prototype `vmapHTML` 演算法，多段卡依 G-1），CSS Grid 原生繪製，不引入圖表或虛擬捲動套件；視野維持以顯式錨點補償；fixture 升 v7；E2E 加 axe 無障礙檢查。

## Technical Context

**Language/Version**: 後端 Python 3.12；前端 TypeScript 5.9（Node 22 LTS 建置）

**Primary Dependencies**: 沿用 0.2.0：後端 FastAPI、uvicorn、httpx、pydantic v2；前端 Vue 3.5（`<script setup>`）、Vite 7、Pinia、Vue Router；無元件庫。**新增**：`@axe-core/playwright`（devDependency，僅 E2E；SC-008）

**Storage**: 無資料庫；後端記憶體快取（不變）；瀏覽器 `localStorage` `freeway.favorites.v1`（`{version:1, items}`，新增版本判定與遷移，data-model §5）

**Testing**: 沿用 0.2.0：pytest＋hypothesis；Vitest＋VTU＋fast-check（新增 `domain/vertical.ts` 性質測試）；Playwright（chromium 1440×900 全量、`@smoke` 跨瀏覽器；新增 `a11y.spec.ts`、`scroll-anchor.spec.ts`、`perf.spec.ts`；`compare.spec.ts` 改 v7 102 張）

**Target Platform**: GCP Cloud Run asia-east1 單映像（不變）；近 2 版 iOS Safari、Android Chrome、桌機 Chrome；寬度 360px 至任意桌機（HO Q14）

**Project Type**: web application（`backend/`＋`frontend/`）

**Performance Goals**: 國 1 全線結果頁首次載入 ≤ 2 秒（命中快取，SC-006）；捲動最長任務 ≤ 200ms、fps ≥ 30 為觀察項；不虛擬化（FR-028）

**Constraints**: 視野變動 ≤ 24px（FR-022）；WCAG 2.1 AA 無 critical／serious 自動化違規（SC-008）；色碼只在 `tokens.css`（設計系統模式 A）；0.2.0 測試除影響表所列斷言外全數通過（SC-007）

**Scale/Scope**: 前端改版：7 個 user story、39 FR、105 張來源截圖（並列比對 102 張）；後端只換 fixture

**已確認的技術選型**（2026-12-14，經決策確認，主對話轉達）：沿用 0.2.0 技術棧與 001 偏離 C-1～C-6；縱向示意原生 HTML＋CSS Grid 自繪（新 `domain/vertical.ts`；`MileStrip.vue`、`mileStripLayout.ts` 刪除，`stripSegments()` 重用；圖示沿用 `AppIcon` SVG sprite，research R-3、R-7）；FR-022 以顯式錨點補償為主、`overflow-anchor` 輔助；SC-008 新增 `@axe-core/playwright`；後端原則不改（已查證，R-2）；設計系統模式 A。無 NEEDS CLARIFICATION。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

導入階段 1：§CP-1～§CP-6 為合併條件（MUST）；FE／API／DEP／TR 為【參考】。

| 條款 | 設計落點 | Phase 0 前 | Phase 1 後 |
|---|---|---|---|
| §CP-1 可追溯 | spec FR／AC 錨定 SB／P／HO；ui-contracts 逐畫面對照 S<n>→路由→US→截圖；影響表逐列落到檔案（research R-7）；偏離只引 D-ID／G-ID | PASS | PASS |
| §CP-2 機密不入版控 | 無新機密；TDX 金鑰仍僅後端環境變數 | PASS | PASS |
| §CP-3 設定外部化 | 無新環境設定；版面常數為 design token，業務常數（摺疊門檻 3、視野容許 24px）屬規格常數，置於 domain | PASS | PASS |
| §CP-4 核心邏輯有測試 | `verticalLayout`（排序、插卡、相鄰、摺疊、截斷、方向）＋fast-check 性質；收藏遷移；`useScrollAnchor`；FR-004 表單規則；AC-U1～U5 單元 | PASS | PASS |
| §CP-5 審查 | PR 連結 spec，人為核准（流程面） | PASS | PASS |
| §CP-6 例外可追蹤 | 沿用 001 C-1～C-6；本 feature 無新偏離（Complexity Tracking） | PASS | PASS |
| §FE-1～§FE-7【參考】 | 分層不變（components／views／stores／services／domain）；禁 `v-html`；§FE-6 可用性：WCAG 2.1 AA、44px 點擊範圍、`aria-disabled`、色段 `aria-label`；§FE-7 Vitest＋VTU＋Playwright | 符合 | 符合 |
| §API-1～§API-9【參考】 | API 不變 | 符合 | 符合 |
| §TR-3【參考】相依安全 | 新增 devDependency 經 `package-lock.json` 鎖定、不進 production bundle | 符合 | 符合 |
| §DEP【參考】 | 不變（C-2、C-3） | 偏離已記 | 偏離已記 |

**Gate 結果**：無 MUST 違反，通過。

## Project Structure

### Documentation (this feature)

```text
specs/003-vertical-mileage-v7/
├── plan.md              # 本檔
├── research.md          # Phase 0：選型、API 查證、版面演算法、捲動補償、無障礙、0.2.0 符合度、影響分析、fixture、設計 token、效能量法
├── data-model.md        # Phase 1：縱軸方向、VerticalView、展開狀態、收藏版本遷移、表單規則
├── quickstart.md        # Phase 1：驗證指令、手動走查、SC 量測方法
├── contracts/
│   └── ui-contracts.md  # 畫面對照、元件對照、區塊順序、逐字文案、偏離引用（API 契約沿用 specs/002 contracts/openapi.yaml，無變更）
└── tasks.md             # Phase 2（/speckit-tasks 產出）
```

### Source Code (repository root)

只列 003 變動處；其餘結構同 001 plan。

```text
backend/
├── app/infrastructure/fake_tdx.py      # FIXTURE_DIR（預設）→ fixtures/prototype-v7；情境 J、K
├── app/transport/routers.py            # X-Fixture-Scenario 允許值加 J、K（測試專用）
├── tools/snapshot_api_fixtures.py      # 重產 Vitest 快照（含情境 J、K；manifest source 字串改 v7）
└── tests/
    ├── unit/test_fake_tdx.py、integration/test_fixture_end_to_end.py   # FakeTdxTransport 顯式傳 v3 路徑（斷言不改）
    ├── integration/test_fixture_v7_end_to_end.py                       # 新：v7 端到端（E18、D-1、情境 J／K）
    └── integration/test_transport.py                                   # J、K 允許值（維持預設 v7）

fixtures/prototype-v7/                  # 新：v7 假資料（E18、SCN J/K）；app／e2e 預設讀取
fixtures/prototype-v3/                  # 保留：僅 0.2.0 既有後端測試與 differential 讀取
tools/extract_prototype_fixtures.mjs    # 參數化版本（--version v3|v7），各自驗 sha256

frontend/
├── package.json                        # + @axe-core/playwright（dev）；e2e:compare 檢查數 102
├── src/
│   ├── domain/
│   │   ├── vertical.ts                 # 新：verticalLayout()、tOf／sideOf／arrowOf、相鄰與摺疊、卡片欄排序
│   │   ├── route.ts                    # 移除 StripTick 等橫向型別；輸出 lanes／items 供 vertical.ts
│   │   ├── ahead.ts                    # 同上；距離、主範圍、更前方取件不變（002 R-07）
│   │   ├── filter.ts                   # 空狀態文案搬到方向小標列判斷
│   │   ├── favorites.ts                # 版本判定與 MIGRATIONS（FR-038）
│   │   ├── km.ts                       # nearestInterchange 供軸端點共用；FR-005～009 如測試揭露不符才改
│   │   ├── eventDiff.ts                # fresh 傳入 verticalLayout（S3-27）
│   │   └── summary.ts                  # 只確認不讀卡片欄順序（FR-032）
│   ├── composables/
│   │   ├── useResultUi.ts              # 原 useEventCards.ts，擴充為結果頁展開狀態（卡片、foldOpen、boardsOpen）；PR #4 review 後改名
│   │   └── useScrollAnchor.ts          # 新：錨點 capture／restore（FR-022）
│   ├── components/
│   │   ├── VerticalMap.vue、VerticalNodeRow.vue、VerticalIntervalRow.vue、LaneTrack.vue、
│   │   │   FoldRow.vue、CarMarker.vue、OverlapLabel.vue、DirectionBar.vue、VerticalSkeleton.vue   # 新
│   │   ├── StripSegment.vue、EventCard.vue、BoardMessageList.vue、AppButton.vue、EmptyState.vue   # 改
│   │   ├── DistanceSegmented.vue、CategoryTagBar.vue、BroadcastBar.vue、StatusBanner.vue          # 改位置／用法（左欄、banners）
│   │   ├── KmInput.vue                                                                          # FR-005～009 如測試揭露不符才改
│   │   ├── SkeletonLoader.vue                                                                   # 結果頁用法改 VerticalSkeleton
│   │   └── MileStrip.vue、mileStripLayout.ts                                                    # 刪除
│   ├── stores/query.ts                 # resetForRouteQuery 不再 resetKm（FR-004）
│   ├── stores/locate.ts                # resetForRouteQuery 呼叫端註解同步
│   ├── stores/result.ts、masterData.ts # 主資料取不到（FR-039、G-4；masterData.reload）
│   ├── stores/favorites.ts             # 讀取改用 parseFavoritesVersioned（FR-038）
│   ├── views/RouteResultView.vue、AheadResultView.vue、HomeRouteView.vue   # 版面改版、焦點（FR-037）
│   └── styles/tokens.css、tokens.ts    # 擴充 token（research R-10）
├── tests/unit/                         # vertical.spec.ts、verticalMap.spec.ts、scrollAnchor.spec.ts、favoritesMigration.spec.ts…
└── e2e/
    ├── us1～us7.spec.ts                # 斷言改寫（research R-8）＋v7 新情境
    ├── a11y.spec.ts、scroll-anchor.spec.ts、perf.spec.ts   # 新
    ├── responsive.spec.ts              # 360／375／960／1440／1728
    ├── compare.spec.ts、helpers/screens.ts                 # 改指 v7、102 列
    └── helpers/fixture.ts              # ScenarioId 加 J、K
```

**Structure Decision**：沿用 0.2.0 雙目錄 web application；本 feature 以前端為主，後端只換 fixture 與測試情境值。

## 前端設計（依 Prototype v7）

- **設計系統模式**：A（沿用 001 token），spec 規格來源段已記；v7 色彩變數與 001 組 P 逐一相同；新增車道、軸線、摺疊列、車輛標記、高亮等 token（research R-10），`--ds-w-res-left` 對齊 v7 為 320px；模式 A 允許擴充新 token，數值改為與 v7 Prototype 一致不算偏離，**無偏離**。320px 對未變更畫面的回歸影響由 102 張並列比對（SC-003）覆蓋。點色段的卡片高亮與色段光暈持續時間取既有 token `--ds-dur-flash`（1.8s），e2e 只斷言 class 出現。`check-no-hardcoded-colors.mjs` 規則不變。
- **UI 契約**：[contracts/ui-contracts.md](./contracts/ui-contracts.md)：畫面對照、元件對照、區塊順序（`data-region`）、逐字文案（含 FR-020 收合鈕名稱「**展開原文**」／展開後「收合原文」）、偏離引用 D-1～D-3、D-5、G-1～G-5。
- **版面演算法**：data-model §2～§3；Prototype `vmapHTML` 取證見 research R-3。
- **假資料**：`fixtures/prototype-v7/` 經後端 `TDX_MODE=fixture` 為唯一基礎資料；頁面只經 `apiClient`／stores 取用（沿用 001 R-11）。
- **Prototype 並列比對 E2E**：`compare.spec.ts` 依 v7 截圖索引重現 102 個狀態，輸出同名截圖到 `test-results/compare/`，DOM 斷言區塊順序與逐字文案（research R-8、R-11）。

## 對 001／002 的影響與 0.2.0 符合度（摘要）

詳表見 research R-6（逐條判定）、R-7（影響表逐列落到檔案）、R-8（測試改寫範圍）。

- **0.2.0 已符合、只補測試**：FR-A1～A7（FR-033～FR-036、FR-007～FR-009）、FR-004 紅框時機與子模式各自國道、FR-005、FR-026（卡片展開跨更新）、FR-013 則數隨距離、FR-037 中對話框焦點回開啟鈕／刪除確認初始焦點／改名全選與回同列，以及 spec 所有〔回歸〕驗收（既有 E2E 涵蓋，僅版面相依斷言改寫）。
- **0.2.0 不符合、需修**：FR-004「改用路段查詢」會清空里程子模式（`stores/query.ts:192-199`）；FR-037「已收藏」用原生 `disabled`（焦點落 BODY）、刪除後焦點落同位置而非第一筆；FR-038 讀取不看版本；FR-025 其他看板訊息不可收合。
- **改版取代**：001 FR-010（排序）、FR-018（顯示時機）、FR-021、FR-031／032、FR-039／040／041、FR-044、FR-019 斷點細節；002 R-07 套用到縱向示意（G-1）。

## 測試對照（必列項）

| 對象 | 層級 | 測試內容 |
|---|---|---|
| FR-001、FR-019、AC-U3 卡片欄排序與插卡 | 單元＋fast-check（`vertical.ts`） | 兩欄各自 `(ta, 類別, 層別)` 非遞減；每件只出現一次；插在 `ta` 所在區間；截斷後上緣 |
| FR-014、FR-010、AC-09、AC-11 方位 | 單元＋E2E | 國 2 里程由下往上；國 1 北向前方往上、車輛標記右車道 |
| FR-017、G-1、G-5 摺疊與相鄰 | 單元＋fast-check＋E2E（S3-14、S3-17、S3-18） | 端點／前方兩端點／相鄰不摺；逐段相鄰；≥3 才摺；依篩選後事件；展開不回摺；跨更新／篩選／切距離保留，重新查詢重設（AC-U2） |
| G-1 多段卡 | 單元＋E2E（國 5 南向 30／15、16–28K、0–54.2K） | 一張卡、插在最上方畫出段、截斷段、段間可摺 |
| FR-022、SC-004 視野 | 單元（`useScrollAnchor` with jsdom 假 rect）＋E2E（quickstart §5.3） | ≤ 24px，且 scrollY 確有補償 |
| FR-004 表單 | 單元（`queryStore`）＋E2E（AC-P1～AC-P9） | 「改用路段查詢」不動里程子模式；換國道與修改查詢重置 |
| FR-037 焦點 | E2E（AC-P18～AC-P24） | `aria-disabled`、無 `disabled`、焦點不落 BODY、刪除後落第一筆 |
| FR-038 收藏版本 | 單元 | 無版本陣列／物件 → 遷移並回寫；version 1 原樣；version 2、非整數 → 0 筆；部分毀損只丟壞筆；不拋錯 |
| FR-025、FR-013 其他看板訊息 | 元件＋E2E（S3-05、S4-19、S4-20） | 預設收合、則數、展開保留、0 則後再出現沿用 |
| FR-039、G-4 主資料取不到 | 元件（FakeApi）＋E2E（`page.route` 使 `/api/v1/highways` 失敗） | 從未取得→錯誤、重試同時重載；已有結果沿用並標示更新失敗 |
| SC-006 | E2E `perf.spec.ts` | quickstart §5.4 |
| SC-008 | E2E `a11y.spec.ts` | quickstart §5.5 |
| AC-U1、AC-U4、AC-U5 | 單元（`updateCycle`、`filter.nearestBeyond`、`EventCard`） | 60 秒自動更新後重新計時；距離相同取類別優先；更前方合併卡「n 面看板」 |

## Complexity Tracking

> 本 feature 無新的憲章偏離；沿用 001 plan C-1～C-6（純 Vue SPA 非 Nuxt、Cloud Run 主部署、FastAPI 提供靜態檔、hypothesis、記憶體快取單實例、與舊工具行為差異）。新增 `@axe-core/playwright` 為測試期依賴，非偏離。

## 需使用者裁決

1. ~~國 1 平面／高架重疊範圍~~ **已決（plan 閘門 2026-12-14）：以 API 為準，spec 已登記 D-5**。原文：**國 1 平面／高架重疊範圍（建議登記 D-5）**：Prototype v7 寫死 13.0–71.0K（標籤「平面／高架重疊（13.0–71.0K）」，S3-13「13.0K 起拆成平面｜高架子道」）；API `elevatedRanges` 由真實高架折線推得（fixture 11.7–69.3K），0.2.0 前方重疊註記（001 FR-060）已用 API 值。**建議**：依 001 D-14 同一原則以 API 為準，於 spec 偏離登記新增 D-5（類別：來源矛盾／資料權威；驗收影響：spec US3 情境 15、AC-P27 相關文字與 S3-13～S3-15、S4-12～S4-15 版面比對的重疊範圍文字差異核准；回寫來源：是）。ui-contracts 已改為直接引用 D-5。
2. ~~spec 用語修正~~：已於 plan 閘門前修正 spec（FR-038、US7 情境 13 改為「0.2.0 為第 1 版照常讀；無版本欄位才視為第 0 版」），不再需要裁決。plan 處置不變（research R-6、data-model §5）。

## 已知風險

- **真實資料規模**：fixture 國 1 只有 22 個交流道，真實 TDX 約 70 個；SC-006 自動化只在 fixture 上量。部署後須以真實資料做觀察項（quickstart §5.4），若超門檻登記另議。
- **e2e 改寫量大**：us1～us7、responsive、compare 有大量依 v3 版面的斷言（research R-8），改寫時需避免順手放寬〔回歸〕斷言；SC-007 要求差異僅限影響表條目。
- **錨點補償的邊界**：錨點列本身被摺疊或移除時以備援錨點補償，極端情況（整段被摺）可能超過 24px；以 E2E 覆蓋 S3-14（取消壅塞產生摺疊）情境。
- **Safari 行為**：`overflow-anchor` 無效、`scrollBy` 時序與 Chromium 不同；`@smoke` webkit 子集需含一個 SC-004 案例。
- **版面比對規模**：102 張逐一重現，`helpers/screens.ts` 需重寫；v7 截圖中名稱、里程與 TDX 不同處依 001 D-14 核准。
