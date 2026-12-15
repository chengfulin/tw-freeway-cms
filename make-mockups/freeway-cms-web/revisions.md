# freeway-cms-web 版本對照表

> storyboard 版本 ↔ 回饋來源 ↔ 受影響 User Story／畫面 ↔ brief／mockup／檢核報告。
> 每升一版追加一列；mockup 目錄一旦 commit 即凍結，不回頭修改。

| 版本 | 日期 | 觸發來源 | 變更摘要 | 受影響 User Story | 受影響畫面 | brief | mockup | 檢核報告 |
|---|---|---|---|---|---|---|---|---|
| v1 | 2026-12-11 | 初版需求 | 初版（凍結 build v1-b02） | 全部 | 全部 | briefs/v1-design-brief.md | mockups/v1/index.html | reviews/v1-consistency.md |
| v2 | 2026-12-12 | v1 一致性檢核裁決與採納 | 更新失敗即標示；規格需修正 3 項（US-04 無事件文案、US-06 驗收 N 與播報順序）；自動播報範圍；mockup 已有但規格未寫 19 項採用 | 全域、US-01～US-07 | S1, S2, S3, S4, S5 | briefs/v2-design-brief.md | mockups/v2/index.html | reviews/v2-consistency.md |
| v3 | 2026-12-12 | v2 一致性檢核採納 | 規格未寫 4 項採用（雙向取消、層別置前、段內含端點、無資料顯示「—」）；結論句類別依播報順序；修 mockup 缺漏 2 項（結論句順序、例外畫面重新定位路徑）；v3 檢核後文件更正（更新守衛、錯誤僅重試、計時重起算、US-04 狀態），mockup 不變；已交付開發（2026-12-12） | 全域、US-03、US-06 | S2, S3, S4 | briefs/v3-design-brief.md | mockups/v3/index.html | reviews/v3-consistency.md |
| v4 | 2026-12-13 | 使用者需求：長路段橫向示意空間不足 | 里程示意改縱向路線圖（固定地理方位、左南右北／國 2 左西右東）、卡片插在示意旁並依位置排序、雙向合併為單一示意、無事件交流道摺疊、其他看板訊息預設收合 | 全域、US-01、US-03、US-04、US-05、US-06 | S3, S4 | briefs/v4-design-brief.md | mockups/v4/index.html | reviews/v4-consistency.md |
| v5 | 2026-12-14 | 使用者回饋；v4 一致性檢核採納 | 卡片收合一律不顯示位置（更前方例外）；左右兩欄各自排序；捲動、視野不跳動、摺疊不摺回、重新查詢定義；手機雙向子車道不標平／高；brief 同步 v4 迭代與 B 類呈現 | 全域、US-04 | S3, S4 | briefs/v5-design-brief.md | mockups/v5/index.html | reviews/v5-consistency.md |
| v6 | 2026-12-14 | v5 一致性檢核採納 | US-04 收合內容總述精確化；US-02 里程錯誤 touched 顯示時機；brief：收藏／刪除焦點落點、刪除確認初始焦點、BG1–2 | US-02、US-04 | S1, S3, S5 | briefs/v6-design-brief.md | mockups/v6/index.html | reviews/v6-consistency.md |
| v7 | 2026-12-14 | v6 一致性檢核採納 | US-02 touched 重置限系統清空或還原（文字精確化，mockup 沿用 v6）；已交付開發（2026-12-14） | US-02 | S1 | briefs/v7-design-brief.md | mockups/v7/index.html | reviews/v7-consistency.md |
| v8 | 2026-12-14 | 使用者裁決（Cloud Run 實測） | 資料關聯：「某出口壅塞」成為壅塞事件（限含「壅塞」）；文字變更，mockup 沿用 v7；開發端已實作（specs/004 CR-01） | 資料關聯 | 無（S3、S4 呈現沿用既有單點事件） | 沿用 briefs/v7-design-brief.md | 沿用 mockups/v7/index.html | — |
| v9 | 2026-12-14 | 使用者裁決（Cloud Run 實測） | 資料關聯：無日期時間的施工訊息依人工別名表定位成施工事件（國 1 濱江街、建國高架 → 圓山）；出口車多／回堵維持不成事件；文字變更，mockup 沿用 v7；開發端已實作（specs/004 CR-03） | 資料關聯、全域規則 | 無（S3、S4 呈現沿用既有單點事件） | 沿用 briefs/v7-design-brief.md | 沿用 mockups/v7/index.html | — |
| v10 | 2026-12-14 | 使用者裁決（正式站實測） | 撤回 v9 別名施工例外：濱江街往建國北路高架入口匝道是市區道路，不在國 1 主線；文字變更，mockup 沿用 v7；開發端 specs/005 CR-01 | 資料關聯、全域規則 | 無 | 沿用 briefs/v7-design-brief.md | 沿用 mockups/v7/index.html | — |
| v11 | 2026-12-15 | 正式站實機檢查（RPT-1） | 資料關聯：「某出口事故」成為事故事件（限類別為事故、去除「二次事故」後仍含「事故」；出入口、入口不變）；文字變更，mockup 沿用 v7；開發端 specs/006 CR-04 | 資料關聯、US-04 | 無（S3、S4 呈現沿用既有單點事件） | 沿用 briefs/v7-design-brief.md | 沿用 mockups/v7/index.html | — |

