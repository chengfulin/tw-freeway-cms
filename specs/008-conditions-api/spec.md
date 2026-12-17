# Feature Specification: 路段路況查詢 API（供 agent skill 使用）

**Feature Branch**: `008-conditions-api`

**Created**: 2026-12-17

**Status**: Approved（2026-12-17 spec review 與 clarify review 閘門通過）

**Input**: User description: "新增 `/api/v1/conditions` 路段查詢端點，供 `tw-freeway-cms` agent skill 改接；前後端維持同一個 Cloud Run 服務"

> Input 為最初的需求描述；路徑後來改為 `/api/agent/v1/conditions`（DEC-8）。

## 範圍與基準

- **基準**：tag `0.4.2` 的規格與實作，即 feature 001～007。這些文件凍結不改；衝突處以本 feature 為準，見「對基準的影響」。
- **本 feature 規定的內容**：一組給 agent 或命令列直接呼叫的新端點（agent 群組，`/api/agent/v1`），包含 `conditions`（查一段路的路況）與 `places`（交流道與里程互查），以及它們的參數、回應與錯誤格式。
- **不在範圍**：
  - 網頁使用的既有四個端點（web 群組，`/api/v1`）與網頁的行為，全部維持原樣。
  - `tw-freeway-cms` skill 的改寫。它在另一個 repo，於 agent 群組部署後進行，交接事項見「後續：skill 改接」。
  - 登入、API 金鑰、呼叫配額、開放其他網域的瀏覽器呼叫（CORS）。
  - 前後端拆分部署（DEC-1）。

## 編號慣例

需求 `FR-nnn`、成功標準 `SC-nnn`、決策 `DEC-n` 皆屬 008 自身；引用其他 feature 一律加前綴，如 `001 FR-004`。

## 規格來源

本 feature 沒有 StoryBoard 或 Prototype，不涉及畫面。

| 簡稱 | 來源 | 權威範圍 |
|---|---|---|
| SA-1 | 使用者 2026-12-17：評估 skill 改接後端 API，需有助於 Agent 理解，並有對應的 request／response 格式；同意開 008 起草。同日補充：skill 與本專案都會開源，skill 不寫死 API 伺服器位置；網頁與 skill 用的 API 路徑分成兩群，服務可以共用，日後可有不同的權限控管 | 目的與範圍 |
| SA-2 | 使用者 2026-12-17：目前部署環境只有個人少量測試使用 | 規模假設 |
| SKILL | `chengfulin/skills` 的 `skills/tw-freeway-cms`（commit `6ad45f6`）：`SKILL.md` 與 `scripts/` | 參數解析、範圍篩選、分段與輸出欄位的現行行為 |
| HIST | 2026-12-14 整日歷史資料（720 個快照），以 `backend/tools/tdx_history.py fetch` 取得 | 本檔的實測數字與 SC-001～SC-002 的驗證資料 |
| BASE | `specs/001`～`specs/007`（tag `0.4.2`） | 判讀規則、快取、錯誤格式、資料來源標示 |

## Clarifications

### Session 2026-12-17

- Q: 查詢範圍有一端超出國道端點時怎麼處理？ → A: 截到端點，`query.km` 回報實際範圍；起迄皆超出，或中心點超出，才報錯（DEC-5）
- Q: 現行 skill 的 `places`（里程與交流道互查）改接後怎麼處理？ → A: 在 agent 群組新增 `places` 端點（DEC-6；原答案為查既有 `/highways`，分群後改變）
- Q: 網頁與 skill 是否共用同一組 API 路徑？ → A: 分成兩群：網頁維持 `/api/v1`，skill 用 `/api/agent/v1`，各有契約與版本，底層服務共用（DEC-8）
- Q: skill 如何知道要查哪個 API 伺服器？ → A: 由使用者指定，不寫死（DEC-2，取代原決定）
- 依現行 skill 的行為或實測決定，未另行提問：
  - 「相接」指端點相同；有間隔就分開（FR-010）。
  - `near`、方向、看板訊息的排列順序，以及無方向看板的列入規則（FR-008、FR-009、FR-011、FR-013）。
  - 里程的完整格式；參數組合錯誤要列出的欄位（FR-003、FR-015）。
  - 不設單次查詢範圍上限：HIST 中整條國道的回應最大 9,514 字元，可以接受；契約說明建議分段查詢（SC-002）。
  - 日誌限制涵蓋網頁伺服器的存取日誌：實測現行啟動方式會印出含查詢參數與來源 IP 的網址（FR-017）。

