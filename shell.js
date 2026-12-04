/* exp0_CLT 外壳：正式编号只读，主试调试与正式入口分开。 */
(function (global) {
    'use strict';
    const M = global.CDTMerged;
    const byId = id => global.document.getElementById(id);
    const selectedGroup = () => M.groupNumber(byId('subGroup').value);
    const issued = new Map();

    function refreshHint() {
        const group = selectedGroup();
        if (group && !issued.has(group)) issued.set(group, M.generateSubjectID(group));
        byId('subjectID').value = issued.get(group) || '';
        const mode = group === 1 ? 'T 组：先做 traditional，再做 compare。'
            : group === 2 ? 'C 组：先做 compare，再做 traditional。' : '请选择主试分配的组别。';
        byId('shell-order-hint').textContent = mode + ' 两任务间休息 30 秒，最后合并下载一个 Excel。';
    }
    function start(debug) {
        if (M.jatosMode() && (!M.jatosBridge() || M.readSession())) return;
        const group = selectedGroup();
        if (!debug && !byId('setup-form').reportValidity()) return;
        if (debug && byId('debug-code').value.trim() !== '00000') {
            byId('debug-status').textContent = '请输入调试编号 00000。';
            byId('debug-code').focus();
            return;
        }
        const assignedGroup = group || (Math.random() < 0.5 ? 1 : 2);
        const session = M.createSession({
            group: debug ? 0 : group,
            subjectID: debug ? '00000' : issued.get(group),
            debugMode: debug, assignedGroup
        });
        try {
            M.writeSession(session);
        } catch (error) {
            byId('setup-status').textContent = '无法在此浏览器暂存实验数据。请联系主试。';
            return;
        }
        global.location.href = M.buildTaskUrl(session.order[0], 1, session.sessionId);
    }
    function showJatosRecovery() {
        if (!M.jatosMode()) return false;
        if (!M.jatosBridge()) {
            byId('setup-form').classList.add('hidden');
            byId('debug-entry').classList.add('hidden');
            byId('shell-order-hint').classList.add('hidden');
            byId('setup-status').textContent = '无法找到有效 JATOS 会话。请从研究运行链接重新打开，不要直接访问任务页面。';
            return true;
        }
        const s = M.readSession();
        if (!s) return false;
        byId('setup-form').classList.add('hidden');
        byId('debug-entry').classList.add('hidden');
        byId('shell-order-hint').classList.add('hidden');
        byId('jatos-resume').classList.remove('hidden');
        byId('jatos-resume-info').textContent = '已找到本次实验（' + s.subjectID +
            '）。已完成的任务保留；未完成的任务从该任务指导语重新开始。';
        byId('jatos-resume-start').addEventListener('click', () => {
            const session = M.readSession();
            if (!session || session.sessionId !== s.sessionId) return;
            const [first, second] = session.order;
            if (session.tasks[second].verifiedComplete && session.tasks[first].verifiedComplete) {
                global.location.href = M.buildDoneUrl(session.sessionId);
            } else if (session.tasks[first].verifiedComplete) {
                global.location.href = session.betweenTasksRested
                    ? M.buildTaskUrl(second, 2, session.sessionId) : M.buildRestUrl(session.sessionId);
            } else {
                global.location.href = M.buildTaskUrl(first, 1, session.sessionId);
            }
        });
        return true;
    }
    function init() {
        if (new URLSearchParams(global.location.search).get('phase') === 'done') {
            byId('setup-phase').classList.add('hidden');
            byId('done-phase').classList.remove('hidden');
            global.CDTMergedExport.run();
            return;
        }
        if (showJatosRecovery()) return;
        byId('subGroup').addEventListener('change', refreshHint);
        byId('setup-form').addEventListener('submit', event => {
            event.preventDefault();
            start(false);
        });
        byId('debug-start').addEventListener('click', () => start(true));
        refreshHint();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})(window);
