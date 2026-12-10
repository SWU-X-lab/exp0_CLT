'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const store = new Map();
global.localStorage = { getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
const M = require('../merged-session.js');
global.CDTMerged = M;
global.XLSX = require('../vendor/xlsx.full.min.js');
const E = require('../merged-export.js');

test('T/C determines task order and five-digit Subject ID', () => {
    const t = M.createSession({ group: 'T' });
    const c = M.createSession({ group: 'C' });
    assert.deepEqual(t.order, ['traditional', 'compare']);
    assert.deepEqual(c.order, ['compare', 'traditional']);
    assert.match(t.subjectID, /^T\d{5}$/);
    assert.match(c.subjectID, /^C\d{5}$/);
});

test('debug session keeps the randomized T/C assignment and task order consistent', () => {
    for (const assignedGroup of [1, 2]) {
        const s = M.createSession({ group: 0, subjectID: '00000', debugMode: true, assignedGroup });
        assert.equal(s.group, 0);
        assert.equal(s.assignedGroup, assignedGroup);
        assert.equal(s.subjectID, '00000');
        assert.deepEqual(s.order, assignedGroup === 1
            ? ['traditional', 'compare'] : ['compare', 'traditional']);
    }
    assert.equal(M.TASKS.traditional.experiment, 'traditional');
    assert.equal(M.TASKS.compare.experiment, 'compare');
});

test('shell only asks for group, no participant code field', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.match(html, /组别（T\/C）/);
    assert.match(html, /value="T"/);
    assert.match(html, /value="C"/);
    assert.doesNotMatch(html, /participantCode|研究编号/);
});

test('between-task rest is 30 seconds and uses block-rest style classes', () => {
    const html = fs.readFileSync(path.join(ROOT, 'between-rest.html'), 'utf8');
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.match(html, /id="rest-countdown">30</);
    for (const c of ['rest-acc', 'rest-nudge', 'rest-countdown', 'rest-hint']) assert.ok(html.includes('class="' + c + '"'));
    assert.match(css, /#break-phase\.match-break \.rest-countdown/);
});

test('merged workbook retains both source task sheets and adds task-order long table', () => {
    const t = M.createSession({ group: 1 });
    const wbFor = (tag, n) => {
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Array.from({ length: n }, (_, i) => ({ SubjectID: 'old', ExperimentType: tag, Trial: i + 1 }))), 'Trial Data');
        for (const name of ['K Values', 'ColorAccuracy', 'Grouped Trials']) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ SubjectID: 'old' }]), name);
        return wb;
    };
    const wbs = { traditional: wbFor('traditional', 2), compare: wbFor('compare', 3) };
    const long = XLSX.utils.sheet_to_json(E.allTrials(t, wbs));
    assert.equal(long.length, 5);
    assert.equal(long[0].Task, 'traditional');
    assert.equal(long[0].TaskOrder, 1);
    assert.equal(long[2].Task, 'compare');
    const out = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(out, E.sessionInfo(t), 'Session Info');
    XLSX.utils.book_append_sheet(out, E.allTrials(t, wbs), 'All Trials');
    E.appendOriginalSheets(out, t, wbs);
    assert.equal(out.SheetNames.length, 10);
    assert.ok(out.SheetNames.includes('1 Traditional - Trial Data'));
    assert.ok(out.SheetNames.includes('2 Compare - Trial Data'));
});

test('rest script uses the shared merge namespace and traditional block rest stays unchanged', () => {
    const rest = fs.readFileSync(path.join(ROOT, 'merged-rest.js'), 'utf8');
    const session = fs.readFileSync(path.join(ROOT, 'merged-session.js'), 'utf8');
    const traditional = fs.readFileSync(path.join(ROOT, 'traditional', 'clt.js'), 'utf8');
    assert.match(rest, /const M = global\.CDTMerged/);
    assert.match(session, /global\.CDTMerged = API/);
    assert.match(traditional, /breakLength:\s*0\.25/);
});

