# Contributing to ActLift

## Branches and releases

Start a short-lived branch from `main` and open a pull request back to `main`. The version in `package.json` identifies the CLI release. Release tags use the matching version with a `v` prefix, for example `v0.1.0`. Include the tag or commit you tested when reporting a bug.

## Run the checks

Use Node.js 22.12 or newer in the 22.x series. Run these commands from the repository root.

```sh
npm ci
npx playwright-core install chromium
npm test
npm run demo
node tests/manual-demo.mjs
npm run upstream
```

On a fresh Linux runner, use `npx playwright-core install --with-deps chromium` to install Chromium's system libraries. The upstream check downloads files from a pinned commit and verifies their hashes. The queue and upstream demonstrations each break one behavior to check that the verifier detects the change.

`tests/manual-demo.mjs` exercises the interactive recording path with programmatic Playwright input in headless Chromium. The recorder observes native drag, click, and reload events, generates the selectors, and replays the resulting trace against two datasets. It writes the trace and report to `artifacts/manual/`.

## Contribute an example

Describe the interaction a developer wants to move, the source application, and what the receiving host should observe. Include replayable actions, two inputs that produce distinguishable outcomes, and a small change that makes verification fail. State how you chose the component boundary. For an upstream example, record the repository URL, commit, source paths, and hashes so others can reproduce it.

Contributed ActLift code uses the [MIT license](LICENSE). For upstream code or assets, identify their license and preserve the original copyright and notice files. Include only material you have permission to redistribute.
