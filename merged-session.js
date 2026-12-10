/* exp0_CLT 跨页面会话与合并流程控制。 */
(function (global) {
    'use strict';
    const SESSION_KEY = 'EXP0_CLT_SESSION_V1';
    const TASKS = Object.freeze({
        traditional: { dir: 'traditional', label: 'traditional 版', experiment: 'traditional' },
        compare: { dir: 'compare', label: 'compare 版', experiment: 'compare' }
    });
    const REST_SECONDS = 30;
    const groupNumber = value => String(value).toUpperCase() === 'T' || String(value) === '1' ? 1
        : String(value).toUpperCase() === 'C' || String(value) === '2' ? 2 : 0;
    const orderForGroup = group => Number(group) === 2 ? ['compare', 'traditional'] : ['traditional', 'compare'];
    function generateSubjectID(group) {
        const g = groupNumber(group);
        if (!g) return '00000';
        let n = '';
        for (let i = 0; i < 5; i++) n += Math.floor(Math.random() * 10);
        return (g === 1 ? 'T' : 'C') + n;
    }
    function makeId() {
        return global.crypto && global.crypto.randomUUID ? global.crypto.randomUUID()
            : 'exp0clt-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    }
    function jatosMode() { return query().get('jatos') === '1'; }
    function jatosBridge() {
        if (!jatosMode()) return null;
        try {
            if (!global.parent || global.parent === global) return null;
            const bridge = global.parent.Exp0Jatos;
            if (bridge?.context && typeof bridge.finalize === 'function') return bridge;
        } catch (_) { /* A different-origin frame cannot enter JATOS mode. */ }
        return null;
    }
    function jatosBinding() {
        const context = jatosBridge()?.context;
        if (!context || !/^\d+$/.test(context.studyResultId) || !/^\d+$/.test(context.componentId) ||
            !/^\d+$/.test(context.componentResultId)) return null;
        return {
            studyResultId: context.studyResultId,
            componentId: context.componentId,
            componentResultId: context.componentResultId
        };
    }
    function storageScope() {
        if (!jatosMode()) return { storage: global.localStorage, key: SESSION_KEY, binding: null };
        const binding = jatosBinding();
        return binding && {
            storage: global.sessionStorage,
            key: SESSION_KEY + ':JATOS:' + binding.studyResultId + ':' + binding.componentId,
            binding
        };
    }
    function matchesBinding(s, binding) {
        return (!s?.jatos && !binding) ||
            Boolean(binding && s?.jatos?.studyResultId === binding.studyResultId &&
                s?.jatos?.componentId === binding.componentId);
    }
    function modeParam() { return jatosMode() ? '&jatos=1' : ''; }
    function blankTask() { return { done: false, workbookB64: '', fileName: '', trialCount: 0, finishedAt: '', interruptionReason: '', verifiedComplete: false }; }
    function createSession(opts) {
        const o = opts || {};
        const group = groupNumber(o.group);
        const debugMode = !!o.debugMode || group === 0;
        const assignedGroup = groupNumber(o.assignedGroup || group);
        const jatos = jatosBinding();
        if (jatosMode() && !jatos) throw new Error('有效的 JATOS 会话尚未建立。');
        return {
            version: 1, sessionId: makeId(), group, jatos, debugMode, assignedGroup,
            subjectID: o.subjectID || (debugMode ? '00000' : generateSubjectID(group)),
            participantCode: String(o.participantCode || '').trim(),
            order: Array.isArray(o.order) ? o.order : orderForGroup(debugMode ? assignedGroup : group),
            tasks: { traditional: blankTask(), compare: blankTask() },
            betweenTasksRested: false,
            createdAt: new Date().toISOString()
        };
    }
    function readSession() {
        try {
            const scope = storageScope();
            if (!scope) return null;
            const s = JSON.parse(scope.storage.getItem(scope.key) || 'null');
            if (!s || s.version !== 1 || !s.tasks || !Array.isArray(s.order) || !matchesBinding(s, scope.binding)) return null;
            // Attach each recovered session to the active JATOS component result, not the expired reload row.
            if (scope.binding) s.jatos = scope.binding;
            return s;
        } catch (_) { return null; }
    }
    function writeSession(s) {
        const scope = storageScope();
        if (!scope || !matchesBinding(s, scope.binding)) throw new Error('实验会话与 JATOS 运行不一致。');
        scope.storage.setItem(scope.key, JSON.stringify({ ...s, jatos: scope.binding }));
    }
    function clearSession() {
        try { const scope = storageScope(); if (scope) scope.storage.removeItem(scope.key); }
        catch (_) { /* Best effort during successful cleanup. */ }
    }
    function currentRoute() {
        const location = global.location || {};
        if (location.href === 'about:srcdoc' && global.document?.baseURI) return new URL(global.document.baseURI);
        return location;
    }
    function query() { return new URLSearchParams(currentRoute().search || ''); }
    function navigate(next) {
        if (!jatosMode()) { global.location.href = next; return; }
        const bridge = jatosBridge();
        if (!bridge || typeof bridge.navigate !== 'function') throw new Error('JATOS 页面路由不可用。');
        void bridge.navigate(next, currentRoute().href);
    }
    function pagePrefix() { return /\/(traditional|compare)\/[^/]*$/.test(currentRoute().pathname || '') ? '../' : ''; }
    function currentTask() { const t = query().get('task'); return TASKS[t] ? t : null; }
    function buildTaskUrl(task, pos, sid) {
        const t = TASKS[task];
        if (!t) throw new Error('未知 CLT 任务：' + task);
        return pagePrefix() + t.dir + '/index.html?merged=1&task=' + task + '&pos=' + pos + '&sid=' + encodeURIComponent(sid) + modeParam();
    }
    function buildRestUrl(sid) { return pagePrefix() + 'between-rest.html?sid=' + encodeURIComponent(sid) + modeParam(); }
    function buildDoneUrl(sid) { return pagePrefix() + 'index.html?phase=done&sid=' + encodeURIComponent(sid) + modeParam(); }
    function isMerged() {
        const s = readSession();
        const task = currentTask();
        const pos = Number(query().get('pos') || 1);
        return query().get('merged') === '1' && !!s && !!task &&
            s.sessionId === query().get('sid') && s.order[pos - 1] === task && !s.tasks[task].verifiedComplete &&
            (pos !== 2 || s.tasks[s.order[0]].verifiedComplete);
    }
    let volatileWorkbook = null;
    function saveWorkbook(wb, fileName) {
        const b64 = global.XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
        if (!b64 || b64.slice(0, 2) !== 'UE') throw new Error('生成的 Excel 内容异常');
        const s = readSession(), task = currentTask();
        if (!s || !task || !isMerged()) throw new Error('合并会话或任务标识缺失');
        volatileWorkbook = { sessionId: s.sessionId, task, workbookB64: b64, fileName };
        s.tasks[task].workbookB64 = b64;
        s.tasks[task].fileName = fileName;
        try {
            writeSession(s);
        } catch (error) {
            s.tasks[task].workbookB64 = '';
            s.tasks[task].fileName = '';
            throw new Error('无法暂存本任务工作簿。请使用支持本地存储的 Chrome/Edge，并避免隐私模式。');
        }
    }
    function expectedTrials(s) { return s.debugMode ? 24 : 60; }
    function hasCompleteTrials(trials, s) {
        const count = expectedTrials(s);
        if (!Array.isArray(trials) || trials.length !== count) return false;
        const seen = new Set();
        const bins = {4: 0, 6: 0};
        for (const trial of trials) {
            if (!trial || ![4, 6].includes(trial.setSize) || !Number.isInteger(trial.TrialGlobal) ||
                trial.TrialGlobal < 1 || trial.TrialGlobal > count || seen.has(trial.TrialGlobal) ||
                trial.TrialStatus === 'interrupted') return false;
            seen.add(trial.TrialGlobal);
            bins[trial.setSize]++;
        }
        return bins[4] === count / 2 && bins[6] === count / 2;
    }
    function isFirstTask() { return isMerged() && Number(query().get('pos')) === 1; }
    function taskFeedback(trials) {
        const rows = trials.filter(row => row.TrialStatus !== 'interrupted');
        const percent = data => data.length ? Math.round(data.reduce((sum, row) => sum + row.accuracy, 0) / data.length * 100) : null;
        const lastBlock = Math.max(...rows.map(row => row.block));
        return { blockAccuracy: percent(rows.filter(row => row.block === lastBlock)), taskAccuracy: percent(rows) };
    }
    function finishTask(trials, interruptionReason = '') {
        const s = readSession(), task = currentTask();
        if (!s || !task || !isMerged()) throw new Error('会话已失效，无法进入下一步。');
        const pos = Number(query().get('pos') || 1);
        const data = s.tasks[task];
        const complete = !interruptionReason && hasCompleteTrials(trials, s);
        if (complete && !data.workbookB64) {
            throw new Error('本任务工作簿尚未暂存，不能进入下一步。');
        }
        data.done = complete;
        data.verifiedComplete = complete;
        data.trialCount = Array.isArray(trials) ? trials.length : 0;
        data.interruptionReason = complete ? '' : (interruptionReason || 'incomplete_trials');
        data.finishedAt = new Date().toISOString();
        data.feedback = complete ? taskFeedback(trials) : null;
        writeSession(s);
        if (!complete) return null;
        const next = s.order[pos] ? buildRestUrl(s.sessionId) : buildDoneUrl(s.sessionId);
        navigate(next);
        return next;
    }
    function showTaskFeedback(blockAccuracy, taskAccuracy) {
        const display = (value, label) => value == null ? label + '：暂无可统计试次' : label + '：' + value + '%';
        document.getElementById('final-acc').textContent = display(blockAccuracy, '最后一个区块正确率');
        document.getElementById('final-task-acc').textContent = display(taskAccuracy, '本任务总正确率');
        document.getElementById('task-finish-hint').textContent = Number(query().get('pos')) === 1
            ? '按 SPACE 进入两任务间休息'
            : '按 SPACE 结束实验';
    }
    function showPartial(error) {
        const status = document.getElementById('partial-status');
        const resume = document.getElementById('jatos-partial-return');
        if (resume && jatosBridge()) resume.classList.remove('hidden');
        status.textContent = error
            ? '本任务未完成，暂存失败：' + error.message + '。请保持页面开启，并联系主试。'
            : '本任务未完成，不会进入下一任务。请联系主试；如有部分试次，可单独下载并标记为未完成。';
        const s = readSession();
        const task = currentTask();
        const recovered = s && volatileWorkbook?.sessionId === s.sessionId && volatileWorkbook.task === task;
        const data = recovered ? volatileWorkbook : (s && s.tasks[task]);
        if (!data || !data.workbookB64 || data.done) return;
        const bytes = Uint8Array.from(global.atob(data.workbookB64), c => c.charCodeAt(0));
        const link = document.getElementById('partial-download');
        link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        link.download = 'PARTIAL_' + data.fileName;
        link.classList.remove('hidden');
    }
    function requestInstructionFullscreen() {
        const bridge = jatosBridge();
        try {
            // Call synchronously from the child page's click or Space before srcdoc navigation.
            void bridge?.requestInstructionFullscreen?.()?.catch(() => {});
        } catch (_) { /* The task's explicit fullscreen gate offers retry. */ }
    }
    function releaseDisplay() {
        // 浏览器状态事件以调用者已进入 upload / partial 阶段为准。
        try {
            if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
            if (document.fullscreenElement && document.exitFullscreen && !jatosBridge()?.isInstructionFullscreen?.()) {
                const promise = document.exitFullscreen();
                if (promise && typeof promise.catch === 'function') promise.catch(() => {});
            }
        } catch (_) { /* 浏览器已经退出全屏或鼠标锁定 */ }
    }
    function prefillSubPage() {
        if (query().get('merged') !== '1') return;
        const s = readSession(), task = currentTask(), pos = Number(query().get('pos') || 1);
        if (!isMerged()) {
            const setup = document.getElementById('setup-phase');
            if (setup) setup.style.display = 'none';
            const box = document.createElement('div');
            box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#b00;display:grid;place-items:center;font-size:20px;padding:24px;text-align:center';
            if (s && task && s.sessionId === query().get('sid') && s.tasks[task].verifiedComplete) {
                const link = document.createElement('a');
                link.href = s.order[pos] ? buildRestUrl(s.sessionId) : buildDoneUrl(s.sessionId);
                link.dataset.appRoute = '';
                link.textContent = '此任务已完成，继续实验';
                box.appendChild(link);
            } else {
                box.textContent = '合并会话无效或前一个任务未完成。请联系主试。';
            }
            document.body.appendChild(box);
            return;
        }
        const g = document.getElementById('subGroup');
        if (g) g.value = String(s.group);
        const id = document.getElementById('subjectID');
        if (id) id.value = s.subjectID;
        const code = document.getElementById('participantCode');
        if (code) code.value = s.subjectID;
        const form = document.getElementById('setup-form');
        if (form) {
            for (const el of form.querySelectorAll('.form-group')) {
                el.style.display = 'none';
                for (const input of el.querySelectorAll('input,select,textarea')) input.required = false;
            }
        }
        const card = document.querySelector('#setup-phase .card');
        if (card && form && !document.getElementById('exp0-clt-task-info')) {
            const info = document.createElement('p');
            info.id = 'exp0-clt-task-info';
            const displayGroup = s.debugMode ? '调试（随机顺序）' : (s.group === 1 ? 'T' : 'C');
            info.textContent = '任务 ' + pos + ' / 2：' + TASKS[task].label + '　组别：' + displayGroup + '　Subject ID：' + s.subjectID + '。两个任务完成后合并导出。';
            card.insertBefore(info, form);
        }
    }
    const API = { SESSION_KEY, TASKS, REST_SECONDS, groupNumber, orderForGroup, generateSubjectID,
        createSession, readSession, writeSession, clearSession, currentTask, buildTaskUrl,
        buildRestUrl, buildDoneUrl, isMerged, isFirstTask, saveWorkbook, finishTask, expectedTrials, hasCompleteTrials, showTaskFeedback, showPartial, releaseDisplay, requestInstructionFullscreen, prefillSubPage, jatosMode, jatosBridge, jatosBinding, query, navigate };
    global.CDTMerged = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof document !== 'undefined') {
        document.addEventListener('click', event => {
            if (!jatosMode()) return;
            const link = event.target?.closest?.('a[data-app-route]');
            if (!link) return;
            event.preventDefault();
            navigate(link.getAttribute('href'));
        });
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prefillSubPage);
        else prefillSubPage();
    }
})(typeof window !== 'undefined' ? window : globalThis);
