// Electron main process for the D2 Armor Planner desktop app.
// Loads the Vite build from dist/, and exposes a small file API (save file, native dialogs)
// through electron/preload.cjs. No remote content is loaded except Google Fonts.
const { app, BrowserWindow, dialog, ipcMain, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { autoUpdater } = require('electron-updater');

const isDev = !app.isPackaged && process.env.VITE_DEV_SERVER_URL;
const defaultDir = () => path.join(app.getPath('documents'), 'D2 Armor Planner');
const defaultSavePath = () => path.join(defaultDir(), 'd2-armor-save.json');

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0b0f15',
    title: 'D2 Armor Planner',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (isDev) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Open external links (bungie.net, GitHub, etc.) in the default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !(isDev && url.startsWith(process.env.VITE_DEV_SERVER_URL))) { e.preventDefault(); shell.openExternal(url); }
  });
}

const JSON_FILTER = [{ name: 'D2 Armor Planner save', extensions: ['json'] }];

ipcMain.handle('desktop:defaultSavePath', async () => {
  await fs.mkdir(defaultDir(), { recursive: true });
  return defaultSavePath();
});
ipcMain.handle('desktop:readFile', async (_e, p) => {
  try { return await fs.readFile(p, 'utf8'); } catch { return null; }
});
ipcMain.handle('desktop:writeFile', async (_e, p, text) => {
  await fs.mkdir(path.dirname(p), { recursive: true });
  // write to a temp file then rename, so a crash mid-save never leaves a half-written save
  const tmp = `${p}.tmp`;
  await fs.writeFile(tmp, text, 'utf8');
  await fs.rename(tmp, p);
});
ipcMain.handle('desktop:chooseSavePath', async (_e, suggested) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(defaultDir(), suggested), filters: JSON_FILTER });
  return r.canceled ? null : r.filePath;
});
ipcMain.handle('desktop:chooseOpenPath', async () => {
  const r = await dialog.showOpenDialog(win, { defaultPath: defaultDir(), filters: JSON_FILTER, properties: ['openFile'] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('desktop:saveAs', async (_e, suggested, text) => {
  const ext = path.extname(suggested).slice(1) || 'json';
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('downloads'), suggested),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (r.canceled || !r.filePath) return 'cancelled';
  await fs.writeFile(r.filePath, text, 'utf8');
  return 'saved';
});
ipcMain.handle('desktop:saveAsBytes', async (_e, suggested, bytes) => {
  const ext = path.extname(suggested).slice(1) || 'bin';
  const r = await dialog.showSaveDialog(win, {
    defaultPath: path.join(app.getPath('documents'), suggested),
    filters: [{ name: ext === 'xlsx' ? 'Excel workbook' : ext.toUpperCase(), extensions: [ext] }],
  });
  if (r.canceled || !r.filePath) return 'cancelled';
  await fs.writeFile(r.filePath, Buffer.from(bytes));
  return 'saved';
});
ipcMain.handle('desktop:showInFolder', async (_e, p) => { shell.showItemInFolder(p); });
ipcMain.handle('desktop:version', () => app.getVersion());

// ---------- Automatic updates (GitHub Releases, see build.publish in package.json) ----------
// Checks as soon as the app opens and every 4 hours, downloading in the background.
// An update found when the app opens installs right away: a 10-second countdown in the sidebar,
// then a silent install and relaunch ("Later" defers it to when the app closes).
// Updates found by the 4-hour check install when the app closes, or with "Restart to update".
// The portable .exe can't update itself.
const isPortable = !!process.env.PORTABLE_EXECUTABLE_DIR;
const canUpdate = app.isPackaged && process.platform === 'win32' && !isPortable;
const prefsPath = () => path.join(app.getPath('userData'), 'updater.json');
let update = { status: canUpdate ? 'idle' : 'unsupported', reason: isPortable ? 'portable' : app.isPackaged ? undefined : 'dev', enabled: true, current: app.getVersion() };
const sendUpdate = (patch) => {
  update = { ...update, ...patch };
  if (win && !win.isDestroyed()) win.webContents.send('desktop:update', update);
};
async function loadPrefs() {
  try { update.enabled = JSON.parse(await fs.readFile(prefsPath(), 'utf8')).autoUpdate !== false; } catch { /* default on */ }
}
const AUTO_RESTART_MS = 10_000;
let launchCheck = false;   // true while the check made at app start-up is running
let restartTimer = null;
function installNow() {
  if (update.status !== 'downloaded') return;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  // silent install, then relaunch the app
  setImmediate(() => autoUpdater.quitAndInstall(true, true));
}
async function checkForUpdates(manual) {
  if (!canUpdate || (!manual && !update.enabled)) return update;
  if (['checking', 'downloading', 'downloaded'].includes(update.status)) return update;
  try { await autoUpdater.checkForUpdates(); } catch (e) { sendUpdate({ status: 'error', error: String(e?.message ?? e).split('\n')[0] }); }
  return update;
}
if (canUpdate) {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdate({ status: 'checking', error: undefined }));
  autoUpdater.on('update-not-available', () => { launchCheck = false; sendUpdate({ status: 'latest', lastChecked: Date.now() }); });
  autoUpdater.on('update-available', (i) => sendUpdate({ status: 'downloading', version: i.version, percent: 0, lastChecked: Date.now() }));
  autoUpdater.on('download-progress', (p) => sendUpdate({ status: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => {
    const auto = launchCheck && update.enabled;
    launchCheck = false;
    sendUpdate({ status: 'downloaded', version: i.version, notes: typeof i.releaseNotes === 'string' ? i.releaseNotes : undefined, restartAt: auto ? Date.now() + AUTO_RESTART_MS : undefined });
    if (auto) restartTimer = setTimeout(installNow, AUTO_RESTART_MS);
  });
  autoUpdater.on('error', (e) => { launchCheck = false; sendUpdate({ status: 'error', error: String(e?.message ?? e).split('\n')[0] }); });
}
ipcMain.handle('desktop:updateState', () => update);
ipcMain.handle('desktop:checkForUpdates', () => checkForUpdates(true));
ipcMain.handle('desktop:installUpdate', () => installNow());
ipcMain.handle('desktop:postponeUpdate', () => {
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  sendUpdate({ restartAt: undefined });
  return update;
});
ipcMain.handle('desktop:setAutoUpdate', async (_e, on) => {
  update.enabled = !!on;
  await fs.mkdir(path.dirname(prefsPath()), { recursive: true });
  await fs.writeFile(prefsPath(), JSON.stringify({ autoUpdate: update.enabled }), 'utf8');
  autoUpdater.autoInstallOnAppQuit = update.enabled;
  if (!update.enabled && restartTimer) { clearTimeout(restartTimer); restartTimer = null; update.restartAt = undefined; }
  sendUpdate({});
  if (update.enabled) checkForUpdates(false);
  return update;
});

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  loadPrefs().then(() => {
    autoUpdater.autoInstallOnAppQuit = update.enabled;
    // check as soon as the window has loaded
    setTimeout(() => { launchCheck = update.enabled && canUpdate; checkForUpdates(false); }, 1500);
    setInterval(() => checkForUpdates(false), 4 * 60 * 60 * 1000);
  });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
