# Mockup builds

> 發布時以 scratch 包裝檔加上 `<!DOCTYPE html>`、`<html lang>`、charset／viewport 與 `claude:search` meta（artifact 伺服器要求完整 HTML 文件），build 快照本身不含外殼。

| build | 模式 | base | 摘要 | 結果 | sha256 | artifact 版本 | 狀態 |
|-------|------|------|------|------|--------|---------------|------|
| v1-b01 | new | — | 依 brief v1 全部畫面 | 完成 | c0c34c85 | 1796986807-10a2 | 已發布（被 v1-b02 取代） |
| v1-b02 | patch | v1-b01 | C01 定位例外加「重新定位」 | 完成 | 8676f894 | 1796994922-02b5 | 已凍結 |
