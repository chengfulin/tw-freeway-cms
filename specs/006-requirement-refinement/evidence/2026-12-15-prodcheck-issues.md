# Live production check findings, 2026-12-15 (input for the next fix spec)

- Baseline: 0.3.1 (revision tw-freeway-cms-00013-ruq). Sources: four read-only live checks on 2026-12-15 at 09:10 / 12:10 / 18:10 / 22:10
- Evidence directories: `prodcheck/20261215-0910`, `-1210`, `-1810`, `-2210` (raw API JSON, analysis.txt, report.md, shots/); GIFs in `~/Downloads/prodcheck-20261215-{1210,1810,2210}.gif`
- Service health: all four highway APIs 200, health ok, traffic 100% on 00013-ruq, 0 ERROR/WARNING logs over 12 hours (22:10 also 0 ERROR over the past 4 hours). **Every issue below is a text-interpretation problem, not a service failure.**
- Suggested home: a new change feature `NNN-requirement-refinement` with baseline 0.3.1 (memory rule: post-0-1-0-changes-go-to-002). If it overturns the Prototype or touches more than 12 files, split it or open a full feature.

## Summary (by priority)

| ID | Problem | Visible on screen | Frequency | Priority |
|----|---------|-------------------|-----------|----------|
| P1 | Level priority: in 「平面…改走高架」 the second word wins | ✅ congestion bar drawn on the elevated lane; spoken summary says 「高架」 | 12:10, 18:10 | High |
| P2 | Board on the elevated road but km outside the elevated range → still treated as elevated | ✅ an elevated bar north of 汐止 and a card with no text | 18:10 | High |
| P3 | Elevated-road exits (環北, 堤頂) are missing from the place table → exit congestion never becomes an event | ❌ (missing event) | 09:10 堤頂 ×1, 18:10 環北 ×3 | High |
| P4 | Summary starts with a leftover TDX type label (交通 / 維護 / 散落物) | ✅ card summary text | Every run; 19 events at 18:10 | Medium |
| P5 | After merging, the summary keeps only one source's description | ✅ card summary text | 12:10, 18:10 | Medium |
| P6 | Exit accident 「某出口事故」 does not become an event | ❌ (missing event) | 12:10 內壢 ×6, 18:10 霧峰 ×2 | Medium (needs a decision) |
| P7 | Exit message on a local-road board (no direction) → congestion event with direction None | ⚠ shown under no direction | 09:10, 18:10 | Low |
| P9 | Range with no K followed by a lane/roadwork word (「32至34內2線施工」) is not parsed | ❌ (stays in 其他看板訊息; the same stretch already has an event) | 22:10 ×9 | Medium |
| P10 | Exit closure during its active window does not become an event (「15日22-6 封幼獅北向出口」), while 「…封中和至土城」 with a date does | ✅ 楊梅→內壢 shows 「目前沒有狀況」 | 22:10 幼獅 ×10, 台北出口往士林 ×18 | Medium (needs a decision) |
| P8 | 「坪林交流道」 does not match the place-table name 「坪林交控」 | ❌ | 12:10 ×3 | Low |
| O1 | Exit 車多 / 回堵 (004 DEC-13) | — | **0 all day** | Observation only; no change |
| O2 | 「施工壅塞」 on one stretch splits into a work event and a congestion event | ⚠ two cards on the same stretch | 22:10 國1N 298–293, 國2E 5–9/7–9 | Observation; decide alongside P5 |

---

## P1 Level priority: both 「平面」 and 「高架」 in the text

- **Symptom:** text 「平面67-69K外線 施工壅塞改走高架」 (board `CMS-N1H-S-56.920-M`) → event `70b91246495c` level **elevated**, summary 「外線改走」.
  - On screen it is drawn on the elevated lane. The spoken summary reads 「高架 67 到 69K 幼獅到楊梅塞車」.
  - The same stretch also has a surface event `2d2999e34a8c` (「(國1)南向平面67k 施工壅塞 請改道」), so it is split into two.
