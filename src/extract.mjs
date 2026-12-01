import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { builtinModules } from 'node:module';
import ts from 'typescript';
import { componentExports, inside, parseModule, sourcePath } from './ownership.mjs';

const script = /\.(?:[cm]?[jt]sx?)$/i;
const tryExtensions = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];
const assets = /\.(?:css|json|png|jpe?g|gif|svg|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp[34]|webm|wav|ogg|pdf|txt)$/i;
const licenseName = /^(?:licen[sc]es?|copying|copyright|notices?)(?:[._ -].*)?$/i;
const hostGlobals = new Set(['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker',
  'SharedWorker', 'localStorage', 'sessionStorage', 'indexedDB', 'useContext', 'useRouter',
  'useNavigate', 'useParams', 'useLocation', 'useSelector', 'useDispatch', 'BroadcastChannel']);

const posix = name => name.split(path.sep).join('/');
const digest = data => createHash('sha256').update(data).digest('hex');

function fileAt(root, absolute) {
  if (!inside(root, absolute)) throw new Error('Path escapes the source root: ' + absolute);
  try {
    const real = sourcePath(root, absolute);
    return fs.statSync(real).isFile() ? real : null;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function relativeImport(root, from, spec, exact) {
  const base = path.resolve(path.dirname(from), spec);
  const paths = [base];
  if (!exact) {
    if (/\.[cm]?jsx?$/i.test(base)) {
      const withoutExt = base.slice(0, -path.extname(base).length);
      const equivalent = { '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] };
      paths.push(...(equivalent[path.extname(base).toLowerCase()] ?? []).map(ext => withoutExt + ext));
    }
    paths.push(...tryExtensions.map(ext => base + ext), ...tryExtensions.map(ext => path.join(base, 'index' + ext)));
  }
  for (const candidate of paths) {
    const result = fileAt(root, candidate);
    if (result) return result;
  }
  throw new Error('Unresolved local dependency ' + JSON.stringify(spec) + ' in ' + posix(path.relative(root, from)));
}

function cssDependencies(text, add, fail) {
  // Recognize actual URL/import tokens and skip strings/comments containing those words.
  // Unsupported URL syntax fails closed so a successful project never silently drops assets.
  const token = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|@import\b|\burl\s*\(|(?:-webkit-)?image-set\s*\(/gi;
  let hit;
  while ((hit = token.exec(text))) {
    const kind = hit[0].toLowerCase();
    if (kind[0] === '/' || kind[0] === "'" || kind[0] === '"') continue;
    if (kind.includes('image-set')) fail('CSS image-set() requires explicit asset handling');
    if (kind === '@import') {
      const next = text.slice(token.lastIndex).match(/^(?:\s|\/\*[\s\S]*?\*\/)*(?:"([^"\\]+)"|'([^'\\]+)'|(url\s*\())/i);
      if (!next) fail('Unsupported CSS @import syntax');
      if (next[3]) continue; // The following URL token handles this import.
      add(next[1] ?? next[2]);
      token.lastIndex += next[0].length;
    } else {
      const next = text.slice(token.lastIndex).match(/^\s*(?:"([^"\\]*)"|'([^'\\]*)'|([^'"\s()\\]*))\s*\)/);
      if (!next) fail('Computed or escaped CSS url() requires explicit asset handling');
      add(next[1] ?? next[2] ?? next[3]);
      token.lastIndex += next[0].length;
    }
  }
}

