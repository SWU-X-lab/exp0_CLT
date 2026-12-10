'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { makeBridge } = require('../jatos-bridge.js');
const root = path.resolve(__dirname, '..');

function storage() {
    const map = new Map();
    return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) };
}
function payload(studyResultId = '18', componentResultId = '27') {
    const order = ['traditional', 'compare'];
    return {
        schemaVersion: 1, experiment: 'exp0_CLT', status: 'complete',
        jatos: { studyResultId, componentResultId },
        session: { sessionId: 'run-001', subjectId: 'T26320', group: 1, taskOrder: order },
        tasks: order.map((task, i) => ({ task, taskOrder: i + 1, status: 'complete', trialCount: 60,
            trials: Array.from({ length: 60 }, (_, n) => ({ TrialGlobal: n + 1 })), kValues: [] }))
    };
}
function fixture({ failure } = {}) {
    const receipts = storage(), actions = [];
    const jatos = {
        studyResultId: 18, componentId: 5, componentResultId: 27,
        async submitResultData(raw) {
            actions.push(['submit', JSON.parse(raw)]);
            if (failure === 'submit') { failure = ''; throw new Error('network'); }
        },
        async endStudyWithoutRedirect(ok, message) {
            actions.push(['end', ok, message]);
            if (failure === 'end') { failure = ''; throw new Error('network'); }
        }
    };
    return { jatos, receipts, actions, bridge: makeBridge(jatos, receipts) };
}

test('JATOS submission is one full overwrite then one successful end', async () => {
    const { bridge, actions, jatos, receipts } = fixture();
    const data = payload();
    await bridge.finalize(data);
    await bridge.finalize(data);
    // A reload must not resend already acknowledged bytes or end again.
    await makeBridge(jatos, receipts).finalize(data);
    assert.deepEqual(actions.map(x => x[0]), ['submit', 'end']);
    assert.deepEqual(actions[0][1], data);
    assert.equal(actions[1][1], true);
    assert(!JSON.stringify([...receipts.map.values()]).includes(data.session.subjectId));
});
test('unacknowledged submission neither ends the study nor changes retry data', async () => {
    const { bridge, actions } = fixture({ failure: 'submit' });
    const data = payload();
    await assert.rejects(bridge.finalize(data), error => error.stage === 'submit');
    assert.deepEqual(actions.map(x => x[0]), ['submit']);
    await bridge.finalize(data);
    assert.deepEqual(actions.map(x => x[0]), ['submit', 'submit', 'end']);
    assert.deepEqual(actions[0], actions[1]);
});
test('failure to finish is retried without sending the result again', async () => {
    const { bridge, actions, jatos, receipts } = fixture({ failure: 'end' });
    const data = payload();
    await assert.rejects(bridge.finalize(data), error => error.stage === 'end');
    // A native reload creates a NEW component result but must not duplicate confirmed data.
    await makeBridge({ ...jatos, componentResultId: 28 }, receipts).finalize(payload('18', '28'));
    assert.deepEqual(actions.map(x => x[0]), ['submit', 'end', 'end']);
});
test('partial, debug, wrong context and wrong task order fail closed', async () => {
    const { bridge, actions } = fixture();
    for (const data of [
        { ...payload(), status: 'partial' }, payload('19'),
        { ...payload(), tasks: payload().tasks.slice().reverse() },
        { ...payload(), session: { ...payload().session, subjectId: '00000', group: 0 } }
    ]) await assert.rejects(bridge.finalize(data), /不匹配/);
    assert.deepEqual(actions, []);
});
test('JATOS run cannot be rebound to another local session, even after reload', async () => {
    const { bridge, actions, jatos, receipts } = fixture();
    const data = payload();
    await bridge.finalize(data);
    await assert.rejects(makeBridge(jatos, receipts).finalize({
        ...data, session: { ...data.session, sessionId: 'different-id' }
    }), /另一份/);
    assert.deepEqual(actions.map(x => x[0]), ['submit', 'end']);
});
test('a matching context binds JATOS session; plain web and other JATOS runs stay separate', () => {
    const source = fs.readFileSync(path.join(root, 'merged-session.js'), 'utf-8');
    const context = {
        localStorage: storage(), sessionStorage: storage(), location: { search: '?jatos=1' },
        URLSearchParams, parent: {}, setTimeout, clearTimeout
    };
    context.window = context;
    vm.runInNewContext(source, context);
    const api = context.CDTMerged;
    assert.equal(api.readSession(), null);
    assert.throws(() => api.createSession({ group: 'T' }), /会话/);
    context.parent.Exp0Jatos = { context: { ...payload().jatos, componentId: '5' }, finalize() {} };
    const a = api.createSession({ group: 'T' });
    api.writeSession(a);
    assert.equal(api.readSession().sessionId, a.sessionId);
    assert.match(api.buildDoneUrl(a.sessionId), /&jatos=1$/);
    context.parent.Exp0Jatos.context = { ...payload('18', '28').jatos, componentId: '5' };
    assert.equal(api.readSession().sessionId, a.sessionId);
    assert.equal(api.readSession().jatos.componentResultId, '28');
    context.parent.Exp0Jatos.context = { ...payload('19').jatos, componentId: '5' };
    assert.equal(api.readSession(), null);
    assert.throws(() => api.writeSession(a), /不一致/);
    const b = api.createSession({ group: 'C' });
    api.writeSession(b);
    assert.equal(api.readSession().sessionId, b.sessionId);
    context.location.search = '';
    assert.equal(api.readSession(), null);
    api.writeSession(api.createSession({ group: 'T' }));
    assert.equal(context.localStorage.map.size, 1);
    assert.equal(context.sessionStorage.map.size, 2);
});