- **Root cause:** `backend/app/domain/interpret.py:73`
  ```python
  level = "elevated" if "高架" in text else "surface" if "平面" in text else None
  ```
  When 高架 is present it always wins. The 「改走高架」 detour advice gets read as the event location.
- **Proposed rule:**
  - When both level words appear, the one **closest to the km figure, or appearing first**, wins.
  - Or: 「改走高架」 / 「改走平面」 (detour advice) does not count as a level.
  - The summary should not cut the advice in half ("外線改走"). Either keep 「改走高架」 whole as the description, or remove it whole.
- **Acceptance scenario:** on a board whose 汐五高架 (elevated road) level is elevated, 「平面67-69K外線 施工壅塞改走高架」 → 1 congestion event with level surface, km 67–69. It merges with the other 平面67K messages on the same stretch.

## P2 Elevated-road board's km is outside the elevated range

- **Symptom:** 18:10, board `CMS-N1-N-14.500-M` (static data says elevated), text 「11至8壅塞」 → event `85c677d402c6` **elevated 11–8K**, summary 「」.
  - The elevated/surface overlap is only **12.1–70.5K** (the page's 「平面／高架重疊」 label). There can be no elevated event at 11–8K.
  - On screen: an elevated card with no text, and a bar drawn north of 汐止.
  - The same stretch, 11–6.8, also has an event `82aea758b4db` with **level None**.
- **Root cause:** `interpret.py:74-75`. With no level word in the text, the board's static `elevated` flag is used, and the event km is not checked against the elevated range.
- **Notes:**
  - 「摘要為空 → 前端不顯示」 is the existing design (header of `summarize.py`), so the empty summary itself is not a bug.
  - Still, the 「11至8」 range format leaves no remaining description. The card only shows the category and km, which is acceptable.
- **Proposed rule:** if the event km range lies entirely outside the elevated overlap (12.1–70.5K), the board's elevated flag does not apply, and the level falls back to surface or None (consistent with neighbouring events).
- **Acceptance scenario:** board elevated=True, text 「11至8壅塞」 → level is not elevated. It merges with 「國1 北向11-8K壅塞車速40以下」 on the same stretch into 1 event.
- **Open question:** should level None and level surface be unified within the overlap stretch? Currently 82aea758b4db is level None while the other events in the overlap are surface.

## P3 Elevated-road exits missing from the place table

- **Symptom:**
  - 09:10 `CMS-N1H-N-20.300-M` 「堤頂出口壅塞」 did not become an event.
  - 18:10 「國1 北向環北出口壅塞」 and 「交通壅塞 環北出口壅塞請小心駕駛」 (`N-34.500-M-高架`, `N1H-N-27.000-M`, `N1H-N-50.923-M`) did not become events.
  - Advance closure notices also mention these exits: 「20日 6-11時 封閉堤頂大道北向出口」.
- **Root cause:** `backend/app/domain/places.py:24-36`. `load_places` takes only surface-road Sections (`if not road or road[1]: continue`), so exits on the elevated road (環北, 堤頂, …) are never in the table.
- **Proposed rule:**
  - Add elevated-road interchanges to the place table used for reading board text, carrying a level of elevated.
  - An exit congestion that hits one becomes an elevated event.
  - Whether they go into the start/end menu and near_places is a separate decision (D-14 currently excludes them).
- **Acceptance scenario:** 「環北出口壅塞」 (board N1H-N, northbound) → 1 congestion event, level elevated, km at the 環北 exit on the elevated road.
- **Needs confirming:** whether TDX Section data for the elevated road has the names 環北 and 堤頂, and their mileage. Query this before writing the spec.

## P4 Leftover TDX type labels at the front of summaries

- **Symptom:**

  | Original text | Current summary | Expected |
  |---|---|---|
  | 「交通壅塞 竹北出口壅塞請小心駕駛」 | 「**交通**竹北出口請小心駕駛」 | 「竹北出口請小心駕駛」 |
  | 「交通事故 353K外路肩事故請小心駕駛」 | 「**交通**外路肩請小心駕駛」 | 「外路肩請小心駕駛」 |
  | 「交通壅塞 96-93K壅塞車速40以下」 | 「**交通**車速 40 以下」 | 「車速 40 以下」 |
  | 「施工維護 164-163K外路肩施工請小心」 | 「**維護**外路肩請小心」 | 「外路肩請小心」 |
  | 「散落物 106K內線散落物請小心駕駛」 | 「**散落物**內線散落物請小心駕駛」 | 「內線散落物請小心駕駛」 |

  18:10 had 19 summaries starting with 「交通」.
  - 22:10 additions:
    - Accident summaries lose 「事故」, leaving only 「交通外線請小心駕駛」 (`98a91bdcd94e`).
    - 「國1 北向124-119K施工請小心駕駛」 leaves only 「請小心駕駛」 (`cc22c653de52`). The meaning is thin, but the category label plus km still makes it understandable, so it is out of scope.
- **Root cause:** `backend/app/domain/summarize.py:17,26`. `CATEGORY_WORDS` only removes 壅塞, 事故, 施工 and the other category words. The leading type-label prefixes 「交通壅塞」「交通事故」「施工維護」「散落物」 are not removed as a whole.
- **Proposed rule:** remove TDX type labels as a whole: 交通壅塞, 交通事故, 施工維護, 散落物, and any similar ones found later. Do this only when the label is at the start of the text, followed by a space or km figure. 「內線散落物」 in the middle of the text is a description and stays.
- **Acceptance scenarios:** the five rows above. Run the existing Prototype fixture (EV[].sum) regression as well, because it must still match character for character.

## P5 Merged summary keeps only one source's description

- **Symptom:**
  - 18:10 `8fd21f292833`: 「竹北出口壅塞」 ×9 boards and 「新竹出口壅塞」 ×3 boards merged into 91–95.4K. The card only says 「交通竹北出口請小心駕駛」. The spoken summary is right: 「91、95.4K 竹北到新竹」.
  - 22:10 `00ada1751cca`: 「231-234.5K施工 路肩開放通行」 and 「233-235K內2 線施工」 merged into 231–235. The summary only says 「路肩開放通行」 and drops the inner lane 2 roadwork.
  - 12:10, after the 12:06 data refresh: the active roadwork 「42-47K內線移動施工」 was merged into the closure notice 「15-17日23-6時封中和至土城」 (range 35.9–47). The summary only says 「15-17 日 23-6 時封中和至土城」, so readers can't see that there is roadwork right now.
- **Proposed rule (to discuss):**
  - When merging, pick the summary as follows. Option A: if the descriptions differ, list several (at most 2 + 「等」). Option B: don't merge an advance notice that has a date and time with an active roadwork; keep them as separate events.
  - Merging two exits: list both exits, 「竹北、新竹出口」.
- **Acceptance scenarios:**
  - 竹北出口壅塞 + 新竹出口壅塞 (same direction, adjacent) → summary contains both 竹北 and 新竹.
  - Closure notice + active roadwork on overlapping stretches → whichever option is chosen.

## P6 Exit accidents don't become events (needs a decision)

- **Symptom:**
  - 12:10: 「交通事故 內壢出口事故請小心駕駛」 and similar, 6 southbound 國1 boards (36.5–55.8K).
  - 18:10: 「國3 北向霧峰出口外線事故」 and 「交通事故 霧峰出口外線事故請小心」, 2 boards.
  - All stay in 其他看板訊息, and the 事故 count on screen is 0.
- **Root cause:** `backend/app/domain/events.py:84,97`. A message that only names an exit and has no km (place_only) becomes an event only when it is 「壅塞類 + 出口」 (004 R-01). Accidents are not included.
- **Decision needed:**
  - Extend the 004 R-01 rule to 「事故類 + 單一出口」 → an event located at that exit.
  - Note the difference: accidents are higher risk than congestion, so a missed event costs more. But 「某出口事故」 may mean on the ramp rather than on the main line.
- **Acceptance scenario (if adopted):** 「內壢出口事故請小心駕駛」 (southbound board) → 1 southbound accident event, km at the 內壢 exit. 「事故使用 1968App 通報」 and 「擺放故障標誌 遠離二次事故」 still do not become events.

## P7 Exit message on a local-road board (no direction)

- **Symptom:** `CMS-N1-N-33-L-1` (local-road board, km 33.1, direction None) 「林口出口壅塞」 → event `bcfbc3f80695` with direction None, 41.5K. This happened at both 09:10 and 18:10.
  - The board is at 五股, so going south reaches 林口. The message more likely means the southbound 林口 exit.
  - Meanwhile 「林口出口壅塞」 on a northbound main-line board was merged into the northbound event, so the two directions don't line up.
- **Proposed rule:**
  - A local-road board (no direction) with an exit message that has no direction word: infer the direction from where the board is relative to the exit km (board km < exit km → increasing direction).
  - Or, if inference is unreliable, keep it in 其他看板訊息.
- **Acceptance scenario:** a board with direction None at 33.1K, 「林口出口壅塞」 → a southbound event, or no event (whichever is chosen).

## P9 Range with no K is not parsed (only followed by 壅塞 is accepted)

- **Symptom (22:10, 9 messages):**
  - 國1 `CMS-N1-S-23.600-M` 「32至34內2線施工」
  - 國3 「27至29外線施工」「25至23外線施工」 ×2, 「24至21外線施工」, 「69至65外2線施工」 ×4
  - All stay in 其他看板訊息. The same stretch already has a work event from other boards that use 「32-34K」 / 「69-65K」 (`cad4f381ac51`, `faae052edf18`, `483ad6ea8ada`, `487330317fb9`), so these messages are not merged into it.
  - The 18:10 「11至8壅塞」 was parsed (see P2). That is because the existing rule allows it when 壅塞 follows.
- **Root cause:** `interpret.py:17` `RE_RANGE`. A range with no K is only accepted when followed by `(?:多處)?壅塞`.
- **Proposed rule:** a range 「n至n」/「n-n」 with no K, immediately followed by a lane word (內/中/外 + optional number + 線, 路肩, n 車道) or 施工, is treated as a km range.
  - It must not match date and time windows: 「15-17日」「22-6時」 are followed by 日 or 時 and don't qualify.
  - Write tests to guard against regex backtracking (same lesson as 004 DEC-11).
- **Acceptance scenarios:**
  - 「32至34內2線施工」 (southbound board) → linked to the 32–34K surface work event.
  - 「15-17日23-6時封中和至土城」 does not produce a 15–17K or 23–6K range.

## P10 Night exit closure during its active window is not an event (needs a decision)

- **Symptom (22:10, data time 22:04, inside the closure window):**
  - 「15日22-6 封幼獅北向出口」 / 「15日22-6時 封閉 (國1)幼獅北向出口」: 10 boards, both directions.
  - 「15-17日22-6時封(國1)台北出口往士林」 / 「15日22-6封台北北出往士林」: 18 boards.
  - All have eventId null. On screen, 國1 北向 楊梅→內壢 shows 「目前沒有狀況」 with 0 roadwork; only 其他看板訊息 (1) shows the closure (screenshot `20261215-2210/shots/n1-n-yangmei-neili*.jpg`).
  - Meanwhile 「15-17日23-6時封中和至土城」 hits 「甲至乙」 and **has been an event since before 23:00** (`9c73b2f395d5`, 35.9–43K, 30 boards). Both are night closure notices with a date and time, yet one becomes an event and the other doesn't.
- **Root cause:**
  - The 「甲至乙」 path doesn't check for a date or time, so it always becomes an event.
  - A single exit with no km (place_only) becomes an event only for congestion (004 R-01). The date/time exclusion only applies on the alias path (004 R-05 d; alias withdrawn in 005).
  - DEC-9 rejected 「parse the date/time window to decide whether it is in effect」 (too broad).
- **Decision needed (options):**
  - A. Keep as is (closures stay in 其他看板訊息). Write the 甲至乙 / single-exit difference down as a known limitation.
  - B. A closure on a single exit (「封…出口」「…出口封閉」) becomes a point event at that exit whether or not it has a date, aligned with 甲至乙. The summary keeps the time window. Risk: an advance notice shows as an event before the window starts (中和至土城 already does this).
  - C. Parse a simple 「d日 / d-d日 + h-h時」 window and make it an event only when the current time is inside it. Most accurate, but this is the range DEC-9 rejected; it needs a new DEC and is too big for a light change.
  - Initial recommendation: B (consistent with 甲至乙, and the change stays small).
- **Acceptance scenario (if B):** at 22:04, 「15日22-6 封幼獅北向出口」 → 1 work event at the 幼獅 exit, direction from the text (北向), summary containing 「15 日 22-6 封幼獅北向出口」. 「20日 6-11時 封閉堤頂大道北向出口」 depends on P3 (堤頂 not in the place table).

## P8 Interchange name variant 「坪林交流道」

- **Symptom:** 12:10 國5 「坪林交流道 內側移動施工」 ×3 boards. The place-table name is 「坪林交控」, so the message can't be located and stays in 其他看板訊息.
- **Proposed rule:** a small table of name variants (坪林交流道 → 坪林交控). Note this is different in nature from the alias mechanism withdrawn in 005: that one used city road names to locate events, while this one maps different names for the same interchange.
- **Low priority:** the message has no km either. Becoming an event would need a 「交流道附近施工」 rule.

## O1 Exit 車多 / 回堵 (004 DEC-13): observation only

- Exit congestion messages per run:
  - 09:10: 21 (20 became events).
  - 12:10: 1.
  - 18:10: 50 (47 became events; the 3 環北 ones did not, see P3).
  - 22:10: 0.
- **Exit 車多: 0 and exit 回堵: 0 in every run.** There is currently no data supporting revisiting DEC-13. Keep it as is.

## Verified correct (regression baseline)

- 濱江街往建國高架 (005 CR-01): stays in 其他看板訊息, eventId null.
- Empty-bracket summaries (004 CR-02): 0.
- Other roads are excluded: 「30 東向5-6K」, 「30 西向1-0K」, 「西向7-3K」 are not turned into 國3 or 國1 events.
- Cross-direction boards: when a board's direction differs from the 「南向」/「北向」 in its text, the text wins (for example 國3 南向 232.8K, 彰化系統出口).
- Closure time windows are kept in summaries (「15-17 日 23-6 時封中和至土城」).
- Advance closure notices (with date and time) stay in 其他看板訊息.
- Frontend matches the API (Chrome checks at 12:10, 18:10 and 22:10); console 0 errors.
- 22:10: text containing only 「平面」 (「施工維護 平面67-69K外線施工請小心」), even on a board flagged elevated → level surface ✅. Confirms that text wins over the board flag; P1 only affects text that contains both words.

## Code locations (for writing the impact analysis)

- `backend/app/domain/interpret.py:73-75`: level decision (P1, P2)
- `backend/app/domain/places.py:24-36`: place table loads only surface-road Sections (P3, P8)
- `backend/app/domain/summarize.py:17-28`: words removed from summaries (P4)
- `backend/app/domain/interpret.py:17`: `RE_RANGE` accepts a range with no K only when followed by 壅塞 (P9)
- `specs/004-requirement-refinement/spec.md` R-05 (d) and DEC-9; `specs/001-freeway-road-status/spec.md` FR-006: rules for messages that contain a date and time (P10)
- `backend/app/domain/events.py:84,97`: exit-congestion event rule (P6); merging and summary selection (P5, around build_events)
