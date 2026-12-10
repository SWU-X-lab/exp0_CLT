const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const M = require('../merged-session.js');

test('两种任务顺序的正式与调试场次：正确率和倒计时同页，30秒后需新按SPACE才继续', () => {
    for (const group of ['T', 'C']) for (const debugMode of [false, true]) {
        const session = M.createSession({ group: debugMode ? 0 : group, assignedGroup: group, debugMode });
        const first = session.order[0];
        Object.assign(session.tasks[first], { done: true, verifiedComplete: true,
            trialCount: M.expectedTrials(session), feedback: { blockAccuracy: 70, taskAccuracy: 58 } });
        const nodes = new Map();
        const node = id => {
            if (!nodes.has(id)) {
                const classes = new Set();
                nodes.set(id, { textContent: '', classList: {
                    add: name => classes.add(name), remove: name => classes.delete(name),
                    contains: name => classes.has(name)
                } });
            }
            return nodes.get(id);
        };
        let key, tick, next = '';
        const context = {
            URLSearchParams,
            document: { readyState: 'loading', getElementById: node,
                addEventListener(type, fn) { if (type === 'keydown') key = fn; } },
            CDTMerged: { ...M, readSession: () => session,
                query: () => new URLSearchParams('sid=' + session.sessionId),
                navigate: url => { next = url; }, requestInstructionFullscreen() {} },
            setInterval(fn) { tick = fn; return 1; }, clearInterval() {}
        };
        context.window = context;
        vm.runInNewContext(fs.readFileSync(require.resolve('../merged-rest.js'), 'utf8'), context);
        const rest = context.CLTMergedRest.run();
        assert.equal(node('rest-acc').textContent, '最后一个区块正确率：70%');
        assert.equal(node('rest-task-acc').textContent, '本任务总正确率：58%');
        assert.equal(node('rest-countdown').textContent, '30');
        key({ code: 'Space', preventDefault() {} });
        assert.equal(next, '');
        for (let second = 0; second < 29; second++) tick();
        assert.equal(node('rest-countdown').textContent, '1');
        key({ code: 'Space', preventDefault() {} });
        assert.equal(next, '');
        tick();
        assert.equal(rest.countdownDone, true);
        assert.equal(next, '', '到零不自动跳转');
        assert.equal(node('rest-hint').textContent, '按 SPACE 键结束休息，进入下一任务');
        key({ code: 'Space', repeat: true, preventDefault() {} });
        assert.equal(next, '', '长按不代替倒计时结束后的新按键');
        key({ code: 'Space', preventDefault() {} });
        assert.ok(next.includes('task=' + session.order[1] + '&pos=2'));
    }
});
