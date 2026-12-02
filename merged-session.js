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
    function blankTask() { return { done: false, workbookB64: '', fileName: '', trialCount: 0, finishedAt: '' }; }
    function createSession(opts) {
        const o = opts || {};
        const group = groupNumber(o.group);
        const debugMode = !!o.debugMode || group === 0;
        const assignedGroup = groupNumber(o.assignedGroup || group);
    return { version: 1, sessionId: makeId(), group,
        debugMode, assignedGroup,
        subjectID: o.subjectID || (debugMode ? '00000' : generateSubjectID(group)),
        participantCode: String(o.participantCode || '').trim(),
        order: Array.isArray(o.order) ? o.order : orderForGroup(debugMode ? assignedGroup : group),
        tasks: { traditional: blankTask(), compare: blankTask() }, createdAt: new Date().toISOString() };
    }
    function readSession() {
        try {
            const s = JSON.parse(global.localStorage.getItem(SESSION_KEY) || 'null');
            return s && s.version === 1 && s.tasks && Array.isArray(s.order) ? s : null;
        } catch (_) { return null; }
    }
    function writeSession(s) { global.localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }
    function clearSession() { try { global.localStorage.removeItem(SESSION_KEY); } catch (_) {} }
    function query() { return new URLSearchParams((global.location && global.location.search) || ''); }
    function pagePrefix() { return /\/(traditional|compare)\/[^/]*$/.test((global.location || {}).pathname || '') ? '../' : ''; }
    function currentTask() { const t = query().get('task'); return TASKS[t] ? t : null; }
    function buildTaskUrl(task, pos, sid) {
        const t = TASKS[task];
        if (!t) throw new Error('未知 CLT 任务：' + task);
        return pagePrefix() + t.dir + '/index.html?merged=1&task=' + task + '&pos=' + pos + '&sid=' + encodeURIComponent(sid);
    }
    function buildRestUrl(sid) { return pagePrefix() + 'between-rest.html?sid=' + encodeURIComponent(sid); }
    function buildDoneUrl(sid) { return pagePrefix() + 'index.html?phase=done&sid=' + encodeURIComponent(sid); }
    function isMerged() {
        const s = readSession();
        const task = currentTask();
        const pos = Number(query().get('pos') || 1);
        return query().get('merged') === '1' && !!s && !!task &&
            s.sessionId === query().get('sid') && s.order[pos - 1] === task;
    }
    function saveWorkbook(wb, fileName) {
        const b64 = global.XLSX.write(wb, { bookType: 'xlsx', type: 'base64' });
        if (!b64 || b64.slice(0, 2) !== 'UE') throw new Error('生成的 Excel 内容异常');
        const s = readSession(), task = currentTask();
        if (!s || !task) throw new Error('合并会话或任务标识缺失');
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
    function finishTask(trials) {
        const s = readSession(), task = currentTask();
        if (!s || !task) return;
        const pos = Number(query().get('pos') || 1);
        if (!s.tasks[task].workbookB64) {
            throw new Error('本任务工作簿尚未暂存，不能进入下一步。请重新导出后再继续。');
        }
        s.tasks[task].done = true;
        s.tasks[task].trialCount = Array.isArray(trials) ? trials.length : 0;
        s.tasks[task].finishedAt = new Date().toISOString();
        writeSession(s);
        const next = s.order[pos] ? buildRestUrl(s.sessionId) : buildDoneUrl(s.sessionId);
        setTimeout(() => { global.location.href = next; }, 900);
        return next;
    }
    function prefillSubPage() {
        if (query().get('merged') !== '1') return;
        const s = readSession(), task = currentTask(), pos = Number(query().get('pos') || 1);
        if (!s || !task || s.sessionId !== query().get('sid') || s.order[pos - 1] !== task) {
            const setup = document.getElementById('setup-phase');
            if (setup) setup.style.display = 'none';
            const box = document.createElement('div');
            box.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#b00;display:grid;place-items:center;font-size:20px;padding:24px;text-align:center';
            box.textContent = '合并会话无效，请从 exp0_CLT 首页重新开始。';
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
        // 隐藏设置/确认界面后，调用原始启动入口完成参数初始化并直接进入指导语。
        // 外壳已提供用户手势；浏览器若不允许跨页面继承全屏，子任务的 SPACE 仍可重试全屏。
        const btn = document.getElementById('start-btn');
        if (btn) btn.click();
    }
    const API = { SESSION_KEY, TASKS, REST_SECONDS, groupNumber, orderForGroup, generateSubjectID,
        createSession, readSession, writeSession, clearSession, currentTask, buildTaskUrl,
        buildRestUrl, buildDoneUrl, isMerged, saveWorkbook, finishTask, prefillSubPage };
    global.CDTMerged = API;
    if (typeof module !== 'undefined' && module.exports) module.exports = API;
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', prefillSubPage);
        else prefillSubPage();
    }
})(typeof window !== 'undefined' ? window : globalThis);
