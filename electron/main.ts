import { app, BrowserWindow, ipcMain, dialog, shell } from 'electron'
import path from 'path'
import fs from 'fs'
import { SessionProcessManager } from './claude'

const HISTORY_DIR = path.join(app.getPath('home'), '.claude-desktop', 'history')
const INDEX_FILE = path.join(HISTORY_DIR, 'index.json')

function ensureHistoryDir() {
  if (!fs.existsSync(HISTORY_DIR)) {
    fs.mkdirSync(HISTORY_DIR, { recursive: true })
  }
  if (!fs.existsSync(INDEX_FILE)) {
    fs.writeFileSync(INDEX_FILE, '[]', 'utf-8')
  }
}

let mainWindow: BrowserWindow | null = null
let isQuitting = false
const manager = new SessionProcessManager()

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#2b2b2b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

// Helper: load session metadata from disk to get cwd and claudeSessionId
function loadSessionMeta(sessionId: string): { cwd: string; claudeSessionId?: string } {
  const filePath = path.join(HISTORY_DIR, `${sessionId}.json`)
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
    return {
      cwd: data.cwd || process.env.HOME || '/',
      claudeSessionId: data.claudeSessionId,
    }
  } catch {
    return { cwd: process.env.HOME || '/' }
  }
}

app.whenReady().then(async () => {
  ensureHistoryDir()
  createWindow()

  // Pre-warm a standby Claude process for fast first response
  const defaultCwd = process.env.HOME || '/'
  manager.preWarm(defaultCwd)

  app.on('before-quit', () => {
    isQuitting = true
    manager.stopAll()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    manager.stopAll()
    app.quit()
  }
})

// Claude IPC handlers

ipcMain.handle('claude:send', (_event, sessionId: string, prompt: string) => {
  const meta = loadSessionMeta(sessionId)

  return new Promise((resolve) => {
    const toolLogs: string[] = []

    manager.sendMessage(sessionId, prompt, meta.cwd, meta.claudeSessionId, (event) => {
      switch (event.type) {
        case 'text':
          mainWindow?.webContents.send('claude:stream', sessionId, event.content)
          break
        case 'tool':
          toolLogs.push(event.content)
          mainWindow?.webContents.send('claude:stream', sessionId, `\n${event.content}\n`)
          break
        case 'result': {
          // Combine tool logs with final result so they persist in message history
          let finalContent = event.content || ''
          if (toolLogs.length > 0) {
            const logsSection = '#### Execution Process\n\n'
              + toolLogs.join('\n\n')
              + '\n\n---\n\n'
            finalContent = logsSection + finalContent
          }
          resolve({
            success: true,
            content: finalContent,
            claudeSessionId: event.claudeSessionId,
          })
          break
        }
        case 'error':
          resolve({
            success: false,
            error: event.content || 'Claude process error',
          })
          break
      }
    }).catch((err) => {
      resolve({
        success: false,
        error: err?.message || 'Failed to start Claude process',
      })
    })
  })
})

ipcMain.handle('claude:abort', (_event, sessionId: string) => {
  manager.abort(sessionId)
  return { success: true }
})

ipcMain.handle('claude:warmup', (_event, sessionId: string) => {
  const meta = loadSessionMeta(sessionId)
  manager.warmup(sessionId, meta.cwd, meta.claudeSessionId)
  return { success: true }
})

ipcMain.handle('claude:status', () => {
  return { running: true, sessionId: null }
})

ipcMain.handle('claude:slashCommands', () => {
  return manager.getSlashCommands()
})

ipcMain.handle('claude:selectDirectory', async () => {
  if (!mainWindow) return { success: false }
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Working Directory',
  })
  if (result.canceled || result.filePaths.length === 0) {
    return { success: false }
  }
  return { success: true, path: result.filePaths[0] }
})

// File system IPC handlers
const watchers = new Map<string, fs.FSWatcher>()

