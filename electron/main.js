const { app, BrowserWindow, ipcMain, dialog, shell, Menu, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { fork } = require('child_process');

const net = require('net');

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
const PORT = process.env.PORT || 3110;
let mainWindow = null;
let activeServerPort = null;
let serverProcess = null;

function getAvailablePort(startingPort = 3000) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => {
      resolve(getAvailablePort(startingPort + 1));
    });
    server.once('listening', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.listen(startingPort, '127.0.0.1');
  });
}

function startProductionServer(port) {
  let standaloneServerPath = path.join(__dirname, '../.next/standalone/server.js');
  if (standaloneServerPath.includes('app.asar')) {
    standaloneServerPath = standaloneServerPath.replace('app.asar', 'app.asar.unpacked');
  }
  if (fs.existsSync(standaloneServerPath)) {
    console.log(`[Electron] Starting Next.js standalone server on port ${port}:`, standaloneServerPath);
    serverProcess = fork(standaloneServerPath, [], {
      env: {
        ...process.env,
        PORT: port.toString(),
        HOSTNAME: '127.0.0.1',
        NODE_ENV: 'production',
      },
    });
    serverProcess.on('error', (err) => {
      console.error('[Electron] Standalone server process error:', err);
    });
    serverProcess.on('exit', (code, signal) => {
      console.log(`[Electron] Standalone server exited with code ${code}, signal ${signal}`);
      serverProcess = null;
    });
  } else {
    console.error('[Electron] Standalone server file not found at:', standaloneServerPath);
  }
}

function cleanupServer() {
  if (serverProcess) {
    try {
      serverProcess.kill('SIGTERM');
    } catch {}
    serverProcess = null;
  }
}

// Wait for Next.js web server to respond
function waitForServer(url, timeoutMs = 30000) {
  const startTime = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
          resolve(true);
        } else {
          retry();
        }
      });

      req.on('error', () => {
        retry();
      });

      function retry() {
        if (Date.now() - startTime > timeoutMs) {
          reject(new Error(`Timeout waiting for server at ${url}`));
        } else {
          setTimeout(check, 400);
        }
      }
    };
    check();
  });
}

function moveToNextDisplay() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const displays = screen.getAllDisplays();
  if (displays.length <= 1) return false;

  const wasMaximized = mainWindow.isMaximized();
  if (wasMaximized) {
    mainWindow.unmaximize();
  }

  const bounds = mainWindow.getBounds();
  const currentDisplay = screen.getDisplayMatching(bounds);
  const currentIndex = displays.findIndex(d => d.id === currentDisplay.id);
  const nextDisplay = displays[(currentIndex + 1) % displays.length];

  const targetWorkArea = nextDisplay.workArea;
  const targetWidth = Math.min(bounds.width, targetWorkArea.width);
  const targetHeight = Math.min(bounds.height, targetWorkArea.height);
  const newX = targetWorkArea.x + Math.max(0, Math.round((targetWorkArea.width - targetWidth) / 2));
  const newY = targetWorkArea.y + Math.max(0, Math.round((targetWorkArea.height - targetHeight) / 2));

  mainWindow.setBounds({
    x: newX,
    y: newY,
    width: targetWidth,
    height: targetHeight,
  });

  if (wasMaximized) {
    mainWindow.maximize();
  }
  return true;
}

function centerOnCurrentDisplay() {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  mainWindow.center();
  return true;
}

function validateWindowPosition() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const displays = screen.getAllDisplays();
  if (!displays.length) return;
  const bounds = mainWindow.getBounds();
  const isVisible = displays.some(d => {
    return (
      bounds.x < d.bounds.x + d.bounds.width &&
      bounds.x + bounds.width > d.bounds.x &&
      bounds.y < d.bounds.y + d.bounds.height &&
      bounds.y + bounds.height > d.bounds.y
    );
  });
  if (!isVisible) {
    const primary = screen.getPrimaryDisplay();
    mainWindow.setPosition(
      primary.workArea.x + Math.max(0, Math.round((primary.workArea.width - bounds.width) / 2)),
      primary.workArea.y + Math.max(0, Math.round((primary.workArea.height - bounds.height) / 2))
    );
  }
}

