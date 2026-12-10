#!/usr/bin/env python3
"""Headless Chromium through the JATOS component wrapper with an injected JATOS API fixture."""
from pathlib import Path
import functools
from http.server import ThreadingHTTPServer
import os
import runpy
import re
from threading import Thread
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

common = runpy.run_path(str(Path(__file__).with_name('browser-flow.py')))
ROOT = common['ROOT']
Handler = common['Handler']
prepare = common['prepare']
start = common['start']
answer = common['answer']
pass_rest = common['pass_rest']
parse_workbook = common['parse_workbook']


def state(page):
    return page.evaluate('window.CDTMerged.readSession()')


start.__globals__['state'] = state


class Child:
    """Use the real Playwright frame, and the enclosing Page for keyboard/clock/downloads."""
    page_only = {'clock', 'keyboard', 'expect_download'}

    def __init__(self, page):
        self.page = page
        self.frame = page.locator('#experiment-frame').element_handle().content_frame()

    def __getattr__(self, key):
        return getattr(self.page if key in self.page_only else self.frame, key)

    @property
    def url(self):
        return self.frame.evaluate('document.baseURI')

    def wait_for_url(self, pattern):
        regex = '^' + re.escape(pattern).replace('\\*', '.*').replace('\\?', '.') + '$'
        self.frame.wait_for_function("source => new RegExp(source).test(document.baseURI)", arg=regex)

    def goto(self, url):
        assert self.page.evaluate("url => window.Exp0Jatos.navigate(url)", url)
        self.wait_for_url(url)
        self.wait_for_selector('#subGroup')


def attach_jatos(browser, url, number, failure=None):
    errors, external = [], []
    ctx = browser.new_context(accept_downloads=True, viewport={'width':1280,'height':900})
    fixture = '''(() => {
        window.calls = [];
        let failure = %s;
        const study = %d;
        const loaded = Number(sessionStorage.getItem('mock-jatos-' + study) || 0);
        sessionStorage.setItem('mock-jatos-' + study, String(loaded+1));
        window.jatos = {
            studyResultId: study,
            componentId: 5,
            componentResultId: 200 + study + loaded,
            onLoad(fn) { setTimeout(fn, 0); },
            async submitResultData(raw) {
                calls.push({op:'submit', raw});
                if (failure === 'submit') { failure = null; throw new Error('injected submit failure'); }
            },
            async endStudyWithoutRedirect(ok) {
                calls.push({op:'end', ok});
                if (failure === 'end') { failure = null; throw new Error('injected end failure'); }
            }
        };
    })();''' % (repr(failure) if failure else 'null', number)

    def route(route):
        if urlsplit(route.request.url).netloc != urlsplit(url).netloc:
            external.append(route.request.url)
            route.abort()
        elif urlsplit(route.request.url).path == '/jatos.js':
            route.fulfill(content_type='application/javascript', body=fixture)
        elif urlsplit(route.request.url).path in (
                '/index.html', '/between-rest.html', '/compare/index.html', '/traditional/index.html'):
            # Released JATOS can apply a nonce-only CSP to direct asset-page loads.
            # This test makes that restriction explicit; only the parent component's srcdoc path may run them.
            response = route.fetch()
            route.fulfill(response=response, headers={**response.headers, 'content-security-policy': "script-src 'none'"})
        else:
            route.continue_()
    ctx.route('**/*', route)
    page = ctx.new_page()
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto(url + '/jatos.html')
    page.wait_for_selector('#experiment-frame')
    return ctx, page, Child(page), errors, external


def task(child, path, number, debug, first=False):
    start(child, path, number, debug)
    if not debug:
        for _ in range(8):
            answer(child, path, 'practice_response')
        child.wait_for_function("experimentPhase === 'practice_end'")
        child.keyboard.press('Space')
    size = 8 if debug else 20
    for block in range(3):
        for _ in range(size):
            answer(child, path, 'trial_response')
        if block < 2:
            child.wait_for_selector('#break-phase')
            pass_rest(child, None, 'break_countdown', 15, debug)
    if first:
        child.wait_for_url('**/between-rest.html?*')
        assert '100%' in child.inner_text('#rest-acc')
        assert '100%' in child.inner_text('#rest-task-acc')
    else:
        child.wait_for_selector('#final-accuracy-phase')
        assert '100%' in child.inner_text('#final-acc')
        assert '100%' in child.inner_text('#final-task-acc')
    return size


