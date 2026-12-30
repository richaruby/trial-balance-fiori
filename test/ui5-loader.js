// Loads the app's SAPUI5 modules in Node, so the tests use the same files as the browser.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(import.meta.dirname, '..', 'webapp', 'model'), done = new Map();
export function load(name) {
  if (!done.has(name)) {
    const file = path.join(root, `${name}.js`);
    const define = (deps, make) => done.set(name, make(...deps.map(d => load(d.replace('./', '')))));
    vm.runInThisContext(`(sap => {${fs.readFileSync(file, 'utf8')}\n})`, { filename: file })({ ui: { define } });
  }
  return done.get(name);
}
