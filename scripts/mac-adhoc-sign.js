// Assinatura "ad-hoc" do app Mac (sem conta de desenvolvedor Apple). Sem ela, Macs com chip Apple
// dizem que o app "está danificado". Roda só quando o build é feito num Mac.
const { execFileSync } = require('child_process');
const path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin' || process.platform !== 'darwin') return;
  const app = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log('  • assinado ad-hoc', app);
};