// outDir is a new, private staging directory. Discover and validate before writing anything.
export async function extractSource({ sourceRoot, file, exportName, outDir }) {
  const root = fs.realpathSync(sourceRoot);
  const entry = sourcePath(root, file);
  const staging = path.resolve(outDir);
  if (inside(root, staging)) throw new Error('Place the output directory outside the donor source root.');
  if (!script.test(entry) || !componentExports(entry, fs.readFileSync(entry, 'utf8')).includes(exportName)) {
    throw new Error('Unsupported component export ' + JSON.stringify(exportName) + ' in ' + file +
      '. Select a local function/class that renders JSX, or its memo/forwardRef wrapper.');
  }
  const manifestPath = fileAt(root, path.join(root, 'package.json'));
  const manifest = manifestPath ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
  const declared = { ...manifest.devDependencies, ...manifest.peerDependencies,
    ...manifest.optionalDependencies, ...manifest.dependencies };
  const aliasPatterns = [];
  for (const name of fs.readdirSync(root).filter(name => /^tsconfig(?:\.[\w.-]+)?\.json$/i.test(name))) {
    const absolute = fileAt(root, path.join(root, name));
    if (!absolute) continue;
    const parsed = ts.parseConfigFileTextToJson(name, fs.readFileSync(absolute, 'utf8'));
    if (parsed.error) throw new Error('Could not parse donor ' + name + ': ' + ts.flattenDiagnosticMessageText(parsed.error.messageText, '\n'));
    for (const key of Object.keys(parsed.config?.compilerOptions?.paths ?? {})) {
      aliasPatterns.push(new RegExp('^' + key.split('*').map(part => part.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('.*') + '$'));
    }
  }
  const packages = new Map();
  const content = new Map();
  const licensePaths = new Set();
  const warnings = new Set();
  const visited = new Set();
  const pending = [entry];

  function retain(absolute) {
    if (!content.has(absolute)) content.set(absolute, fs.readFileSync(sourcePath(root, absolute)));
    return content.get(absolute);
  }
  while (pending.length) {
    const current = pending.pop();
    if (visited.has(current)) continue;
    visited.add(current);
    const rel = posix(path.relative(root, current));
    const bytes = retain(current);
    const fail = message => { throw new Error(rel + ': ' + message); };
    const warn = message => warnings.add(rel + ': ' + message);
    function asset(spec) {
      if (!spec || spec.startsWith('#') || /^data:/i.test(spec)) return;
      if (/^([a-z]+:|\/\/)/i.test(spec)) { warn('External asset needs a host adapter: ' + spec); return; }
      if (spec.startsWith('/')) fail('Root-relative/public asset must be converted to a module-relative import: ' + spec);
      const resource = spec.split(/[?#]/, 1)[0];
      if (resource) pending.push(relativeImport(root, current, decodeURIComponent(resource), true));
    }
    function add(spec) {
      if (!spec || spec.includes('\\') || spec.startsWith('/') || spec.startsWith('#') ||
        /^[a-z][\w+.-]*:/i.test(spec)) fail('Unsupported URL, alias, or non-portable import: ' + spec);
      if (spec === '.' || spec === '..' || spec.startsWith('./') || spec.startsWith('../')) {
        const suffixIndex = spec.search(/[?#]/);
        const local = suffixIndex === -1 ? spec : spec.slice(0, suffixIndex);
        const suffix = suffixIndex === -1 ? '' : spec.slice(suffixIndex);
        if (suffix && suffix !== '?url' && suffix !== '?raw' && suffix !== '?inline') fail('Unsupported bundler import option: ' + spec);
        const target = relativeImport(root, current, local, false);
        if (suffix !== '?raw' && suffix !== '?url' && !script.test(target) && !assets.test(target)) {
          fail('Unsupported imported file type: ' + spec);
        }
        if (suffix === '?raw' || suffix === '?url') retain(target);
        else pending.push(target);
        return;
      }
      if (aliasPatterns.some(pattern => pattern.test(spec))) fail('Unsupported donor tsconfig alias: ' + spec + '. Replace it with a relative import.');
      const pkg = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
      if (builtinModules.includes(pkg) || !Object.hasOwn(declared, pkg)) {
        fail('Undeclared package or unsupported tsconfig/Vite alias ' + JSON.stringify(spec) +
          '. Use a relative source import or declare a browser-compatible npm package in the donor package.json.');
      }
      const version = declared[pkg];
      if (typeof version !== 'string' || /^(workspace:|file:|link:|portal:|catalog:|\.{1,2}\/|\/)/.test(version)) {
        fail('Local/workspace package requires a published version or a relative import: ' + spec);
      }
      packages.set(pkg, version);
    }
    if (/\.css$/i.test(current)) {
      cssDependencies(bytes.toString('utf8'), asset, fail);
      continue;
    }
    if (!script.test(current)) continue;
    const ast = parseModule(rel, bytes.toString('utf8'));
    if (ast.referencedFiles.length || ast.typeReferenceDirectives.length) fail('Triple-slash reference directives require manual adaptation.');
    function visit(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        if (!ts.isStringLiteralLike(node.moduleSpecifier)) fail('Non-literal module reference.');
        add(node.moduleSpecifier.text);
      } else if (ts.isImportTypeNode(node)) {
        if (!ts.isLiteralTypeNode(node.argument) || !ts.isStringLiteralLike(node.argument.literal)) fail('Computed import type requires a literal module path.');
        add(node.argument.literal.text);
      } else if (ts.isImportEqualsDeclaration(node)) {
        fail('TypeScript import-equals/require needs an ESM import.');
      } else if (ts.isCallExpression(node)) {
        if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          if (!node.arguments[0] || !ts.isStringLiteralLike(node.arguments[0])) fail('Computed dynamic import requires a literal module path.');
          add(node.arguments[0].text);
        } else if (ts.isIdentifier(node.expression) && node.expression.text === 'require') {
          fail('CommonJS require needs an ESM import.');
        } else if (ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText() === 'import.meta' &&
          node.expression.name.text.startsWith('glob')) fail('import.meta.glob requires an explicit list of module imports.');
      } else if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL' &&
        node.arguments?.[1]?.getText() === 'import.meta.url') {
        if (!ts.isStringLiteralLike(node.arguments[0])) fail('Computed new URL(..., import.meta.url) requires a literal asset path.');
        asset(node.arguments[0].text);
      } else if (ts.isPropertyAccessExpression(node) && node.expression.getText() === 'import.meta' && node.name.text === 'env') {
        warn('Environment variables require explicit host configuration (import.meta.env).');
      } else if (ts.isIdentifier(node) && hostGlobals.has(node.text)) {
        warn('Host service must be supplied or separately verified: ' + node.text);
      } else if (ts.isJsxAttribute(node) && ['src', 'srcSet', 'poster'].includes(node.name.getText()) &&
        node.initializer && ts.isStringLiteral(node.initializer) && !/^(#|data:)/i.test(node.initializer.text)) {
        warn('Literal browser asset ' + node.initializer.text + ' resolves against the host page; import it or provide it explicitly.');
      }
      ts.forEachChild(node, visit);
    }
    visit(ast);
  }
  const directories = new Set();
  const addLicense = absolute => {
    const license = fileAt(root, absolute);
    if (license) { licensePaths.add(license); retain(license); }
  };
  for (const absolute of [...content.keys()]) {
    addLicense(absolute + '.license');
    let dir = path.dirname(absolute);
    while (!directories.has(dir)) {
      directories.add(dir);
      if (dir === root) break;
      dir = path.dirname(dir);
    }
  }
  for (const dir of directories) {
    for (const name of fs.readdirSync(dir)) {
      if (!licenseName.test(name)) continue;
      const candidate = sourcePath(root, path.join(dir, name));
      if (/^licen[sc]es$/i.test(name) && fs.statSync(candidate).isDirectory()) {
        for (const license of fs.readdirSync(candidate)) addLicense(path.join(candidate, license));
      } else addLicense(candidate);
    }
  }
  if (!licensePaths.size) warnings.add('No license/notice file found in the donor module directories or their ancestors.');
  // A pre-existing source directory might contain links or unrelated data.
  const destination = path.join(staging, 'source');
  fs.mkdirSync(staging, { recursive: true });
  if (path.relative(staging, fs.realpathSync(staging)) !== '') throw new Error('Staging directory must not contain symlinks.');
  fs.mkdirSync(destination);
  const files = [], licenses = [];
  for (const [absolute, bytes] of [...content].sort(([a], [b]) => a.localeCompare(b))) {
    const name = posix(path.relative(root, absolute));
    const target = path.join(destination, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, bytes, { flag: 'wx' });
    const record = { path: name, sha256: digest(bytes) };
    if (licensePaths.has(absolute)) licenses.push(record);
    else files.push(record);
  }
  return { dependencies: Object.fromEntries([...packages].sort()), files, licenses, warnings: [...warnings].sort() };
}
