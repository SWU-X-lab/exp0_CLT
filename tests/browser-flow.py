#!/usr/bin/env python3
"""Portable Chromium integration on localhost; synthetic responses and accelerated waits."""
import functools
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, TimeoutError

ROOT = Path(__file__).resolve().parent.parent
KEY = 'EXP0_CLT_SESSION_V1'


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def state(page):
    return page.evaluate("(key) => JSON.parse(localStorage.getItem(key))", KEY)


def prepare(page, url, group, debug):
    page.goto(url)
    assert not page.locator('#debug-entry').count()
    if debug:
        page.locator('#subjectID').fill('00000')
        if group:
            page.select_option('#subGroup', group)
        number = '00000'
    else:
        page.select_option('#subGroup', group)
        number = page.input_value('#subjectID')
        assert number.startswith(group)
        assert page.evaluate("document.getElementById('subjectID').readOnly")
        # After locking, simulate a manual edit and verify it is ignored.
        page.evaluate("""() => {
            const el = document.getElementById('subjectID');
            el.value = 'invali';
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }""")
        assert page.input_value('#subjectID') == number
    page.keyboard.press('Space')
    return number


def start(page, path, number, debug):
    page.wait_for_function("window.CLTInstructionDisplay && typeof experimentPhase !== 'undefined' && experimentPhase === 'instructions'")
    assert page.locator('#enter-instruction-fullscreen').count() == 0
    assert page.locator('#instruction-entry-phase').count() == 0
    page.wait_for_selector('#instructions-phase')
    diagram = page.locator('#instructions-phase .instruct-diagram svg')
    assert diagram.count() == 1 and diagram.is_visible()
    assert diagram.locator(':scope > g').count() == 4
    assert diagram.get_attribute('viewBox') == '0 0 620 195'
    assert diagram.evaluate('''svg => {
        const rect = svg.getBoundingClientRect();
        const section = document.getElementById('instructions-phase');
        return rect.width > 0 && rect.height > 0 && rect.left >= 0 &&
            rect.right <= section.clientWidth + 1 && section.scrollWidth <= section.clientWidth + 1;
    }''')
    assert page.locator('#instructions-phase strong').count() >= 4
    assert f'/{path}/index.html' in page.url, page.url
    assert state(page)['subjectID'] == number
    assert page.evaluate('p.subjectID') == number
    assert page.evaluate("document.pointerLockElement === null")
    # Keep task logic and gating; compress ITI/stimulus waits for the integration test.
    page.clock.install()
    page.evaluate("wait = async () => {}")
    page.keyboard.press('Space')
    page.wait_for_function("window.CLTInstructionDisplay.isFullscreen() && experimentPhase !== 'instructions' && experimentPhase !== 'awaiting_permissions'")
    if path == 'compare' and not debug:
        page.wait_for_function("document.pointerLockElement === canvas")


def answer(page, path, phase):
    try:
        page.wait_for_function(f"experimentPhase === '{phase}'", timeout=5000)
    except TimeoutError as error:
        raise AssertionError(f"{page.url}: expected {phase}, got " + str(page.evaluate(
            "[experimentPhase, currentBlock, currentTrial, stimData.length, document.hasFocus()]"))) from error
    plan = page.evaluate("({mem:trialPlan.memColors, probe:trialPlan.probeColors, idx:trialPlan.changeIdx, "
                         "key: '123456'[trialPlan.trialLabels[trialPlan.correctLabel-1]]})")
    assert plan['probe'][plan['idx']] not in plan['mem']
    assert sum(a != b for a, b in zip(plan['probe'], plan['mem'])) == 1
    if path == 'traditional':
        page.keyboard.press(plan['key'])
    else:
        # Synthetic endpoint and click go through the task's normal mousedown handler.
        page.evaluate("""() => {
            Object.assign(virtualCursor, trialPlan.locs[trialPlan.changeIdx]);
            canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles:true, button:0 }));
        }""")


