#!/usr/bin/env python3
"""Create a ZIP of just the exp0_CLT runtime assets (not a JATOS .jzip study export)."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent.parent
FILES = [
    'jatos.html', 'jatos-frame.css', 'jatos-bridge.js',
    'index.html', 'between-rest.html', 'merged-session.js', 'merged-rest.js',
    'merged-export.js', 'replacement-colors.js', 'shell.js', 'style.css',
    'instructions.js', 'instructions.css', 'entry-display.js',
    'traditional/index.html', 'traditional/clt.js', 'traditional/style.css',
    'compare/index.html', 'compare/exp1_clt_compare.js', 'compare/style.css',
    'compare/src/storage/index.js', 'compare/src/storage/supabase-storage.js',
    'vendor/xlsx.full.min.js',
]

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('output', type=Path, help='Path for the runtime assets ZIP')
    args = cli.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with ZipFile(args.output, 'w', compression=ZIP_DEFLATED) as z:
        for relpath in FILES:
            z.write(ROOT / relpath, relpath)
    print(args.output.resolve())
