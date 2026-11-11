// Headless smoke test of the single-file build: boots the app in jsdom and visits every view.
// Usage: npm run build:single && node scripts/smoke-test.cjs
require('fake-indexeddb/auto');
const { JSDOM } = require('jsdom');
const fs = require('fs');
const html = fs.readFileSync('dist-single/index.html','utf8');
const script = html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)[1];
const dom = new JSDOM('<!doctype html><div id="root"></div>', { runScripts: 'outside-only', url: 'https://example.test/#inventory' });
const w = dom.window;
w.eval(fs.readFileSync('node_modules/react/umd/react.production.min.js','utf8'));
w.eval(fs.readFileSync('node_modules/react-dom/umd/react-dom.production.min.js','utf8'));
w.indexedDB = indexedDB; w.IDBKeyRange = IDBKeyRange;
w.Worker = class { postMessage(){} terminate(){} };
w.URL.createObjectURL = () => 'blob:x';
const errs=[]; w.addEventListener('error', e => errs.push(e.message)); w.console.error = (...a) => errs.push(a.join(' '));
w.eval(script);
setTimeout(() => {
  const t = w.document.body.textContent;
  console.log('errors:', errs.slice(0,5));
  console.log('has inventory:', /Armor Inventory/.test(t), '| example notice:', /example/i.test(t), '| pieces:', (t.match(/(\d+) pieces/)||[])[0]);
  const views = ['dashboard','planner','priorities','results','farming','sets','builds','options'];
  let i = 0;
  const next = () => {
    if (i === views.length) { console.log('after nav errors:', errs.slice(0,5)); process.exit(errs.length ? 1 : 0); }
    w.location.hash = views[i];
    w.dispatchEvent(new w.HashChangeEvent('hashchange'));
    setTimeout(() => { const h = w.document.querySelector('h1'); console.log(views[i].padEnd(11), '|', h ? h.textContent : '(no h1)'); i++; next(); }, 250);
  };
  next();
}, 800);