def full(browser, url, group, jatos_id, failure, debug=False, reload_between=False):
    ctx, page, child, errors, external = attach_jatos(browser, url, jatos_id, failure)
    child.wait_for_selector('#subGroup')
    number = prepare(child, url + '/index.html?jatos=1', group, debug)
    child.wait_for_selector('#instructions-phase')
    assert page.evaluate('document.fullscreenElement === null')
    order = ('traditional','compare') if group == 'T' else ('compare','traditional')
    initial = state(child)
    assert child.evaluate('window.location.href') == 'about:srcdoc'
    assert initial['jatos'] == {'studyResultId':str(jatos_id),'componentId':'5','componentResultId':str(jatos_id + 200)}
    size = task(child, order[0], number, debug, first=True)
    child.wait_for_url('**/between-rest.html?*')
    assert state(child)['tasks'][order[0]]['verifiedComplete']
    assert not page.evaluate('calls')
    # Do not click the rest screen: focus must follow the frame when srcdoc changes.
    page.wait_for_function("document.activeElement === document.getElementById('experiment-frame')")
    child.clock.install()
    pass_rest(child, f'**/{order[1]}/index.html?*', None, 30, False)
    if reload_between:
        page.reload()
        page.wait_for_selector('#experiment-frame')
        child = Child(page)
        child.wait_for_selector('#jatos-resume-start')
        assert state(child)['sessionId'] == initial['sessionId']
        assert state(child)['jatos']['componentResultId'] != initial['jatos']['componentResultId']
        child.keyboard.press('Space')
        child.wait_for_url(f'**/{order[1]}/index.html?*')
        assert state(child)['tasks'][order[0]]['verifiedComplete']
    task(child, order[1], number, debug)
    with child.expect_download() as info:
        child.keyboard.press('Space')
    parse_workbook(info.value.path(), number, order, size * 3)
    if debug:
        assert '不向 JATOS' in child.inner_text('#done-cloud-status')
        assert not page.evaluate('calls')
        child.locator('#done-jatos-debug-return a').click()
        child.wait_for_selector('#subGroup')
        assert state(child) is None
    else:
        if failure:
            child.wait_for_selector('#done-jatos-retry')
            assert child.locator('#done-manual-download-link').is_visible()
            attempts = page.evaluate('calls')
            if failure == 'submit':
                assert [x['op'] for x in attempts] == ['submit']
            else:
                assert [x['op'] for x in attempts] == ['submit', 'end']
            child.locator('#done-jatos-retry').click()
        child.wait_for_function("document.getElementById('done-cloud-status').textContent.includes('已确认保存并结束')")
        calls = page.evaluate('calls')
        expected = ['submit','submit','end'] if failure == 'submit' else ['submit','end','end'] if failure == 'end' else ['submit','end']
        assert [x['op'] for x in calls] == expected
        envelope = page.evaluate("JSON.parse(calls[0].raw)")
        assert envelope['status'] == 'complete' and envelope['experiment'] == 'exp0_CLT'
        assert envelope['session']['subjectId'] == number
        assert envelope['session']['taskOrder'] == list(order)
        assert envelope['jatos'] == {'studyResultId':str(jatos_id),'componentResultId':str(jatos_id + 200 + int(reload_between))}
        assert [t['trialCount'] for t in envelope['tasks']] == [60,60]
        assert [t['task'] for t in envelope['tasks']] == list(order)
        compare = next(t for t in envelope['tasks'] if t['task'] == 'compare')
        assert all(row['MouseHitChangeTarget'] == 1 for row in compare['trials'])
        assert all({4,6} <= {r['SetSize'] for r in t['kValues']} for t in envelope['tasks'])
        assert all(k != 'SubName' and k != 'SubIdCard' for row in envelope['tasks'][0]['trials'] for k in row)
        if failure == 'submit':
            assert calls[0]['raw'] == calls[1]['raw']
    assert not errors, errors
    assert not external, external
    print(f'PASS JATOS wrap {group}: {"debug, no submit/end" if debug else "120 rows, failure=" + str(failure)}, reload={reload_between}')
    ctx.close()


def hidden_without_group(browser, url):
    ctx, page, child, errors, external = attach_jatos(browser, url, 50)
    assert prepare(child, url + '/index.html?jatos=1', None, True) == '00000'
    child.wait_for_selector('#instructions-phase')
    assert state(child)['group'] == 0
    assert not page.evaluate('calls')
    assert not errors and not external
    ctx.close()
    print('PASS JATOS hidden code typed before choosing group, submitted with Space')


def interruption(browser, url):
    ctx, page, child, errors, external = attach_jatos(browser, url, 49)
    number = prepare(child, url + '/index.html?jatos=1', 'C', False)
    start(child, 'compare', number, False)
    for _ in range(8):
        answer(child, 'compare', 'practice_response')
    child.wait_for_function("experimentPhase === 'practice_end'")
    child.keyboard.press('Space')
    answer(child, 'compare', 'trial_response')
    child.wait_for_function("experimentPhase === 'trial_response' && stimData.length === 1")
    child.evaluate('document.exitPointerLock()')
    child.wait_for_selector('#partial-phase')
    with child.expect_download() as info:
        child.locator('#partial-download').click()
    assert info.value.suggested_filename.startswith('PARTIAL_')
    assert not page.evaluate('calls')
    assert not state(child)['tasks']['compare']['done']
    child.locator('#jatos-partial-return').click()
    child.wait_for_selector('#jatos-resume-start')
    child.keyboard.press('Space')
    child.wait_for_selector('#instructions-phase')
    assert state(child)['subjectID'] == number
    assert not errors and not external
    print('PASS JATOS interruption local only, return and re-enter same task')
    ctx.close()


def reject_unapproved(browser, url):
    ctx, page, child, _, external = attach_jatos(browser, url, 51)
    child.wait_for_selector('#subGroup')
    for route in ['jatos.html?jatos=1', 'https://example.invalid/index.html?jatos=1',
                  '../not-a-component.html?jatos=1', 'index.html?jatos=1&unexpected=x']:
        assert page.evaluate("route => window.Exp0Jatos.navigate(route)", route) is False
    assert not external
    assert '未加载' in page.locator('#jatos-init-status').inner_text()
    ctx.close()
    print('PASS JATOS router rejects cross-origin, parent and unlisted HTML/parameters')


def no_bridge(browser, url):
    page = browser.new_page()
    page.goto(url + '/index.html?jatos=1')
    assert not page.locator('#start-btn').is_visible()
    assert '无法找到有效 JATOS' in page.inner_text('#setup-status')
    assert state(page) is None
    page.close()
    print('PASS JATOS direct flagged URL fails closed')


if __name__ == '__main__':
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Handler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{server.server_port}'
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_EXECUTABLE'))
        full(browser, url, 'T', 31, 'submit')
        full(browser, url, 'C', 32, 'end', reload_between=True)
        full(browser, url, 'T', 33, None, debug=True)
        interruption(browser, url)
        reject_unapproved(browser, url)
        no_bridge(browser, url)
        hidden_without_group(browser, url)
        browser.close()
    server.shutdown()