## 背景

skill 目前自行向 TDX 取資料，並維護一份移植自本服務的判讀程式。兩份規則要手動保持一致，使用者也必須自備 TDX 金鑰。`[SA-1]`

既有的 `GET /highways/{highway}/status` 是為網頁設計的，Agent 直接使用有三個問題（HIST 每 10 個快照取 1 個，共 72 個）：

| 問題 | 實測 |
|---|---|
| 一次回傳整條國道，太占 Agent 的 context | 國 3 中位數 22,340 字元，最大 38,209 |
| 同一交流道區間內不相連的路段併為一件，摘要只取其中一則 | 2,046 件事件中有 157 件（約 8%）含多段，且原文都不只一種。例：國 5 的 45–50K 外線施工與 51–53K 內側封閉併為一件，摘要為「外線請小心駕駛」 |
| 查詢範圍、交流道名稱對里程、資料是否過舊，都由前端計算 | API 沒有對應欄位 |

## User Scenarios & Testing *(mandatory)*

本 feature 的使用者是 **Agent**：它把人的問句轉成一次查詢，再用回應組成口語回答。

### User Story 1 - 以里程範圍查一段路（Priority: P1）

使用者問「國 3 33K 到 35K 有沒有塞車」。Agent 帶國道與起迄里程查詢，只拿到這段路的事件與看板訊息，每件事件的里程與描述互相對得上。`[SA-1][SKILL]`

**Why this priority**：這是 skill 的核心用途，單獨完成即可取代現有腳本的主要功能。

**Independent Test**：以固定資料查一段有多件事件的路，確認只回範圍內的事件、不相連的路段分開列、原文屬於該段。

**Acceptance Scenarios**:

1. **US1-1** **Given** 國 5 南向有 45–50K 外線施工與 51–53K 內側封閉 **When** 查詢國 5、40 到 53、南向 **Then** `events` 有兩件 `work`，里程分別為 45→50 與 51→53，「內側封閉」的原文只出現在後者。`[HIST]`
2. **US1-2** **Given** 同一資料 **When** 查詢國 5、0 到 30、南向 **Then** 回應不含上述兩件事件。
3. **US1-3** **Given** 北向 108→107K 有一件施工 **When** 起迄寫成 107 到 108 或 108 到 107 **Then** 兩者結果相同，`query.km` 皆為 `[107, 108]`。
4. **US1-4** **Given** 只給里程、沒給方向 **When** 查詢 **Then** 回傳兩個方向，`query.directions` 列出實際查的方向。
5. **US1-5** **Given** 某事件的方向為雙向或無法判定 **When** 指定單一方向查詢 **Then** 該事件仍列入，`direction` 為 `null`。
6. **US1-6** **Given** 一面看板設在 30K，內容是「某入口封閉」，該入口里程為 34K **When** 查詢 33 到 35 **Then** 這則訊息列在 `messages`，`placeKm` 為 34、`boardKm` 含 30。
7. **US1-7** **Given** 範圍內沒有任何事件與訊息 **When** 查詢 **Then** 回 200，`events` 與 `messages` 為空陣列。
8. **US1-8** **Given** 範圍內有一件施工與兩件壅塞 **When** 查單一方向 **Then** 壅塞在施工之前；兩件壅塞在北向由里程大到小、南向由小到大排列。
9. **US1-9** **Given** 同一件事件有 6 則不同的原文 **When** 查詢 **Then** `texts` 為 5 則，涵蓋範圍最大的在第一則，`boards` 仍計入全部看板。
10. **US1-10** **Given** 同方向的施工里程為 45–50K 與 50–53K **When** 查詢 **Then** 併為一件 45→53；若後者為 50.1–53K 則分開為兩件。

