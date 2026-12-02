# exp0_CLT

`exp0_CLT` 将变化定位任务的 traditional 版与 compare 版组合为一次实验。两个任务的刺激参数和任务内流程沿用各自原程序；本目录主要增加统一组别、匿名编号、任务间休息和最终合并导出。

## 被试流程

- 首页仅选择组别：T 组先做 traditional，再做 compare；C 组先做 compare，再做 traditional。
- 程序自动生成 `T` 或 `C` 加 5 位随机数字的 Subject ID，两个任务共用同一编号。
- 第一个任务结束后强制休息 30 秒；倒计时结束后按 SPACE 进入第二个任务。
- 第二个任务结束后才显示统一结束页，并下载一个合并 Excel。文件包含 `Session Info`、`All Trials` 及两个任务各自的原始工作表。
- 各任务内部 block 间休息仍保持源程序设定，不因任务间 30 秒休息而改变。

## 启动要求

请通过 GitHub Pages 或本地 HTTP 服务器打开首页，不要直接用 `file://` 打开。合并会话与两个任务工作簿通过同源 `localStorage` 暂存。compare 任务需浏览器支持并允许 Pointer Lock，建议使用最新版 Chrome 或 Edge；如果浏览器拒绝指针锁定，该任务不会开始。

在项目目录运行本地静态服务器的示例：

```bash
python -m http.server 8000
```

然后在浏览器打开 `http://localhost:8000/`。离线运行需要网络连接以外的依赖均在目录内；Supabase CDN 仅为源任务的独立模式兼容保留，合并模式不上传云端。

## 数据与故障处理

- 每个子任务生成的 Excel 会先暂存到浏览器本地会话；两任务全部完成后再合并下载。
- 若本地暂存失败，程序会停留在当前任务页面并显示错误，不继续到休息页或结束页。请勿关闭页面，联系主试处理。
- 浏览器清理站点数据、隐私模式限制存储或中途更换域名/端口，都可能让同源会话不可用。请全程使用同一个 HTTP 地址，并在实验结束后确认下载文件。
- 该合并版仅做本地合并导出，不执行云端保存。正式实验请将最终 Excel 按研究数据管理流程保存。

## 测试

在项目目录运行：

```bash
node --test tests/merged.test.cjs traditional/tests/clt-data-integrity.test.cjs compare/tests/data-integrity.test.cjs
```
