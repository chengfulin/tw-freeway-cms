# Mockup builds

> 發布時以 scratch 包裝檔加上 `<!DOCTYPE html>`、`<html lang>`、charset／viewport 與 `claude:search` meta（artifact 伺服器要求完整 HTML 文件），build 快照本身不含外殼。

| build | 模式 | base | 摘要 | 結果 | sha256 | artifact 版本 | 狀態 |
|-------|------|------|------|------|--------|---------------|------|
| v1-b01 | new | — | 依 brief v1 全部畫面 | 完成 | c0c34c85 | 1796986807-10a2 | 已發布（被 v1-b02 取代） |
| v1-b02 | patch | v1-b01 | C01 定位例外加「重新定位」 | 完成 | 8676f894 | 1796994922-02b5 | 已凍結 |
| v2-b01 | revise | v1-b02 | brief v2 本版異動（更新失敗標示、篩選文案、段內播報、展示補強、B 類核對） | 完成 5 | e89c436a | 1797037981-d66b | 已凍結（v2） |
| v3-b01 | revise | v2-b01 | brief v3 本版異動（結論句播報順序、例外畫面重新定位展示、B 類核對） | 完成 3 | cf3baf8d | 1797049177-8015 | 已凍結 |
