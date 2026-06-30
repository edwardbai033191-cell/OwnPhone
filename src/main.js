const { app, BrowserView, BrowserWindow, ipcMain, screen, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const JOBCAKES_PHONE_URL = 'https://app.jobcakes.com/phone';
const JOBCAKES_ORIGIN = 'https://app.jobcakes.com';
const JOBCAKES_PHONE_PATH = '/phone';
const APP_ICON_PATH = path.join(__dirname, 'assets', 'jobcakes-logo.svg');
const DEFAULT_WINDOW_WIDTH = 380;
const DEFAULT_WINDOW_HEIGHT = 720;
const DEFAULT_HEADER_HEIGHT = 48;
const DEFAULT_PHONE_HEIGHT = DEFAULT_WINDOW_HEIGHT - DEFAULT_HEADER_HEIGHT;
const SMALL_WINDOW_WIDTH = 150;
const SMALL_WINDOW_HEIGHT = 150;
const SMALL_HEADER_HEIGHT = 20;
const SMALL_ZOOM_FACTOR = 0.5;
const MIN_ZOOM_FACTOR = 0.5;
const MAX_ZOOM_FACTOR = 1;
const CLEAR_PHONE_SESSION_ON_START = true;
const SETTINGS_FILE_NAME = 'settings.json';
const SCREEN_BORDER_ONCE_DURATION_MS = 1800;
const DEFAULT_SETTINGS = {
  restoreNormalSizeOnIncomingCall: true,
  showIncomingCallScreenBorder: true,
  repeatIncomingCallScreenAlert: true,
  alwaysOnTop: true
};

let mainWindow;
let phoneView;
let screenBorderWindows = [];
let screenBorderHideTimer = 0;
let currentPhoneZoomFactor = 0;
let isSmallWindow = false;
let normalWindowBounds = null;
let isSettingsOpen = false;
let appSettings = { ...DEFAULT_SETTINGS };

app.disableHardwareAcceleration();
app.setAppUserModelId('com.jobcakes.ownphone');

function createWindow() {
  appSettings = loadSettings();

  mainWindow = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: SMALL_WINDOW_WIDTH,
    minHeight: SMALL_WINDOW_HEIGHT,
    title: 'OwnPhone',
    icon: APP_ICON_PATH,
    frame: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#f6f7f9',
    alwaysOnTop: appSettings.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer.html'));
  applyWindowSettings();

  mainWindow.on('resize', layoutPhoneView);
  mainWindow.on('closed', () => {
    phoneView = null;
    mainWindow = null;
  });

  createPhoneView();
}

function createPhoneView() {
  phoneView = new BrowserView({
    webPreferences: {
      preload: path.join(__dirname, 'phone-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      partition: 'persist:jobcakes-phone'
    }
  });

  mainWindow.setBrowserView(phoneView);
  phoneView.setAutoResize({ width: true, height: true });
  configurePhonePermissions();
  configurePhoneNavigation();

  phoneView.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  phoneView.webContents.on('did-finish-load', layoutPhoneView);
  loadPhoneUrl();
}

async function loadPhoneUrl() {
  if (CLEAR_PHONE_SESSION_ON_START) {
    await phoneView.webContents.session.clearStorageData({
      origin: JOBCAKES_ORIGIN,
      storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage']
    });
  }

  phoneView.webContents.loadURL(JOBCAKES_PHONE_URL);
}

function configurePhoneNavigation() {
  phoneView.webContents.on('did-navigate', (_event, url) => {
    redirectToPhonePageIfNeeded(url);
  });

  phoneView.webContents.on('did-navigate-in-page', (_event, url) => {
    redirectToPhonePageIfNeeded(url);
  });
}

function redirectToPhonePageIfNeeded(url) {
  if (!phoneView || !shouldForcePhonePage(url)) return;

  setTimeout(() => {
    if (phoneView && shouldForcePhonePage(phoneView.webContents.getURL())) {
      phoneView.webContents.loadURL(JOBCAKES_PHONE_URL);
    }
  }, 100);
}

function shouldForcePhonePage(url) {
  let parsedUrl;

  try {
    parsedUrl = new URL(url);
  } catch {
    return false;
  }

  if (parsedUrl.origin !== JOBCAKES_ORIGIN) return false;
  if (parsedUrl.pathname === JOBCAKES_PHONE_PATH || parsedUrl.pathname.startsWith(`${JOBCAKES_PHONE_PATH}/`)) {
    return false;
  }

  return !isAuthPath(parsedUrl.pathname);
}

function isAuthPath(pathname) {
  const normalizedPath = pathname.toLowerCase();
  return [
    '/login',
    '/signin',
    '/sign-in',
    '/auth',
    '/oauth',
    '/sso',
    '/reset',
    '/forgot-password'
  ].some((authPath) => normalizedPath === authPath || normalizedPath.startsWith(`${authPath}/`));
}

function configurePhonePermissions() {
  const phoneSession = phoneView.webContents.session;

  phoneSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = details.requestingUrl || webContents.getURL();
    const allowedOrigin = getOrigin(requestingUrl) === JOBCAKES_ORIGIN;
    const wantsMicrophone = permission === 'media' && details.mediaTypes?.includes('audio');

    callback(allowedOrigin && wantsMicrophone);
  });
}

function getOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function layoutPhoneView() {
  if (!mainWindow || !phoneView) return;

  const [width, height] = mainWindow.getContentSize();
  const headerHeight = getHeaderHeight(width);
  const phoneHeight = Math.max(0, height - headerHeight);
  const zoomFactor = getPhoneZoomFactor(width);

  applyPhoneZoomFactor(zoomFactor);

  if (isSettingsOpen) {
    phoneView.setBounds({ x: 0, y: headerHeight, width, height: 0 });
    return;
  }

  phoneView.setBounds({
    x: 0,
    y: headerHeight,
    width,
    height: phoneHeight
  });
}

function getHeaderHeight(width) {
  return width <= SMALL_WINDOW_WIDTH ? SMALL_HEADER_HEIGHT : DEFAULT_HEADER_HEIGHT;
}

function getPhoneZoomFactor(width) {
  if (isSmallWindow || width <= SMALL_WINDOW_WIDTH) return SMALL_ZOOM_FACTOR;

  const scale = width / DEFAULT_WINDOW_WIDTH;
  return Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, scale));
}

function applyPhoneZoomFactor(zoomFactor) {
  if (Math.abs(currentPhoneZoomFactor - zoomFactor) < 0.01) return;

  currentPhoneZoomFactor = zoomFactor;
  phoneView.webContents.setZoomFactor(zoomFactor);
}

function forcePhoneZoomFactor(zoomFactor) {
  if (!phoneView) return;

  currentPhoneZoomFactor = zoomFactor;
  phoneView.webContents.setZoomFactor(zoomFactor);
}

ipcMain.handle('reload-phone', () => {
  if (phoneView) phoneView.webContents.reload();
});

ipcMain.handle('open-phone', () => {
  shell.openExternal(JOBCAKES_PHONE_URL);
});

ipcMain.handle('get-settings', () => {
  return appSettings;
});

ipcMain.handle('update-settings', (_event, nextSettings) => {
  appSettings = normalizeSettings({ ...appSettings, ...nextSettings });
  saveSettings(appSettings);
  applyWindowSettings();

  if (!appSettings.showIncomingCallScreenBorder) hideScreenBorder();
  if (screenBorderWindows.length > 0) refreshScreenBorder();

  return appSettings;
});

ipcMain.handle('set-settings-open', (_event, nextIsSettingsOpen) => {
  isSettingsOpen = Boolean(nextIsSettingsOpen);
  layoutPhoneView();
  return isSettingsOpen;
});

ipcMain.handle('close-window', () => {
  if (mainWindow) mainWindow.close();
});

ipcMain.handle('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.handle('small-window', () => {
  if (!mainWindow) return isSmallWindow;

  const nextIsSmallWindow = !isSmallWindow;
  let resized = false;

  if (nextIsSmallWindow) {
    normalWindowBounds = mainWindow.getBounds();
    resized = setWindowBounds({
      width: SMALL_WINDOW_WIDTH,
      height: SMALL_WINDOW_HEIGHT
    });
  } else {
    resized = setWindowBounds(normalWindowBounds || {
      width: DEFAULT_WINDOW_WIDTH,
      height: DEFAULT_WINDOW_HEIGHT
    });
  }

  isSmallWindow = resized ? nextIsSmallWindow : isSmallWindow;
  layoutPhoneView();

  return isSmallWindow;
});

function setWindowBounds(bounds) {
  if (!mainWindow) return false;

  const currentBounds = mainWindow.getBounds();
  const nextBounds = {
    x: bounds.x ?? currentBounds.x,
    y: bounds.y ?? currentBounds.y,
    width: bounds.width,
    height: bounds.height
  };

  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  if (mainWindow.isFullScreen()) mainWindow.setFullScreen(false);

  mainWindow.setBounds(nextBounds);

  const [contentWidth, contentHeight] = mainWindow.getContentSize();
  if (contentWidth !== bounds.width || contentHeight !== bounds.height) {
    mainWindow.setContentSize(bounds.width, bounds.height);
  }

  const [nextContentWidth, nextContentHeight] = mainWindow.getContentSize();
  return nextContentWidth === bounds.width && nextContentHeight === bounds.height;
}

ipcMain.on('incoming-call-state', (_event, isIncomingCall) => {
  if (!mainWindow) return;

  mainWindow.flashFrame(Boolean(isIncomingCall));
  if (isIncomingCall) {
    restoreNormalSizeForIncomingCall();
    if (appSettings.showIncomingCallScreenBorder) showScreenBorder();
  } else {
    hideScreenBorder();
  }
});

