// Codexus Scan desktop app for Windows and macOS (Electron).
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, session, systemPreferences, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

const DIST = path.join(__dirname, '..', 'dist');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 400,
    minHeight: 640,
    title: 'Codexus Scan',
    backgroundColor: '#f4f6fc',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  win.once('ready-to-show', () => win.show());
  win.loadURL('app://codexus/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(async () => {
  const resolve = (url) => {
    const { pathname } = new URL(url);
    const file = path.normalize(path.join(DIST, decodeURIComponent(pathname)));
    if (!file.startsWith(DIST)) return null;
    return fs.existsSync(file) ? file : path.join(DIST, 'index.html');
  };
  if (typeof protocol.handle === 'function' && net.fetch) {
    // Modern edition (Windows 10 and 11, macOS, Linux)
    protocol.handle('app', (request) => {
      const file = resolve(request.url);
      if (!file) return new Response('Not found', { status: 404 });
      return net.fetch(pathToFileURL(file).toString());
    });
  } else {
    // Classic edition for Windows 7, 8 and 8.1 (Electron 22)
    protocol.registerFileProtocol('app', (request, callback) => {
      const file = resolve(request.url);
      callback(file ? { path: file } : { error: -6 });
    });
  }

  // Allow the camera for the scanner, nothing else.
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media' || permission === 'clipboard-sanitized-write'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media' || permission === 'clipboard-sanitized-write');
  if (process.platform === 'darwin') {
    try { await systemPreferences.askForMediaAccess('camera'); } catch { /* user can allow later in System Settings */ }
  }

  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function uniquePath(dir, name) {
  let p = path.join(dir, name);
  if (!fs.existsSync(p)) return p;
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; i < 1000; i++) { p = path.join(dir, `${base} ${i}${ext}`); if (!fs.existsSync(p)) return p; }
  return path.join(dir, `${base} ${Date.now()}${ext}`);
}

// Saving: one dialog for a single file, one folder choice for several files.
// CODEXUS_TEST_SAVE_DIR skips the dialogs (used by automated tests).
ipcMain.handle('codexus:save-files', async (event, files) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const testDir = process.env.CODEXUS_TEST_SAVE_DIR;
  if (files.length === 1) {
    const f = files[0];
    const ext = path.extname(f.name).slice(1) || 'pdf';
    let target = testDir ? uniquePath(testDir, f.name) : null;
    if (!target) {
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Save with Codexus Scan',
        defaultPath: path.join(app.getPath('documents'), f.name),
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
      });
      if (canceled || !filePath) return null;
      target = filePath;
    }
    await fs.promises.writeFile(target, Buffer.from(f.bytes));
    if (!testDir) shell.showItemInFolder(target);
    return target;
  }
  let dir = testDir;
  if (!dir) {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: `Choose a folder for ${files.length} files`,
      defaultPath: app.getPath('documents'),
      properties: ['openDirectory', 'createDirectory']
    });
    if (canceled || !filePaths || !filePaths[0]) return null;
    dir = filePaths[0];
  }
  let first = null;
  for (const f of files) {
    const target = uniquePath(dir, f.name);
    await fs.promises.writeFile(target, Buffer.from(f.bytes));
    first = first || target;
  }
  if (!testDir && first) shell.showItemInFolder(first);
  return dir;
});

// Sharing: the native share menu on macOS.
ipcMain.handle('codexus:share-files', async (event, files) => {
  const dir = fs.mkdtempSync(path.join(app.getPath('temp'), 'codexus-share-'));
  const paths = [];
  for (const f of files) { const p = path.join(dir, f.name); await fs.promises.writeFile(p, Buffer.from(f.bytes)); paths.push(p); }
  if (process.platform === 'darwin') {
    const { ShareMenu } = require('electron');
    new ShareMenu({ filePaths: paths }).popup({ window: BrowserWindow.fromWebContents(event.sender) });
    return true;
  }
  shell.showItemInFolder(paths[0]);
  return true;
});

ipcMain.handle('codexus:open-external', (_e, url) => {
  if (/^https?:/i.test(url)) shell.openExternal(url);
});
