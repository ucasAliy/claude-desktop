import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  sendMessage: (sessionId: string, prompt: string) =>
    ipcRenderer.invoke('claude:send', sessionId, prompt),
  abortMessage: (sessionId: string) => ipcRenderer.invoke('claude:abort', sessionId),
  warmupSession: (sessionId: string) => ipcRenderer.invoke('claude:warmup', sessionId),
  getStatus: () => ipcRenderer.invoke('claude:status'),
  getSlashCommands: () => ipcRenderer.invoke('claude:slashCommands') as Promise<string[]>,
  selectDirectory: () => ipcRenderer.invoke('claude:selectDirectory') as Promise<{ success: boolean; path?: string }>,
  onStreamChunk: (callback: (sessionId: string, chunk: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, sessionId: string, chunk: string) => callback(sessionId, chunk)
    ipcRenderer.on('claude:stream', handler)
    return () => ipcRenderer.removeListener('claude:stream', handler)
  },
  onStatusChange: (callback: (status: { running: boolean }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, status: { running: boolean }) => callback(status)
    ipcRenderer.on('claude:status', handler)
    return () => ipcRenderer.removeListener('claude:status', handler)
  },

  // History
  loadSessions: () => ipcRenderer.invoke('history:loadSessions'),
  loadSession: (id: string) => ipcRenderer.invoke('history:loadSession', id),
  saveSession: (session: any) => ipcRenderer.invoke('history:saveSession', session),
  deleteSession: (id: string) => ipcRenderer.invoke('history:deleteSession', id),

  // File system
  readDir: (dirPath: string) => ipcRenderer.invoke('fs:readDir', dirPath),
  readFile: (filePath: string) => ipcRenderer.invoke('fs:readFile', filePath),
  openExternal: (filePath: string) => ipcRenderer.invoke('fs:openExternal', filePath),
  watchDir: (dirPath: string) => ipcRenderer.invoke('fs:watch', dirPath),
  unwatchDir: (dirPath: string) => ipcRenderer.invoke('fs:unwatch', dirPath),
  unwatchAll: () => ipcRenderer.invoke('fs:unwatchAll'),
  onFsChanged: (callback: (dirPath: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, dirPath: string) => callback(dirPath)
    ipcRenderer.on('fs:changed', handler)
    return () => ipcRenderer.removeListener('fs:changed', handler)
  },
})
