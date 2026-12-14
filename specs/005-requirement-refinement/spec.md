# Feature Specification: 需求釐清與修正（0.3.0 之後）

**Feature Branch**: `005-requirement-refinement`

**Created**: 2026-12-14

**Status**: Approved（2026-12-14 使用者核准 CR-01）

**Input**: User description: "退回其他看板訊息，另開變更規格"（「濱江街往建國高架封閉施工」不在國道 1 號上）

## 範圍與基準

- **基準**：tag `0.3.0`（commit a8edd52）的規格與實作，即 feature 001（`specs/001-freeway-road-status/`）加上 002（`specs/002-requirement-refinement/`）、003（`specs/003-vertical-mileage-v7/`）、004（`specs/004-requirement-refinement/`）。這些文件凍結於 0.3.0，不再修改；與本 feature 衝突處一律以本 feature 為準。004 因 tag 0.3.0 已封口（change-flow §2）。
- **收錄範圍**：0.3.0 之後經使用者實機回報或裁決的需求釐清與修正。
- **不收錄**：新功能（另開 feature）、不改變使用者可見行為的重構與部署調整。
- **流程**：精簡變更流程（sdd-harness `references/change-flow.md`）：登錄 → `sdd-spec-clarifier` 一致性檢核 → 使用者 review → 登錄 commit → 實作 → 驗收與審查 → 實作 commit。

## 編號慣例

變更 `CR-nn`、需求 `R-nn`、驗收情境 `CR-nn-n`，避免與基準的 FR／SC 混淆。引用基準條目一律加前綴，如 `001 FR-006`、`004 R-05`。

## 規格來源

| 簡稱 | 來源 | 權威範圍 |
|---|---|---|
| 001 | `specs/001-freeway-road-status/`（tag 0.3.0） | 判讀不出里程的訊息不成事件（FR-006） |
| 004 | `specs/004-requirement-refinement/`（tag 0.3.0） | 被撤回的別名規則（CR-03、CR-04） |
| RPT-1 | 使用者 2026-12-14 正式站實測（revision `00011-puc`）：國 1 南向汐止→三重顯示「施工封閉管制 平面 2 面看板／維護濱江街往建國高架封閉」於圓山 23.2K（截圖 `specs/005-requirement-refinement/evidence/2026-12-14-n1-s-binjiang-event.png`）。TDX 原始資料：兩面看板 `CMS-N1-S-18.250-M`、`CMS-N1-S-22.550-M` 皆為 RoadID `000010`「國道1號」平面主線，路段內湖→圓山 | CR-01 |
| REF-1 | 「濱江街往建國北路高架入口匝道」為台北市道路（濱江街 → 建國高架）匝道，因高公局「國道1號圓山交流道改善工程」封閉，不在國 1 主線上（自由時報 https://news.ltn.com.tw/news/life/paper/1781493 、聯合新聞網 https://udn.com/news/story/7266/9555124 ） | CR-01 |
| SA-1 | 使用者裁決 2026-12-14：「退回其他看板訊息，另開變更規格」 | CR-01 |
| DEC-n | 本檔「決策紀錄」第 n 項 | 細節規則 |

## 變更登錄總表

| ID | 標題 |
|---|---|
| CR-01 | 撤回別名施工定位：「濱江街往建國高架封閉施工」退回其他看板訊息 |

## User Scenarios & Testing *(mandatory)*

### CR-01 撤回別名施工定位（Priority: P1）

0.3.0 依 004 CR-03 以人工別名表把「濱江街」「建國高架」對應到國 1 圓山交流道，使「濱江街往建國高架封閉施工」成為國 1 南向圓山 23.2K 平面施工事件。實際上封閉的是台北市「濱江街往建國北路高架入口匝道」，不在國 1 主線上；畫面看起來像國道本身施工，會誤導只走國 1 的用路人。撤回別名機制（004 CR-03、CR-04），這類訊息回到 0.2.0 的行為：判讀不出里程，列「其他看板訊息」。`[RPT-1]` `[REF-1]` `[SA-1]`

**Why this priority**：正式站目前顯示不存在的國道施工事件。