---

### User Story 2 - 以交流道名稱查詢（Priority: P1）

使用者問「汐止到林口」「台中附近」，不知道里程，也未必說出是哪條國道。Agent 直接帶名稱查詢，由服務換算里程並推定方向。`[SKILL]`

**Why this priority**：多數人記得交流道而不是里程；缺了這項，Agent 得先多查一次主資料。

**Independent Test**：只以交流道名稱查詢，確認國道、方向、里程都正確填入 `query`。

**Acceptance Scenarios**:

1. **US2-1** **Given** 「汐止」與「林口」只有國 1 同時具備 **When** 查詢汐止到林口、不指定國道 **Then** `query.highway` 為 `1`，`query.directions` 為 `["S"]`，`query.km` 為 `[10.5, 41.5]`。
2. **US2-2** **Given** 同上 **When** 起迄對調 **Then** `query.directions` 為 `["N"]`，`query.km` 不變。
3. **US2-3** **Given** 同上 **When** 另外指定查雙向 **Then** 回傳兩個方向。
4. **US2-4** **Given** 一端是「林口」（只有國 1 有）、另一端是里程 50 **When** 查詢，不論有沒有指定國 1 **Then** 查詢成功，`query.highway` 為 `1`，且回傳兩個方向（不推定方向）。
5. **US2-5** **Given** 國 1 台中位於 178.6K **When** 以「台中」為中心、半徑 5 公里查國 1 **Then** `query.km` 為 `[173.6, 183.6]`，回傳兩個方向。
6. **US2-6** **Given** 名稱寫成「臺中」「台中交流道」 **When** 查詢 **Then** 與「台中」結果相同。
7. **US2-7** **Given** 國 5 的里程為 0–54.3 **When** 查國 5 南向 50 到 60 **Then** 回 200，`query.km` 為 `[50, 54.3]`。
8. **US2-8** **Given** 里程寫成 `33.5`、`33.5K`、`33.5 k`、`33K+500` **When** 查詢 **Then** 四者結果相同。

---

### User Story 3 - 參數有誤時能自行修正（Priority: P2）

Agent 給了不存在、有歧義或超出範圍的參數時，從錯誤回應就能知道該怎麼改，或該拿什麼問題去問使用者。`[SA-1][SKILL]`

**Why this priority**：沒有這項仍可查詢，但 Agent 會猜參數或反覆嘗試。

**Independent Test**：逐一送出下列錯誤參數，只看回應內容就能組出正確的下一次查詢。

**Acceptance Scenarios**:

1. **US3-1** **Given** 「新竹系統」在國 1 與國 3 都有 **When** 以它為中心查詢、不指定國道 **Then** 回 400 `HIGHWAY_REQUIRED`，`details.candidates` 列出各國道符合的名稱。
2. **US3-2** **Given** 只給里程、沒給國道 **When** 查詢 **Then** 回 400 `HIGHWAY_REQUIRED`。
3. **US3-3** **Given** 國 1 有「中壢轉接一」「中壢轉接二」 **When** 查國 1「中壢轉接」 **Then** 回 400 `PLACE_AMBIGUOUS`，`details.candidates` 為這兩個名稱。
4. **US3-4** **Given** 「大溪」只在國 3 **When** 查國 1「大溪」 **Then** 回 400 `PLACE_NOT_FOUND`，`details.places` 指出它在國 3。
5. **US3-5** **Given** 國 5 的里程為 0–54.3 **When** 以 60 為中心查國 5，或查國 5 的 60 到 70 **Then** 回 400 `KM_OUT_OF_RANGE`，`details.km` 為 60（起迄皆超出時取 `from` 的里程），`details.range` 為 `[0, 54.3]`。
6. **US3-6** **Given** 國 2 只有東西向 **When** 指定 `N` **Then** 回 400 `INVALID_ARGUMENT`，`details.allowed` 為 `["W", "E"]`。
7. **US3-7** **Given** 參數名稱拼錯（如 `radius`） **When** 查詢 **Then** 回 400 `INVALID_ARGUMENT`，`details.fields` 指出該名稱，不會忽略後照常回應。
8. **US3-8** **Given** 「坪林」只在國 5、「林口」只在國 1 **When** 查坪林到林口、不指定國道 **Then** 回 400 `PLACE_NOT_FOUND`，`details.places` 分別列出兩者所在的國道。
9. **US3-9** **Given** 同時給錯方向與名稱（國 2、`N`、不存在的名稱） **When** 查詢 **Then** 只回方向的錯誤（依 Edge Cases 的檢查順序）。
10. **US3-10** **Given** 下列任一參數組合 **When** 查詢 **Then** 回 400 `INVALID_ARGUMENT`，`details.fields` 依序為：只有 `from` → `["to"]`；只有 `to` → `["from"]`；三者皆無（不論有無 `radiusKm`） → `["from","to","at"]`；`at` 與 `from`、`to` 任一併用 → `at` 加上併用者，如 `["at","from"]`；`radiusKm` 與 `from`、`to` 併用 → `["radiusKm"]`。
11. **US3-11** **Given** 下列任一不合法的值 **When** 查詢 **Then** 回 400 `INVALID_ARGUMENT`，`details.fields` 為該參數：`highway=4`、`radiusKm=0`、`radiusKm=abc`、空的 `from`、超過 20 字的 `to`、重複的 `from`、`from=-5`、`from=33-35`。

---

### User Story 4 - 分辨資料是否可信（Priority: P2）

TDX 異常時，Agent 能分辨「資料過舊」與「完全查不到」，不會把查不到說成沒有狀況。`[SKILL][BASE]`

**Why this priority**：影響回答是否誠實；正常情況下不會觸發。

**Independent Test**：模擬上游失敗（有舊快取、無舊快取）與資料時間過舊，確認回應可區分三種情況。

**Acceptance Scenarios**:

1. **US4-1** **Given** 資料時間為 11 分鐘前 **When** 查詢 **Then** 回 200，`data.stale` 為 `true`，`data.time` 為該資料時間。
2. **US4-2** **Given** TDX 取數失敗但有舊快取 **When** 查詢 **Then** 回 200，`data.stale` 為 `true`。
3. **US4-3** **Given** TDX 取數失敗且從未取得資料 **When** 查詢 **Then** 回 503 `UPSTREAM_UNAVAILABLE`，不回空的 `events`。
4. **US4-4** **Given** 任何成功回應 **When** 讀取 `data.source` **Then** 值為「交通部運輸資料流通服務平臺（TDX）」。`[BASE 007 R-01]`
5. **US4-5** **Given** 快取仍有效 **When** 連續查詢 `conditions` 與 web 群組的 `/status` **Then** 不會再向 TDX 取數，且兩者合計計入同一個速率限制。
6. **US4-6** **Given** 帶有里程與名稱的查詢 **When** 以正式的啟動方式執行服務並檢視其全部輸出（含網頁伺服器的存取日誌） **Then** 找不到這些參數值。

### User Story 5 - 交流道與里程互查（Priority: P3）

使用者問「國 3 33K 是哪裡」「關西服務區在幾 K」，或 Agent 需要確認名稱時，不必查路況就能得到答案。`[SKILL]`

**Why this priority**：使用次數少，而且 `conditions` 的回應已附上附近的交流道；保留它是為了不失去現行 skill 的功能。

**Independent Test**：只呼叫 `places`，以名稱與里程各查一次，確認結果與現行 skill 的 `places` 相同。

**Acceptance Scenarios**:

1. **US5-1** **Given** 「新竹系統」在國 1 與國 3 都有 **When** 以名稱「新竹系統」查詢、不指定國道 **Then** `places` 有兩筆，分別為國 1 的 99.4K 與國 3 的 100.8K。
2. **US5-2** **Given** 「關西」與「關西服務區」都在國 3 **When** 以名稱「關西」查詢 **Then** 兩筆都列出。
3. **US5-3** **Given** 國 3 的 33K 前後有交流道 **When** 以國 3、33K 查詢 **Then** `places` 依里程列出前一個與後一個，不含服務區與轉接道。
4. **US5-4** **Given** 沒有名稱符合 **When** 查詢 **Then** 回 200，`places` 為空陣列。
5. **US5-5** **Given** 只給里程、沒給國道 **When** 查詢 **Then** 回 400 `HIGHWAY_REQUIRED`；名稱與里程同時給或都沒給則回 `INVALID_ARGUMENT`。

### Edge Cases

- 事件或查詢範圍只碰到端點（事件 33→35K、查 35 到 40）：視為在範圍內。
- 起迄相同（里程或名稱）：查該點，回傳兩個方向，除非另外指定。
- 查詢範圍（起迄或中心點加半徑）有一部分超出國道端點：截到端點，不報錯。起迄皆超出，或中心點本身超出，回 `KM_OUT_OF_RANGE`。
- 服務區、休息站、系統交流道的名稱也可以查，例如「關西服務區」；它們不會作為 `near` 的位置標示（沿用 002 CR-02）。
- 沒有任何一條國道同時具備起迄兩個名稱：回 `PLACE_NOT_FOUND`，逐一列出各名稱所在的國道。
- 看板談的是別條道路（如台 61）：列在 `messages`，`aboutRoad` 為該道路名稱；談別條國道的不列（沿用 001 D-6）。
- 參數檢查順序固定，一次只回一種錯誤：參數組合 → 國道 → 方向 → 名稱 → 里程範圍。

## Requirements *(mandatory)*

### Functional Requirements

**查詢條件**（來源：`[SKILL tw_freeway_cms.py]` 的 `resolve_query`、`resolve_road`、`find_place`）

- **FR-001**：系統 MUST 提供唯讀查詢 `GET /api/agent/v1/conditions`，一次查詢涵蓋一條國道的一段連續里程。格式以 `contracts/openapi.yaml` 為準。（US1）
- **FR-002**：範圍 MUST 恰以下列一種方式指定，其他組合回 `INVALID_ARGUMENT`：起（`from`）加迄（`to`）；或中心點（`at`）加選填的半徑（`radiusKm`，有限的正數，預設 3 公里）。`radiusKm` 只能與 `at` 併用。（US1、US2）
- **FR-003**：`from`、`to`、`at` MUST 同時接受里程與交流道名稱。里程的格式為非負數字，可帶小數、結尾可加 `K`（大小寫皆可，前面可有空白），或 `33K+500` 這種公里加公尺的寫法。以數字或正負號開頭但不合格式的，MUST 回 `INVALID_ARGUMENT`，不當成名稱；其餘為名稱。（US1、US2、US3）
- **FR-004**：名稱比對 MUST 依序為：完全相同；去掉結尾「交流道」「端」後相同；名稱包含輸入文字且唯一。「臺」視同「台」。（US2、US3）
- **FR-005**：`highway` MAY 省略，條件是至少有一端是名稱，且只有一條國道具備所給的全部名稱（另一端可以是里程）。省略時，只給里程或有多條國道符合 MUST 回 `HIGHWAY_REQUIRED`；沒有任何國道符合 MUST 回 `PLACE_NOT_FOUND`。（US2、US3）
- **FR-006**：方向 MUST 依下列規則決定，並將結果寫入 `query.directions`：有指定 `direction` 時照指定（`both` 為雙向）；未指定時，起迄皆為名稱且里程不同，依起迄順序推定；其餘為雙向。（US1、US2）
- **FR-007**：不認得的參數名稱、重複的參數、空字串或超過 20 字的值 MUST 回 `INVALID_ARGUMENT`，不得忽略。此規則適用 agent 群組的所有端點，不適用 web 群組。（US3、US5）