async function createMainWindow() {
  const iconPath = path.join(__dirname, '../public/icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'DraftSuite',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    titleBarStyle: process.platform === 'darwin' ? 'hidden' : 'default',
    trafficLightPosition: { x: 18, y: 12 },
    backgroundColor: '#f1f5f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  if (!isDev) {
    if (!serverProcess || !activeServerPort) {
      activeServerPort = await getAvailablePort(3000);
      startProductionServer(activeServerPort);
    }
  } else {
    activeServerPort = PORT;
  }

  const serverUrl = `http://127.0.0.1:${activeServerPort}`;

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Electron] Failed to load ${validatedURL}: ${errorDescription} (${errorCode})`);
    if (isDev) {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.loadURL(serverUrl);
        }
      }, 1500);
    }
  });

  const timeoutMs = isDev ? 60000 : 25000;
  waitForServer(serverUrl, timeoutMs)
    .then(async () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          await mainWindow.webContents.session.clearCache();
        } catch {}
        mainWindow.loadURL(serverUrl);
      }
    })
    .catch((err) => {
      console.error('Failed to connect to server:', err);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(serverUrl);
      }
    });

  // Open external links in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  setupApplicationMenu();
}

function setupApplicationMenu() {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              {
                label: 'Preferences / Settings...',
                accelerator: 'CmdOrCtrl+,',
                click: () => mainWindow?.webContents.send('menu:action', 'open-settings'),
              },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        {
          label: 'New Project',
          accelerator: 'CmdOrCtrl+N',
          click: () => mainWindow?.webContents.send('menu:action', 'new-project'),
        },
        {
          label: 'Open Project...',
          accelerator: 'CmdOrCtrl+O',
          click: () => mainWindow?.webContents.send('menu:action', 'open-project'),
        },
        {
          label: 'Save Project',
          accelerator: 'CmdOrCtrl+S',
          click: () => mainWindow?.webContents.send('menu:action', 'save-project'),
        },
        { type: 'separator' },
        {
          label: 'Export Manuscript...',
          accelerator: 'CmdOrCtrl+E',
          click: () => mainWindow?.webContents.send('menu:action', 'export-manuscript'),
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Toggle Sidebar',
          accelerator: 'CmdOrCtrl+B',
          click: () => mainWindow?.webContents.send('menu:action', 'toggle-sidebar'),
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        {
          label: 'Move to Next Display',
          accelerator: 'CmdOrCtrl+Alt+Right',
          click: () => moveToNextDisplay(),
        },
        {
          label: 'Center Window on Screen',
          click: () => centerOnCurrentDisplay(),
        },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'DraftSuite Documentation',
          click: async () => {
            await shell.openExternal('https://github.com/theglassdesk/DraftSuite');
          },
        },
      ],
    },
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

// Register IPC Handlers
ipcMain.handle('app:getVersion', () => app.getVersion());
ipcMain.handle('app:getPlatformInfo', () => ({
  platform: process.platform,
  arch: process.arch,
  version: process.versions.electron,
  node: process.versions.node,
}));

function restoreMainWindowFocus() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
    mainWindow.webContents.focus();
  }
}

ipcMain.handle('dialog:openFile', async (_event, options = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  let result;
  try {
    result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: options.filters || [
        { name: 'All Supported Files', extensions: ['json', 'md', 'txt'] },
        { name: 'JSON Projects', extensions: ['json'] },
        { name: 'Manuscript Documents', extensions: ['md', 'txt'] },
      ],
      ...options,
    });
  } finally {
    restoreMainWindowFocus();
  }
  if (result.canceled || !result.filePaths.length) {
    return null;
  }
  const filePath = result.filePaths[0];
  const fileName = path.basename(filePath);
  if (filePath.toLowerCase().endsWith('.docx')) {
    const buf = await fs.promises.readFile(filePath);
    return { filePath, content: '', contentBase64: buf.toString('base64'), fileName };
  }
  const content = await fs.promises.readFile(filePath, 'utf-8');
  return { filePath, content, fileName };
});

ipcMain.handle('dialog:saveFile', async (_event, options = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  let result;
  try {
    result = await dialog.showSaveDialog(mainWindow, {
      title: options.title || 'Save File',
      defaultPath: options.defaultPath || 'novel-project.json',
      filters: options.filters || [
        { name: 'JSON Project', extensions: ['json'] },
        { name: 'Markdown Manuscript', extensions: ['md'] },
        { name: 'Text Document', extensions: ['txt'] },
      ],
      ...options,
    });
  } finally {
    restoreMainWindowFocus();
  }
  if (result.canceled || !result.filePath) {
    return null;
  }
  if (options.contentBase64 !== undefined) {
    await fs.promises.writeFile(result.filePath, Buffer.from(options.contentBase64, 'base64'));
  } else if (options.content !== undefined) {
    await fs.promises.writeFile(result.filePath, options.content, 'utf-8');
  }
  return { filePath: result.filePath, fileName: path.basename(result.filePath) };
});

ipcMain.handle('dialog:showMessageBox', async (_event, options = {}) => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { response: 0, checkboxChecked: false };
  }
  try {
    return await dialog.showMessageBox(mainWindow, {
      type: options.type || 'info',
      title: options.title || 'DraftSuite',
      message: options.message || '',
      detail: options.detail,
      buttons: options.buttons || ['OK'],
      defaultId: options.defaultId ?? 0,
      cancelId: options.cancelId,
    });
  } finally {
    restoreMainWindowFocus();
  }
});

ipcMain.handle('fs:readFile', async (_event, filePath) => {
  return await fs.promises.readFile(filePath, 'utf-8');
});

ipcMain.handle('fs:writeFile', async (_event, filePath, data) => {
  await fs.promises.writeFile(filePath, data, 'utf-8');
  return true;
});

ipcMain.handle('shell:openExternal', async (_event, url) => {
  return await shell.openExternal(url);
});

ipcMain.handle('shell:showItemInFolder', async (_event, fullPath) => {
  shell.showItemInFolder(fullPath);
  return true;
});

ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow?.isMaximized() || false;
});

ipcMain.handle('window:moveToNextDisplay', () => {
  return moveToNextDisplay();
});

ipcMain.handle('window:getDisplays', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return { displays: [], currentDisplayId: null };
  const displays = screen.getAllDisplays();
  const currentDisplay = screen.getDisplayMatching(mainWindow.getBounds());
  return {
    displays: displays.map(d => ({
      id: d.id,
      label: d.label || `Display ${d.id}`,
      bounds: d.bounds,
      workArea: d.workArea,
      isPrimary: d.id === screen.getPrimaryDisplay().id,
    })),
    currentDisplayId: currentDisplay?.id,
  };
});

ipcMain.handle('app:loadState', async () => {
  try {
    const userDataPath = app.getPath('userData');
    const stateFilePath = path.join(userDataPath, 'draftsuite_state.json');
    const backupFilePath = path.join(userDataPath, 'draftsuite_state.bak');

    if (fs.existsSync(stateFilePath)) {
      try {
        const data = await fs.promises.readFile(stateFilePath, 'utf-8');
        return JSON.parse(data);
      } catch (parseErr) {
        console.error('[Electron] Primary state file corrupted, attempting backup recovery:', parseErr);
        if (fs.existsSync(backupFilePath)) {
          const bakData = await fs.promises.readFile(backupFilePath, 'utf-8');
          return JSON.parse(bakData);
        }
      }
    } else if (fs.existsSync(backupFilePath)) {
      const bakData = await fs.promises.readFile(backupFilePath, 'utf-8');
      return JSON.parse(bakData);
    }
  } catch (err) {
    console.error('[Electron] Error loading draftsuite_state.json from userData:', err);
  }
  return null;
});

ipcMain.handle('app:saveState', async (_event, state) => {
  try {
    const userDataPath = app.getPath('userData');
    const stateFilePath = path.join(userDataPath, 'draftsuite_state.json');
    const backupFilePath = path.join(userDataPath, 'draftsuite_state.bak');

    if (!fs.existsSync(userDataPath)) {
      await fs.promises.mkdir(userDataPath, { recursive: true });
    }

    // Maintain a rolling backup of the previous good save before overwriting
    if (fs.existsSync(stateFilePath)) {
      try {
        await fs.promises.copyFile(stateFilePath, backupFilePath);
      } catch {}
    }

    const tempPath = path.join(userDataPath, `draftsuite_state_${Date.now()}.tmp`);
    await fs.promises.writeFile(tempPath, JSON.stringify(state, null, 2), 'utf-8');

    // Cross-platform safe atomic rename with fallback
    try {
      await fs.promises.rename(tempPath, stateFilePath);
    } catch {
      await fs.promises.copyFile(tempPath, stateFilePath);
      await fs.promises.unlink(tempPath).catch(() => {});
    }
    return true;
  } catch (err) {
    console.error('[Electron] Error saving draftsuite_state.json to userData:', err);
    return false;
  }
});

// App Lifecycle
app.whenReady().then(() => {
  createMainWindow();

  screen.on('display-added', () => {
    mainWindow?.webContents.send('displays:changed');
  });
  screen.on('display-removed', () => {
    validateWindowPosition();
    mainWindow?.webContents.send('displays:changed');
  });
  screen.on('display-metrics-changed', () => {
    mainWindow?.webContents.send('displays:changed');
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  cleanupServer();
});

app.on('will-quit', () => {
  cleanupServer();
});