test('session staging stores workbook and counts without duplicating trials', () => {
    const vm = require('node:vm');
    const source = fs.readFileSync(path.join(ROOT, 'merged-session.js'), 'utf8');
    const store = new Map();
    const location = { pathname: '/compare/index.html', search: '', href: '' };
    const context = { window: null, globalThis: null, localStorage: {
        getItem: key => store.get(key) || null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: key => store.delete(key)
    }, location, URLSearchParams, crypto: require('node:crypto').webcrypto,
    Date, Math, setTimeout: fn => fn() };
    context.window = context;
    context.globalThis = context;
    vm.runInNewContext(source, context);
    const api = context.CDTMerged;
    const session = api.createSession({ group: 'C' });
    api.writeSession(session);
    location.search = '?merged=1&task=compare&pos=1&sid=' + session.sessionId;
    context.XLSX = { write: () => 'UEsDBA==' };
    api.saveWorkbook({}, 'compare.xlsx');
    const partial = api.finishTask([{ TrialGlobal: 1, setSize: 4 }], 'pointer_lock_lost');
    const saved = api.readSession();
    assert.equal(partial, null);
    assert.equal(saved.tasks.compare.done, false);
    assert.equal(saved.tasks.compare.trialCount, 1);
    assert.equal(saved.tasks.compare.interruptionReason, 'pointer_lock_lost');
    assert.equal(saved.tasks.compare.trials, undefined);
    assert.equal(location.href, '');
    const full = Array.from({ length: 60 }, (_, i) => ({ TrialGlobal: i + 1, block: Math.ceil((i + 1) / 20),
        setSize: i % 2 ? 4 : 6, accuracy: (i + 1) % 3 ? 1 : 0, TrialStatus: 'valid' }));
    const duplicate = full.map(trial => ({ ...trial }));
    duplicate[0].TrialGlobal = duplicate[1].TrialGlobal;
    assert.equal(api.finishTask(duplicate), null);
    assert.equal(api.finishTask(full.map((trial, i) => i ? trial : { ...trial, TrialStatus: 'interrupted' })), null);
    api.finishTask(full);
    assert.equal(api.readSession().tasks.compare.verifiedComplete, true);
    assert.equal(api.readSession().tasks.compare.trialCount, 60);
    assert.deepEqual(JSON.parse(JSON.stringify(api.readSession().tasks.compare.feedback)), { blockAccuracy: 65, taskAccuracy: 67 });
    assert.match(location.href, /between-rest\.html/);
});

test('merged mode requires a matching session id, task, and order', () => {
    const source = fs.readFileSync(path.join(ROOT, 'merged-session.js'), 'utf8');
    assert.match(source, /s\.sessionId === query\(\)\.get\('sid'\)/);
    assert.match(source, /s\.order\[pos - 1\] === task/);
    assert.match(source, /s\.sessionId === query\(\)\.get\('sid'\)[\s\S]*s\.order\[pos - 1\] === task/);
});

test('compare merged mode uses shared Subject ID and skips standalone storage', () => {
    const js = fs.readFileSync(path.join(ROOT, 'compare', 'exp1_clt_compare.js'), 'utf8');
    assert.match(js, /const subjectID = mergedSession\s*\?\s*mergedSession\.subjectID\s*:\s*\(subGroupValue === '0' \? '00000' : generateSubjectID\(p\.subGroup\)\)/);
    assert.match(js, /if \(!p\.debugMode && storage && !mergedSession\)/);
    assert.match(js, /if \(!mergedMode && !p\.debugMode && storageReady && hasTrials\)/);
});

test('source task programs include merge hooks without changing core stimulus parameters', () => {
    for (const [task, file, build] of [
        ['traditional', 'clt.js', /setSizes:\s*\[4,\s*6\]/],
        ['compare', 'exp1_clt_compare.js', /setSizes:\s*\[4,\s*6\]/]
    ]) {
        const js = fs.readFileSync(path.join(ROOT, task, file), 'utf8');
        assert.match(js, build);
        assert.match(js, /CDTMerged\.saveWorkbook/);
        assert.match(js, /CDTMerged\.finishTask/);
    }
});

test('fresh checkout HTML references only bundled paths', () => {
    for (const filename of ['index.html','between-rest.html','traditional/index.html','compare/index.html']) {
        const html = fs.readFileSync(path.join(ROOT, filename), 'utf8');
        const basedir = path.dirname(path.join(ROOT, filename));
        for (const match of html.matchAll(/(?:<script[^>]* src|<link[^>]* href)="([^"]+)"/g)) {
            assert(!match[1].includes('://'), match[1]);
            assert(fs.existsSync(path.resolve(basedir, match[1].split('?')[0])), match[1]);
        }
    }
    assert(!fs.existsSync(path.join(ROOT, '.gitmodules')));
});

test('quotas use participant/task-specific shuffle without changing formal trial order', () => {
    const colors = require('../replacement-colors');
    const signatures = new Set();
    for (const n of [24, 60]) {
        for (let seed = 1; seed <= 1000; ++seed) {
            const trials = Array.from({ length: n }, (_, i) => ({i, change: 1}));
            const replica = trials.map(t => ({...t}));
            const separated = trials.map(t => ({...t}));
            colors.assign(trials, 9, seed, 0xa8b4813e);
            colors.assign(replica, 9, seed, 0xa8b4813e);
            colors.assign(separated, 9, seed, 0xbe71f5d9);
            assert.deepEqual(trials, replica);
            assert.notDeepEqual(trials, separated);
            assert(trials.every((t,i) => t.i === i));
            const counts = Array(9).fill(0);
            trials.forEach(t => counts[t.replacementColor]++);
            assert.equal(Math.max(...counts) - Math.min(...counts), 1);
            signatures.add(trials.map(t => t.replacementColor).join(''));
        }
    }
    assert(signatures.size >= 1900);
});
