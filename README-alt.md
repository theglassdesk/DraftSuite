# DraftSuite — Workspace Guide

**DraftSuite** is a local-first desktop writing studio for commercial fiction. Whether you prefer **100% distraction-free human writing** or a **modular local/cloud AI workflow**, DraftSuite organizes your entire novel pipeline—from series bibles and character sheets to chapter drafting and line-by-line revision.

---

## Workspace Overview

![DraftSuite Workspace Overview](docs/images/workspace-overview-v2.png)

---

## Writing Modes & Appearance

### Startup Mode Picker & Modular AI Toggles
On launch, DraftSuite lets you choose how you want to work—and remembers your choice once you click **Don't show this again** (you can re-enable the prompt or adjust toggles anytime in **Settings**):

* **Pure Writing Mode (No AI)**: Hides all AI buttons, prompts, and Planning Chats, blocks all outbound AI requests, and replaces the AI Editing tab with the local **Revision & Stats** studio. Your existing projects, chat history, and API keys are never deleted.
* **Full AI Assistance**: Enables Planning Chat, AI Drafting & Outlining, and AI Editing & Analysis.
* **Custom Mix**: Enable or disable **Planning Chat**, **Drafting & Generation**, and **Editing & Analysis** independently.

### Light & Midnight Navy Dark Mode
Toggle between **Light**, **Dark (Navy)**, and **System** in **Settings → Appearance**, or use the quick Sun/Moon button at the bottom of the sidebar.

| Settings — Modular AI Toggles (Light) | Settings — Pure Writing Mode (Dark Navy) |
| :---: | :---: |
| ![Settings — Modular AI Toggles](docs/images/settings-ai-toggles.png) | ![Settings — Dark Navy Pure Writing Mode](docs/images/settings-dark-pure-writing.png) |

---

## Core Workflow

DraftSuite divides each book into three focused tabs: **Foundation**, **Drafting**, and **Editing** (or **Revision & Stats** when AI Editing is off).

### 1. The Foundation Tab (Story Bible)
The Foundation tab is your novel's story bible and continuity hub:

* **Book Settings**:
  * **Pen Name & Genre** (automatically inherits from your Series if part of one).
  * **Story So Far / Established Facts**: Track established plot points, reveals, and continuity details across chapters.
  * **Reserved Locations / Objects**: Keep future story locations and objects reserved for later chapters.
  * **System Prompt Override & Sample Prose (Style Reference)** *(when AI Drafting is enabled)*: Guide voice, register, and pacing.
* **Core Development**:
  * **Premise & Expanded Synopsis**: Write manually or stream an expanded synopsis from your premise.
  * **Cast / Characters**: Build detailed character profiles (identity, physical description, distinct features, values, flaws, fears, want, need, and core lie)—manually or extracted from your synopsis / series bible.
  * **Chapter Outline**: Add chapters manually or generate/extend a structured chapter outline with POV and Dual-POV tracking.

![Foundation Tab](docs/images/foundation-tab-v2.png)

![Book Settings](docs/images/book-settings-v2.png)

---

### 2. The Drafting Tab & Markdown Import
Write directly in the chapter editor, import an existing manuscript, or use 2-step AI drafting:

* **Import Manuscript (`.md`)**: Drag and drop a Markdown file with `##` chapter headings to create a new novel or replace/append chapters in an existing project.
* **2-Step AI Drafting *(optional)***:
  1. **Pre-Draft Beats Verification**: Review and edit sequential scene beats before generating prose, checked against future chapters and reserved locations.
  2. **Streaming Chapter Prose**: Watch prose stream live with an elapsed timer, and highlight any passage in the editor for targeted inline revisions.
* **Export Anytime**: Download a single chapter or your full manuscript as `.md`, `.doc`, or `.txt`.

![Import Manuscript Modal](docs/images/import-manuscript-dark.png)

---

### 3. The Editing Tab (AI Studio or Local Revision & Stats)

#### AI Editorial Studio *(when AI Editing is enabled)*
Scope your pass to the **Full Manuscript** or a **Single Chapter**, then choose **Create Analysis Report**, **Generate Line-by-Line Edits**, or **Generate Both**:

* Dedicated editorial passes for **Clichés**, **Pacing**, **Dialogue**, **AI-isms**, **Continuity**, **Show vs. Tell**, and more.
* Live elapsed timer with cancel support and configurable timeout (1–15 minutes).
* Review every suggested replacement with rationale and apply edits individually with **Accept & Replace**.

![Editing Tab — Dark Mode](docs/images/editing-tab-dark.png)

| Editing Mode Picker | Line-by-Line Edits Review |
| :---: | :---: |
| ![Editing Tool Picker](docs/images/editing-tool-picker-dark.png) | ![Line-by-Line Edits Review](docs/images/line-edits-review-dark.png) |

![Line-by-Line Edits Applied](docs/images/line-edits-applied-light.png)

#### Local Revision & Stats *(when AI Editing is disabled)*
100% local, instant manuscript analysis with zero AI calls:
* **Overview Metrics**: Total words, paragraphs, estimated reading time, drafted chapter count, and average sentence length.
* **Stats & Pacing**: Sentence-length distribution bar (short / medium / long) and chapter-by-chapter word counts, dialogue %, and one-click jump links back to Drafting.
* **Cross-Chapter Find & Replace**: Case-sensitive and whole-word search with highlighted context snippets, Replace All, and one-click **Undo Replace**.
* **Crutch Words & Echoes**: Customizable filter-word watchlist, top repeated words, and repeated 2-word phrases that click straight into Find & Replace.

---

## Writing Guardrails & Provider Setup

When AI features are enabled, open **Settings** (`Cmd/Ctrl + ,`) to configure:

* **API Keys**: Enter **Google Gemini**, **Anthropic Claude**, **OpenAI**, or **OpenRouter** keys directly in the app (stored locally; `.env` keys work as fallback).
* **Local Models**: Select **Local Inference** and choose the **Ollama (`11434`)** or **LM Studio (`1234`)** preset, then click **Scan Local Models**.
* **Writing Guardrails**: Customize `CRAFT.md` rules, `ANTI-SLOP.md` banned words, and `ANTI-PATTERNS.md` structural bans.
* **Data Management**: Continuous local auto-save plus one-click JSON backup export (`draftsuite_backup_YYYY-MM-DD.json`) and import.

![Settings — API Keys & Engines](docs/images/settings-api-keys.png)
