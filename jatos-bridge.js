/* One JATOS component owns the merged experiment; task pages remain in its same-origin frame. */
(function (global) {
    'use strict';

    function makeBridge(jatos, receipts, locks, navigate, display = {}) {
        const studyResultId = String(jatos.studyResultId ?? '');
        const componentResultId = String(jatos.componentResultId ?? '');
        const componentId = String(jatos.componentId ?? '');
        if (!/^\d+$/.test(studyResultId) || !/^\d+$/.test(componentId) || !/^\d+$/.test(componentResultId) ||
            typeof jatos.submitResultData !== 'function') throw new Error('缺少有效的 JATOS 结果上下文。');
        const closeStudy = jatos.endStudyWithoutRedirect || jatos.endStudyAjax;
        if (typeof closeStudy !== 'function') throw new Error('此 JATOS 版本不支持无跳转结束。');
        const context = Object.freeze({ studyResultId, componentId, componentResultId });
        // Reloadable JATOS components receive a new componentResultId on refresh.
        const key = 'exp0_CLT:delivery:' + studyResultId + ':' + componentId;
        let active = false;

        function validate(payload) {
            const tasks = payload?.tasks;
            if (payload?.schemaVersion !== 1 || payload.experiment !== 'exp0_CLT' || payload.status !== 'complete' ||
                payload.jatos?.studyResultId !== studyResultId || payload.jatos?.componentResultId !== componentResultId ||
                !payload.session?.sessionId || !/^[TC]\d{5}$/.test(payload.session.subjectId ?? '') ||
                ![1, 2].includes(payload.session.group) || !Array.isArray(tasks) || tasks.length !== 2 ||
                !tasks.every((t, i) => t.task === (payload.session.group === 1
                        ? ['traditional', 'compare'][i] : ['compare', 'traditional'][i]) &&
                        t.taskOrder === i + 1 && t.status === 'complete' &&
                        t.trialCount === 60 && t.trials?.length === 60)) {
                throw new Error('实验数据、试次数或 JATOS 会话不匹配，未提交。');
            }
        }

        async function finalize(payload) {
            validate(payload);
            if (active) throw new Error('本次结果正在保存，请稍候。');
            active = true;
            try {
                const save = async () => {
                    let receipt = JSON.parse(receipts.getItem(key) || 'null');
                    const sessionId = payload.session.sessionId;
                    if (receipt && receipt.sessionId !== sessionId) throw new Error('此 JATOS 结果已绑定另一份本地实验数据。');
                    if (!receipt) {
                        // Record ownership before sending, so a rejected storage write never starts a submission.
                        receipt = { sessionId, submitted: false, ended: false };
                        receipts.setItem(key, JSON.stringify(receipt));
                    }
                    if (!receipt.submitted) {
                        try { await jatos.submitResultData(JSON.stringify(payload)); }
                        catch (err) { throw Object.assign(new Error('JATOS 未确认收到结果。'), { stage: 'submit', cause: err }); }
                        receipt.submitted = true;
                        receipt.submittedComponentResultId = componentResultId;
                        receipts.setItem(key, JSON.stringify(receipt));
                    }
                    if (!receipt.ended) {
                        try {
                            if (typeof jatos.showBeforeUnloadWarning === 'function') jatos.showBeforeUnloadWarning(false);
                            await closeStudy.call(jatos, true, 'exp0_CLT complete');
                        } catch (err) {
                            throw Object.assign(new Error('结果已保存，JATOS 尚未确认结束。'), { stage: 'end', cause: err });
                        }
                        receipt.ended = true;
                        receipts.setItem(key, JSON.stringify(receipt));
                    }
                    return { submitted: true, ended: true };
                };
                if (locks && typeof locks.request === 'function') {
                    return await locks.request(key, { ifAvailable: true }, lock => {
                        if (!lock) throw new Error('另一个页面正在处理本次 JATOS 结果。');
                        return save();
                    });
                }
                return await save();
            } finally { active = false; }
        }

        return Object.freeze({ context, finalize, navigate, ...display });
    }

    function createRouter(frame, status, retry) {
        const appRoot = new URL('.', global.location.href);
        const allowed = new Set(['index.html', 'between-rest.html', 'traditional/index.html', 'compare/index.html']
            .map(page => new URL(page, appRoot).pathname));
        const parameterNames = new Set(['jatos', 'merged', 'task', 'pos', 'sid', 'phase']);
        const escaped = url => url.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
        let sequence = 0;

        return async function navigate(route, from = appRoot.href) {
            const id = ++sequence;
            retry.hidden = true;
            try {
                const url = new URL(route, from);
                if (url.origin !== appRoot.origin || !allowed.has(url.pathname) || url.hash ||
                    url.username || url.password || url.searchParams.get('jatos') !== '1' ||
                    [...url.searchParams.keys()].some(key => !parameterNames.has(key))) {
                    throw new Error('不是本 Study 允许的实验页面。');
                }
                // Asset responses may have a restrictive CSP on JATOS. Use only bundled, allow-listed
                // same-origin HTML, in a srcdoc inheriting this JATOS component's policy and origin.
                const response = await global.fetch(url, { credentials: 'same-origin', redirect: 'error' });
                if (!response.ok || !/^text\/html\b/i.test(response.headers.get('content-type') || '')) {
                    throw new Error('读取实验页面失败（' + response.status + '）。');
                }
                const html = await response.text();
                if (id !== sequence) return false;
                const head = /<head(?:\s[^>]*)?>/i;
                if (!head.test(html) || /<base(?:\s|>)/i.test(html)) throw new Error('实验页面格式无效。');
                function focusChild() {
                    if (id !== sequence || frame.contentDocument?.baseURI === url.href) {
                        frame.removeEventListener('load', focusChild);
                        if (id === sequence) {
                            // Preserve keyboard flow across srcdoc navigations; no activation/permission request.
                            frame.focus({ preventScroll: true });
                            frame.contentWindow?.focus();
                        }
                    }
                }
                frame.addEventListener('load', focusChild);
                frame.srcdoc = html.replace(head, open => open + '<base href="' + escaped(url.href) + '">');
                frame.hidden = false;
                status.hidden = true;
                return true;
            } catch (error) {
                if (id !== sequence) return false;
                status.hidden = false;
                status.textContent = '实验页面未加载：' + error.message + ' 会话不会清除，可重试。';
                retry.hidden = false;
                retry.onclick = () => void navigate(route, from);
                return false;
            }
        };
    }

    function init() {
        const status = document.getElementById('jatos-init-status');
        const frame = document.getElementById('experiment-frame');
        if (!frame) return;
        if (!global.jatos || typeof global.jatos.onLoad !== 'function') {
            status.textContent = '无法加载 JATOS。请从 JATOS 的正式运行入口打开此组件。';
            return;
        }
        const timer = global.setTimeout(() => {
            status.textContent = 'JATOS 尚未就绪。请检查研究链接和网络后重试；实验尚未开始。';
        }, 12000);
        global.jatos.onLoad(() => {
            global.clearTimeout(timer);
            try {
                const retry = document.getElementById('jatos-route-retry');
                const navigate = createRouter(frame, status, retry);
                // Keep the containing component fullscreen across srcdoc navigations.
                const display = {
                    isInstructionFullscreen: () => document.fullscreenElement === document.documentElement,
                    requestInstructionFullscreen: () => document.fullscreenElement === document.documentElement
                        ? Promise.resolve() : document.documentElement.requestFullscreen(),
                    releaseInstructionFullscreen: () => {
                        if (document.fullscreenElement === document.documentElement) {
                            void document.exitFullscreen().catch(() => {});
                        }
                    }
                };
                document.addEventListener('fullscreenchange', () => {
                    frame.contentDocument?.dispatchEvent(new Event('clt-wrapper-fullscreenchange'));
                });
                global.Exp0Jatos = makeBridge(global.jatos, global.localStorage, global.navigator?.locks, navigate, display);
                void navigate('index.html?jatos=1');
            } catch (error) {
                status.textContent = 'JATOS 初始化失败：' + error.message;
            }
        });
    }

    if (typeof module !== 'undefined' && module.exports) module.exports = { makeBridge };
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
        else init();
    }
})(typeof window !== 'undefined' ? window : globalThis);
