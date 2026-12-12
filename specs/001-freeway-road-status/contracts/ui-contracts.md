# UI Contracts：國道即時路況查詢 Web App（依 Prototype v3）

**來源**：Prototype v3 `prototype/index.html`（sha256 `9b326ccd26e3807fd20870dbfd0cf67afd9bf020f59a32cd6e1c3f3fefa9e46e`）、`prototype/screens/`、handoff「截圖索引」。
**文案取得方式**：2026-12-12 以 Playwright（chromium headless、1440×900）本機開啟 Prototype，逐狀態操作後讀畫面 `innerText`、按鈕 `aria-label`／`disabled`／`aria-pressed`；本檔「逐字文案」欄即抽取結果（用詞權威：領域術語依 StoryBoard，其餘 UI 文案依 Prototype，權威劃分第 3 條）。
**視覺**：一律用 research.md「設計 token」，不照搬 Prototype 行內樣式或色碼（權威劃分第 4 條）。
**區塊標記**：實作在每個區塊根元素加 `data-region="<區塊 id>"`，Prototype 並列比對 E2E 以該序列斷言區塊順序（research R-12）。
**偏離**：本檔只引用 spec「偏離登記」的 D-ID，不另立。

---

## 0. 畫面對照（S<n> → 路由 → US<k> → 截圖）

| 畫面 | 路由 | spec US | 截圖（`prototype/screens/`） |
|---|---|---|---|
| S1 首頁－路段查詢 | `/`（`?mode=km` 為里程子模式） | US1、US4、US7、US2（改用路段查詢） | S1-01～S1-10 |
| S2 首頁－前方路況（定位流程） | `/ahead` | US2 | S2-01～S2-06（S2-07 為展示控制，不實作，D-3） |
| S3 路段查詢結果頁 | `/route?hw=1&from=頭份&to=新竹[&both=1]`；里程 `/route?hw=5&dir=S&a=30&b=15` | US3、US1、US4、US5、US6、US7 | S3-01～S3-22 |
| S4 前方路況結果頁 | `/ahead/result`（無查詢參數；重新載入時回 `/ahead` 未定位） | US3、US2、US5、US6 | S4-01～S4-13 |
| S5 收藏對話框 | 無路由（S1／S3 上的對話框） | US7 | S5-01～S5-05 |
| （新增）定位失敗標示 | S4 上的橫幅 | US2 | 無截圖（D-2，AC-S2） |
| （新增）定位逾時例外 | S2 例外版面 | US2 | 無截圖，版面以 S2-03 為基準（D-1，AC-S1） |
| （新增）國道資料載入失敗 | S2 例外版面 | US2 | 無截圖，版面以 S2-03 為基準（G-7、D-7，FR-062、AC-S10）；不屬 SC-007 的 56 個狀態 |

頁首分頁「路段查詢」→ `/`，「前方路況」→ `/ahead`；點「前方路況」分頁一律回未定位（FR-036）。

## 1. 共用元件對照