**回應內容**（來源：`[SKILL tw_freeway_cms.py]` 的 `select`、`event_out`、`cmd_query`；`[SKILL boards.py]` 的 `build_events`、`near_places`）

- **FR-008**：`query` MUST 回報實際採用的國道、方向、由小到大的起迄里程，以及起迄各自最近的交流道（順序與 `query.km` 相同，相同時只列一個）。雙向時 `directions` 的順序為里程遞減的方向在前。目的是讓 Agent 能向使用者確認查的是哪一段。（US1、US2）
- **FR-009**：`events` MUST 只含里程與查詢範圍有交集、方向相符的事件；方向為 `null` 的事件一律視為相符。範圍有一部分超出國道端點時，MUST 截到端點後查詢。（US1、US2）
- **FR-010**：同類別、國道、方向、層別的訊息，只有里程重疊或端點相同時才 MUST 併為一件；有任何間隔的路段 MUST 分開列，每件的原文只來自該段。類別、里程、方向、層別的判讀沿用既有規則，不得另寫一份。（US1）
- **FR-011**：每件事件 MUST 提供類別、方向、層別、依行進方向排列的起迄里程、起迄各自最近的交流道（順序與 `kmFrom`、`kmTo` 相同，相同時只列一個）、顯示該事件的看板數，以及去除重複後的看板原文（最多 5 則，涵蓋範圍大的在前）。不提供摘要，以免遺漏各則原文的差異。（US1）
- **FR-012**：`events` MUST 依類別重要性（事故、障礙、壅塞、施工、天候）排序，同類別再依里程：單查里程遞減的方向時由大到小，其餘由小到大。（US1）
- **FR-013**：`messages` MUST 只含五類訊息中未成為事件、且不是談別條國道的看板訊息。文字能對應到本國道某地點時以該地點里程判斷是否在範圍內並填入 `placeKm`，否則以看板位置判斷。類別、看板方向、文字都相同者併為一筆，列出所有看板里程。沒有方向資料的看板在單向查詢時也列入。排序規則與 FR-012 相同：先依類別，再依第一個看板里程；`boardKm` 內部也依同一里程順序。（US1）
- **FR-014**：`data` MUST 含資料時間、是否過舊、資料來源名稱。資料時間距今超過 10 分鐘，或本次取數失敗而沿用舊資料時，`stale` 為 `true`。（US4）

**交流道與里程互查**（來源：`[SKILL tw_freeway_cms.py]` 的 `cmd_places`）

- **FR-019**：系統 MUST 提供唯讀查詢 `GET /api/agent/v1/places`，條件恰為下列一種：`name`（可加 `highway` 限定國道），列出名稱包含該文字的所有地點，含服務區與轉接道；或 `highway` 加 `km`，列出該里程的前一個（里程小於或等於）與後一個交流道，不含服務區與轉接道，端點外側沒有時只列一個。`name` 的「臺」「交流道」處理與 FR-004 相同，`km` 的格式與 FR-003 相同，超出國道範圍回 `KM_OUT_OF_RANGE`。每筆含國道、名稱、里程，依國道、里程排序，並附資料來源名稱。（US5）

**錯誤與營運**（來源：`[BASE]` 001 的錯誤格式、快取與速率限制；`[SA-1]`）

- **FR-015**：錯誤 MUST 沿用既有的 `{code, message, details}` 格式。參數錯誤一律回 400，`message` 為可直接轉述的中文，`details` 帶有足以修正參數的資訊（欄位見 `contracts/openapi.yaml`）。參數組合錯誤時，`details.fields` 列出缺少的或互相衝突的參數（US3-10）。（US3）
- **FR-016**：agent 群組 MUST 與 web 群組共用快取與速率限制，不得使 TDX 取數次數增加；回應 MUST NOT 被中途快取。（US4）
- **FR-017**：agent 群組 MUST NOT 接收座標；服務自身輸出的任何日誌，包含網頁伺服器的存取日誌，MUST NOT 含查詢參數。雲端平台自行產生的請求日誌不在此限。（US4、DEC-3）
- **FR-018**：API MUST 依使用者分成兩群，各有自己的路徑、契約檔與版本（DEC-8）：web 群組 `/api/v1` 的既有四個端點、參數與回應維持不變，現行契約仍是 002；agent 群組 `/api/agent/v1` 以本 feature 的契約為準。同一版本內只可新增欄位或端點，移除欄位或改變語意時該群組另開版本，不影響另一群。
- **FR-020**：兩群的請求與回應格式 MUST 各自定義，任一群不得以另一群的格式為基礎；取數、快取、看板判讀與交流道主資料 MUST 共用同一份。（DEC-8）
- **FR-021**：存取控制與速率限制 MUST 能以群組為單位分別設定。本 feature 不啟用任何差異，兩群都維持免登入與現行的合計限制。（DEC-8）

