const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { fork } = require('child_process');

const net = require('net');

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
const PORT = process.env.PORT || 3000;
let mainWindow = null;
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
  } else {
    console.error('[Electron] Standalone server file not found at:', standaloneServerPath);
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

async function createMainWindow() {
  const iconPath = path.join(__dirname, '../public/icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'DraftSuite',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 16, y: 8 },
    backgroundColor: '#f1f5f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  let serverPort = PORT;
  if (!isDev) {
    serverPort = await getAvailablePort(3000);
    startProductionServer(serverPort);
  }

  const serverUrl = `http://127.0.0.1:${serverPort}`;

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

ipcMain.handle('dialog:openFile', async (_event, options = {}) => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: options.filters || [
      { name: 'All Supported Files', extensions: ['json', 'md', 'txt'] },
      { name: 'JSON Projects', extensions: ['json'] },
      { name: 'Manuscript Documents', extensions: ['md', 'txt'] },
    ],
    ...options,
  });
  if (result.canceled || !result.filePaths.length) {
    return null;
  }
  const filePath = result.filePaths[0];
  const content = await fs.promises.readFile(filePath, 'utf-8');
  return { filePath, content, fileName: path.basename(filePath) };
});

ipcMain.handle('dialog:saveFile', async (_event, options = {}) => {
  if (!mainWindow) return null;
  const result = await dialog.showSaveDialog(mainWindow, {
    title: options.title || 'Save File',
    defaultPath: options.defaultPath || 'novel-project.json',
    filters: options.filters || [
      { name: 'JSON Project', extensions: ['json'] },
      { name: 'Markdown Manuscript', extensions: ['md'] },
      { name: 'Text Document', extensions: ['txt'] },
    ],
    ...options,
  });
  if (result.canceled || !result.filePath) {
    return null;
  }
  if (options.content !== undefined) {
    await fs.promises.writeFile(result.filePath, options.content, 'utf-8');
  }
  return { filePath: result.filePath, fileName: path.basename(result.filePath) };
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

// App Lifecycle
app.whenReady().then(() => {
  createMainWindow();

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
  if (serverProcess) {
    serverProcess.kill();
  }
});
