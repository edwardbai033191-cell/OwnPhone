const { app, BrowserWindow, dialog, ipcMain, session, shell } = require('electron');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs/promises');
const path = require('path');

const WINDOW_STATE_FILE = 'window-state.json';
const GWL_EXSTYLE = -20;
const WS_EX_LAYERED = 0x00080000;
const WDA_EXCLUDEFROMCAPTURE = 0x00000011;
const WDA_NONE = 0x00000000;
const CAPTURE_PROTECTION_REAPPLY_MS = 750;
const CAPTURE_PROTECTION_REAPPLY_COUNT = 6;
const CAPTURE_PROTECTION_REFRESH_DELAY_MS = 120;
const CAPTURE_PROTECTION_FORCE_MS = 10000;

let windowProtectionApi;
const captureProtectionTimers = new WeakMap();
const continuousCaptureProtectionTimers = new WeakMap();

app.disableHardwareAcceleration();

const shouldStartApp = ensureRunningAsAdministrator();

function ensureRunningAsAdministrator() {
  if (process.platform !== 'win32') return true;
  if (isRunningAsAdministrator()) return true;

  relaunchAsAdministrator();
  app.quit();
  return false;
}

function isRunningAsAdministrator() {
  try {
    execFileSync('net', ['session'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function relaunchAsAdministrator() {
  const args = process.argv.slice(1).map(quotePowerShellString).join(', ');
  const command = [
    'Start-Process',
    `-FilePath ${quotePowerShellString(process.execPath)}`,
    args ? `-ArgumentList @(${args})` : '',
    '-Verb RunAs'
  ].filter(Boolean).join(' ');

  spawn('powershell.exe', ['-NoProfile', '-Command', command], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  }).unref();
}

function quotePowerShellString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function createWindow() {
  const savedBounds = await loadWindowState();
  const mainWindow = new BrowserWindow({
    width: savedBounds?.width || 1280,
    height: savedBounds?.height || 820,
    x: savedBounds?.x,
    y: savedBounds?.y,
    minWidth: 240,
    minHeight: 240,
    frame: false,
    autoHideMenuBar: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    show: false,
    title: 'Stealth Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true
    }
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  configureBrowserSession(session.fromPartition('persist:browser'));
  startCaptureProtection(mainWindow);
  mainWindow.once('ready-to-show', () => {
    protectWindowFromCapture(mainWindow);
    mainWindow.show();
  });
  mainWindow.on('maximize', () => mainWindow.webContents.send('window:maximized-state', true));
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximized-state', false));
  mainWindow.on('restore', () => mainWindow.webContents.send('window:maximized-state', mainWindow.isMaximized()));
  mainWindow.on('close', () => saveWindowState(mainWindow));

  mainWindow.loadFile(path.join(__dirname, 'renderer.html'));
}

function getWindowStatePath() {
  return path.join(app.getPath('userData'), WINDOW_STATE_FILE);
}

async function loadWindowState() {
  try {
    const state = JSON.parse(await fs.readFile(getWindowStatePath(), 'utf8'));
    if (!state || typeof state !== 'object') return null;
    if (!Number.isFinite(state.width) || !Number.isFinite(state.height)) return null;
    return state;
  } catch {
    return null;
  }
}

function saveWindowState(window) {
  if (window.isDestroyed()) return;

  const bounds = window.isMaximized() ? window.getNormalBounds() : window.getBounds();
  fs.writeFile(getWindowStatePath(), JSON.stringify(bounds, null, 2), 'utf8').catch((error) => {
    console.warn('Failed to save window state:', error.message);
  });
}

function configureBrowserSession(browserSession) {
  browserSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    const allowedPermissions = new Set([
      'clipboard-read',
      'clipboard-sanitized-write',
      'fullscreen',
      'media',
      'notifications'
    ]);

    callback(allowedPermissions.has(permission));
  });

  browserSession.on('will-download', async (_event, item) => {
    const result = await dialog.showSaveDialog({
      defaultPath: item.getFilename()
    });

    if (result.canceled || !result.filePath) {
      item.cancel();
      return;
    }

    item.setSavePath(result.filePath);
  });
}

function startCaptureProtection(window) {
  protectWindowFromCapture(window);

  window.on('show', () => scheduleCaptureProtection(window));
  window.on('focus', () => scheduleCaptureProtection(window));
  window.on('restore', () => scheduleCaptureProtection(window));
  window.webContents.on('did-finish-load', () => {
    scheduleCaptureProtection(window);
    reapplyCaptureProtection(window);
  });
  window.once('ready-to-show', () => reapplyCaptureProtection(window));
  startContinuousCaptureProtection(window);
}

function scheduleCaptureProtection(window, delay = CAPTURE_PROTECTION_REFRESH_DELAY_MS) {
  if (!window || window.isDestroyed()) return;

  const existingTimer = captureProtectionTimers.get(window);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(() => {
    captureProtectionTimers.delete(window);
    protectWindowFromCapture(window);
  }, delay);

  captureProtectionTimers.set(window, timer);
}

function protectWindowFromCapture(window) {
  window.setContentProtection(true);

  if (process.platform !== 'win32') return;

  try {
    const {
      getWindowDisplayAffinity,
      makeWindowLayered,
      setWindowDisplayAffinity
    } = getWindowProtectionApi();
    const windowHandle = readNativeWindowHandle(window.getNativeWindowHandle());
    if (window.captureProtectionLayeredHandle !== windowHandle) {
      makeWindowLayered(windowHandle);
      window.captureProtectionLayeredHandle = windowHandle;
    }

    const applied = setWindowDisplayAffinity(windowHandle, WDA_EXCLUDEFROMCAPTURE);
    const affinity = getWindowDisplayAffinity(windowHandle);
    if (applied && affinity === WDA_EXCLUDEFROMCAPTURE) {
      if (!window.captureProtectionConfirmed) {
        console.info('WDA_EXCLUDEFROMCAPTURE applied.');
        window.captureProtectionConfirmed = true;
      }
      return;
    }

    window.captureProtectionConfirmed = false;
    console.warn(
      [
        'WDA_EXCLUDEFROMCAPTURE was not confirmed.',
        `excludeApplied=${applied}`,
        `affinity=0x${affinity.toString(16)}`
      ].join(' ')
    );
  } catch (error) {
    window.captureProtectionConfirmed = false;
    console.warn('Failed to apply WDA_EXCLUDEFROMCAPTURE:', error.message);
  }
}

function startContinuousCaptureProtection(window) {
  if (continuousCaptureProtectionTimers.has(window)) return;

  let isApplying = false;
  const timer = setInterval(() => {
    if (window.isDestroyed()) {
      clearInterval(timer);
      continuousCaptureProtectionTimers.delete(window);
      return;
    }

    if (isApplying) return;
    isApplying = true;
    try {
      protectWindowFromCapture(window);
    } finally {
      isApplying = false;
    }
  }, CAPTURE_PROTECTION_FORCE_MS);

  continuousCaptureProtectionTimers.set(window, timer);
}

function reapplyCaptureProtection(window) {
  let remainingAttempts = CAPTURE_PROTECTION_REAPPLY_COUNT;
  const timer = setInterval(() => {
    if (window.isDestroyed() || remainingAttempts <= 0) {
      clearInterval(timer);
      return;
    }

    protectWindowFromCapture(window);
    remainingAttempts -= 1;
  }, CAPTURE_PROTECTION_REAPPLY_MS);
}

function getWindowProtectionApi() {
  if (windowProtectionApi) return windowProtectionApi;

  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const getWindowLongPtr = user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hWnd, int nIndex)');
  const setWindowLongPtr = user32.func(
    'intptr_t __stdcall SetWindowLongPtrW(intptr_t hWnd, int nIndex, intptr_t dwNewLong)'
  );
  const setWindowDisplayAffinity = user32.func(
    'bool __stdcall SetWindowDisplayAffinity(intptr_t hWnd, uint32_t dwAffinity)'
  );
  const getWindowDisplayAffinity = user32.func(
    'bool __stdcall GetWindowDisplayAffinity(intptr_t hWnd, _Out_ uint32_t *pdwAffinity)'
  );

  windowProtectionApi = {
    setWindowDisplayAffinity,
    makeWindowLayered: (windowHandle) => {
      const exStyle = Number(getWindowLongPtr(windowHandle, GWL_EXSTYLE));
      if ((exStyle & WS_EX_LAYERED) === WS_EX_LAYERED) return;

      setWindowLongPtr(windowHandle, GWL_EXSTYLE, exStyle | WS_EX_LAYERED);
    },
    getWindowDisplayAffinity: (windowHandle) => {
      const affinity = [WDA_NONE];
      const ok = getWindowDisplayAffinity(windowHandle, affinity);
      return ok ? affinity[0] : WDA_NONE;
    }
  };

  return windowProtectionApi;
}

function readNativeWindowHandle(handleBuffer) {
  if (process.arch === 'x64' || process.arch === 'arm64') {
    return Number(handleBuffer.readBigUInt64LE());
  }

  return handleBuffer.readUInt32LE();
}

if (shouldStartApp) app.whenReady().then(async () => {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('did-finish-load', () => {
      scheduleCaptureProtection(BrowserWindow.fromWebContents(contents.hostWebContents || contents));
    });

    contents.on('did-frame-finish-load', () => {
      scheduleCaptureProtection(BrowserWindow.fromWebContents(contents.hostWebContents || contents));
    });

    contents.setWindowOpenHandler(({ url }) => {
      if (contents.getType() === 'webview') {
        contents.hostWebContents?.send('open-url-in-tab', url);
        return { action: 'deny' };
      }

      shell.openExternal(url);
      return { action: 'deny' };
    });
  });

  await createWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

ipcMain.handle('window:minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});

ipcMain.on('capture:refresh', (event) => {
  scheduleCaptureProtection(BrowserWindow.fromWebContents(event.sender));
});

ipcMain.handle('window:close', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.close();
});

ipcMain.handle('file:open-text', async () => {
  const result = await dialog.showOpenDialog({
    filters: [
      { name: 'Text and Markdown', extensions: ['txt', 'md', 'markdown'] },
      { name: 'All Files', extensions: ['*'] }
    ],
    properties: ['openFile']
  });

  if (result.canceled || !result.filePaths[0]) return null;

  const filePath = result.filePaths[0];
  const content = await fs.readFile(filePath, 'utf8');
  return {
    content,
    filePath,
    name: path.basename(filePath)
  };
});

ipcMain.handle('file:save-text', async (event, file) => {
  let filePath = file.filePath;

  if (!filePath) {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      defaultPath: file.name || 'Untitled.md',
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'Text', extensions: ['txt'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });

    if (result.canceled || !result.filePath) return null;
    filePath = result.filePath;
  }

  await fs.writeFile(filePath, file.content || '', 'utf8');
  return {
    filePath,
    name: path.basename(filePath)
  };
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
