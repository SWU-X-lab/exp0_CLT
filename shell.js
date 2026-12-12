/* exp0_CLT 外壳：正式任务只使用系统生成的编号；同一输入框保留主试隐藏入口。 */
(function (global) {
    'use strict';
    const M = global.CDTMerged;
    const byId = id => global.document.getElementById(id);
    const selectedGroup = () => M.groupNumber(byId('subGroup').value);
    const issued = new Map();
    const debugCode = '00000';
    let starting = false;
    let resumeSession = null;
    const formalID = () => issued.get(selectedGroup()) || '';

    function refreshHint() {
        const group = selectedGroup();
        const subject = byId('subjectID');
        const debug = subject.value === debugCode;
        if (group && !debug) {
            subject.readOnly = true;
        } else {
            subject.readOnly = false;
        }
        if (group && !issued.has(group)) issued.set(group, M.generateSubjectID(group));
        if (subject.value !== debugCode) subject.value = formalID();
        const mode = group === 1 ? 'T 组：先做 traditional，再做 compare。'
            : group === 2 ? 'C 组：先做 compare，再做 traditional。' : '请选择主试分配的组别。';
        const hint = byId('shell-order-hint');
        if (hint) hint.textContent = mode + ' 两任务间休息 30 秒，最后合并下载一个 Excel。';
    }
    function start() {
        if (starting || M.jatosMode() && (!M.jatosBridge() || M.readSession())) return;
        const group = selectedGroup();
        const debug = byId('subjectID').value === debugCode;
        if (!debug) {
            byId('subjectID').value = formalID();
            if (!group || !byId('setup-form').reportValidity()) return;
        }
        const assignedGroup = group || (Math.random() < 0.5 ? 1 : 2);
        const session = M.createSession({
            group: debug ? 0 : group,
            subjectID: debug ? debugCode : formalID(),
            debugMode: debug, assignedGroup
        });
        try {
            M.writeSession(session);
        } catch (error) {
            byId('setup-status').textContent = '无法在此浏览器暂存实验数据。请联系主试。';
            return;
        }
        starting = true;
        M.navigate(M.buildTaskUrl(session.order[0], 1, session.sessionId));
    }
    function showJatosRecovery() {
        if (!M.jatosMode()) return false;
        if (!M.jatosBridge()) {
            byId('setup-form').classList.add('hidden');
            byId('shell-order-hint')?.classList.add('hidden');
            byId('setup-status').textContent = '无法找到有效 JATOS 会话。请从研究运行链接重新打开，不要直接访问任务页面。';
            return true;
        }
        const s = M.readSession();
        if (!s) return false;
        byId('setup-form').classList.add('hidden');
        byId('shell-order-hint')?.classList.add('hidden');
        byId('jatos-resume').classList.remove('hidden');
        byId('jatos-resume-info').textContent = '已找到本次实验（' + s.subjectID +
            '）。已完成的任务保留；未完成的任务从该任务指导语重新开始。';
        resumeSession = () => {
            const session = M.readSession();
            if (!session || session.sessionId !== s.sessionId) return;
            const [first, second] = session.order;
            if (session.tasks[second].verifiedComplete && session.tasks[first].verifiedComplete) {
                M.navigate(M.buildDoneUrl(session.sessionId));
            } else if (session.tasks[first].verifiedComplete) {
                M.navigate(session.betweenTasksRested
                    ? M.buildTaskUrl(second, 2, session.sessionId) : M.buildRestUrl(session.sessionId));
            } else {
                M.navigate(M.buildTaskUrl(first, 1, session.sessionId));
            }
        };
        return true;
    }
    function init() {
        if (M.query().get('phase') === 'done') {
            byId('setup-phase').classList.add('hidden');
            byId('done-phase').classList.remove('hidden');
            M.jatosBridge()?.releaseInstructionFullscreen?.();
            global.CDTMergedExport.run();
            return;
        }
        document.addEventListener('keydown', event => {
            if (event.code !== 'Space' || event.repeat || !event.isTrusted || byId('setup-phase').classList.contains('hidden')) return;
            event.preventDefault();
            if (resumeSession) resumeSession();
            else start();
        });
        if (showJatosRecovery()) return;
        byId('subGroup').addEventListener('change', refreshHint);
        const subject = byId('subjectID');
        // Permit typing or pasting the reserved code, but never save a hand-edited formal ID.
        subject.addEventListener('focus', () => subject.select());
        subject.addEventListener('input', () => {
            if (!/^0{0,5}$/.test(subject.value)) {
                subject.value = formalID();
                subject.select();
            }
        });
        subject.addEventListener('blur', () => {
            if (subject.value !== debugCode) subject.value = formalID();
        });
        byId('setup-form').addEventListener('submit', event => {
            event.preventDefault();
        });
        refreshHint();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})(window);
