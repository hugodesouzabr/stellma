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
// Atalho do iPhone "StellMa Conectar" (assinado no Mac): o site oferece instalar no primeiro Conectar
const sc = path.join(__dirname, '..', 'shortcut', 'stellma-conectar.shortcut');
if (fs.existsSync(sc)) {
  fs.copyFileSync(sc, path.join(site, 'stellma-conectar.shortcut'));
  const idx = path.join(site, 'index.html');
  // Link do iCloud (abre "Adicionar Atalho" direto); sem ele, usa o arquivo assinado
  const linkFile = path.join(__dirname, '..', 'shortcut', 'icloud-url.txt');
  const url = fs.existsSync(linkFile) ? fs.readFileSync(linkFile, 'utf8').trim() : 'stellma-conectar.shortcut';
  fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace('<link rel="manifest"', `<script>window.STELLMA_CONFIG = window.STELLMA_CONFIG || { shortcutUrl: ${JSON.stringify(url)} };</script>\n  <link rel="manifest"`));
}
