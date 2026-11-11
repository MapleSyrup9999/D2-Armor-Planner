// Turns dist-single/index.html into a claude.ai artifact page (content only; the host adds
// <html>/<head>/<body>). React 18 is loaded from cdnjs as UMD globals.
import fs from 'node:fs';
const html = fs.readFileSync('dist-single/index.html', 'utf8');
const pick = (re) => (html.match(re) || [])[0] || '';
const style = pick(/<style[^>]*>[\s\S]*?<\/style>/);
const script = pick(/<script type="module"[^>]*>[\s\S]*?<\/script>/);
const fonts = pick(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>/);
if (!style || !script) throw new Error('Unexpected build output');
const out = [
  '<title>D2 Armor Planner</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  fonts,
  style,
  '<style>body::before{content:"";position:fixed;inset:0 0 auto;height:env(safe-area-inset-top,0px);z-index:10;background:var(--panel)}</style>',
  '<div id="root"></div>',
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/react/18.3.1/umd/react.production.min.js"></script>',
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.3.1/umd/react-dom.production.min.js"></script>',
  script,
].join('\n');
fs.mkdirSync('artifact', { recursive: true });
fs.writeFileSync('artifact/d2-armor-planner.html', out);
console.log('artifact/d2-armor-planner.html', (out.length / 1024).toFixed(0), 'KB');