def pass_rest(page, pathname, phase, duration, debug):
    before = page.url
    page.keyboard.press('Space')
    if not debug:
        assert page.url == before
        if phase:
            assert page.evaluate('experimentPhase') == phase
        if '/between-rest.html' in before:
            page.evaluate("() => { const rest = window.CLTMergedRest || window.CDTMergedRest; if (rest) rest.reset(); }")
            page.evaluate("(seconds) => { const rest = window.CLTMergedRest || window.CDTMergedRest; if (!rest) return; for (let i = 0; i < seconds && rest.currentRest.timeLeft > 0; i++) rest.fastForward(1); }", duration)
        else:
            page.clock.run_for(duration * 1000 + 100)
        assert page.url == before
        page.evaluate("""document.dispatchEvent(new KeyboardEvent('keydown', {
            code:'Space', key:' ', repeat:true, bubbles:true
        }))""")
        assert page.url == before
        page.keyboard.press('Space')
    if pathname:
        page.wait_for_url(pathname)


def parse_workbook(filepath, number, order, count):
    check = r"""
const assert = require('node:assert/strict');
const XLSX = require('./vendor/xlsx.full.min.js');
const [file, number, order, countText] = process.argv.slice(1);
const count = Number(countText);
const wb = XLSX.read(require('node:fs').readFileSync(file), {type:'buffer'});
const rows = XLSX.utils.sheet_to_json(wb.Sheets['All Trials']);
assert.equal(rows.length, count * 2);
for (let task = 1; task <= 2; task++) {
    const taskRows=rows.filter(r => r.TaskOrder === task);
    const name=order.split(',')[task-1];
    assert.equal(taskRows.length,count);
    assert(taskRows.every(r=>r.SubjectID===number && r.Task===name && r.Accuracy===1));
    assert(taskRows.every(r=>r.TrialStatus==='valid' && typeof r.RT === 'number'));
    if(name==='compare') assert(taskRows.every(r=>r.MouseHitChangeTarget===1));
    assert.equal(taskRows.filter(r=>r.SetSize===4).length,count/2);
    assert.equal(taskRows.filter(r=>r.SetSize===6).length,count/2);
    const colors={};
    for(const r of taskRows) colors[r.ChangeColorRGB]=(colors[r.ChangeColorRGB]||0)+1;
    const values=Object.values(colors);
    assert.equal(values.length,9);
    assert.equal(Math.max(...values) - Math.min(...values),1);
    assert(wb.Sheets[task + ' ' + (name==='traditional'?'Traditional':'Compare') + ' - K Values']);
}
"""
    subprocess.run(['node', '-e', check, str(filepath), number, ','.join(order), str(count)], cwd=ROOT, check=True)


def run_complete(browser, url, group, debug):
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)
    external, errors = [], []
    def local_only(route):
        if urlsplit(route.request.url).netloc != urlsplit(url).netloc:
            external.append(route.request.url)
            route.abort()
        else:
            route.continue_()
    context.route('**/*', local_only)
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    number = prepare(page, url, group, debug)
    page.wait_for_function("window.CLTInstructionDisplay && typeof experimentPhase !== 'undefined' && experimentPhase === 'instructions'")
    session = state(page)
    order = tuple(session['order'])
    size = 8 if debug else 20
    for index, path in enumerate(order):
        start(page, path, number, debug)
        if not debug:
            for _ in range(8):
                answer(page, path, 'practice_response')
            page.wait_for_function("experimentPhase === 'practice_end'")
            page.keyboard.press('Space')
        for block in range(3):
            for _ in range(size):
                answer(page, path, 'trial_response')
            if block < 2:
                page.wait_for_selector('#break-phase')
                pass_rest(page, None, 'break_countdown', 15, debug)
        if index == 0:
            page.wait_for_url('**/between-rest.html?*')
            assert state(page)['tasks'][path]['verifiedComplete']
            page.wait_for_function("(() => { const a = document.getElementById('rest-acc'); const b = document.getElementById('rest-task-acc'); return a && b && a.textContent.trim() && b.textContent.trim(); })()")
            assert '100%' in page.inner_text('#rest-acc')
            assert '100%' in page.inner_text('#rest-task-acc')
            assert page.inner_text('#rest-countdown') == '30'
            pass_rest(page, f'**/{order[1]}/index.html?*', None, 30, False)
        else:
            page.wait_for_selector('#final-accuracy-phase')
            assert '100%' in page.inner_text('#final-acc')
            assert '100%' in page.inner_text('#final-task-acc')
            assert not state(page)['tasks'][path]['done']
            with page.expect_download() as info:
                page.keyboard.press('Space')
            download = info.value
            assert number in download.suggested_filename
            parse_workbook(download.path(), number, order, size * 3)
    assert not errors, errors
    assert not external, external
    print(f'PASS Chromium {group}, {"debug" if debug else "formal"}: {size * 6} rows')
    context.close()


