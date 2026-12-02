# Reproduce the release assets

From a clean checkout with Node 22.12+, npm and Python 3.9+, run:

```sh
npm ci
npx playwright-core install chromium
npm test
npm run demo
node tests/manual-demo.mjs
npm run upstream
```

The queue demo prints a new output directory, for example `artifacts/queue-Abc123`. Substitute that actual path below. Staging checks both positive and negative reports and the restored feature's SHA-256 digests. It then copies the independently built queue and bundled dependency notices to `site/demo/`, stages the reports under `site/evidence/`, and zips the editable capsule with its own lockfile. The optional model selection evidence is captured separately with `actlift extract --ai`.

```sh
python scripts/stage-release.py artifacts/queue-Abc123
npm pack --pack-destination artifacts/release
node scripts/check-release.mjs artifacts/release/actlift-0.1.0.tgz
```

The CLI smoke test installs the archive in a temporary consumer project, copies the example into that project's source tree, then records and extracts using the installed binary. The standalone ZIP can be unpacked in a second empty directory and built with `npm ci` and `npm run build`. The public site is served from the repository's `site/` directory using the Pages workflow. Release asset digests are provided in `SHA256SUMS.txt`.

## Refresh website evidence without rebuilding a release archive

Re-run the queue, manual-recording and upstream checks above. Then use the **new** queue directory:

```sh
python scripts/stage-release.py artifacts/queue-Abc123 --site-only
```

This writes the two fixtures' passing and intentionally failing reports, each report's write time and SHA-256, and the standalone queue. It also builds the source inspector from the extracted modules. Its import graph is read from the actual TypeScript import declarations; its browser compares the displayed file bytes against the extraction manifest.

Use `node tests/presentation.mjs` to serve the checked-in website locally and verify its evidence, source files and video in desktop and mobile viewports. Pass a deployed URL to repeat those checks on GitHub Pages. Published v0.1.0 binaries and source archives remain pinned to the release tag.

### README figures and browser recording

Run `node scripts/render-readme.mjs` after staging the evidence. The README figures show the callback values read from the reports, the exported module boundary, and the RGB/RGBA results. To record the two running queue applications again, install FFmpeg with libx264 and ffprobe, then run `node scripts/record-demo.mjs` from the checkout. The script produces the MP4, GIF, poster and a JSON record with the exact input sequence, controlled fault, browser reads and output checksums. Its stored Undo result is labelled separately from the current callback in the film. [Recording provenance](../site/media/queue-run.json)

The presentation takes three specific cues from the references: DSHRSI’s progression from a concrete problem to measured results and reproduction; Linear’s use of an actual product view as the main illustration; and Playwright Trace Viewer’s action-by-action navigation. The ActLift traces, figures, source graph and recordings come from this project’s own runs. [DSHRSI](https://qybaihe.github.io/dshrsi/index.html) · [Linear](https://linear.app/) · [Playwright Trace Viewer](https://playwright.dev/docs/trace-viewer)
