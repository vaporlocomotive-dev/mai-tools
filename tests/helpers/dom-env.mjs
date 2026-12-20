import fs from 'node:fs';
import Module, {createRequire} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '../..');
const repoNodeModules = path.join(repoRoot, 'node_modules');
const tscJsPath = path.resolve(repoRoot, 'node_modules', 'typescript', 'lib', 'tsc.js');

// Allow compiled modules in os.tmpdir() to resolve project dependencies (e.g. react/jsx-runtime)
// and stub out .css imports which tsc does not copy to tmpDir.
const origNodeModulePaths = Module._nodeModulePaths;
Module._nodeModulePaths = function (from) {
  const paths = origNodeModulePaths.call(this, from);
  if (!paths.includes(repoNodeModules)) {
    paths.push(repoNodeModules);
  }
  return paths;
};

const origResolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (typeof request === 'string' && request.endsWith('.css')) {
    return '__stub__.css';
  }
  return origResolveFilename.call(this, request, parent, isMain, options);
};
require.extensions['.css'] = () => {};

let compiledDir = null;

export function getCompiledDir() {
  if (compiledDir) {
    return compiledDir;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mai-tools-test-'));
  const configPath = path.join(repoRoot, 'tsconfig.json');
  execFileSync(process.execPath, [
    tscJsPath,
    '--outDir', tmpDir,
    '--rootDir', path.join(repoRoot, 'src'),
    '--incremental', 'false',
    '--noEmit', 'false',
    '--module', 'commonjs',
    '--target', 'es2016',
    '-p', configPath,
  ], { encoding: 'utf8' });
  compiledDir = tmpDir;
  process.on('exit', () => {
    try {
      fs.rmSync(tmpDir, {recursive: true, force: true});
    } catch {
      // ignore cleanup errors
    }
  });

  // Ignore .css imports when requiring compiled React/script modules in Node.
  return compiledDir;
}

export function loadModule(relPath, {fresh = false} = {}) {
  const dir = getCompiledDir();
  const fullPath = path.join(dir, relPath);
  if (fresh) {
    const resolved = require.resolve(fullPath);
    delete require.cache[resolved];
  }
  return require(fullPath);
}

export function createMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    _store: store,
  };
}

export class MockText {
  constructor(data) {
    this.nodeType = 3;
    this.nodeValue = String(data);
    this.textContent = String(data);
    this.wholeText = String(data);
    this.parentElement = null;
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.childNodes.indexOf(this);
    if (idx >= 0) {
      this.parentElement.childNodes.splice(idx, 1);
    }
    this.parentElement = null;
  }
}

class MockClassList {
  constructor(elem) {
    this._elem = elem;
  }
  _tokens() {
    return (this._elem.className || '').split(/\s+/).filter(Boolean);
  }
  contains(cls) {
    return this._tokens().includes(cls);
  }
  add(...classes) {
    const set = new Set(this._tokens());
    for (const c of classes) set.add(c);
    this._elem.className = Array.from(set).join(' ');
  }
  remove(...classes) {
    const set = new Set(this._tokens());
    for (const c of classes) set.delete(c);
    this._elem.className = Array.from(set).join(' ');
  }
}

