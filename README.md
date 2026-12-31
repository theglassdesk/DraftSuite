# DraftSuite

**DraftSuite** is a dedicated cross-platform desktop studio for planning, drafting, and editing commercial fiction—built for both **100% human, distraction-free writing** and **local or cloud AI-assisted workflows**.

> **Ready to Install:** The completed DraftSuite desktop app is ready to download and install directly from **[draftsuiteapp.com](https://draftsuiteapp.com)**.

Manage multi-book series, character bibles, chapter outlines, full manuscripts, and line-by-line revisions in a calm, local-first desktop app with **Midnight Navy Dark Mode**, **modular AI controls**, and built-in **Writing Guardrails**.

---

## Workspace Overview

![DraftSuite Workspace Overview](docs/images/workspace-overview-v2.png)

---

## What's New in v0.2.5

* **Character Voice Style Guides & On-Stage Dialogue Isolation**: Added structured per-character voice guides (sentence cadence, internal monologue lens, humor style, word choice/taboos, and calibration samples) with chapter voice extraction, on-stage spoken-dialogue filtering, compact contrastive foils, and anti-checklist guardrails so both local and cloud models keep POV narrators and supporting speakers unmistakably distinct.
* **Smarter, Genre-Agnostic Cast & Outline Generation**: Tightened cast sizing (5–8 purposeful characters obeying all author guardrails), auto-detected `POV Type` when importing a Voice Profile, enforced strict Single-POV vs. Dual-POV (supporting any two leads across romance, sci-fi, thriller, or fantasy), added spatial/worldbuilding realism and Goal → Friction → Hook pacing rules, and added automatic open-door escalation milestones for high-heat romance outlines.
* **Saved Per-Chapter Beats & Third-Person Outline Discipline**: Enforced objective third-person present tense for outlines and beats and persisted saved beats per chapter.
* **Voice-Aware AI Editing & Zero-AI Guardrail Scan**: Wired `craftRules`, `antiPatterns`, `antiSlop`, POV labels, and compact character voice cards into all AI editing passes (`generateManuscriptReport`, `generateEditsFromReport`, `generateDirectLineEdits`), added a new 100% local **Guardrail Scan** tab in Non-AI Editing for instant banned-word/prefix and short-fragment detection, and fixed browser password autofill on API key inputs.

---

## What's New in v0.2.4

* **External Story Bible & Outline Importer**: Prefill Foundation tabs from an existing story bible or chapter outline created anywhere else—upload `.md`, `.docx`, `.txt`, DraftSuite `.json`, or paste text directly.
* **Fast Local & AI-Assisted Parsing**: Use the instant offline **Fast Local** parser for structured Markdown, Word headings, and chapter outlines (works in Pure Writing Mode), or switch to **Parse with AI** to map unstructured notes and prose story bibles into Story, Cast, Outline, and Book Settings.
* **Selective Preview & Safe Merge**: Preview every detected section before importing, choose which sections to include, and pick **Replace** or **Add / Append** for Cast and Outline—without ever touching drafted manuscript chapters. Includes a dedicated **Import Outline** shortcut right inside the Outline sub-tab.

---

## What's New in v0.2.3

* **Book Codex Export & Import (Foundation Tab)**: Export only your book's Foundation items—**Story**, **Cast**, **Outline**, and **Book Settings** (omitting blank fields)—as a re-importable **DraftSuite Codex (`.json`)**, **Markdown (`.md`)**, **Word Document (`.docx`)**, or **Plain Text (`.txt`)**, and import `.json` codices into another book on the same or another computer without affecting drafted chapters.
* **Native `.docx` Word Exports**: Upgraded Full Manuscript, Single Chapter, and Book Codex Word exports from HTML-`.doc` to genuine OOXML **`.docx`** files with real bold/italic formatting so they open cleanly in Apple Pages, Microsoft Word, Google Docs, Scrivener, and Vellum.
* **Rich-Text Chapter Drafting & Floating Selection Toolbar**: Display real **bold** and *italic* prose in the chapter editor (backed by clean Markdown), with a floating toolbar on text selection for **Bold**, **Italic**, and **Inline Edit**, plus `Cmd/Ctrl + B` and `Cmd/Ctrl + I` shortcuts.
* **Drafting & Navigation QoL**: Made the chapter summary header in Drafting vertically resizable so long summaries can be expanded cleanly, and persisted each book's last active Foundation sub-tab and selected Cast character across view switches and restarts.
* **OpenRouter & Reasoning Model Streaming Reliability**: Upgraded OpenRouter inference to native HTTPS streaming with SSE keepalives, activity-aware timeouts (up to **30 minutes**), and full reasoning-token handling so deep reasoning models (such as GPT-6.3 Astra) don't hit premature 5-minute cutoffs.

---

## What's New in v0.2.2

* **Redesigned Foundation Tab**: Rebuilt the Foundation workspace with dedicated stepper sub-tabs and side-by-side layouts for faster story-bible planning, character development, and outlining.

---

## What's New in v0.2.1

* **Local Model Reliability & Reasoning Support**: Eliminated the 5-minute `Headers Timeout Error` on local models (Ollama, LM Studio, vLLM) by streaming internally over native HTTP with SSE keepalives, added reasoning/thinking heartbeats, wired configurable request timeouts up to **30 minutes** end-to-end, and added an optional **Skip Thinking / Reasoning for Local Models** toggle for faster generation with models like Gemma 4, Qwen 3, and DeepSeek-R1.
* **Voice Profile (`.md`) Import & Style Continuity**: Import Markdown Voice Profiles directly in Settings, configure a global default Sample Prose reference, and carry your voice/style guidance into editorial passes.
* **Active POV Voice Anchor & Per-Book Guardrails**: Added active POV character voice anchoring and POV-switch guards to beats and chapter drafting, along with per-book guardrail overrides.
* **Windows Desktop Focus Fix**: Fixed an Electron focus-loss issue on Windows after native file dialogs and title-bar drag regions.

---

## What's New in v0.2.0

* **Modular AI Controls & Pure Writing Mode**: Turn AI completely off with one switch (blocking all AI UI and requests while keeping your projects, chats, and keys safe), or mix and match **Planning Chat**, **Drafting & Generation**, and **Editing & Analysis** independently.
* **Startup Mode Picker**: Choose between *Pure Writing Mode*, *Full AI Assistance*, or a *Custom Mix* on launch—with a **"Don't show this again"** option (re-enableable anytime in Settings).
* **Midnight Navy Dark Mode**: Switch between **Light**, **Dark (Navy)**, and **System** themes via Settings or the one-click Sun/Moon toggle in the sidebar.
* **Local Non-AI Revision & Stats Tab**: When AI Editing is turned off, the Editing tab becomes a 100% local **Revision & Stats** studio featuring word counts, reading time, sentence-length pacing charts, cross-chapter Find & Replace (with Undo), and a customizable Crutch Words & Echoes scanner.
* **Streaming Responses & Elapsed Timers**: Live streaming prose and elapsed timers with reasoning-model guidance across synopsis, beats, drafting, and line-by-line edits.
* **In-App API Keys & Zero-CORS Local Models**: Configure Google Gemini, Anthropic Claude, OpenAI, OpenRouter, or local Ollama / LM Studio servers directly inside Settings—no `.env` editing required.
* **Markdown Manuscript Import & Multi-Format Export**: Import existing `.md` manuscripts split by `##` chapter headers, and export individual chapters or full books to `.md`, `.doc`, `.txt`, or JSON backups (`draftsuite_backup_YYYY-MM-DD.json`).

---

## Core Features & Workflow

### 1. Flexible Modes: Pure Writing or Modular AI
Write completely offline and AI-free, or turn on only the AI assistants you want.

| Light Mode — Modular AI Toggles | Dark Mode (Navy) — Pure Writing Mode |
| :---: | :---: |
| ![Settings — Modular AI Toggles](docs/images/settings-ai-toggles.png) | ![Settings — Dark Navy Pure Writing Mode](docs/images/settings-dark-pure-writing.png) |

![Settings — Light Pure Writing Mode](docs/images/settings-light-pure-writing.png)

---

### 2. The Foundation Tab (Story Bible & Continuity)
Establish your novel's premise, expanded synopsis, character cast, and chapter outline—manually or with AI assistance.

* **Book Settings**:
  * **Pen Name & Genre** (with series inheritance)
  * **Story So Far / Established Facts**: Track continuity details so reveals and character traits stay consistent across chapters.
  * **Reserved Locations / Objects**: Lock future story elements so drafting stays inside the current chapter's boundaries.
  * **System Prompt Override & Sample Prose (Style Reference)**: Tailor voice, pacing, and tone when AI Drafting is enabled.
* **Series & Standalone Organization**: Group books into shared Series Bibles or manage standalone novels in the collapsible sidebar.

![Foundation Tab](docs/images/foundation-tab-v2.png)

![Book Settings & Continuity](docs/images/book-settings-v2.png)

---

### 3. Import Manuscripts & 2-Step Drafting
Jump straight into drafting by adding chapters manually, building an outline, or importing an existing Markdown manuscript.

* **Markdown Import (`.md`)**: Drag and drop any `.md` file with `##` chapter headings to create a new novel or append/replace chapters in an existing project.
* **2-Step AI Drafting (when enabled)**:
  1. **Pre-Draft Beats Verification**: Review and edit sequential scene beats before prose is written, checking against future chapter boundaries and reserved locations.
  2. **Streaming Chapter Generation**: Stream chapter prose live with an elapsed timer, or highlight any passage in the editor for targeted inline revisions.
* **Multi-Format Export**: Download individual chapters or your full manuscript as **Markdown (`.md`)**, **Word Document (`.docx`)**, or **Plain Text (`.txt`)**.

![Import Manuscript Modal — Dark Mode](docs/images/import-manuscript-dark.png)

---

### 4. The Editing Tab (AI Editorial Studio & Local Revision Tools)

#### When AI Editing Is Enabled
Run targeted editorial passes across your **Full Manuscript** or a **Single Chapter**:

* Choose between **Create Analysis Report**, **Generate Line-by-Line Edits**, or **Generate Both (Report & Line Edits)**.
* Specialized tools for **Clichés**, **Pacing**, **Dialogue**, **AI-isms**, **Continuity**, **Show vs. Tell**, and more.
* Review every suggested replacement side-by-side with clear editorial rationale and apply changes with one click (**Accept & Replace**).

![Editing Tab — Dark Mode with Scope Selector](docs/images/editing-tab-dark.png)

| Choose Editorial Mode | Live Progress & Elapsed Timer |
| :---: | :---: |
| ![Editing Tool Picker](docs/images/editing-tool-picker-dark.png) | ![Line-by-Line Edits Progress](docs/images/line-edits-progress-dark.png) |

| Review Suggested Line Edits (Dark Mode) | Applied Line Edits (Light Mode) |
| :---: | :---: |
| ![Line-by-Line Edits Review](docs/images/line-edits-review-dark.png) | ![Line-by-Line Edits Applied](docs/images/line-edits-applied-light.png) |

#### When AI Editing Is Disabled (Revision & Stats)
DraftSuite automatically switches the Editing tab to a **100% local, zero-AI Revision & Stats** workspace:
* **Manuscript Overview**: Total words, paragraphs, estimated reading time, drafted chapter progress, and average sentence length.
* **Stats & Pacing**: Visual sentence-length distribution (short / medium / long) and chapter-by-chapter word count, dialogue %, and direct chapter jump links.
* **Find & Replace**: Search and replace across all chapters or a single chapter with case-sensitive, whole-word, highlighted snippets, and one-click **Undo Replace**.
* **Crutch Words & Echoes**: Customizable filter/crutch-word watchlist, top repeated words, and repeated 2-word phrases that jump directly into Find & Replace.

---

## Writing Guardrails

When AI Drafting is active, DraftSuite includes configurable **Writing Guardrails** in Settings to keep prose sharp and human:

* **CRAFT.md Rules**: High-level prose craft directives (show don't tell, sensory grounding, distinct character voices).
* **ANTI-SLOP.md**: Banned overused AI clichés and filler phrases.
* **ANTI-PATTERNS.md**: Structural rules (no moralizing chapter wrap-ups, strict POV and continuity boundaries).

---

## Getting Started

### 1. Installation
Clone the repository, install dependencies, and launch the desktop app or local web server:

```bash
# Clone the repository
git clone https://github.com/theglassdesk/DraftSuite.git
cd DraftSuite

# Install dependencies
npm install

# Launch as a native cross-platform Desktop app (Electron)
npm run electron:dev

# OR run as a local web app on http://localhost:3000
npm run dev
```

### 2. Desktop Packaging (macOS, Windows, Linux)
Build standalone desktop installers for your operating system:
* **macOS (`.dmg` & `.zip`)**: `npm run electron:build:mac`
* **Windows (`.exe` NSIS installer & portable)**: `npm run electron:build:win`
* **Linux (`.AppImage` & `.deb`)**: `npm run electron:build:linux`

See [DESKTOP.md](DESKTOP.md) for full desktop architecture, shortcuts, and packaging details.

### 3. Configuring Cloud or Local AI Providers (Optional)
Open **Settings** (gear icon in the bottom-left corner, or `Cmd/Ctrl + ,`):

* **Cloud Providers**: Enter your API keys directly in Settings for **Google Gemini**, **Anthropic Claude**, **OpenAI**, or **OpenRouter** (stored locally in your app; `.env` variables also work as a fallback).
* **Local Models (Ollama / LM Studio / vLLM)**: Select **Local Inference** for Drafting, Chat, or Editing, choose the **Ollama (`11434`)** or **LM Studio (`1234`)** preset, and click **Scan Local Models**. Requests are proxied cleanly with zero CORS headaches.
* **No AI Needed?**: Simply flip **Enable AI Features** off in Settings or choose **Pure Writing Mode** in the startup picker.

![Settings — API Keys, Data Management & Engines](docs/images/settings-api-keys.png)

---

## Download DraftSuite Desktop

Don't want to build from source? The completed desktop app is already packaged and ready to install from **[draftsuiteapp.com](https://draftsuiteapp.com)**.