| 元件（`frontend/src/components/`） | Prototype 元素 | 用途 |
|---|---|---|
| `AppHeader` | `header.top` h1「國道即時路況」 | S1、S2 頁首 |
| `HomeTabs` | `nav.tabs[role=tablist]`（aria-label「首頁分頁」） | 路段查詢／前方路況 |
| `ModeSwitch` | `div.modes[role=group]`（aria-label「查詢方式」）`button.mode-btn[aria-pressed]` | 交流道／里程 |
| `SelectField` | `div.fld > label + select` | 國道、起點交流道、終點交流道 |
| `RadioGroupField` | `fieldset.fld > legend「方向」 .rds` | 里程子模式方向 |
| `KmInput` | `div.num`（輸入框＋後綴「K」）＋`p.help` | 起點／終點里程 |
| `CheckboxField` | `label.chk` | 雙向 |
| `AppButton`（variant：primary／default／danger／link；size：md／sm；block） | `button.btn`、`.btn.primary`、`.btn.danger`、`button.lnk` | 全部按鈕 |
| `IconButton` | `button.icon-btn`（aria-label「改名：<名稱>」「刪除：<名稱>」） | 收藏改名、刪除 |
| `HintText` | `p.hint` | 查詢按鈕下方引導 |
| `FavoritesPanel`／`FavoriteItem` | `section.panel`、`li.fav`（`button.fav-main`：名稱＋條件） | 常用路段 |
| `LocatePanel` | `#s2body.panel` | S2 各狀態 |
| `Spinner` | 轉圈（`--ds-dur-spin`） | 定位中、載入中 |
| `ResultHeader` | `div.rh`（`.rh-top`、`h2.q`、`.rh-meta`） | S3／S4 頁首 |
| `StatusBanner`（tone：fail／warn） | `div.banner.fail`、`div.banner` | 更新失敗、資料可能過舊、定位失敗 |
| `DistanceSegmented` | `p.dist-l`「前方距離」＋`div.segctl[role=group]` | 1／3／5／10 公里 |
| `CategoryTagBar`／`CategoryTag` | `div.tags[role=group]`、`button.tag[aria-pressed]`＋`span.n` | 類別篩選＋件數 |
| `BroadcastBar` | `div.bc`：播報按鈕、`label.sw` 開關、`span.bc-l`「播報摘要」＋`p.bc-sum` | 播報 |
| `MileStrip`／`StripSegment` | `div.strip`（`.strip-h`「里程示意條」「行進方向 →」、刻度、`button.seg`） | 示意條 |
| `EventCard` | `article.ev`（`span.badge`、`b.ev-cat`、層別／面數 `span.nb`、距離、位置、`p.ev-sum`、`button.ev-x`） | 事件卡 |
| `BoardMessageList` | `section.boards`「其他看板訊息」 | 其他看板訊息 |
| `PassedList` | `section.passed`「已通過」 | 已通過 |
| `EmptyState` | `p.empty`＋選擇性「全選」 | 無事件、篩選後無事件、未選擇任何類別 |
| `ErrorState` | 「目前無法取得路況資料」＋「重試」 | 錯誤（從未取得資料） |
| `SkeletonLoader` | `.skel .sk` | 載入中 |
| `FootNote` | `p.foot` | 固定註記 |
| `AppDialog`／`FavoriteNameDialog`／`ConfirmDialog` | `#s5.ovl` `div.dlg[role=dialog]`、`[role=alertdialog]` | S5 |
| `AppToast` | `#toast[role=status][aria-live=polite]` | 「已加入常用路段」 |

類別色、圖示徽章、示意條色段三處共用 `categoryMeta`（FR-010）。

---

## S1 首頁－路段查詢（`/`）

**區塊順序**：`app-header` → `home-tabs` → `mode-switch` → `ic-form` **或** `km-form` → `favorites`

| 區塊 | 元件 | 逐字文案 | 狀態 |
|---|---|---|---|
| app-header | AppHeader | 國道即時路況 | — |
| home-tabs | HomeTabs | 路段查詢／前方路況 | 選中分頁 `aria-selected=true` |
| mode-switch | ModeSwitch | 交流道／里程 | 預設交流道（`aria-pressed`） |
| ic-form | SelectField×3、方向列、CheckboxField、AppButton(primary, block)、HintText | 國道〔請選擇國道／國道 1 號／國道 2 號／國道 3 號／國道 5 號〕；起點交流道〔未選國道：請先選國道；已選：請選擇起點〕；終點交流道〔請先選國道／請選擇終點〕；方向：—／方向：北向（雙向時「方向：雙向」，FR-061）；雙向；查詢 | 引導文字：「請先選擇國道」→「請選擇起點與終點交流道」→ 起迄相同「起點與終點需選不同交流道」（查詢 disabled）；選齊且不同：無引導文字、查詢可按 |
| km-form | SelectField、RadioGroupField、KmInput×2、AppButton、HintText | 國道；方向〔北向／南向；國 2：東向／西向〕；起點里程（placeholder「例如 15」、後綴 K）；終點里程（placeholder「例如 30」）；欄位說明「最近交流道：坪林」；錯誤「超出國道 5 號里程範圍（0–54.2K）」；查詢 | 引導文字依序：「請先選擇國道」「請選擇方向」「請填入起點與終點里程」「里程超出範圍，請修正」「起迄里程需不同」；超出範圍：輸入當下查詢 disabled，離開欄位才出紅框＋範圍文字（FR-027） |
| favorites | FavoritesPanel | 標題「常用路段」；計數「n / 10」；每筆：名稱＋條件（如「通勤」「國 3 南向 木柵→安坑」）＋IconButton「改名：<名稱>」「刪除：<名稱>」；註記「收藏存在本機瀏覽器」；無收藏「查詢路段後可按收藏」 | 0 筆／1–10 筆；點名稱直接查詢進 S3（FR-051） |
| （G-5）master-error | ErrorState（區塊內） | 錯誤說明＋「重試」（Prototype 無此狀態；文案依 ErrorState 慣例「目前無法取得交流道資料」＋「重試」） | 查詢 disabled；分頁與常用路段可用（FR-054） |

