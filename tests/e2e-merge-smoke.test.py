#!/usr/bin/env python3
"""Quick smoke test: pages load and key JS APIs exist."""
import asyncio
import json
import sys
import time
from http.server import SimpleHTTPRequestHandler, HTTPServer
from threading import Thread

from pyppeteer import launch

BASE = r"D:\SWU\论文\实验程序\github-release\exp0_CLT"
PORT = 18774
URL = f"http://127.0.0.1:{PORT}/index.html"


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        kwargs.setdefault('directory', BASE)
        super().__init__(*args, **kwargs)

    def log_message(self, format, *args):
        pass


def serve():
    HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()


async def check_page(page, label):
    errors = []
    page.on('console', lambda msg: None)
    page.on('pageerror', lambda err: errors.append(str(err)))
    await page.goto(label, {"waitUntil": "load"})
    await asyncio.sleep(0.5)
    checks = await page.evaluate("""() => {
        const out = {};
        out.cdtMerged = typeof CDTMerged !== 'undefined';
        out.prefill = typeof CDTMerged !== 'undefined' && typeof CDTMerged.prefillSubPage === 'function';
        out.finishTask = typeof CDTMerged !== 'undefined' && typeof CDTMerged.finishTask === 'function';
        out.saveWorkbook = typeof CDTMerged !== 'undefined' && typeof CDTMerged.saveWorkbook === 'function';
        out.xlsx = typeof XLSX !== 'undefined';
        out.sessionKey = typeof CDTMerged !== 'undefined' ? CDTMerged.SESSION_KEY : null;
        return out;
    }""")
    return {"label": label, "checks": checks, "errors": errors}


async def main():
    server = Thread(target=serve, daemon=True)
    server.start()
    time.sleep(1)

    browser = await launch(headless=True, args=["--no-sandbox"], executablePath=r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe")
    try:
        page = await browser.newPage()
        await page.setViewport({"width": 1280, "height": 900})
        shell = await check_page(page, URL)
        traditional = await check_page(page, URL.replace('/index.html', '/traditional/index.html?merged=1&task=traditional&pos=1&sid=test'))
        compare = await check_page(page, URL.replace('/index.html', '/compare/index.html?merged=1&task=compare&pos=1&sid=test'))
        await page.close()
    finally:
        await browser.close()

    results = [shell, traditional, compare]
    print(json.dumps(results, ensure_ascii=False, indent=2))
    failed = [r for r in results if not all(r["checks"].values()) or r["errors"]]
    if failed:
        print(f"\nFAILED pages: {len(failed)}", file=sys.stderr)
        for r in failed:
            print(r, file=sys.stderr)
        sys.exit(1)
    print("\nAll pages loaded and key APIs available.")


if __name__ == "__main__":
    asyncio.run(main())
