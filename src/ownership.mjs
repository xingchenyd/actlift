import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export function inside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}

export function sourcePath(root, name) {
  const absolute = path.resolve(root, name);
  if (!inside(root, absolute)) throw new Error('Path escapes the source root: ' + name);
  const actual = fs.realpathSync(absolute);
  if (!inside(root, actual)) throw new Error('Symlink escapes the source root: ' + name);
  if (path.relative(absolute, actual) !== '') throw new Error('Symlinked source paths require an explicit copy: ' + name);
  return absolute;
}

export function parseModule(file, text) {
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  if (ast.parseDiagnostics.length) {
    const diagnostic = ast.parseDiagnostics[0];
    const line = ast.getLineAndCharacterOfPosition(diagnostic.start ?? 0).line + 1;
    throw new Error(file + ':' + line + ': ' + ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
  }
  return ast;
}

function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node))) node = node.expression;
  return node;
}

function rendersJsx(node) {
  node = unwrap(node);
  if (!node) return false;
  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node) || ts.isJsxFragment(node)) return true;
  if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false;
  return !!ts.forEachChild(node, child => rendersJsx(child) || undefined);
}

function returnsJsx(body) {
  if (!body) return false;
  if (!ts.isBlock(body)) return rendersJsx(body);
  function visit(node) {
    if (ts.isReturnStatement(node)) return rendersJsx(node.expression);
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return false;
    return !!ts.forEachChild(node, child => visit(child) || undefined);
  }
  return visit(body);
}

function isComponent(node, bindings, seen = new Set()) {
  node = unwrap(node);
  if (!node || seen.has(node)) return false;
  seen.add(node);
  if (ts.isIdentifier(node)) return isComponent(bindings.get(node.text), bindings, seen);
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)) {
    return returnsJsx(node.body);
  }
  if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
    return node.members.some(member => ts.isMethodDeclaration(member) && member.name.getText() === 'render' && returnsJsx(member.body));
  }
  if (ts.isCallExpression(node) && /^(?:React\.)?(?:memo|forwardRef)$/.test(node.expression.getText())) {
    return isComponent(node.arguments[0], bindings, seen);
  }
  return false;
}

function inspectExports(file, text) {
  const ast = parseModule(file, text);
  const bindings = new Map();
  const offered = new Map();
  for (const node of ast.statements) {
    const exported = node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
    const defaulted = node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword);
    if (ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) {
      if (node.name) bindings.set(node.name.text, node);
      if (exported) offered.set(defaulted ? 'default' : node.name?.text, node);
    } else if (ts.isVariableStatement(node)) {
      for (const d of node.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        bindings.set(d.name.text, d.initializer);
        if (exported) offered.set(d.name.text, d.initializer);
      }
    } else if (ts.isExportAssignment(node) && !node.isExportEquals) {
      offered.set('default', node.expression);
    } else if (ts.isExportDeclaration(node) && !node.isTypeOnly && !node.moduleSpecifier &&
      node.exportClause && ts.isNamedExports(node.exportClause)) {
      for (const spec of node.exportClause.elements) {
        if (!spec.isTypeOnly) offered.set(spec.name.text, spec.propertyName ?? spec.name);
      }
    }
  }
  const supported = [], unresolved = [];
  for (const [name, node] of offered) {
    if (!name || !(name === 'default' || /^[A-Z]/.test(name))) continue;
    if (isComponent(node, bindings)) supported.push(name);
    else {
      const local = node && ts.isIdentifier(node) ? bindings.get(node.text) : node;
      if (!local || ts.isFunctionLike(local) || ts.isClassLike(local) || ts.isCallExpression(local) ||
        ts.isIdentifier(local) || ts.isTaggedTemplateExpression(local)) unresolved.push(name);
    }
  }
  return { supported, unresolved };
}

export function componentExports(file, text) {
  return inspectExports(file, text).supported;
}

export function ownerPlugin(sourceRoot) {
  const root = fs.realpathSync(sourceRoot);
  return {
    name: 'actlift-source-ownership',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('\0') || !path.isAbsolute(id)) return null;
      const [filename, query] = id.split('?', 2);
      if (!/\.[jt]sx$/i.test(filename) || (query && /(?:^|&)(?:raw|url|worker|sharedworker|inline)(?:[=&]|$)/.test(query))) return null;
      id = filename;
      if (!inside(root, id) || id.split(/[\\/]/).includes('node_modules')) return null;
      const absolute = sourcePath(root, id);
      const file = path.relative(root, absolute).split(path.sep).join('/');
      const ast = parseModule(file, code);
      const inserts = [];
      function visit(node) {
        if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text)) {
          if (node.attributes.properties.some(p => ts.isJsxAttribute(p) && p.name.getText() === 'data-actlift-file')) {
            throw new Error(file + ': data-actlift-file is reserved by the capture plugin.');
          }
          inserts.push(node.attributes.end);
        }
        ts.forEachChild(node, visit);
      }
      visit(ast);
      if (!inserts.length) return null;
      const marker = ' data-actlift-file={' + JSON.stringify(file).replaceAll('<', '\\u003c') + '}';
      const pieces = [];
      let start = 0;
      for (const at of inserts.sort((a, b) => a - b)) {
        pieces.push(code.slice(start, at), marker);
        start = at;
      }
      pieces.push(code.slice(start));
      return { code: pieces.join(''), map: null };
    },
  };
}

export function candidates(sourceRoot, evidence) {
  const root = fs.realpathSync(sourceRoot);
  const result = [];
  for (const [file, score] of Object.entries(evidence ?? {})) {
    if (!Number.isFinite(score) || score <= 0 || !/\.[jt]sx?$/i.test(file)) continue;
    const absolute = sourcePath(root, file);
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (relative.split('/').includes('node_modules')) continue;
    const { supported, unresolved } = inspectExports(relative, fs.readFileSync(absolute, 'utf8'));
    for (const exportName of supported) {
      result.push({ file: relative, exportName, score, ambiguous: supported.length + unresolved.length > 1, unresolvedExports: unresolved });
    }
  }
  result.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file) || a.exportName.localeCompare(b.exportName));
  if (result.length > 1 && result[0].score === result[1].score) {
    for (const candidate of result) {
      if (candidate.score !== result[0].score) break;
      candidate.ambiguous = true;
    }
  }
  return result;
}
