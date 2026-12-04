/* exp0_CLT 合并工作簿：保留两套原始 sheet，并添加 Session Info 与 All Trials。 */
(function (global) {
    'use strict';
    const M = global.CDTMerged;
    const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    function byId(id) { return global.document.getElementById(id); }
    function status(id, text) { const el = byId(id); if (el) el.textContent = text; }
    function sessionInfo(s) {
        const rows = [
            { Field: 'SessionID', Value: s.sessionId },
            { Field: 'Group', Value: s.debugMode ? 'Debug' : (s.group === 1 ? 'T' : 'C') },
            { Field: 'OrderCode', Value: s.debugMode ? 'Debug' : s.group },
            { Field: 'SubjectID', Value: s.subjectID },
            { Field: 'SubjectIDRule', Value: 'T/C + 5 random digits' },
            { Field: 'TaskOrder', Value: s.order.map(t => M.TASKS[t].label).join(' -> ') },
            { Field: 'TraditionalTrials', Value: s.tasks.traditional.trialCount || 0 },
            { Field: 'CompareTrials', Value: s.tasks.compare.trialCount || 0 },
            { Field: 'ExportedAt', Value: new Date().toISOString() }
        ];
        return global.XLSX.utils.json_to_sheet(rows, { header: ['Field', 'Value'] });
    }
    function allTrials(s, workbooks) {
        const rows = [];
        for (let i = 0; i < s.order.length; i++) {
            const task = s.order[i];
            const wb = workbooks[task];
            const sheet = wb && wb.Sheets['Trial Data'];
            const data = sheet ? global.XLSX.utils.sheet_to_json(sheet, { defval: null }) : [];
            for (const row of data) rows.push(Object.assign({
                Task: M.TASKS[task].experiment,
                TaskOrder: i + 1,
                Order: s.group,
                SubjectID: s.subjectID
            }, row, { Task: M.TASKS[task].experiment, TaskOrder: i + 1, Order: s.group, SubjectID: s.subjectID }));
        }
        return global.XLSX.utils.json_to_sheet(rows);
    }
    function appendOriginalSheets(out, s, workbooks) {
        const used = new Set(out.SheetNames);
        for (let i = 0; i < s.order.length; i++) {
            const task = s.order[i], wb = workbooks[task];
            for (const oldName of wb.SheetNames) {
                let name = (i + 1) + ' ' + (task === 'traditional' ? 'Traditional' : 'Compare') + ' - ' + oldName;
                name = name.slice(0, 31);
                if (used.has(name)) name = (i + 1) + ' ' + oldName.slice(0, 31 - String(i + 1).length - 1);
                used.add(name);
                global.XLSX.utils.book_append_sheet(out, wb.Sheets[oldName], name);
            }
        }
    }
    function download(wb, fileName) {
        const bytes = global.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
        const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        if (u8[0] !== 0x50 || u8[1] !== 0x4b) throw new Error('生成的 Excel 内容异常');
        const url = URL.createObjectURL(new Blob([u8], { type: MIME }));
        const link = byId('done-manual-download-link'), box = byId('done-manual-download');
        if (link && box) { link.href = url; link.download = fileName; link.textContent = fileName; box.classList.remove('hidden'); }
        const a = global.document.createElement('a');
        a.href = url; a.download = fileName; a.style.display = 'none';
        global.document.body.appendChild(a);
        try { a.click(); } finally { a.remove(); }
        return u8.length;
    }
    async function run() {
        const s = M.readSession();
        if (!s || s.sessionId !== new URLSearchParams(global.location.search).get('sid')) {
            status('done-local-status', '本地 Excel：找不到本次实验会话。');
            return;
        }
        if (!s.order.every(t => s.tasks[t].done && s.tasks[t].verifiedComplete && s.tasks[t].trialCount === M.expectedTrials(s) && s.tasks[t].workbookB64)) {
            status('done-local-status', '本地 Excel：两个任务的数据未集齐，无法合并。');
            status('done-cloud-status', '云端保存：未执行。');
            return;
        }
        try {
            const workbooks = {};
            for (const task of s.order) workbooks[task] = global.XLSX.read(s.tasks[task].workbookB64, { type: 'base64' });
            const out = global.XLSX.utils.book_new();
            global.XLSX.utils.book_append_sheet(out, sessionInfo(s), 'Session Info');
            global.XLSX.utils.book_append_sheet(out, allTrials(s, workbooks), 'All Trials');
            appendOriginalSheets(out, s, workbooks);
            const fileName = (s.group === 0 ? 'DEBUG_' : '') + 'exp0_CLT_' + s.subjectID + '.xlsx';
            const size = download(out, fileName);
            status('done-local-status', '本地 Excel：已生成 ' + fileName + '（' + out.SheetNames.length + ' 个 sheet，' + size + ' 字节）。');
            status('done-cloud-status', s.group === 0 ? '云端保存：调试组数据不上传。' : '云端保存：本合并程序仅执行本地 Excel 导出。');
            M.clearSession();
        } catch (error) {
            console.error('[exp0_CLT] 合并导出失败', error);
            status('done-local-status', '本地 Excel：合并导出失败（' + error.message + '）。');
            status('done-cloud-status', '云端保存：未执行。');
        }
    }
    global.CDTMergedExport = { run, sessionInfo, allTrials, appendOriginalSheets };
    if (typeof module !== 'undefined' && module.exports) module.exports = global.CDTMergedExport;
})(typeof window !== 'undefined' ? window : globalThis);