**Independent Test**：以後端單元測試餵入兩則 live 原文與看板，檢查 `build_status` 不產生事件、訊息列於其他看板訊息。

**Acceptance Scenarios**:

1. **CR-01-1** **Given** 國 1 南向平面看板 22.55K 顯示「濱江街往建國高架封閉施工」、18.25K 顯示「施工維護 濱江街往建國高架封閉施工」 **When** 判讀 **Then** 不產生事件（兩則 `eventId` 為 null），兩則列於「其他看板訊息」。`[RPT-1]`
2. **CR-01-2** **Given** 0.3.0 中非別名路徑的訊息（含 004 CR-01 出口壅塞、CR-02 空括號） **When** 判讀與產生摘要 **Then** 與 0.3.0 相同。`[SA-1]`
3. **CR-01-3** **Given** 含「建國高架」且判讀得出里程的訊息，如「國1建國高架北向15K 事故」 **When** 產生摘要 **Then** 與 004 CR-03 之前（commit 14fe543）相同（「高架」照層別詞去除，摘要「建國」）。`[DEC-1]`

### Edge Cases

- 之後若出現真正在國道匝道上、需以周邊道路名稱定位的訊息，須重新登錄變更（別名機制已整體移除，不留空表）。（CR-01）
- live 上含別名字樣的字串只有這兩則（004 CR-04 驗收：430 個字串中 2 句），撤回後其他摘要不變。（CR-01）

## Requirements *(mandatory)*

- **R-01**（CR-01）：判讀不出里程、「甲至乙」區間或交流道地名的施工訊息 MUST 不成為事件、列於「其他看板訊息」，不論原文是否含周邊道路名稱（回到 001 FR-006；004 R-01 出口壅塞例外不受影響）；004 R-05、R-06、R-07 撤銷。`[SA-1]` `[DEC-1]`

### Key Entities

- **Where**（判讀結果，後端內部）：移除 004 CR-03 新增的 `place_alias`。
- **PlaceAlias**（004 CR-03 新增）：移除。

## 對基準的影響

| 基準條目 | 影響 | 來源 |
|---|---|---|
| 004 R-05、R-06（別名施工成事件、別名表） | 撤銷；001 FR-006 恢復為只剩 004 R-01（出口壅塞）一項例外 | CR-01 |
| 004 R-07（摘要保留別名原字） | 撤銷；摘要恢復 001 D-5 i 規則 | CR-01 |
| 004 DEC-9～DEC-12（別名表、別名層別、日期時間範圍、差分測試做法） | 撤銷 | CR-01 |
| 004「對基準的影響」中 CR-03／CR-04 列（001 FR-003 層別覆寫、001 data-model `Where`、001 SC-005 偏離 `event.place_alias`、D-5 i 摘要、StoryBoard 例外） | 恢復基準狀態；差分偏離 `event.place_alias` 移除 | CR-01 |
| 工作 StoryBoard v9 資料關聯「例外：施工封閉訊息…別名表…」（`storyboard.md:53`）、全域規則括號例外（`:214`） | 刪除；升 v10（`make-mockups/freeway-cms-web/storyboard.md`、`revisions.md`）；v9 變更紀錄列保留為歷史 | CR-01 |
| 004 Edge Cases 中 CR-03 三條（別名事件合併、北向看板、別名表人工維護）、Key Entities `PlaceAlias` | 撤銷 | CR-01 |
| 004 S-04（實機確認別名施工事件） | 撤銷，改由本 feature S-02 | CR-01 |
| 004 驗證紀錄 CR-03、CR-04 兩列與「Cloud Run 預覽 00010-nej」列 | 歷史紀錄，所驗行為自本 feature 起失效 | CR-01 |
| 004 影響表「上游 StoryBoard［SB 資料關聯 8］、US-04 規則 6／7 部分推翻」 | 只恢復 CR-03 部分；上游 SB 資料關聯 8 的出口壅塞仍依 004 CR-01 推翻 | CR-01 |

## 實作影響

