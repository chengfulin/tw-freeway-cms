# TDX 樣本（T001 冒煙結果）

**狀態：阻塞，待使用者提供金鑰。** 尚未以真實 TDX 金鑰執行冒煙腳本，research R-2 的端點路徑、
欄位大小寫、`Messages` 結構與 `UpdateTime` 位置**未驗證**。

- 目前只有 `provisional/` 手寫暫定樣本（T002，每檔 `"_provisional": true`），依 R-2 預期欄位撰寫，
  **不算 R-2 驗證完成**；adapter 契約測試（T028）與舊工具期望值（T007）暫以它為輸入。
- 取得金鑰後於 `backend/` 執行（金鑰只設在 shell，不寫入任何檔案）：

  ```bash
  TDX_CLIENT_ID=... TDX_CLIENT_SECRET=... uv run python tools/tdx_smoke.py
  ```

  腳本會寫入本目錄 `cms_static.json`、`cms_live.json`、`section.json`、`vd_static.json` 並以結論覆寫本檔
  （含「待回寫 research R-2」清單）。之後刪除 `provisional/`、重跑 T028 與 T007
  （`LEGACY_FREEWAY_CMS_PATH=... uv run python tests/differential/gen_legacy_expected.py`）並提交。
