#!/usr/bin/env python3
"""exp0_CLT merge flow end-to-end smoke test.

Runs both formal and debug merge flows in a headless browser and reports pass/fail.
"""
import asyncio
import json
import os
import sys
import time
from http.server import SimpleHTTPRequestHandler, HTTPServer
from threading import Thread
from urllib.parse import urlparse

from pyppeteer import launch

BASE = r"D:\SWU\论文\实验程序\github-release\exp0_CLT"
PORT = 18765
URL = f"http://127.0.0.1:{PORT}/index.html"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE, **args[2:] if len(args) > 2 else {})


def serve():
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


async def run_flow(browser, mode: str, group: str) -> dict:
    page = await browser.newPage(viewport={"width": 1280, "height": 900})
    results = {"mode": mode, "group": group, "steps": [], "ok": True}
    try:
        await page.goto(URL, {"waitUntil": "load"})
        await page.waitForSelector("#setup-phase", {"timeout": 10000})

        # Setup form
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
        await page.waitForTimeout(500)

        # Verify first task URL
        first_task = "compare" if group == "C" else "traditional"
        current = await page.evaluate("() => window.location.pathname + window.location.search")
        results["firstTaskUrl"] = current
        if f"task={first_task}" not in current:
            results["ok"] = False
            results["steps"].append(f"FAIL first task expected {first_task} got {current}")
        else:
            results["steps"].append(f"first task correct: {first_task}")

        # Verify merged session in localStorage
        session = await page.evaluate("() => { try { return JSON.parse(localStorage.getItem('EXP0_CLT_SESSION_V1')); } catch(e) { return null; } }")
        if not session or session.get("subjectID") != results.get("subjectID", "00000"):
            results["ok"] = False
            results["steps"].append("FAIL session not stored")
        else:
            results["steps"].append("session stored")

        # Run first task: complete 3 blocks via JS to skip animation/timers
        await page.evaluate("""() => {
            if (typeof runtimeNumBlocks !== 'undefined') runtimeNumBlocks = 3;
            if (typeof runtimeNumTrials !== 'undefined') runtimeNumTrials = 20;
            if (typeof stimData !== 'undefined') stimData = [];
            if (typeof blockData !== 'undefined') blockData = [];
        }""")

        # Fast-forward first task by directly calling finishTask if available
        finished = await page.evaluate("""() => {
            if (window.CDTMerged && typeof window.CDTMerged.finishTask === 'function') {
                window.CDTMerged.finishTask([{accuracy:1, TrialStatus:'valid'}, {accuracy:0, TrialStatus:'valid'}, {accuracy:1, TrialStatus:'valid'}]);
                return true;
            }
            return false;
        }""")
        results["firstTaskFinishHook"] = finished
        await page.waitForTimeout(300)

        # Check if we moved to between-rest or second task
        current2 = await page.evaluate("() => window.location.pathname + window.location.search")
        results["afterFirstTaskUrl"] = current2
        results["steps"].append(f"after first task: {current2}")

        # Cleanup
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

    browser = await launch(headless=True, args=["--no-sandbox"])
    try:
        formal_t = await run_flow(browser, "formal", "T")
        formal_c = await run_flow(browser, "formal", "C")
        debug_t = await run_flow(browser, "debug", "T")
    finally:
        await browser.close()

    all_results = [formal_t, formal_c, debug_t]
    print(json.dumps(all_results, ensure_ascii=False, indent=2))
    failed = [r for r in all_results if not r.get("ok")]
    if failed:
        print(f"\nFAILED runs: {len(failed)}")
        for r in failed:
            print(r)
        sys.exit(1)
    print("\nAll runs passed.")


if __name__ == "__main__":
    asyncio.run(main())
