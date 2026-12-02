#!/usr/bin/env python3
"""Minimal exp0_CLT merge flow smoke test: setup + first-task navigation + merged session."""
import asyncio
import json
import sys
import time
from http.server import SimpleHTTPRequestHandler, HTTPServer
from threading import Thread

from pyppeteer import launch

BASE = r"D:\SWU\论文\实验程序\github-release\exp0_CLT"
PORT = 18771
URL = f"http://127.0.0.1:{PORT}/index.html"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        kwargs.setdefault('directory', BASE)
        super().__init__(*args, **kwargs)

    def log_message(self, format, *args):
        pass


def serve():
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


async def run_one(browser, label, setup_js):
    page = await browser.newPage()
    await page.setViewport({"width": 1280, "height": 900})
    res = {"label": label, "ok": True, "steps": []}
    try:
        await page.goto(URL, {"waitUntil": "load"})
        await page.waitForSelector("#setup-phase", {"timeout": 10000})
        if setup_js:
            await page.evaluate(setup_js)
        await page.click("#start-btn")
        await asyncio.sleep(1)
        url = await page.evaluate("() => location.pathname + location.search")
        res["url"] = url
        session = await page.evaluate("() => { try { return JSON.parse(localStorage.getItem('EXP0_CLT_SESSION_V1')); } catch(e) { return null; } }")
        res["session"] = session
        await page.close()
    except Exception as e:
        res["ok"] = False
        res["error"] = str(e)
        try:
            await page.close()
        except Exception:
            pass
    return res


async def main():
    server = Thread(target=serve, daemon=True)
    server.start()
    time.sleep(1)

    browser = await launch(headless=True, args=["--no-sandbox"], executablePath=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    try:
        cases = [
            ("formal-T", "document.getElementById('subGroup').value = 'T';"),
            ("formal-C", "document.getElementById('subGroup').value = 'C';"),
            ("debug-00000", "document.getElementById('subjectID').value = '00000'; document.getElementById('subjectID').dispatchEvent(new Event('input', {bubbles:true}));"),
        ]
        results = []
        for label, js in cases:
            r = await run_one(browser, label, js)
            results.append(r)
    finally:
        await browser.close()

    print(json.dumps(results, ensure_ascii=False, indent=2))
    failed = [r for r in results if not r.get("ok")]
    if failed:
        print(f"\nFAILED runs: {len(failed)}", file=sys.stderr)
        for r in failed:
            print(r, file=sys.stderr)
        sys.exit(1)
    print("\nAll runs passed.")


if __name__ == "__main__":
    asyncio.run(main())