截圖對照：S1-01 預設；S1-02 頭份→新竹北向；S1-03 起迄相同；S1-04 里程超出範圍；S1-05 里程起迄相同；S1-06 無收藏；S1-07 判不出方向改用路段查詢（國道 3 號預選、起迄空、「請選擇起點與終點交流道」）；S1-08 定位被拒改用路段查詢（國道空、雙向取消、「請先選擇國道」）；S1-09 修改查詢還原；S1-10 常用路段 2 筆。

## S2 首頁－前方路況（`/ahead`）

**區塊順序**：`app-header` → `home-tabs` → `locate-panel`

| 狀態（LocateState） | 逐字文案 | 按鈕 | 截圖 |
|---|---|---|---|
| idle 未定位 | 按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向 | 開始定位 | S2-01 |
| acquiring(position) | 正在取得位置… | 無 | S2-02 |
| acquiring(direction) | 正在判定行進方向… | 無 | （無截圖，Prototype 有此文案） |
| denied | 無法取得位置：你未允許定位權限／附註：請先於瀏覽器允許定位 | 重新定位、改用路段查詢 | S2-03 |
| unavailable（逾時／取不到／精度差） | 無法取得位置：目前無法取得位置（無附註） | 重新定位、改用路段查詢 | 無；版面同 S2-03（D-1） |
| geometryError（按「開始定位」時國道折線資料載入失敗，含 429） | 無法載入國道資料（無附註；Prototype 無此狀態，文案依 D-7） | 重試（重新載入成功後直接接續定位流程，不需再按「開始定位」）、改用路段查詢 | 無；版面同 S2-03（G-7、D-7） |
| unsupported | 此瀏覽器不支援定位 | 改用路段查詢 | S2-04 |
| offRoad | 目前不在支援的國道上 | 重新定位、改用路段查詢 | S2-05 |
| pickDirection | 已定位在國 3 約 31.2K，但無法判定行進方向，請選擇： | 北向、南向（國 2：東向、西向）、改用路段查詢 | S2-06 |

S2-07（例外畫面切換定位結果不重設）為展示控制行為，不實作、不比對（D-3）。

## S3 路段查詢結果頁（`/route`）

**區塊順序**：`result-header` → `fav-hint`（滿 10 筆時）→ `banners` → `result-grid`〔左欄 `category-tags` → `broadcast` → `mile-strip`；右欄 `events` → `other-messages`〕（雙向：右欄依方向分兩區，每區含 區標題＋自己的 mile-strip＋events＋other-messages）→ `foot`
≥960px 左欄 440px 且 sticky；<960px 單欄依上述順序堆疊。

