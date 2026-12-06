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

ipcMain.handle('codexus:save-file', async (event, name, bytes) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const ext = path.extname(name).slice(1) || 'pdf';
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Save with Codexus Scan',
    defaultPath: path.join(app.getPath('documents'), name),
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
  });
  if (canceled || !filePath) return null;
  await fs.promises.writeFile(filePath, Buffer.from(bytes));
  shell.showItemInFolder(filePath);
  return filePath;
});

ipcMain.handle('codexus:open-external', (_e, url) => {
  if (/^https?:/i.test(url)) shell.openExternal(url);
});