## 回饋原文索引

| 日期 | 來源 | 摘要 | 檔案 | 處置版本 |
|---|---|---|---|---|
| 2026-12-11 | v1 一致性檢核 | 待決定 2 項、規格需修正 3 項、規格未寫 19 項 | reviews/v1-consistency.md | v2 |
| 2026-12-12 | v2 一致性檢核 | 缺漏 2 項、規格未寫 4 項 | reviews/v2-consistency.md | v3 |
| 2026-12-13 | 使用者需求（對話） | 縱向示意、卡片搭配、其他看板訊息收合；決策 D1–D8 與其他待決 3 項經 Fable 裁決全部同意建議 | storyboard.md 變更紀錄 v4 | v4 |
| 2026-12-14 | v4 一致性檢核＋使用者回饋 | 規格需修正 2、規格未寫 8、brief 落差 10；卡片收合不顯示位置 | reviews/v4-consistency.md | v5 |
| 2026-12-14 | v5 一致性檢核 | 規格需修正 1、規格未寫 4、操作 FAIL 1、brief 落差 2 | reviews/v5-consistency.md | v6 |
| 2026-12-14 | v6 一致性檢核 | 規格需修正 1（US-02 重置時機字面） | reviews/v6-consistency.md | v7 |
| 2026-12-14 | 使用者裁決（對話） | 「出口壅塞也算在壅塞事件裡面（如：圓山出口壅塞）」；先不納入「回堵」；接受更新 storyboard | specs/004-requirement-refinement/spec.md CR-01 | v8 |
| 2026-12-14 | 使用者裁決（對話） | 「濱江街往建國高架封閉施工」並非預告，應當作施工管制事件；選人工別名表＋只限無日期時間；出口車多與回堵維持不納入出口壅塞 | specs/004-requirement-refinement/spec.md CR-03 | v9 |
| 2026-12-14 | 使用者裁決（對話） | 「濱江街往建國高架」不在國道一號上；退回其他看板訊息，另開變更規格 | specs/005-requirement-refinement/spec.md CR-01 | v10 |
| 2026-12-15 | 正式站實機檢查（RPT-1）＋決策 DEC-5、DEC-10 | 「內壢出口事故」「霧峰出口外線事故」沒有成為事件；出口事故比照出口壅塞成事件，推翻 004 CR-01-6「圓山出口 事故 壅塞」反例；「遠離二次事故」宣導句不觸發 | specs/006-requirement-refinement/spec.md CR-04 | v11 |
