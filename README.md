# exp0_CLT

变化定位任务的 Traditional（键盘）和 Compare（鼠标）整合成一次实验。两套任务源代码直接放在本仓库的 `traditional/` 和 `compare/` 中，入口按组别切换目录。普通克隆或下载 ZIP 即可运行，无需子模块、第三方仓库或联网加载 Excel 库。

## 被试和主试流程

1. 首页选择 T 或 C：T 先做 Traditional，C 先做 Compare。正式编号自动生成并锁定，两个任务和导出使用同一个编号。主试可打开独立调试入口并输入 `00000`；可先选择组别以验收指定顺序，否则程序随机选择。
2. 子任务先展示指导语，后由被试明确开始。Compare 的正式鼠标锁定由该页面的真实点击触发。台式机请使用支持 Pointer Lock 的 Chrome 或 Edge；如浏览器拒绝锁定，程序留在指导语，允许重试。
3. 正式每任务 60 试次（SS4/SS6 各 30，3×20），调试 24 试次（各 12，3×8）。组间休息 15 秒，两个任务间休息 30 秒。正式必须等倒计时结束后再按 SPACE，调试可跳过。最后一组结束后显示该组和本任务总正确率，等待 SPACE。
4. 第一个任务完成只暂存 Excel；两个任务全部完成才自动下载合并 Excel（正式共 120 行，调试共 48 行）。保留兜底手动下载。浏览器中断不视为完成、不自动跳到下个任务；当前页面已生成的数据可从未完成页面单独下载（文件名以 `PARTIAL_` 开头）。
5. 平衡的是探测阵列中**变化后的新色**：每个任务单独打散配额，正式每色 6 或 7 次，调试每色 2 或 3 次；练习不占用正式配额，预定新色不出现在记忆阵列中。

## 运行和数据

在仓库目录运行 `python -m http.server 8000`，打开 <http://localhost:8000/>。不要双击 HTML 文件，也不要在两任务之间换域名、端口或构建版本。浏览器要允许同源本地存储。

数据只保存在本地，不上传云端。合并 Excel 包含 `Session Info`、`All Trials`、两套任务各自的试次和 K 值等工作表。核对文件下载成功后再关闭页面，避免在实际实验中途更新代码。

## 开发者验证

```bash
node --test tests/merged.test.cjs traditional/tests/clt-data-integrity.test.cjs compare/tests/data-integrity.test.cjs
# 可选：安装 Playwright 的 Python 包和 Chromium 后运行真实浏览器流程测试
python tests/browser-flow.py
```

初始捆绑源码来自 `SWU-X-lab/clt-traditional@6f2fca6d` 与 `irisakj114/clt_compare@4fed36e`；这些记录仅用于追溯，运行时不读取源仓库。