### Key Entities

- **查詢條件**：國道、方向、起迄里程；由使用者的里程或名稱換算而來。
- **路段事件**：一段連續里程上的同類狀況，附看板原文。與網頁的事件（可含多段、有固定 ID）不同，沒有 ID。
- **看板訊息**：未能成為事件的原文，附看板位置，以及（可判讀時）文字所指的地點。

## 對基準的影響

| 基準條目 | 影響 | 來源 |
|---|---|---|
| 002 `contracts/openapi.yaml` | 不變，仍是 web 群組的現行契約。agent 群組另立 `specs/008-conditions-api/contracts/openapi.yaml` | FR-018 |
| 001 research R-5（後端只回整條國道，由前端取範圍） | 擴充：網頁維持原做法；新端點由後端取範圍 | FR-009 |
| 001 research R-5（座標不送後端） | 維持；但新端點會收到查詢里程，見 DEC-3 | FR-017 |
| 002 CR-03（同交流道區間合併） | 網頁維持；新端點只合併重疊或相接的路段 | FR-010 |
| 契約測試：端點集合、參數集合 | 改為兩群分別對照各自的契約；兩群都禁止座標類參數 | FR-017、FR-018 |
| 容器的啟動方式（`Dockerfile`） | 現行的網頁伺服器會把完整網址與來源 IP 印到日誌，須關閉或改為不含查詢參數；既有的每請求一行 JSON 日誌不變 | FR-017 |
| `AGENTS.md`、`README.md` 的端點表與「改 `/api/v1` 回應」指引 | 加入 agent 群組，並註明兩群各自的契約檔 | FR-018 |

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**：以 HIST 全部快照、四條國道逐段比對，新端點與現行 skill 列出的事件與訊息一致，差異為 0；比對只用國道範圍內的查詢，因為超出端點時的處理是刻意不同（DEC-5）。
- **SC-002**：以 HIST 全部快照、每 20 公里一段查雙向，95% 的回應不超過 1,500 字元，最大不超過 3,000 字元。以不含多餘空白與換行的 JSON 計算（試算：各國道的 95 百分位最高為 1,190，最大 2,522）。
- **SC-003**：US3 的每一種錯誤都能只憑該次回應修正：把 `details` 中的候選名稱、國道、可用值或範圍端點代回原查詢後，下一次回 200。兩種情況例外，只需確認 `message` 含有缺少的條件或衝突的名稱：只給里程、沒給國道時含「國道」；起迄名稱不在同一條國道時含兩個名稱。
- **SC-004**：服務已啟動且有快取時，95% 的查詢在 1 秒內得到回應。
- **SC-005**：web 群組的契約檔、回應快照與前端測試沒有任何變動。
- **SC-006**：以 HIST 同日的交流道主資料，逐一用全部名稱與每一整數公里查 `places`，結果與現行 skill 一致，差異為 0。

## 後續：skill 改接（不在本 feature 實作）

agent 群組部署後，在 `chengfulin/skills` 進行：

