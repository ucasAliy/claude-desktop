# Claude Desktop

A native macOS desktop client for [Claude Code](https://github.com/anthropics/claude-code) CLI. Provides a GUI interface with chat sessions, file tree browser, syntax-highlighted file viewer, and real-time streaming responses.

![Electron](https://img.shields.io/badge/Electron-31-blue) ![React](https://img.shields.io/badge/React-18-blue) ![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)

## Features

- **Chat Interface** — Multi-session chat with Claude Code, streaming responses with Markdown rendering
- **File Tree Browser** — Browse files in the working directory, auto-refreshes on file changes
- **File Viewer** — Syntax-highlighted file preview (click to preview, double-click to open in system editor)
- **Resizable Split Panes** — Drag to resize file tree and session list in the sidebar
- **Tool Execution Logs** — Detailed tool call information (name, parameters, results) displayed in chat
- **Multi-Session** — Run multiple conversations simultaneously, switch between them without losing state
- **Working Directory** — Change working directory per session, file tree updates automatically

## Prerequisites

### 1. Install Node.js

```bash
# macOS (via Homebrew)
brew install node
```

Requires Node.js 18+.

### 2. Install Claude Code CLI

Claude Desktop requires [Claude Code](https://github.com/anthropics/claude-code) CLI to be installed and authenticated.

```bash
# Install Claude Code
npm install -g @anthropic-ai/claude-code

# Authenticate (opens browser)
claude login
```

Verify it's working:

```bash
claude --version
# Should output something like: 2.1.x (Claude Code)
```

## Installation

### Option A: Download DMG (macOS ARM64)

Download the latest `.dmg` from the [Releases](../../releases) page, open it, and drag the app to Applications.

> **Note**: The app is not code-signed. On first launch, right-click → Open, then click "Open" in the dialog.

### Option B: Build from Source

```bash
# Clone the repo
git clone https://github.com/zhangzhongyi/claude-desktop.git
cd claude-desktop

# Install dependencies
npm install

# Development mode (hot-reload)
npm run dev

# Build production app
npm run build
npx electron-builder --mac
# Output: release/Claude Desktop-1.0.0-arm64.dmg
```

## Usage

1. Launch the app
2. Click the folder icon in the sidebar to select a working directory
3. Start chatting with Claude in the main panel
4. Browse files in the sidebar file tree:
   - **Single click** on a file → preview with syntax highlighting
   - **Double click** → open in system default editor
   - **Click on directory** → expand/collapse
5. Use `+` button to create new chat sessions
6. Drag the divider between file tree and session list to resize

## Tech Stack

- **Electron** — Desktop shell
- **React 18** — UI framework
- **TypeScript** — Type safety
- **Zustand** — State management
- **Vite** — Build tool
- **react-markdown + rehype-highlight** — Markdown rendering with syntax highlighting

## Project Structure

```
claude-desktop/
├── electron/
│   ├── main.ts          # Electron main process, IPC handlers
│   ├── preload.ts       # Context bridge (renderer ↔ main)
│   └── claude.ts        # Claude CLI process manager
├── src/
│   ├── App.tsx          # Root component
│   ├── components/
│   │   ├── Sidebar.tsx      # Split sidebar (file tree + sessions)
│   │   ├── ChatView.tsx     # Chat message list + input
│   │   ├── FileTree.tsx     # Recursive file tree browser
│   │   └── FileViewer.tsx   # Syntax-highlighted file preview
│   ├── stores/
│   │   ├── chatStore.ts     # Chat session state (Zustand)
│   │   └── fileStore.ts     # File browsing state (Zustand)
│   ├── types.ts         # TypeScript interfaces
│   └── styles/
│       └── global.css   # All styles
├── package.json
├── tsconfig.json
├── tsconfig.electron.json
└── vite.config.ts
```

## License

MIT
