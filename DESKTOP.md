# DraftSuite Cross-Platform Desktop App (Electron)

DraftSuite is fully configured as a cross-platform desktop application powered by **Electron** and **Next.js**—supporting both **100% offline Pure Writing Mode** and **local or cloud AI-assisted novel workflows**.

![DraftSuite Desktop — Midnight Navy Dark Mode](docs/images/editing-tab-dark.png)

---

## 🚀 Quick Start (Desktop Development)

### 1. Prerequisites
- **Node.js**: v18.0.0 or higher (v20+ recommended)
- **npm** (or **yarn** / **pnpm**)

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
- `DraftSuite-0.2.3-arm64.dmg`
- `DraftSuite-0.2.3-x64.dmg`
- `DraftSuite-0.2.3-mac.zip`

#### 🪟 Windows (`.exe` NSIS Installer & Portable)
Targeting Windows 10/11 (`x64`, `arm64`):
```bash
npm run electron:build:win
```
Output located in `dist-electron/`:
- `DraftSuite Setup 0.2.3.exe` (Interactive NSIS Setup)
- `DraftSuite 0.2.3 Portable.exe`

#### 🐧 Linux (`.AppImage` & `.deb`)
Targeting modern Linux distributions (Ubuntu, Debian, Fedora, Arch):
```bash
npm run electron:build:linux
```
Output located in `dist-electron/`:
- `DraftSuite-0.2.3.AppImage` (Universal executable)
- `draftsuite_0.2.3_amd64.deb` (Debian/Ubuntu package)

---

## ⚡ Native Desktop Features Included

1. **Native Application Menus & Keyboard Shortcuts**:
   - `Cmd/Ctrl + N`: Create New Project
   - `Cmd/Ctrl + S`: Quick Save / Export State (`draftsuite_project_YYYY-MM-DD.json`)
   - `Cmd/Ctrl + O`: Open / Import Project Backup
   - `Cmd/Ctrl + B`: Toggle Collapsible Sidebar
   - `Cmd/Ctrl + ,`: Open Settings
   - `Cmd/Ctrl + Alt + →`: Move Window to Secondary Screen (multi-display switcher)

2. **Continuous Local Disk Persistence**:
   - Projects, series bibles, chapters, settings, theme preferences, and API keys are automatically saved to your OS application data directory (`draftsuite_state.json`), with immediate flush on window close.
   - Export full JSON backups (`draftsuite_backup_YYYY-MM-DD.json`) or individual/full manuscripts (`.md`, `.doc`, `.txt`) via native OS save dialogs.

3. **Native OS File Dialogs & Finder/Explorer Reveal**:
   - Direct integration with native macOS Cocoa, Windows Win32, and Linux GTK open/save pickers via the secure IPC bridge (`window.electronAPI.showOpenDialog`, `window.electronAPI.showSaveDialog`, `window.electronAPI.showItemInFolder`).

4. **Midnight Navy Dark Mode & Modular AI Modes**:
   - Switch between **Light**, **Dark (Navy)**, and **System** themes anytime.
   - Run in **Pure Writing Mode** (zero AI UI, zero AI network calls, 100% local **Revision & Stats** tab) or enable individual AI modules (**Planning Chat**, **Drafting & Generation**, **Editing & Analysis**).

5. **Zero-CORS Local Inference & In-App Cloud API Keys**:
   - Run local desktop models via **Ollama** (`http://127.0.0.1:11434/v1`), **LM Studio** (`http://127.0.0.1:1234/v1`), or **vLLM** through DraftSuite's built-in server proxy—no browser CORS workarounds needed.
   - Store **Google Gemini**, **Anthropic Claude**, **OpenAI**, and **OpenRouter** keys locally in Settings without editing `.env` files.

6. **External Link Routing**:
   - All external documentation and provider links open in your default OS web browser.

---

## 📁 Architecture Overview

```
DraftSuite-DesktopApp/
├── electron/
│   ├── main.js                # Electron Main Process (Lifecycle, IPC, Menus, Displays, Persistence)
│   └── preload.js             # Secure contextBridge exposing window.electronAPI
├── electron-builder.json      # Multi-platform packaging configuration
├── types/
│   └── electron.d.ts          # TypeScript type definitions for window.electronAPI
├── app/
│   ├── api/                   # Local Next.js API routes (chat/completions, models, log, save)
│   ├── globals.css            # Light & Midnight Navy Dark Mode styles
│   └── page.tsx               # Main desktop shell & startup mode picker
├── components/                # Desktop UI (Workspace, EditingTab, NonAIEditingTab, SettingsModal, WelcomeModeModal, etc.)
├── hooks/
│   ├── useAICapabilities.ts   # Central modular AI capability flags
│   └── useElapsedTimer.ts     # Live elapsed request timer
└── lib/
    ├── inference.ts           # Streaming & non-streaming AI client + runtime AI-off guard
    ├── manuscriptParser.ts    # Markdown (##) chapter importer
    └── store.tsx              # Local-first state store, theme sync & migrations
```