| 區塊 | 元件 | 逐字文案 | 狀態 |
|---|---|---|---|
| result-header | ResultHeader、AppButton(link)、AppButton(sm, primary) | 「← 修改查詢」；「收藏」／「已收藏」；查詢條件「國 1 北向 頭份→新竹」「國 1 雙向 頭份↔新竹」「國 5 南向 15–30K」；「資料時間 08:43（2 分鐘前）」／錯誤時「資料時間 —」；「重新整理」 | 已收藏：disabled；滿 10 筆：「收藏」disabled；錯誤狀態：無「重新整理」、收藏仍可按（FR-052）；過舊時資料時間為警示色 |
| fav-hint | HintText | 常用路段已達 10 筆上限，請先刪除 | 僅滿 10 筆且未收藏 |
| banners | StatusBanner(fail)、StatusBanner(warn) | 「更新失敗，顯示 n 分鐘前的資料」；「資料可能過舊」 | 可並存，fail 在上（S3-14、S3-15） |
| category-tags | CategoryTagBar | 事故／障礙／壅塞／施工封閉管制／天候＋件數 | `aria-pressed`；件數只計主範圍、雙向兩向合計（FR-043） |
| broadcast | BroadcastBar | 「播報」／播報中「停止」；開關「有新狀況自動播報」；標籤「播報摘要」＋摘要文字 | 全部取消：播報 disabled；不支援語音：按鈕與開關隱藏、只留摘要（S3-19） |
| mile-strip | MileStrip | 「里程示意條」「行進方向 →」；刻度「頭份 110.4K」…；色段 aria-label「壅塞 106–100K（頭份–新竹系統）」 | 點色段：捲動並展開、高亮對應卡（FR-039） |
| events | EventCard×n | 類別名；「3 面看板」；層別「平面」「高架」；位置「106–100K（頭份–新竹系統）」；摘要「車速 30 以下」；「展開原文」／「收合原文」；原文列「國 1 北向 111.2K」＋原文 | 預設收合；展開保留跨更新與篩選（FR-040）；新事件 `--ds-dur-new` 底色 |
| events（空） | EmptyState | 「此範圍目前沒有狀況」；「篩選的類別目前沒有狀況」；「未選擇任何類別」＋「全選」 | 雙向各區分別判斷（FR-041、FR-044） |
| other-messages | BoardMessageList | 標題「其他看板訊息」；列「國 1 北向 105.0K」＋原文 | 無則不顯示 |
| error | ErrorState（取代 tags 以下） | 「目前無法取得路況資料」；「重試」 | S3-17 |
| loading | SkeletonLoader（頁首照常顯示） | — | S3-01 |
| foot | FootNote | 資料僅為看板顯示文字，無訊息不代表一定順暢 | 永遠顯示 |

**摘要文字範例（逐字，fixture 下）**：
- S3-02：「國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。96K 新竹有事故。106 到 100K 頭份到新竹系統塞車。108 到 107K 頭份施工封閉。」
- S3-07 雙向：「國 1 北向頭份到新竹有事故、壅塞、施工封閉管制。國 1 南向新竹到頭份有壅塞。96K 新竹有事故。北向 106 到 100K 頭份到新竹系統、南向 99 到 102K 新竹系統塞車。」
- S3-08 雙向全取消：「國 1 北向頭份到新竹，篩選的類別目前沒有狀況。國 1 南向新竹到頭份，篩選的類別目前沒有狀況。」
- S3-09 無事件：「國 2 東向機場端到大竹目前沒有狀況。」；S3-15 再加「這是 12 分鐘前的資料。」
- S3-10 通勤：「國 3 南向木柵到安坑有障礙、施工封閉管制。25.4K 新店有障礙。20 到 22K 木柵施工封閉。」；S3-11：「國 3 南向木柵到安坑，篩選的類別目前沒有狀況。」

**Toast**：收藏儲存成功「已加入常用路段」。

截圖對照：S3-01 載入中；S3-02 預設；S3-03 點色段展開；S3-04 取消施工；S3-05 已收藏；S3-06 汐止→林口分層；S3-07 雙向；S3-08 雙向全取消；S3-09 無事件；S3-10 常用路段重查；S3-11 篩選後無事件；S3-12 全取消；S3-13 更新失敗 2 分鐘；S3-14 n＝11 並存；S3-15 更新失敗且過舊；S3-16 資料可能過舊；S3-17 錯誤；S3-18 播報中；S3-19 不支援語音；S3-20 收藏已滿；S3-21 里程查詢國 5 南向 15–30K；S3-22 事故解除。

## S4 前方路況結果頁（`/ahead/result`）

**區塊順序**：`result-header`（← 結束前方路況、位置、重疊註記、資料時間＋重新整理、「前方距離」＋DistanceSegmented）→ `banners`（更新失敗、資料可能過舊、定位失敗）→ `result-grid`〔左欄 `category-tags` → `broadcast` → `mile-strip`；右欄 `main-heading`「前方 N 公里內」→ `events` → `ahead-beyond`「更前方」→ `other-messages` → `passed`〕→ `foot`

