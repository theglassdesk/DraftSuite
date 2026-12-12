# DraftSuite Cross-Platform Desktop App (Electron)

DraftSuite is fully configured as a cross-platform desktop application powered by **Electron** and **Next.js**.

---

## 🚀 Quick Start (Desktop Development)

### 1. Prerequisites
- **Node.js**: v18.0.0 or higher (v20+ recommended)
- **npm** or **yarn** / **pnpm**

### 2. Run Locally in Electron
To launch the desktop application in development mode with hot-reloading:

```bash
# Install dependencies
npm install

# Start Next.js & launch the native Electron window
npm run electron:dev
```

---

## 📦 Packaging & Building Installers

DraftSuite uses `electron-builder` to produce native installer packages for macOS, Windows, and Linux.

### Build All Packages
```bash
npm run electron:build
```

### Platform-Specific Builds

#### 🍏 macOS (`.dmg` & `.zip`)
Targeting Apple Silicon (M1/M2/M3/M4) and Intel (`arm64`, `x64`):
```bash
npm run electron:build:mac
```
Output located in `dist-electron/`:
- `DraftSuite-0.1.0-arm64.dmg`
- `DraftSuite-0.1.0-x64.dmg`
- `DraftSuite-0.1.0-mac.zip`

#### 🪟 Windows (`.exe` NSIS Installer & Portable)
Targeting Windows 10/11 (`x64`, `arm64`):
```bash
npm run electron:build:win
```
Output located in `dist-electron/`:
- `DraftSuite Setup 0.1.0.exe` (Interactive NSIS Setup)
- `DraftSuite 0.1.0 Portable.exe`

#### 🐧 Linux (`.AppImage` & `.deb`)
Targeting modern Linux distributions (Ubuntu, Debian, Fedora, Arch):
```bash
npm run electron:build:linux
```
Output located in `dist-electron/`:
- `DraftSuite-0.1.0.AppImage` (Universal executable)
- `draftsuite_0.1.0_amd64.deb` (Debian/Ubuntu package)

---

## ⚡ Native Desktop Features Included

1. **Native Application Menus & Keyboard Shortcuts**:
   - `Cmd/Ctrl + N`: Create New Project
   - `Cmd/Ctrl + S`: Quick Save / Export State
   - `Cmd/Ctrl + O`: Open / Import Project Backup
   - `Cmd/Ctrl + E`: Export Manuscript
   - `Cmd/Ctrl + ,`: Open Settings & Guardrails

2. **Native OS File Dialogs**:
   - Direct integration with native macOS Cocoa, Windows Win32, and Linux GTK open/save file pickers via secure IPC bridge (`window.electronAPI.showOpenDialog`, `window.electronAPI.showSaveDialog`).

3. **Window Controls & Traffic Lights**:
   - Interactive macOS traffic light controls (Close, Minimize, Maximize/Zoom) wired to Electron IPC window controls.

4. **Zero-CORS Local Inference**:
   - Run desktop models locally via **LM Studio** (`http://127.0.0.1:1234/v1`), **Ollama** (`http://127.0.0.1:11434/v1`), or **vLLM** without browser CORS restrictions.

5. **External Link Routing**:
   - All external documentation and provider links open in your default OS web browser (Safari, Chrome, Firefox, Edge).

---

## 📁 Architecture Overview

```
autonovel-ui/
├── electron/
│   ├── main.js        # Electron Main Process (Lifecycle, IPC, Menus, Windows)
│   └── preload.js     # Secure contextBridge exposing window.electronAPI
├── electron-builder.json # Multi-platform packaging configuration
├── types/
│   └── electron.d.ts  # TypeScript type definitions for window.electronAPI
├── app/               # Next.js App Router UI & Server Routes
└── components/        # Desktop-styled interface components
```
