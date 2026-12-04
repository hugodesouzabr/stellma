// Gera dist/stellma-web.html: um único arquivo que abre direto no navegador, sem instalar nada.
const fs = require('fs'); const path = require('path');
const dir = path.join(__dirname, '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
// Nome do app: um lugar só (package.json > productName)
const APP_NAME = require('../package.json').productName;
let html = read('index.html').replaceAll('__APP_NAME__', APP_NAME)
  .replace('<!--CSP-->', '')
  .replace('<link rel="stylesheet" href="styles.css">', () => `<style>\n${read('styles.css')}\n</style>`)
  .replace(/<script src="([\w-]+\.js)"><\/script>/g, (_, f) => `<script>\n${read(f)}\n</script>`);
fs.mkdirSync(path.join(__dirname, '..', 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'stellma-web.html'), html);
console.log('dist/stellma-web.html', html.length, 'bytes');
// Variante para publicar como link (o host já fornece doctype/html/head/body)
const art = html.replace(/<!doctype html>\s*/i, '').replace(/<\/?(html|head|body)[^>]*>/gi, '').replace(/<meta (charset|name="viewport")[^>]*>\s*/g, '');
fs.writeFileSync(path.join(__dirname, '..', 'dist', 'stellma-link.html'), art);

// Site estático para GitHub Pages (docs/): index.html + manifest para "Adicionar à Tela de Início"
const site = path.join(__dirname, '..', 'docs'); fs.mkdirSync(site, { recursive: true });
const icon = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#0f1117"/><path d="M256 86l38 132 132 38-132 38-38 132-38-132-132-38 132-38z" fill="#a497ff"/></svg>';
fs.writeFileSync(path.join(site, 'icon.svg'), icon);
fs.writeFileSync(path.join(site, 'manifest.webmanifest'), JSON.stringify({ name: APP_NAME, short_name: APP_NAME, start_url: './', display: 'standalone', background_color: '#0f1117', theme_color: '#0f1117', icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' }] }, null, 2));
fs.writeFileSync(path.join(site, 'index.html'), html.replace(`<title>${APP_NAME}</title>`, `<title>${APP_NAME}</title>\n  <link rel="manifest" href="manifest.webmanifest">\n  <link rel="icon" href="icon.svg">\n  <link rel="apple-touch-icon" href="apple-touch-icon.png">`));
fs.writeFileSync(path.join(site, '.nojekyll'), '');
// Versão do site: o iPhone guarda a página em cache (o GitHub Pages manda guardar por 10 min). Ao abrir,
// a página confere version.json sem cache e, se houver versão nova, recarrega sozinha uma vez.
{
  const idx = path.join(site, 'index.html'); const page = fs.readFileSync(idx, 'utf8');
  const V = require('crypto').createHash('sha1').update(page + (fs.existsSync(path.join(__dirname, '..', 'shortcut', 'icloud-url.txt')) ? fs.readFileSync(path.join(__dirname, '..', 'shortcut', 'icloud-url.txt'), 'utf8') : '') + (fs.existsSync(path.join(__dirname, '..', 'shortcut', 'mac', 'icloud-url.txt')) ? fs.readFileSync(path.join(__dirname, '..', 'shortcut', 'mac', 'icloud-url.txt'), 'utf8') : '')).digest('hex').slice(0, 7);
  fs.writeFileSync(path.join(site, 'version.json'), JSON.stringify({ v: V }));
  const upd = `<script>window.STELLMA_VERSION = ${JSON.stringify(V)};
(function () { try { fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
  if (!j || !j.v || j.v === window.STELLMA_VERSION) return; var k = 'stellma.reloadedFor';
  try { if (sessionStorage.getItem(k) === j.v) return; sessionStorage.setItem(k, j.v); } catch (e) { return; }
  location.replace(location.pathname + '?v=' + j.v + location.hash);
}).catch(function () {}); } catch (e) {} })();</script>`;
  fs.writeFileSync(idx, page.replace('<link rel="manifest"', upd + '\n  <link rel="manifest"'));
}
// Atalho do iPhone "StellMa Conectar" (assinado no Mac): o site oferece instalar no primeiro Conectar
const sc = path.join(__dirname, '..', 'shortcut', 'stellma-conectar.shortcut');
if (fs.existsSync(sc)) {
  fs.copyFileSync(sc, path.join(site, 'stellma-conectar.shortcut'));
  const idx = path.join(site, 'index.html');
  // Link do iCloud (abre "Adicionar Atalho" direto); sem ele, usa o arquivo assinado
  const linkFile = path.join(__dirname, '..', 'shortcut', 'icloud-url.txt');
  const url = fs.existsSync(linkFile) ? fs.readFileSync(linkFile, 'utf8').trim() : 'stellma-conectar.shortcut';
  // Atalho do Mac (StellMa Conectar Mac): link do iCloud em shortcut/mac/icloud-url.txt
  const macLink = path.join(__dirname, '..', 'shortcut', 'mac', 'icloud-url.txt');
  const macUrl = fs.existsSync(macLink) ? fs.readFileSync(macLink, 'utf8').trim() : '';
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('<link rel="manifest"', `<script>window.STELLMA_CONFIG = window.STELLMA_CONFIG || { shortcutUrl: ${JSON.stringify(url)}, macShortcutUrl: ${JSON.stringify(macUrl)} };</script>\n  <link rel="manifest"`));
}