export class MockElement {
  constructor(tagName, attrs = {}, children = []) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.className = attrs.className || '';
    this.id = attrs.id || '';
    this.name = attrs.name || '';
    this.value = attrs.value ?? '';
    this.type = attrs.type || '';
    this.src = attrs.src || '';
    this.href = attrs.href || '';
    this.download = attrs.download || '';
    this.target = attrs.target || '';
    this.dataset = {...(attrs.dataset || {})};
    this.style = {
      removeProperty(prop) {
        delete this[prop];
      },
    };
    this.classList = new MockClassList(this);
    this.childNodes = [];
    this.parentElement = null;
    this._listeners = new Map();
    this.nodeValue = null;
    for (const child of children) {
      this.append(child);
    }
    this.childNodes.item = (i) => this.childNodes[i] ?? null;
  }

  get children() {
    return this.childNodes.filter((c) => c instanceof MockElement);
  }

  get textContent() {
    return this.childNodes.map((c) => (c instanceof MockText ? c.nodeValue : c.textContent)).join('');
  }

  set textContent(val) {
    this.childNodes.length = 0;
    this.append(String(val));
  }

  get innerText() {
    return this.textContent;
  }

  set innerText(val) {
    this.textContent = val;
  }

  get innerHTML() {
    return this.textContent;
  }

  set innerHTML(val) {
    this.textContent = val;
  }

  append(...nodes) {
    for (const n of nodes) {
      const node = typeof n === 'string' || typeof n === 'number' ? new MockText(n) : n;
      if (node.parentElement) {
        node.remove();
      }
      node.parentElement = this;
      this.childNodes.push(node);
    }
  }

  prepend(...nodes) {
    for (const n of nodes.reverse()) {
      const node = typeof n === 'string' || typeof n === 'number' ? new MockText(n) : n;
      if (node.parentElement) {
        node.remove();
      }
      node.parentElement = this;
      this.childNodes.unshift(node);
    }
  }

  remove() {
    if (!this.parentElement) return;
    const idx = this.parentElement.childNodes.indexOf(this);
    if (idx >= 0) {
      this.parentElement.childNodes.splice(idx, 1);
    }
    this.parentElement = null;
  }

  insertAdjacentElement(position, elem) {
    if (!this.parentElement) return;
    if (elem.parentElement) elem.remove();
    const siblings = this.parentElement.childNodes;
    const idx = siblings.indexOf(this);
    if (position === 'beforebegin') {
      siblings.splice(idx, 0, elem);
      elem.parentElement = this.parentElement;
    } else if (position === 'afterend') {
      siblings.splice(idx + 1, 0, elem);
      elem.parentElement = this.parentElement;
    } else if (position === 'afterbegin') {
      this.prepend(elem);
    }
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }

  dispatchEvent(evt) {
    const fns = this._listeners.get(evt.type) || [];
    for (const fn of fns) fn(evt);
  }

  _matchesSimple(selector) {
    // Handles simple tag, #id, .cls1.cls2, [attr=val]
    let rest = selector.trim();
    const attrMatches = [...rest.matchAll(/\[([^=\]]+)(?:=([^\]]+))?\]/g)];
    rest = rest.replace(/\[[^\]]+\]/g, '');
    const idMatch = rest.match(/#([A-Za-z0-9_-]+)/);
    if (idMatch) {
      if (this.id !== idMatch[1]) return false;
      rest = rest.replace(idMatch[0], '');
    }
    const classes = [...rest.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    rest = rest.replace(/\.[A-Za-z0-9_-]+/g, '');
    if (rest && rest !== '*') {
      if (this.tagName !== rest.toUpperCase()) return false;
    }
    for (const cls of classes) {
      if (!this.classList.contains(cls)) return false;
    }
    for (const m of attrMatches) {
      const attrName = m[1];
      const attrVal = m[2]?.replace(/^['"]|['"]$/g, '');
      const actual = this[attrName];
      if (attrVal === undefined) {
        if (!actual) return false;
      } else if (String(actual) !== attrVal) {
        return false;
      }
    }
    return true;
  }

  _allDescendants() {
    const out = [];
    const walk = (el) => {
      for (const child of el.children) {
        out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelectorAll(selector) {
    const parts = selector.trim().split(/\s+/);
    const descendants = this._allDescendants();
    return descendants.filter((el) => {
      // Match selector parts from right to left (descendant / > child / :nth-child / :last-child / :last-of-type / :nth-last-of-type)
      return matchSelectorChain(el, parts, this);
    });
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  getElementsByClassName(cls) {
    return this._allDescendants().filter((el) => el.classList.contains(cls));
  }

  getElementsByTagName(tag) {
    const upper = tag.toUpperCase();
    return this._allDescendants().filter((el) => el.tagName === upper);
  }
}

function matchSingleToken(el, token) {
  // Handle :not(...), :nth-child(n), :last-child, :first-child, :last-of-type, :nth-last-of-type(n)
  let base = token;
  const pseudos = [];
  base = base.replace(/:([a-z-]+)(?:\(([^)]+)\))?/g, (_, name, arg) => {
    pseudos.push({name, arg});
    return '';
  });
  if (base && !el._matchesSimple(base)) return false;
  const parent = el.parentElement;
  for (const {name, arg} of pseudos) {
    if (!parent) return false;
    const siblings = parent.children;
    if (name === 'not') {
      if (matchSingleToken(el, arg)) return false;
    } else if (name === 'first-child') {
      if (siblings[0] !== el) return false;
    } else if (name === 'last-child') {
      if (siblings[siblings.length - 1] !== el) return false;
    } else if (name === 'nth-child') {
      if (siblings[parseInt(arg, 10) - 1] !== el) return false;
    } else if (name === 'last-of-type') {
      const same = siblings.filter((s) => s.tagName === el.tagName);
      if (same[same.length - 1] !== el) return false;
    } else if (name === 'nth-last-of-type') {
      const same = siblings.filter((s) => s.tagName === el.tagName);
      if (same[same.length - parseInt(arg, 10)] !== el) return false;
    }
  }
  return true;
}

function matchSelectorChain(el, parts, root) {
  const tokens = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] === '>' || parts[i] === '+' || parts[i] === '~') {
      tokens.push({combinator: parts[i], token: parts[++i]});
    } else {
      tokens.push({combinator: i === 0 ? null : ' ', token: parts[i]});
    }
  }
  function matchAt(node, idx) {
    if (!matchSingleToken(node, tokens[idx].token)) return false;
    if (idx === 0) return true;
    const comb = tokens[idx].combinator;
    if (comb === '>') {
      return node.parentElement && node.parentElement !== root.parentElement
        ? matchAt(node.parentElement, idx - 1)
        : false;
    }
    if (comb === '+') {
      if (!node.parentElement) return false;
      const siblings = node.parentElement.children;
      const pos = siblings.indexOf(node);
      return pos > 0 ? matchAt(siblings[pos - 1], idx - 1) : false;
    }
    if (comb === '~') {
      if (!node.parentElement) return false;
      const siblings = node.parentElement.children;
      const pos = siblings.indexOf(node);
      for (let s = pos - 1; s >= 0; s--) {
        if (matchAt(siblings[s], idx - 1)) return true;
      }
      return false;
    }
    let cur = node.parentElement;
    while (cur && cur !== root.parentElement) {
      if (matchAt(cur, idx - 1)) return true;
      cur = cur.parentElement;
    }
    return false;
  }
  return matchAt(el, tokens.length - 1);
}

export class MockImageElement extends MockElement {
  constructor(attrs = {}) {
    super('img', attrs);
    this.width = attrs.width || 100;
    this.height = attrs.height || 100;
  }
}

export class MockOptionElement extends MockElement {
  constructor(attrs = {}, children = []) {
    super('option', attrs, children);
  }
}

export class MockInputElement extends MockElement {
  constructor(attrs = {}) {
    super('input', attrs);
  }
}

export class MockTextAreaElement extends MockElement {
  constructor(attrs = {}) {
    super('textarea', attrs);
  }
}

export class MockSelectElement extends MockElement {
  constructor(attrs = {}, children = []) {
    super('select', attrs, children);
  }
}

export class MockAnchorElement extends MockElement {
  constructor(attrs = {}, children = []) {
    super('a', attrs, children);
  }
}

export function createMockDocument(bodyChildren = [], {origin = 'https://maimaidx.jp', pathname = '/', search = ''} = {}) {
  const body = new MockElement('body', {}, bodyChildren);
  const head = new MockElement('head');
  const root = new MockElement('html', {}, [head, body]);
  const loc = {
    origin,
    protocol: new URL(origin).protocol,
    pathname,
    search,
    href: origin + pathname + search,
    assign() {},
  };
  return {
    body,
    head,
    documentElement: root,
    location: loc,
    referrer: '',
    title: '',
    createElement(tag) {
      const lower = tag.toLowerCase();
      if (lower === 'img') return new MockImageElement();
      if (lower === 'option') return new MockOptionElement();
      if (lower === 'input') return new MockInputElement();
      if (lower === 'textarea') return new MockTextAreaElement();
      if (lower === 'select') return new MockSelectElement();
      if (lower === 'a') return new MockAnchorElement();
      return new MockElement(tag);
    },
    querySelector(sel) {
      return root.querySelector(sel);
    },
    querySelectorAll(sel) {
      return root.querySelectorAll(sel);
    },
    getElementById(id) {
      return root._allDescendants().find((e) => e.id === id) ?? null;
    },
    getElementsByClassName(cls) {
      return root.getElementsByClassName(cls);
    },
    getElementsByTagName(tag) {
      return root.getElementsByTagName(tag);
    },
  };
}

export function withDomGlobals(overrides, fn) {
  const keys = [
    'window',
    'document',
    'location',
    'navigator',
    'localStorage',
    'fetch',
    'DOMParser',
    'HTMLElement',
    'HTMLImageElement',
    'HTMLOptionElement',
    'HTMLInputElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'HTMLAnchorElement',
    'Text',
    'alert',
    'URL',
  ];
  const saved = new Map();
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(globalThis, k)) {
      saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    }
  }
  const restore = () => {
    for (const k of keys) {
      if (saved.has(k)) {
        Object.defineProperty(globalThis, k, saved.get(k));
      } else {
        delete globalThis[k];
      }
    }
  };

  const storage = overrides.localStorage || createMockStorage();
  const doc = overrides.document || createMockDocument();
  const win = overrides.window || {
    location: doc.location,
    localStorage: storage,
    origin: doc.location.origin,
    addEventListener() {},
    removeEventListener() {},
  };
  if (!win.localStorage) win.localStorage = storage;
  if (!win.location) win.location = doc.location;

  const env = {
    window: win,
    document: doc,
    location: doc.location,
    navigator: overrides.navigator || {language: 'en-US'},
    localStorage: storage,
    HTMLElement: MockElement,
    HTMLImageElement: MockImageElement,
    HTMLOptionElement: MockOptionElement,
    HTMLInputElement: MockInputElement,
    HTMLTextAreaElement: MockTextAreaElement,
    HTMLSelectElement: MockSelectElement,
    HTMLAnchorElement: MockAnchorElement,
    Text: MockText,
    alert: overrides.alert || (() => {}),
    ...overrides,
  };
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined) {
      Object.defineProperty(globalThis, k, {value: v, configurable: true, writable: true});
    }
  }

  try {
    const res = fn({window: win, document: doc, localStorage: storage});
    if (res && typeof res.then === 'function') {
      return res.finally(restore);
    }
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}
