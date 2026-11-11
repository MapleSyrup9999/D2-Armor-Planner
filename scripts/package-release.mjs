// Collects release files into release/: the standalone app and a zip of the hostable build.
import fs from 'node:fs';
import { execSync } from 'node:child_process';
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
fs.rmSync('release', { recursive: true, force: true });
fs.mkdirSync('release');
fs.copyFileSync('dist-single/index.html', 'release/D2 Armor Planner.html');
fs.copyFileSync('dist-single/index.html', 'D2 Armor Planner.html');
const zipName = `release/d2-armor-planner-web-v${version}.zip`;
if (process.platform === 'win32') execSync(`powershell -NoProfile -Command "Compress-Archive -Path 'dist\\*' -DestinationPath '${zipName}' -Force"`, { stdio: 'inherit' });
else execSync(`cd dist && zip -qr ../${zipName} .`);
console.log(fs.readdirSync('release').map((f) => `release/${f}  ${(fs.statSync(`release/${f}`).size / 1024).toFixed(0)} KB`).join('\n'));
