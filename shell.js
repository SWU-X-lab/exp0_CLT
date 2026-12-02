/* exp0_CLT 外壳：T=traditional 优先，C=compare 优先。 */
(function (global) {
    'use strict';
    const M = global.CDTMerged;
    const byId = id => global.document.getElementById(id);
    function show(id) {
        for (const screen of ['setup-phase', 'done-phase']) {
            const el = byId(screen);
            if (el) el.classList.toggle('hidden', screen !== id);
        }
    }
    function selectedGroup() {
        const value = String((byId('subGroup') || {}).value || '').trim().toUpperCase();
        return value === 'T' ? '1' : value === 'C' ? '2' : '';
    }
    function updateDebugLock() {
        const subject = byId('subjectID');
        const select = byId('subGroup');
        const debug = String(subject ? subject.value : '').trim() === '00000';
        if (debug) {
            if (select && !Object.prototype.hasOwnProperty.call(select.dataset, 'debugValue')) {
                select.dataset.debugValue = select.value;
                select.value = Math.random() < 0.5 ? 'T' : 'C';
            }
        } else if (select && Object.prototype.hasOwnProperty.call(select.dataset, 'debugValue')) {
            select.value = select.dataset.debugValue;
            delete select.dataset.debugValue;
        }
        if (select) select.disabled = debug;
        if (subject) subject.readOnly = !debug && !!subject.dataset.generatedFor;
    }
    function refreshHint() {
        const subject = byId('subjectID');
        const group = selectedGroup();
        if (subject) {
            if (String(subject.value || '').trim() === '00000') {
                subject.value = '00000';
            } else if (group && global.document.activeElement !== subject) {
                if (!subject.dataset.generatedFor || subject.dataset.generatedFor !== group) {
                    subject.value = M.generateSubjectID(group);
                    subject.dataset.generatedFor = group;
                }
            } else if (!group) {
                if (subject.dataset.generatedFor) {
                    subject.value = '';
                    delete subject.dataset.generatedFor;
                }
            } else if (subject.dataset.generatedFor) {
                subject.value = '';
                delete subject.dataset.generatedFor;
            }
            subject.readOnly = String(subject.value || '').trim() !== '00000' && !!subject.dataset.generatedFor;
        }
        const hint = byId('shell-order-hint');
        if (!hint) return;
        const g = selectedGroup();
        hint.textContent = g === '1'
            ? 'T 组：先做 traditional 版，再做 compare 版。Subject ID 将由 T 和 5 位随机数自动生成；两个任务间强制休息 30 秒，完成后合并导出一个 Excel。'
            : g === '2'
                ? 'C 组：先做 compare 版，再做 traditional 版。Subject ID 将由 C 和 5 位随机数自动生成；两个任务间强制休息 30 秒，完成后合并导出一个 Excel。'
                : 'Subject ID 将根据组别和 5 位随机数自动生成。两个任务间强制休息 30 秒，全部完成后合并导出一个 Excel。';
    }
    function start() {
        const subjectEl = byId('subjectID');
        const subjectID = String((subjectEl || {}).value || '').trim();
        const debug = subjectID === '00000';
        updateDebugLock();
        const form = byId('setup-form');
        if (form && !form.reportValidity()) return;
        const selected = selectedGroup();
        const assignedGroup = Number(selected);
        if (!assignedGroup) {
            alert('请选择 T（先做 traditional 版）或 C（先做 compare 版）。');
            byId('subGroup').focus();
            return;
        }
        const session = M.createSession({
            group: debug ? '0' : String(assignedGroup),
            subjectID: debug ? '00000' : M.generateSubjectID(assignedGroup),
            participantCode: '',
            debugMode: debug,
            assignedGroup
        });
        M.clearSession();
        M.writeSession(session);
        global.location.href = M.buildTaskUrl(session.order[0], 1, session.sessionId);
    }
    function init() {
        if (!M) return;
        if (new URLSearchParams(global.location.search || '').get('phase') === 'done') {
            show('done-phase');
            global.CDTMergedExport.run();
            return;
        }
        show('setup-phase');
        byId('subGroup').addEventListener('change', refreshHint);
        const subject = byId('subjectID');
        if (subject) {
            subject.addEventListener('focus', function () {
                if (subject.dataset.generatedFor) {
                    subject.value = '';
                    delete subject.dataset.generatedFor;
                }
                subject.readOnly = false;
            });
            subject.addEventListener('input', function () {
                if (subject.value.trim() === '00000') {
                    delete subject.dataset.generatedFor;
                    updateDebugLock();
                    refreshHint();
                }
            });
            subject.addEventListener('blur', function () {
                if (subject.value.trim() !== '00000') {
                    subject.value = '';
                    delete subject.dataset.generatedFor;
                    refreshHint();
                    updateDebugLock();
                }
            });
        }
        byId('start-btn').addEventListener('click', start);
        refreshHint();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})(window);