1. `SKILL.md` 以 `curl` 查詢，附請求與回應範例。伺服器位置由使用者指定，不寫死也不提供預設值：使用者在對話或專案指示中給的優先，其次是環境變數 `TW_FREEWAY_CMS_API_URL`（服務根網址，不含路徑）；都沒有時請使用者提供，並指引自行部署本專案的方式，不改用其他來源回答（DEC-2）。
2. 刪除判讀、取數、靜態資料等腳本與 TDX 金鑰設定。
3. 單獨問「某交流道在幾 K」時，改查 `/api/agent/v1/places`（DEC-6）。skill 只呼叫 agent 群組。
4. 保留現有「回答」規則，包含資料來源標示、`stale` 與「沒有事件不等於順暢」。

## Assumptions

- 兩個專案都會開源，由各使用者自行部署並使用自己的 TDX 金鑰；維護者的服務目前只有本人少量使用。既有的每 IP 每分鐘限制與單一執行個體已足夠。`[SA-2]`
- 閒置後的第一次查詢需等服務啟動（2026-12-17 在正式站測得約 5 秒），可以接受。
- 呼叫端不是瀏覽器，不需要 CORS。
- 一次只查一條國道；跨國道的行程由 Agent 分次查詢。

## 決策紀錄

| # | 日期 | 議題 | 決定 | 決策者 | 理由與否決的替代方案 |
|---|---|---|---|---|---|
| 1 | 2026-12-17 | 是否拆分前後端部署 | 不拆，維持單一 Cloud Run 服務 | 使用者同意建議 | Agent 呼叫不受 CORS 限制，現有公開 API 即可用。拆分後冷啟動與記憶體快取的限制不變，卻要多維護 CORS 與兩套部署 |
| 2 | 2026-12-17 | skill 如何取得服務網址 | 由使用者指定，`SKILL.md` 與本 repo 的範例都不寫死（同日取代原決定「直接寫進 `SKILL.md`」） | 使用者 | 兩個專案都會開源，寫死會讓所有人的查詢都打到維護者的服務，用掉其 TDX 額度與雲端費用。代價是每個環境要設定一次 |
| 3 | 2026-12-17 | 使用者問「我前面有沒有塞車」時，skill 以其目前里程為起點查詢，該里程會出現在網址參數 | 接受，採 GET | 使用者（spec review） | 里程精度低、不含身分，且各使用者查的是自己部署的服務。應用程式日誌不記參數，但 Cloud Run 平台的請求日誌可能含完整網址與來源 IP。替代方案為改用 POST，把條件放在內文，代價是偏離唯讀查詢的慣例 |
| 4 | 2026-12-17 | 擴充既有 `/status` 或新增端點 | 新增端點（路徑見 DEC-8） | 使用者同意建議 | 在 `/status` 加篩選會讓同一端點有兩種事件合併規則；只補欄位則 skill 仍須自行換算與篩選 |
| 5 | 2026-12-17 | 查詢範圍超出國道端點 | 截到端點，起迄皆超出或中心點超出才報錯 | 使用者 | 「往前推 10 公里」在國道端點附近很常見，截斷可少查一輪，也讓兩種範圍寫法一致。否決沿用 skill 的一律報錯 |
| 6 | 2026-12-17 | skill `places` 功能的去處 | agent 群組新增 `places` 端點（同日取代原決定「查既有 `/highways`」） | 使用者 | 分群後 `/highways` 屬 web 群組，skill 不應依賴；新端點也能補上 `/highways` 沒有的服務區。否決不保留 |
| 7 | 2026-12-17 | 006 驗證報告含正式站網址 | 例外修改已凍結的 `specs/006-requirement-refinement/evidence/2026-12-15-2210-report.md`，只把網址換成佔位文字並在原處註記 | 使用者 | 開源與不寫死伺服器位置是 006 凍結之後才決定的。git 歷史仍查得到舊網址，已知並接受 |
| 8 | 2026-12-17 | 網頁與 skill 的 API 是否分群 | 分成 web 群組 `/api/v1`（不變）與 agent 群組 `/api/agent/v1`，服務層共用 | 使用者 | 兩者需要的請求與回應不同，日後權限控管也可能不同。否決 `/api/v1/agent/*`（版本綁在一起）與兩群都改名（要動前端與既有契約） |