ipcMain.handle('fs:watch', (_event, dirPath: string) => {
  if (watchers.has(dirPath)) return
  try {
    const watcher = fs.watch(dirPath, { persistent: false }, () => {
      mainWindow?.webContents.send('fs:changed', dirPath)
    })
    watcher.on('error', () => {
      watcher.close()
      watchers.delete(dirPath)
    })
    watchers.set(dirPath, watcher)
  } catch {}
})

ipcMain.handle('fs:unwatch', (_event, dirPath: string) => {
  const watcher = watchers.get(dirPath)
  if (watcher) {
    watcher.close()
    watchers.delete(dirPath)
  }
})

ipcMain.handle('fs:unwatchAll', () => {
  for (const [, watcher] of watchers) watcher.close()
  watchers.clear()
})

ipcMain.handle('fs:readDir', (_event, dirPath: string) => {
  try {
    if (dirPath === '~') dirPath = app.getPath('home')
    const entries = fs.readdirSync(dirPath, { withFileTypes: true })
    const filtered = entries.filter(e => !e.name.startsWith('.') && e.name !== 'node_modules')
    const mapped = filtered.map(e => {
      const fullPath = path.join(dirPath, e.name)
      const isDir = e.isDirectory()
      let size = 0
      try { if (!isDir) size = fs.statSync(fullPath).size } catch {}
      return {
        name: e.name,
        path: fullPath,
        isDirectory: isDir,
        size,
        ext: isDir ? '' : path.extname(e.name).toLowerCase(),
      }
    })
    mapped.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return mapped
  } catch {
    return []
  }
})

ipcMain.handle('fs:readFile', (_event, filePath: string) => {
  try {
    const stat = fs.statSync(filePath)
    const ext = path.extname(filePath).toLowerCase()
    if (stat.size > 1024 * 1024) {
      return { ext, size: stat.size, error: 'File too large (>1MB)' }
    }
    const content = fs.readFileSync(filePath, 'utf-8')
    return { content, ext, size: stat.size }
  } catch (err: any) {
    return { ext: path.extname(filePath).toLowerCase(), size: 0, error: err.message }
  }
})

ipcMain.handle('fs:openExternal', (_event, filePath: string) => {
  shell.openPath(filePath)
})

// History IPC handlers
ipcMain.handle('history:loadSessions', () => {
  ensureHistoryDir()
  try {
    const data = fs.readFileSync(INDEX_FILE, 'utf-8')
    return JSON.parse(data)
  } catch {
    return []
  }
})

ipcMain.handle('history:loadSession', (_event, id: string) => {
  const filePath = path.join(HISTORY_DIR, `${id}.json`)
  try {
    const data = fs.readFileSync(filePath, 'utf-8')
    return JSON.parse(data)
  } catch {
    return null
  }
})

ipcMain.handle('history:saveSession', (_event, session: any) => {
  ensureHistoryDir()

  const filePath = path.join(HISTORY_DIR, `${session.id}.json`)
  fs.writeFileSync(filePath, JSON.stringify(session, null, 2), 'utf-8')

  let index: any[] = []
  try {
    index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf-8'))
  } catch {}

  const existing = index.findIndex((s: any) => s.id === session.id)
  const meta = {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    updatedAt: Date.now(),
    messageCount: session.messages.length,
    cwd: session.cwd,
    claudeSessionId: session.claudeSessionId,
  }

  if (existing >= 0) {
    index[existing] = meta
  } else {
    index.unshift(meta)
  }

  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8')
  return { success: true }
})

ipcMain.handle('history:deleteSession', (_event, id: string) => {
  ensureHistoryDir()

  // Kill the process for this session
  manager.killSession(id)

  const filePath = path.join(HISTORY_DIR, `${id}.json`)
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath)
  }

  let index: any[] = []
  try {
    index = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf-8'))
  } catch {}

  index = index.filter((s: any) => s.id !== id)
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8')
  return { success: true }
})