function restoreNormalSizeForIncomingCall() {
  if (!appSettings.restoreNormalSizeOnIncomingCall || !isSmallWindow) return;

  isSmallWindow = false;

  const resized = setWindowBounds(normalWindowBounds || {
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT
  });

  if (!resized) {
    isSmallWindow = true;
    return;
  }

  forcePhoneZoomFactor(MAX_ZOOM_FACTOR);
  layoutPhoneView();
  setTimeout(() => {
    forcePhoneZoomFactor(MAX_ZOOM_FACTOR);
    layoutPhoneView();
  }, 150);

  mainWindow.webContents.send('small-window-state', false);
}

function applyWindowSettings() {
  if (!mainWindow) return;
  mainWindow.setAlwaysOnTop(Boolean(appSettings.alwaysOnTop));
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), SETTINGS_FILE_NAME);
}

function loadSettings() {
  try {
    return normalizeSettings(JSON.parse(fs.readFileSync(getSettingsPath(), 'utf8')));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(getSettingsPath(), JSON.stringify(settings, null, 2));
}

function normalizeSettings(settings) {
  return {
    restoreNormalSizeOnIncomingCall: typeof settings.restoreNormalSizeOnIncomingCall === 'boolean'
      ? settings.restoreNormalSizeOnIncomingCall
      : DEFAULT_SETTINGS.restoreNormalSizeOnIncomingCall,
    showIncomingCallScreenBorder: typeof settings.showIncomingCallScreenBorder === 'boolean'
      ? settings.showIncomingCallScreenBorder
      : DEFAULT_SETTINGS.showIncomingCallScreenBorder,
    repeatIncomingCallScreenAlert: typeof settings.repeatIncomingCallScreenAlert === 'boolean'
      ? settings.repeatIncomingCallScreenAlert
      : DEFAULT_SETTINGS.repeatIncomingCallScreenAlert,
    alwaysOnTop: typeof settings.alwaysOnTop === 'boolean'
      ? settings.alwaysOnTop
      : DEFAULT_SETTINGS.alwaysOnTop
  };
}

function refreshScreenBorder() {
  hideScreenBorder();
  showScreenBorder();
}

function showScreenBorder() {
  if (screenBorderWindows.length > 0) return;

  clearTimeout(screenBorderHideTimer);
  screenBorderWindows = screen.getAllDisplays().map((display) => {
    const { x, y, width, height } = display.bounds;
    const borderWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false
      }
    });

    borderWindow.setIgnoreMouseEvents(true);
    borderWindow.setAlwaysOnTop(true, 'screen-saver');
    borderWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(getScreenBorderHtml(appSettings.repeatIncomingCallScreenAlert))}`);

    borderWindow.on('closed', () => {
      screenBorderWindows = screenBorderWindows.filter((window) => window !== borderWindow);
    });

    return borderWindow;
  });

  if (!appSettings.repeatIncomingCallScreenAlert) {
    screenBorderHideTimer = setTimeout(hideScreenBorder, SCREEN_BORDER_ONCE_DURATION_MS);
  }
}

function getScreenBorderHtml(repeatAlert) {
  const animationCount = repeatAlert ? 'infinite' : '1';

  return `
    <!doctype html>
    <html>
      <head>
        <style>
          html,
          body {
            width: 100%;
            height: 100%;
            margin: 0;
            overflow: hidden;
            background: transparent;
          }

          .alert-frame {
            position: fixed;
            inset: 0;
            box-sizing: border-box;
            background:
              linear-gradient(90deg, #ff2d20, #ff7a00, #d92d20, #ff2d20) top / 100% 12px no-repeat,
              linear-gradient(180deg, #ff2d20, #ff7a00, #d92d20, #ff2d20) right / 12px 100% no-repeat,
              linear-gradient(90deg, #ff2d20, #d92d20, #ff7a00, #ff2d20) bottom / 100% 12px no-repeat,
              linear-gradient(180deg, #ff2d20, #d92d20, #ff7a00, #ff2d20) left / 12px 100% no-repeat;
            box-shadow:
              inset 0 0 26px rgba(217, 45, 32, 0.85),
              0 0 32px rgba(217, 45, 32, 0.75);
            animation: alertPulse 900ms ease-in-out ${animationCount};
          }

          @keyframes alertPulse {
            0%,
            100% {
              opacity: 0.75;
              filter: saturate(1);
            }

            50% {
              opacity: 1;
              filter: saturate(1.35);
            }
          }
        </style>
      </head>
      <body>
        <div class="alert-frame"></div>
      </body>
    </html>
  `;
}

function hideScreenBorder() {
  clearTimeout(screenBorderHideTimer);
  screenBorderHideTimer = 0;

  for (const borderWindow of screenBorderWindows) {
    if (!borderWindow.isDestroyed()) borderWindow.close();
  }
  screenBorderWindows = [];
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
