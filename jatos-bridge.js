/* One JATOS component owns the merged experiment; task pages remain in its same-origin frame. */
(function (global) {
    'use strict';

    function makeBridge(jatos, receipts, locks) {
        const studyResultId = String(jatos.studyResultId ?? '');
        const componentResultId = String(jatos.componentResultId ?? '');
        if (!/^\d+$/.test(studyResultId) || !/^\d+$/.test(componentResultId) ||
            typeof jatos.submitResultData !== 'function') throw new Error('缺少有效的 JATOS 结果上下文。');
        const closeStudy = jatos.endStudyWithoutRedirect || jatos.endStudyAjax;
        if (typeof closeStudy !== 'function') throw new Error('此 JATOS 版本不支持无跳转结束。');
        const context = Object.freeze({ studyResultId, componentResultId });
        const key = 'exp0_CLT:delivery:' + studyResultId + ':' + componentResultId;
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

        return Object.freeze({ context, finalize });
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
                global.Exp0Jatos = makeBridge(global.jatos, global.localStorage, global.navigator?.locks);
                frame.src = 'index.html?jatos=1';
                frame.hidden = false;
                status.hidden = true;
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
