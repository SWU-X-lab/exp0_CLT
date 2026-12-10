# exp0_CLT

变化定位任务的 Traditional（键盘）和 Compare（鼠标）整合成一次实验。两套任务源代码直接放在本仓库的 `traditional/` 和 `compare/` 中，入口按组别切换目录。普通克隆或下载 ZIP 即可运行，无需子模块、第三方仓库或联网加载 Excel 库。

## 被试和主试流程

1. 首页选择 T 或 C：T 先做 Traditional，C 先做 Compare。正式编号自动生成，普通手动修改不生效，两个任务和导出使用同一个编号。主试可直接在同一被试编号框输入 `00000` 后按 SPACE，页面不显示调试提示；可先选择组别以验收指定顺序，否则程序随机选择。
2. 填写信息和阅读指导语时不主动请求全屏；阅读后按 SPACE 时申请并确认全屏，成功后才呈现练习或正式试次。信息填写完成后按 SPACE 显示指导语和原有示意图，阅读后再次按 SPACE 开始本任务，不需要点击开始按钮。若全屏或鼠标锁定被拒绝，指导语保持可见，可按 SPACE 重试。JATOS 在一个组件内切换时保持全屏。Compare 正式任务按 SPACE 开始后才申请鼠标指针锁定。
3. 正式每任务 60 试次（SS4/SS6 各 30，3×20），调试 24 试次（各 12，3×8）。组间休息 15 秒（调试可跳过）。第一个任务结束后自动暂存，同一休息页显示最后一区块和本任务总正确率、提示语及 30 秒倒计时；正式与调试均需等待倒计时结束，再按 SPACE 键结束休息并进入下一任务。第二个任务末显示正确率，按 SPACE 结束实验。
4. 第一个任务完成只暂存 Excel；两个任务全部完成才自动下载合并 Excel（正式共 120 行，调试共 48 行）。保留兜底手动下载。浏览器中断不视为完成、不自动跳到下个任务；当前页面已生成的数据可从未完成页面单独下载（文件名以 `PARTIAL_` 开头）。
5. 平衡的是探测阵列中**变化后的新色**：每个任务单独打散配额，正式每色 6 或 7 次，调试每色 2 或 3 次；练习不占用正式配额，预定新色不出现在记忆阵列中。

## 运行和数据

在仓库目录运行 `python -m http.server 8000`，打开 <http://localhost:8000/>。不要双击 HTML 文件，也不要在两任务之间换域名、端口或构建版本。浏览器要允许同源本地存储。

数据只保存在本地，不上传云端。合并 Excel 包含 `Session Info`、`All Trials`、两套任务各自的试次和 K 值等工作表。鼠标任务新增逐试次列 `MouseHitChangeTarget`：命中实际变色色块为 1、点击其他色块或超时为 0，中断留空。该列进入任务工作表、合并 `All Trials` 和 JATOS JSON；不改变原 `Accuracy` 或 K 统计。旧云表的降级保存仍只保留基础列，请以完整本地 Excel 或 JATOS JSON 分析新增列。核对文件下载成功后再关闭页面，避免在实际实验中途更新代码。

## 开发者验证

```bash
node --test tests/*.test.cjs traditional/tests/clt-data-integrity.test.cjs compare/tests/data-integrity.test.cjs
# 可选：安装 Playwright 的 Python 包和 Chromium 后运行浏览器流程测试
python tests/entry-controls.py
python tests/fullscreen-boundary.py
python tests/browser-flow.py
python tests/jatos-browser-flow.py
```

初始捆绑源码来自 `SWU-X-lab/clt-traditional@6f2fca6d` 与 `irisakj114/clt_compare@4fed36e`；这些记录仅用于追溯，运行时不读取源仓库。

## JATOS / MindProbe 运行（独立入口）

- 本地 HTTP 或 Pages 仍从 `index.html` 进入，只下载 Excel。JATOS 从 `jatos.html` 进入；不要将两个子任务或中途休息设为独立 Component。
- 运行 `python scripts/build_jatos_assets.py exp0_CLT-assets.zip`。这是运行目录 ZIP，不是 JATOS Study 的 `.jzip`。在新的隔离 Study 中，将 ZIP 里的内容放在 Study assets 目录根部，并配置**一个** Component，HTML 路径填 `jatos.html`，打开该 Component 的可重新加载（reloadable）选项以允许刷新恢复。保持子目录结构。不要自己复制 `jatos.js`，由服务器提供。不需要关闭或修改服务器 CSP：组件只加载本 Study 内预先指定的四个实验页面。以该 Component 的 JATOS 运行链接打开。
- 两任务共用同一个 Component。最后一个反馈页按 Space 后先提供 Excel（自动下载和手动入口），再将两任务的 120 行和 K 值作为一次 JSON Result Data 提交。只有 JATOS 确认收到数据后才正常结束 Study。在网络失败时请先下载 Excel 再点「重试」；若保存已确认、仅结束失败，重试不再上传。重试使用覆盖式提交而非追加。
- 调试号 `00000` 和中断结果只在浏览器本地处理，不提交或结束 JATOS。恢复使用同一浏览器、同一标签页和同一个 JATOS 结果：已结束的任务与休息状态可保留，未完成的任务从指导语重新开始，不承诺在试次中间、关掉标签页后或跨设备恢复。JATOS 刷新可生成新的组件结果 ID（管理页可能看到空的 `RELOADED` 行），浏览器按研究结果和组件 ID 继续同一个本地会话，不另生成被试编号。已得到提交确认的结果不重复提交；若网络故障导致提交回执未知、同时刷新产生新结果行，分析时可按 JSON 中稳定的 `session.sessionId` 去重。并行参与不会借用另一参与的会话；不把编号、数据或续做信息写入 Batch Session。
- 若运行环境阻止同源 iframe 全屏或 Pointer Lock，Compare 会停在指导语并提示重试。请用 Chrome/Edge，先在隔离 Study 验证两种顺序、下载、结果内容以及 JATOS 完成状态，再安排正式收数。

JATOS 实现沿用 [存储设计的隔离与非跳转结束原则](https://github.com/SWU-X-lab/jatos-storage-template/tree/9d2ed64a1d9b318680fb0d144e135c22c0bb38c0)。合并实验每次只交一份完整 Result Data，不使用模板面向单任务的逐试次追加及跨设备 Batch Session 机制。部署 API 见 [JATOS 官方文档](https://www.jatos.org/jatos.js-Reference.html)。