def hidden_without_group(browser, url):
    page = browser.new_page()
    assert prepare(page, url, None, True) == '00000'
    page.wait_for_function("window.CLTInstructionDisplay && typeof experimentPhase !== 'undefined' && experimentPhase === 'instructions'")
    assert state(page)['group'] == 0
    page.close()
    print('PASS hidden debug code typed before choosing group, submitted with Space')


def fullscreen_retry(browser, url, group):
    page = browser.new_page()
    prepare(page, url, group, False)
    page.wait_for_selector('#instructions-phase')
    assert not page.locator('#enter-instruction-fullscreen').count()
    page.evaluate('document.fullscreenElement ? document.exitFullscreen() : undefined')
    page.wait_for_function('!document.fullscreenElement')
    page.evaluate("""() => {
        const root = document.documentElement;
        const nativeRequest = root.requestFullscreen.bind(root);
        root.requestFullscreen = () => {
            root.requestFullscreen = nativeRequest;
            return Promise.reject(new Error('injected fullscreen denial'));
        };
    }""")
    page.keyboard.press('Space')
    page.wait_for_function("experimentPhase === 'instructions' && document.getElementById('task-start-error').textContent.includes('未进入全屏')")
    assert page.locator('#instructions-phase').is_visible()
    assert page.evaluate('stimData.length === 0')
    assert page.evaluate('document.pointerLockElement === null')
    page.evaluate('document.documentElement.requestFullscreen()')
    assert page.evaluate('Boolean(document.fullscreenElement)')
    page.evaluate('document.exitFullscreen()')
    assert page.locator('#instructions-phase').is_visible()
    assert page.evaluate("experimentPhase === 'instructions'")
    path = 'traditional' if group == 'T' else 'compare'
    assert not state(page)['tasks'][path]['done']
    assert not page.locator('#partial-phase').is_visible()
    page.keyboard.press('Space')
    page.wait_for_function("window.CLTInstructionDisplay.isFullscreen() && experimentPhase !== 'instructions' && experimentPhase !== 'awaiting_permissions'")
    if path == 'compare':
        page.wait_for_function('document.pointerLockElement === canvas')
    page.close()
    print(f'PASS {path}: instructions stay visible after fullscreen denial/exit; Space retries successfully')


def run_interrupted(browser, url):
    page = browser.new_page(viewport={'width': 1280, 'height': 900})
    number = prepare(page, url, 'C', False)
    start(page, 'compare', number, False)
    for _ in range(8):
        answer(page, 'compare', 'practice_response')
    page.wait_for_function("experimentPhase === 'practice_end'")
    page.keyboard.press('Space')
    answer(page, 'compare', 'trial_response')
    page.wait_for_function("experimentPhase === 'trial_response' && stimData.length === 1")
    page.evaluate('document.exitPointerLock()')
    page.wait_for_selector('#partial-phase')
    assert '/compare/' in page.url
    assert not state(page)['tasks']['compare']['done']
    assert state(page)['tasks']['compare']['interruptionReason'] == 'pointer_lock_lost'
    with page.expect_download() as info:
        page.locator('#partial-download').click()
    assert info.value.suggested_filename.startswith('PARTIAL_')
    print('PASS Chromium interruption: does not advance and offers partial Excel')
    page.close()


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}/index.html'
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        for group in ('T','C'):
            for debug in (False,True):
                run_complete(browser, url, group, debug)
        run_interrupted(browser, url)
        hidden_without_group(browser, url)
        for group in ('T', 'C'):
            fullscreen_retry(browser, url, group)
        browser.close()
    server.shutdown()
