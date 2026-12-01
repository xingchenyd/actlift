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
