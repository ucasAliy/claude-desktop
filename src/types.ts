export interface FileEntry {
  name: string
  path: string
  isDirectory: boolean
  size: number
  ext: string
}

export interface FileContent {
  content?: string
  ext: string
  size: number
  error?: string
}

export interface Message {
  id: string
  role: 'user' | 'assistant'
  content: string
  timestamp: number
}

export interface Session {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messages: Message[]
  cwd?: string
  claudeSessionId?: string
}

export interface SessionMeta {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
  cwd?: string
  claudeSessionId?: string
}

export interface ElectronAPI {
  sendMessage: (sessionId: string, prompt: string) => Promise<{ success: boolean; content?: string; claudeSessionId?: string; error?: string }>
  abortMessage: (sessionId: string) => Promise<{ success: boolean }>
  warmupSession: (sessionId: string) => Promise<{ success: boolean }>
  getStatus: () => Promise<{ running: boolean; sessionId: string | null }>
  getSlashCommands: () => Promise<string[]>
  selectDirectory: () => Promise<{ success: boolean; path?: string }>
  onStreamChunk: (callback: (sessionId: string, chunk: string) => void) => () => void
  onStatusChange: (callback: (status: { running: boolean }) => void) => () => void
  loadSessions: () => Promise<SessionMeta[]>
  loadSession: (id: string) => Promise<Session | null>
  saveSession: (session: Session) => Promise<{ success: boolean }>
  deleteSession: (id: string) => Promise<{ success: boolean }>
  readDir: (dirPath: string) => Promise<FileEntry[]>
  readFile: (filePath: string) => Promise<FileContent>
  openExternal: (filePath: string) => Promise<void>
  watchDir: (dirPath: string) => Promise<void>
  unwatchDir: (dirPath: string) => Promise<void>
  unwatchAll: () => Promise<void>
  onFsChanged: (callback: (dirPath: string) => void) => () => void
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