| 區塊 | 逐字文案 | 狀態 |
|---|---|---|
| result-header | 「← 結束前方路況」；「國 3 南向 約 31.2K（安坑附近）」；重疊註記「此處平面與高架重疊，兩層事件都會列出」；「資料時間 08:43（2 分鐘前）」／「資料時間 —」；「重新整理」；「前方距離」「1 公里」「3 公里」「5 公里」「10 公里」 | 無「收藏」；錯誤時無「重新整理」；重疊註記依目前位置（FR-060） |
| banners | 「更新失敗，顯示 n 分鐘前的資料」；「資料可能過舊」；「定位失敗，顯示 n 分鐘前的位置」（D-2，樣式同 fail） | 可並存 |
| mile-strip | 「目前位置 31.2K」「前方 1 公里 32.2K」；平面／高架重疊時有層別列 | |
| events | 主區小標「前方 1 公里內」；距離「前方 0.8 公里」或「位於此段內」；其餘同 S3 | 空：「前方 1 公里內沒有狀況」；篩選後空：「前方 1 公里內，篩選的類別目前沒有狀況」 |
| ahead-beyond | 標題「更前方」＋單張 EventCard（距離「前方 8 公里」） | 20 km 內篩選後無事件時整區隱藏（FR-043） |
| other-messages | 「其他看板訊息」；列「國 3 南向 32.0K」＋原文 | 只列前方 0–N km（FR-031） |
| passed | 標題「已通過」；列：標籤「已通過」＋「0.2 公里前」＋「國 3 南向 31.0K」＋原文 | −3–0 km（D-6 影響則數） |
| error | 「目前無法取得路況資料」；「重試」 | S4-13 |
| foot | 同 S3 | |

**摘要文字範例（逐字，fixture 下）**：
- S4-01：「前方 1 公里有事故。前方不到 1 公里，32K 安坑有事故。更前方，再 8 公里，39.2 到 41K 中和到土城塞車。」
- S4-07（情境 B）：「前方 1 公里內沒有狀況。更前方，再 8 公里，39.2 到 41K 中和到土城塞車。」
- S4-08（情境 C）：「前方 1 公里內沒有狀況。」
- S4-09（情境 D）：「前方 1 公里有障礙。前方不到 1 公里，平面 35.2K 五股有障礙。更前方，再 4 公里，高架 38 到 40K 林口施工封閉。」
- S4-12（情境 I）：「前方 1 公里有壅塞。你正位於 39.2 到 41K 中和到土城的壅塞路段。」
- 自動播報（AC-P24）：「新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。」

截圖對照：S4-01 情境 A；S4-02 播報中；S4-03 切 3 公里；S4-04 更新失敗位置仍前進；S4-05 自動播報新增壅塞；S4-06 位於此段內 32K；S4-07 情境 B；S4-08 情境 C；S4-09 情境 D 重疊；S4-10 情境 D 取消施工後更前方改天候；S4-11 情境 D 篩選後無事件；S4-12 情境 I；S4-13 錯誤。

## S5 收藏對話框（S1／S3 上的 overlay）

| 對話框 | 逐字文案 | 狀態 | 截圖 |
|---|---|---|---|
| 新增收藏 `role=dialog` | 標題「收藏路段」；條件列「國 1 北向 頭份→新竹」；欄位「名稱」（預填預設名稱，maxlength 20）；「取消」「儲存」 | 名稱清空：「儲存」disabled；Enter 儲存（空名不儲存）；Esc／點背景取消；寫入失敗：對話框內提示（G-4，文案「儲存失敗，請稍後再試」，Prototype 無此狀態） | S5-01、S5-02、S5-05（雙向預設名「國 1 雙向 頭份↔新竹」） |
| 改名 `role=dialog` | 標題「修改名稱」；條件列；「名稱」預填目前名稱；「取消」「儲存」 | 同上 | S5-03 |
| 刪除確認 `role=alertdialog` | 「確定刪除「通勤」？」；「取消」「刪除」（danger） | — | S5-04 |

---

## 偏離與缺口引用

| 位置 | 引用 |
|---|---|
| S2 定位逾時例外（無截圖） | D-1 |
| S4 定位失敗橫幅 | D-2 |
| S2-07 不實作、不比對 | D-3 |
| S4 已通過則數（情境 B） | D-6 |
| S2 國道資料載入失敗（無截圖） | D-7、來源缺口 G-7 |
| S1 主資料錯誤、S5 寫入失敗提示、窄螢幕 | 來源缺口 G-5、G-4、G-1（文案為 plan 依慣例補，回寫列缺口） |