| CR | 做法 | 程式 | 測試 | 回歸範圍 |
|---|---|---|---|---|
| CR-01 | 反向套用 004 CR-03、CR-04 的後端變更（`git diff 14fe543 1b9e4bc -- backend`，`git apply -R --check` 已確認無衝突；之後 backend 無其他變更）；另加回歸測試 | 刪除 `backend/app/domain/place_aliases.py`；`backend/app/domain/interpret.py`（別名分支、`_level` 收回內嵌）、`backend/app/domain/models.py`（`Where.place_alias`）、`backend/app/domain/events.py`（`_RE_DATETIME`、`has_datetime`、`is_alias_work`、`is_event_candidate` 別名條件）、`backend/app/domain/summarize.py`（別名前置選項與 `_replace`） | `backend/tests/unit/test_events.py`（移除 CR-03／CR-04 區段；新增 CR-01-1 回歸：兩則 live 原文不成事件）、`backend/tests/unit/test_interpret.py`、`backend/tests/unit/test_summarize.py`（移除 CR-04 案例；新增 CR-01-3 案例）、`backend/tests/differential/test_legacy_diff.py`（移除 `event.place_alias` 偏離、內嵌觸發與守門測試） | 001 事件判讀（US-01～US-04）、001 FR-003 層別判讀與 D-5 j 平面推定（`_level` 收回內嵌）、002 R-03～R-07 合併與 id、001 D-5 i 摘要與 US-06 播報、004 CR-01、CR-02；`uv run pytest`（unit、differential、integration、API 快照）、`ruff`；前端 `npm run test`（快照不變） |

## Success Criteria *(mandatory)*

- **S-01**：基準的既有自動化測試全數通過，差異僅限「對基準的影響」表所列。
- **S-02**：部署後正式站國 1 南向不再有圓山「濱江街往建國高架」施工事件，兩則訊息列於其他看板訊息（使用者實機確認）。

## 驗證紀錄

| 日期 | 範圍 | 結果 |
|---|---|---|
| 2026-12-14 | CR-01 驗收（sdd-feature-validator） | PASS：CR-01-1～3 共 3/3；live 國 1／2／3／5 以 0.3.0 與本版逐則比對，差異只有濱江街兩則（事件 `d61c20f908a9` 消失、eventId 改為 null），國 2／3／5 完全相同；產品碼與 14fe543 逐字相同；`uv run pytest` 485 passed、1 skipped；前端 682 passed |
| 2026-12-14 | CR-01 審查（sdd-code-reviewer） | APPROVE（MUST-FIX 0、SHOULD-FIX 1：StoryBoard／revisions v9、v10 列缺欄，已補） |
| 2026-12-14 | 部署（0.3.1，revision `tw-freeway-cms-00013-ruq`，tag `v031`） | 預覽與正式站（0.3.0）live 逐則比對：國 1 只少事件 `d61c20f908a9`，國 2／3／5 相同；切換 100% 正式流量後健康檢查 ok、首頁 200、無錯誤日誌 |
| 2026-12-14 | 正式站實機確認（S-02） | 使用者確認：國 1 南向不再有圓山「濱江街往建國高架」施工事件，兩則訊息列於其他看板訊息 |

## 決策紀錄

| # | 日期 | 議題 | 決定 | 決策者 | 理由與否決的替代方案 |
|---|---|---|---|---|---|
| 1 | 2026-12-14 | 撤回做法 | (A) 整體移除別名機制（反向套用 004 CR-03、CR-04 後端變更），不保留空表 | 使用者（退回其他看板訊息；C3 核准移除機制） | 唯一實例證實是市區匝道，別名定位的前提不成立。(B) 保留機制、清空表：`summarize` 在 import 時就把別名編進 regex，仍要改程式結構；且 R-05 路徑、日期時間 regex、差分偏離只剩測試注入才會觸發，增加審查負擔。(A) 反向套用無衝突、風險低；代價是日後要用別名需重做 |
| 2 | 2026-12-14 | 檔案數 | 後端 9 檔＋storyboard、revisions、spec＝12 檔，`.sdd-workflow.json` 屬流程狀態不計 | 主對話 | 精簡流程上限以單筆變更的產品與規格檔計 |
