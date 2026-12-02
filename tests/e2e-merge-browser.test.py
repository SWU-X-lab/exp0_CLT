#!/usr/bin/env python3
"""exp0_CLT merge flow end-to-end smoke test using Edge + pyppeteer."""
import asyncio
import json
import sys
import time
from http.server import SimpleHTTPRequestHandler, HTTPServer
from threading import Thread

from pyppeteer import launch

BASE = r"D:\SWU\论文\实验程序\github-release\exp0_CLT"
PORT = 18773
URL = f"http://127.0.0.1:{PORT}/index.html"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        kwargs.setdefault('directory', BASE)
        super().__init__(*args, **kwargs)

    def log_message(self, format, *args):
        pass


def serve():
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


async def wait_for_session(page, timeout=3):
    for _ in range(timeout * 4):
        session = await page.evaluate("() => { try { return JSON.parse(localStorage.getItem('EXP0_CLT_SESSION_V1')); } catch(e) { return null; } }")
        if session and session.get('sessionId'):
            return session
        await asyncio.sleep(0.25)
    return None


async def run_merge_flow(browser, mode: str, group: str) -> dict:
    page = await browser.newPage()
    await page.setViewport({"width": 1280, "height": 900})
    results = {"mode": mode, "group": group, "steps": [], "ok": True}
    try:
        await page.goto(URL, {"waitUntil": "load"})
        await page.waitForSelector("#setup-phase", {"timeout": 10000})

        # Fill shell setup
        if mode == "debug":
            await page.evaluate("""() => {
                const el = document.getElementById('subjectID');
                el.value = '00000';
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            }""")
            await page.waitForFunction("document.getElementById('subGroup').disabled === true", {"timeout": 2000})
            results["steps"].append("debug locks group select")
        else:
            await page.select("#subGroup", group)
            await page.waitForFunction("() => document.getElementById('subjectID').value !== ''", {"timeout": 2000})
            sid = await page.evaluate("() => document.getElementById('subjectID').value")
            results["subjectID"] = sid
            results["steps"].append(f"subjectID generated: {sid}")

        await page.click("#start-btn")
        await asyncio.sleep(1)

        # Verify first task URL
        current = await page.evaluate("() => window.location.pathname + window.location.search")
        results["firstTaskUrl"] = current
        if mode == "debug":
            if "task=traditional" in current or "task=compare" in current:
                first_task = "traditional" if "task=traditional" in current else "compare"
                results["debugFirstTask"] = first_task
                results["steps"].append(f"debug first task: {first_task}")
            else:
                results["ok"] = False
                results["steps"].append(f"FAIL debug first task url: {current}")
        else:
            first_task = "compare" if group == "C" else "traditional"
            if f"task={first_task}" not in current:
                results["ok"] = False
                results["steps"].append(f"FAIL first task expected {first_task} got {current}")
            else:
                results["steps"].append(f"first task correct: {first_task}")

        # Wait for merged session to be readable from task page
        session = await wait_for_session(page, timeout=3)
        if not session:
            results["ok"] = False
            results["steps"].append("FAIL session not stored")
        else:
            results["sessionId"] = session.get("sessionId")
            results["steps"].append("session stored")

        # Task page may auto-start via prefillSubPage; wait for setup to disappear
        await asyncio.sleep(1)
        setup_visible = await page.evaluate("() => { const el = document.getElementById('setup-phase'); return el ? el.classList.contains('hidden') : true; }")
        results["setupHidden"] = setup_visible
        results["steps"].append(f"setup hidden: {setup_visible}")

        # If setup still visible and start button exists, click it
        if not setup_visible:
            start_btn = await page.querySelector("#start-btn")
            if start_btn:
                try:
                    await start_btn.click()
                    await asyncio.sleep(0.5)
                except Exception as e:
                    results["steps"].append(f"start-btn click skipped: {e}")

        # Prepare dummy trial data and generate workbook so finishTask can proceed
        await page.evaluate("""() => {
            window.stimData = [
                {accuracy:1, TrialStatus:'valid', rt:500, setSize:4, TrialGlobal:1, block:1, changeColorRGB:'255,0,0'},
                {accuracy:1, TrialStatus:'valid', rt:600, setSize:6, TrialGlobal:2, block:1, changeColorRGB:'0,255,0'}
            ];
            if (typeof p !== 'undefined') { p.saveLocal = true; }
        }""")
        await asyncio.sleep(0.2)

        await page.evaluate("""() => {
            if (typeof downloadXLSX === 'function') {
                try { downloadXLSX(); } catch (e) { console.error('[e2e] downloadXLSX failed', e); }
            }
        }""")
        await asyncio.sleep(0.5)

        # Complete first task via merged hook
        first_task_done = await page.evaluate("""() => {
            try {
                if (window.CDTMerged && typeof window.CDTMerged.finishTask === 'function') {
                    window.CDTMerged.finishTask(window.stimData || []);
                    return true;
                }
            } catch (e) { console.error('[e2e] finishTask failed', e); }
            return false;
        }""")
        results["firstTaskDoneViaHook"] = first_task_done
        # finishTask navigates after 900ms timeout
        await asyncio.sleep(1.2)

        current2 = await page.evaluate("() => window.location.pathname + window.location.search")
        results["afterFirstTaskUrl"] = current2
        results["steps"].append(f"after first task: {current2}")

        # If on between-rest, fast-forward and proceed
        if "between-rest.html" in current2:
            await page.evaluate("""() => {
                try {
                    const inst = window.CLTMergedRest && window.CLTMergedRest.run ? window.CLTMergedRest.run() : null;
                    if (inst && typeof inst.endCountdown === 'function') inst.endCountdown();
                } catch (e) { console.error('[e2e] rest skip failed', e); }
            }""")
            await asyncio.sleep(0.3)
            await page.keyboard.press("Space")
            await asyncio.sleep(0.5)
            current3 = await page.evaluate("() => window.location.pathname + window.location.search")
            results["afterRestUrl"] = current3
            results["steps"].append(f"after rest: {current3}")

            # Wait for second task to auto-start
            await asyncio.sleep(1)
            setup_visible2 = await page.evaluate("() => { const el = document.getElementById('setup-phase'); return el ? el.classList.contains('hidden') : true; }")
            results["setupHidden2"] = setup_visible2
            if not setup_visible2:
                start_btn2 = await page.querySelector("#start-btn")
                if start_btn2:
                    try:
                        await start_btn2.click()
                        await asyncio.sleep(0.5)
                    except Exception as e:
                        results["steps"].append(f"start-btn2 click skipped: {e}")

            # Prepare second task workbook
            await page.evaluate("""() => {
                window.stimData = [
                    {accuracy:0, TrialStatus:'valid', rt:800, setSize:4, TrialGlobal:1, block:1, changeColorRGB:'0,0,255'},
                    {accuracy:1, TrialStatus:'valid', rt:700, setSize:6, TrialGlobal:2, block:1, changeColorRGB:'255,255,0'}
                ];
                if (typeof p !== 'undefined') { p.saveLocal = true; }
            }""")
            await asyncio.sleep(0.2)
            await page.evaluate("""() => {
                if (typeof downloadXLSX === 'function') {
                    try { downloadXLSX(); } catch (e) { console.error('[e2e] downloadXLSX2 failed', e); }
                }
            }""")
            await asyncio.sleep(0.5)

            second_task_done = await page.evaluate("""() => {
                try {
                    if (window.CDTMerged && typeof window.CDTMerged.finishTask === 'function') {
                        window.CDTMerged.finishTask(window.stimData || []);
                        return true;
                    }
                } catch (e) { console.error('[e2e] finishTask2 failed', e); }
                return false;
            }""")
            results["secondTaskDoneViaHook"] = second_task_done
            await asyncio.sleep(1.2)

        current_final = await page.evaluate("() => window.location.pathname + window.location.search")
        results["finalUrl"] = current_final
        results["steps"].append(f"final url: {current_final}")

        export_status = await page.evaluate("() => { const el = document.getElementById('done-local-status'); return el ? el.textContent : ''; }")
        results["exportStatus"] = export_status
        results["steps"].append(f"export status: {export_status}")

        session_final = await page.evaluate("() => { try { return JSON.parse(localStorage.getItem('EXP0_CLT_SESSION_V1')); } catch(e) { return null; } }")
        results["sessionFinal"] = session_final
        if session_final:
            results["steps"].append(f"tasks done: {session_final.get('tasks', {})}")

        await page.close()
    except Exception as e:
        results["ok"] = False
        results["error"] = str(e)
        try:
            await page.close()
        except Exception:
            pass
    return results


async def main():
    server = Thread(target=serve, daemon=True)
    server.start()
    time.sleep(1)

    browser = await launch(headless=True, args=["--no-sandbox"], executablePath=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    try:
        formal_t = await run_merge_flow(browser, "formal", "T")
        formal_c = await run_merge_flow(browser, "formal", "C")
        debug_t = await run_merge_flow(browser, "debug", "T")
    finally:
        await browser.close()

    all_results = [formal_t, formal_c, debug_t]
    print(json.dumps(all_results, ensure_ascii=False, indent=2))
    failed = [r for r in all_results if not r.get("ok")]
    if failed:
        print(f"\nFAILED runs: {len(failed)}", file=sys.stderr)
        for r in failed:
            print(r, file=sys.stderr)
        sys.exit(1)
    print("\nAll runs passed.")


if __name__ == "__main__":
    asyncio.run(main())
