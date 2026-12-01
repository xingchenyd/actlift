# Use ActLift on a React project

ActLift builds a local read-only donor preview around a React entry point and creates a new directory beside the donor. The preview injects the current test data before React starts. You can point it at an existing application entry that accepts fixtures, or add a small development-only entry that mounts the real component. Keep original domain logic in its original files.

## Install and check the browser

Use Node.js 22.12 or later and npm. From a checkout run `npm ci` and `npx playwright-core install chromium`. On Linux CI, use `npx playwright-core install --with-deps chromium`. You may set `ACTLIFT_CHROMIUM_EXECUTABLE_PATH` to an existing compatible browser. Run the installed `actlift` binary or use `node /path/to/actlift/src/cli.mjs`. The deterministic commands work without an API key.

## Prepare your donor

1. Install the donor project's React and runtime dependencies. The capture server uses Vite's default JSX pipeline, uses a mount node with ID `root`, and serves on a temporary loopback port. It does not load the donor's Vite plugins or environment files. A custom router, provider, CSS reset or network service needs an explicit adapter.
2. Create an entry which passes `window.__ACTLIFT_PROPS__` to the component. When the host actually receives a callback, append a JSON-safe `{name, args}` record to `window.__ACTLIFT_EVENTS__`. If the donor uses localStorage, keep its normal storage behavior. See [the complete queue entry](../examples/queue/src/main.tsx) and the [six-line component use in the external fixture](../examples/upstream/donor-main.tsx).
3. Place the configuration next to the donor's `package.json`. `sourceRoot` optionally changes this root relative to the configuration file. The `entry` and optional `boundary.file` are relative to the source root. Pick a root CSS selector that matches exactly one element.

### Example contract for a color input

```json
{
  "name": "color-input",
  "entry": "src/main.tsx",
  "root": "[data-feature]",
  "capsuleRoot": "[data-actlift-host]",
  "boundary": { "file": "src/components/HexColorInput.tsx", "exportName": "HexColorInput" },
  "callbacks": ["onChange"],
  "observations": [{ "name": "display", "selector": "input", "read": "value" }],
  "variants": [
    {
      "name": "rgb",
      "props": { "color": "#112233", "prefixed": false, "alpha": false },
      "expect": { "display": "a1b2c3" },
      "expectEvents": [{ "name": "onChange", "args": ["#a1b2c3"] }]
    }
  ]
}
```

Add a second input with different data and a separately specified expected result. The [external contract](../examples/upstream/contract.json) demonstrates RGB and RGBA versions. The [queue contract](../examples/queue/actlift.json) also checks state across reloads. If the original scope belongs to the selected component, use the same selector on both sides. When a test host provides the original wrapper, explicitly set `capsuleRoot` to the generated wrapper `[data-actlift-host]`.

## Record, extract, verify

Run these commands from the donor with a globally installed release, choosing a new destination **outside the donor source root**. The tool leaves an existing destination intact.

```sh
actlift record actlift.json --out ../trace.json
actlift extract actlift.json --trace ../trace.json --out ../feature-capsule
npm install --prefix ../feature-capsule
actlift verify actlift.json --trace ../trace.json --capsule ../feature-capsule --out ../report.json
npm run dev --prefix ../feature-capsule
```

Operate the scoped feature in the recording browser, then return to the terminal and press Enter. With a prepared action list, add `--actions actions.json` to the record command. Both paths drive a real browser. A scripted recording is identified in the accompanying examples.

| Setting | Effect |
| --- | --- |
| `targeting: "identity"` | For manual capture, prefer a unique identifier or accessible label. Use when you intend to operate on the same item. |
| `targeting: "position"` | Record the structural position relative to the selected root. Use when “move the first item” should work after IDs or names change. Different layouts may need different traces. |
| `actions` | Scripted actions support `click`, `fill` with a value, `press` with a key, native HTML `drag` with a destination CSS selector `to`, and `reload`. Scripted selectors are used literally. |
| `observations` | Read root-relative CSS matches using `text`, `texts`, `value`, `checked`, `count` or `attribute` with the attribute name. `:root` denotes the configured scope itself. |
| `callbacks` | Bind these props in the independent host and capture ordered calls and JSON-safe arguments. |
| `persist` / `restore` | Map a callback to a localStorage key to persist its first argument. Optionally map a prop to that key to restore it on the next mount. The donor provides its own implementation. |
| `expect` / `expectEvents` / `expectStorage` | Describe the expected final observations, full event history or persisted values for each data variant. Include at least one meaningful expectation for every variant. |
| `timeoutMs` | Controls each verification observation timeout. This is an observed quiet-state heuristic, not completion detection for arbitrary background work. |

## Trace to source boundary

The recorder counts JSX source ownership along each event's DOM ancestry. Candidates are exported components from observed files. A file that only wraps another React component may never render a native element and thus may not be observed. Use an explicit boundary when the public interface lives in a wrapper. Files with multiple plausible exports need manual confirmation.

For an optional AI suggestion, omit the configured boundary and add `--ai --provider codex --intent "keep the queue and undo behavior"` with a signed-in Codex CLI. The HTTP alternative uses `--ai --provider http` and these environment variables:

| Variable | Value |
| --- | --- |
| `ACTLIFT_MODEL_URL` | Full chat-completions endpoint, including path. Use HTTPS or a loopback HTTP service. |
| `ACTLIFT_MODEL` | The provider's model identifier. |
| `ACTLIFT_API_KEY` | Optional bearer credential. |
| `ACTLIFT_CODEX_BIN` | Optional path to a Codex executable that supports the documented exec flags. |

The advisor receives candidate paths, exports, scores, action types and your supplied intent. It returns a selection and reason. File contents, captured input values and credentials are excluded from this payload. The CLI filters its answer against the actual candidates. An explicit boundary takes precedence. Verification always runs in real browsers independently of the model.

## Reuse the output

Edit `inputs.json` to try another set of props, or import the selected component directly from `source/` into a different frontend. Use `host.jsx` as an example adapter and replace its callbacks with the receiving project's actions. Keep the accompanying notices and inspect the upstream license before redistributing third-party source.

The manifest records paths, raw SHA-256 digests, included licenses, npm requirements, selected boundary and warnings. Source is retained at module granularity, including resolvable branches the recorded interaction did not execute. A computed module path, unsupported alias or a local package without a portable version can block extraction. The extractor reports some host globals, CSS and browser asset dependencies for manual review.

An exit code of 0 for `verify` means the specified contracts passed in the recorded environment. The report includes each browser's state, events, persistent storage, the step where responses differ, source digest drift, and extraction warnings. A pass does not establish visually identical rendering, performance, coverage of all gestures or compatibility with an arbitrary production host. The checker closes the donor before checking the separately built capsule. A changed source digest remains visible even when all observed contracts still pass.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| The trace found no component or the wrong public surface | Inspect the candidate list. Point `boundary` at the original module and the named export or `default`. |
| A selector works only with the original dataset | Decide whether it identifies a particular record or a position. Re-record using the appropriate targeting policy. |
| The donor and capsule appear identical, yet the verifier rejects them | Check ordered callback arguments and intermediate state. Also check whether the donor actually changed any observed value. |
| The extracted page fails without a provider or uses the wrong styles | Add a deliberate integration adapter or move the boundary. Check global styles and service warnings. |
| The browser fails during recording | Install the Playwright Chromium revision or set the browser path. Use script mode in headless environments. |
