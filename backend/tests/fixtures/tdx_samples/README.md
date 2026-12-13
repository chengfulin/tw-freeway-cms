# TDX 真實樣本（T001 冒煙結果）

產生：`backend/tools/tdx_smoke.py`，2026-12-12T14:05:08+00:00。樣本不含 token、Authorization header、client id／secret（寫檔前程式斷言）。

| 資料集 | 端點 | HTTP | 根層鍵 | 清單鍵 | 筆數 | 根層 UpdateTime | 每筆 UpdateTime |
|---|---|---|---|---|---|---|---|
| cms_static | `/v2/Road/Traffic/CMS/Freeway?$format=JSON` | 200 | UpdateTime, UpdateInterval, SrcUpdateTime, SrcUpdateInterval, AuthorityCode, LinkVersion, CMSs | CMSs | 999 | 有 | 無 |
| cms_live | `/v2/Road/Traffic/Live/CMS/Freeway?$format=JSON` | 200 | UpdateTime, UpdateInterval, SrcUpdateTime, SrcUpdateInterval, AuthorityCode, CMSLives | CMSLives | 1001 | 有 | 無 |
| section | `/v2/Road/Traffic/Section/Freeway?$format=JSON` | 200 | UpdateTime, UpdateInterval, SrcUpdateTime, SrcUpdateInterval, AuthorityCode, LinkVersion, Sections | Sections | 464 | 有 | 無 |
| vd_static | `/v2/Road/Traffic/VD/Freeway?$format=JSON` | 200 | UpdateTime, UpdateInterval, SrcUpdateTime, SrcUpdateInterval, AuthorityCode, LinkVersion, VDs | VDs | 3296 | 有 | 無 |

## 欄位檢查（research R-2 預期）

- **cms_static**：`CMSID` ok；`RoadID` ok；`RoadName` ok；`RoadDirection` ok；`LocationMile` ok；`PositionLat` ok；`PositionLon` ok；`RoadSection.Start` ok；`RoadSection.End` ok
  - 共用 RoadID 的 RoadName：000020: 國道2號（13）；000030: 國道3號（289）, 港西聯絡道（2）；000050: 國道5號（115）
- **cms_live**：`CMSID` ok；`Messages` ok；`UpdateTime` 僅根層
  - `Messages` 結構：list[Priority, Text, Type]
- **section**：`RoadID` ok；`RoadName` ok；`RoadSection.Start` ok；`RoadSection.End` ok；`SectionMile.StartKM` ok；`SectionMile.EndKM` ok
  - 共用 RoadID 的 RoadName：000020: 國道2號（12）；000030: 國道3號（166）；000050: 國道5號（12）
- **vd_static**：`VDID` ok；`RoadID` ok；`RoadName` ok；`LocationMile` ok；`PositionLat` ok；`PositionLon` ok
  - 共用 RoadID 的 RoadName：000020: 國道2號（79）；000030: 國道3號（1215）, 南港聯絡道（1）；000050: 國道5號（152）

**資料時間取法定案**：根層 `UpdateTime`（research R-2 風險 4）。

## 待回寫 research R-2

- cms_live 欄位 `UpdateTime`：僅根層

## 補充（T001 人工整理；重跑腳本會覆寫本檔，需一併保留）

- 四個資料集的紀錄陣列鍵：`CMSs`、`CMSLives`、`Sections`、`VDs`；根層另有 `UpdateInterval`、`SrcUpdateTime`、
  `SrcUpdateInterval`、`AuthorityCode`（靜態另有 `LinkVersion`）。
- `cms_live` 每筆無 `UpdateTime`，改有 `DataCollectTime`、`Status`、`MessageStatus`；`Messages` 為
  `[{Text, Type, Priority}]` 陣列。資料時間定案取**根層 `UpdateTime`**（與 R-2 風險 4 首選一致）。
- 高架：`RoadID` `00001A`，`RoadName`「國道1號汐止五股高架道路」；CMSID 無「-高架」字尾（如 `CMS-N1-S-15.800-M`），
  層別只能由 RoadID 判定。
- 聯絡道共用 RoadID：本次全量中 `000030` 帶「港西聯絡道」（CMS 2 筆）、「南港聯絡道」（VD 1 筆）；Section 全量無聯絡道；
  `000020` 未見聯絡道名稱。`RoadName` 主線字串為「國道2號」「國道3號」「國道5號」。
- Section 起訖名稱不帶「交流道」字尾（如「基隆」「八堵」），CMS／VD 的 `RoadSection` 則帶（「基隆交流道」）。
- 本次全量 VD 靜態 `RoadDirection` 不在根紀錄（在 `DetectionLinks[].RoadDirection`）。
- TDX 一般會員速率限制：冒煙後立即再連打 4 個資料集即收到 HTTP 429「API rate limit exceeded」。
