import { create } from 'zustand'
import type { Message, Session, SessionMeta } from '../types'

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function generateTitle(content: string): string {
  const trimmed = content.trim().slice(0, 50)
  return trimmed.length < content.trim().length ? trimmed + '...' : trimmed
}

interface SessionCache {
  messages: Message[]
  streamingContent: string
  isStreaming: boolean
}

interface ChatState {
  sessions: SessionMeta[]
  currentSessionId: string | null
  currentCwd: string
  messages: Message[]
  isStreaming: boolean
  streamingContent: string
  activeSessions: Set<string>
  sessionCache: Map<string, SessionCache>

  loadSessions: () => Promise<void>
  createSession: (cwd?: string) => Promise<void>
  switchSession: (id: string) => Promise<void>
  deleteSession: (id: string) => Promise<void>
  sendMessage: (content: string) => Promise<void>
  abortMessage: () => void
  appendStreamChunk: (chunk: string) => void
  changeDirectory: () => Promise<void>
}

export const useChatStore = create<ChatState>((set, get) => ({
  sessions: [],
  currentSessionId: null,
  currentCwd: '~',
  messages: [],
  isStreaming: false,
  streamingContent: '',
  activeSessions: new Set(),
  sessionCache: new Map(),

  loadSessions: async () => {
    const sessions = await window.electronAPI.loadSessions()
    set({ sessions })
    if (sessions.length > 0 && !get().currentSessionId) {
      const first = await window.electronAPI.loadSession(sessions[0].id)
      if (first) {
        set({
          currentSessionId: sessions[0].id,
          messages: first.messages,
          currentCwd: first.cwd || '~',
        })
        // Pre-warm process for the loaded session
        window.electronAPI.warmupSession(sessions[0].id)
      }
    }
  },

  createSession: async (cwd?: string) => {
    const state = get()
    // If currently streaming in the current session, abort it
    if (state.isStreaming && state.currentSessionId) {
      window.electronAPI.abortMessage(state.currentSessionId)
      set({ isStreaming: false, streamingContent: '' })
    }

    const id = generateId()
    const targetCwd = cwd || state.currentCwd
    const session: Session = {
      id,
      title: 'New Chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
      cwd: targetCwd,
    }
    const meta: SessionMeta = {
      id,
      title: session.title,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      messageCount: 0,
      cwd: targetCwd,
    }
    set((s) => ({
      sessions: [meta, ...s.sessions],
      currentSessionId: id,
      messages: [],
      streamingContent: '',
      currentCwd: targetCwd,
    }))
    window.electronAPI.saveSession(session)
    // Pre-warm process for the new session
    window.electronAPI.warmupSession(id)
  },

  switchSession: async (id: string) => {
    const state = get()
    if (id === state.currentSessionId) return

    // Save current session state to cache
    if (state.currentSessionId) {
      const cache = new Map(state.sessionCache)
      cache.set(state.currentSessionId, {
        messages: state.messages,
        streamingContent: state.streamingContent,
        isStreaming: state.isStreaming,
      })
      set({ sessionCache: cache })
    }

    // Check if target session has cached state (e.g. still streaming)
    const cached = get().sessionCache.get(id)
    if (cached) {
      const session = await window.electronAPI.loadSession(id)
      const sessionCwd = session?.cwd || get().currentCwd

      // Use cached messages if streaming, otherwise merge with disk
      // (disk may have been updated by sendMessage completing in background)
      if (cached.isStreaming) {
        set({
          currentSessionId: id,
          messages: cached.messages,
          streamingContent: cached.streamingContent,
          isStreaming: true,
          currentCwd: sessionCwd,
        })
      } else {
        // Streaming finished while away — disk has final state
        const diskSession = await window.electronAPI.loadSession(id)
        const cache = new Map(get().sessionCache)
        cache.delete(id)
        set({
          currentSessionId: id,
          messages: diskSession?.messages ?? cached.messages,
          streamingContent: '',
          isStreaming: false,
          currentCwd: sessionCwd,
          sessionCache: cache,
        })
      }
    } else {
      const session = await window.electronAPI.loadSession(id)
      if (!session) return

      const sessionCwd = session.cwd || get().currentCwd
      set({
        currentSessionId: id,
        messages: session.messages,
        streamingContent: '',
        isStreaming: false,
        currentCwd: sessionCwd,
      })
    }
    // Pre-warm process for the switched-to session
    window.electronAPI.warmupSession(id)
  },

  deleteSession: async (id: string) => {
    await window.electronAPI.deleteSession(id)
    const state = get()
    const remaining = state.sessions.filter((s) => s.id !== id)
    const newState: Partial<ChatState> = { sessions: remaining }

    // Remove from active sessions
    const active = new Set(state.activeSessions)
    active.delete(id)
    newState.activeSessions = active

    // Remove from cache
    const cache = new Map(state.sessionCache)
    cache.delete(id)
    newState.sessionCache = cache

    if (state.currentSessionId === id) {
      if (remaining.length > 0) {
        const session = await window.electronAPI.loadSession(remaining[0].id)
        newState.currentSessionId = remaining[0].id
        newState.messages = session?.messages ?? []
      } else {
        newState.currentSessionId = null
        newState.messages = []
      }
    }
    set(newState)
  },

  changeDirectory: async () => {
    const result = await window.electronAPI.selectDirectory()
    if (!result.success || !result.path) return

    const newCwd = result.path
    set({ currentCwd: newCwd })

    const sessionId = get().currentSessionId
    if (sessionId) {
      const sessions = get().sessions
      set({
        sessions: sessions.map((s) =>
          s.id === sessionId ? { ...s, cwd: newCwd } : s
        ),
      })

      const session = await window.electronAPI.loadSession(sessionId)
      if (session) {
        session.cwd = newCwd
        window.electronAPI.saveSession(session)
      }
    }
  },

  sendMessage: async (content: string) => {
    let sessionId = get().currentSessionId

    if (!sessionId) {
      await get().createSession()
      sessionId = get().currentSessionId!
    }

    const userMessage: Message = {
      id: generateId(),
      role: 'user',
      content,
      timestamp: Date.now(),
    }

    const currentMessages = get().messages
    const messages = [...currentMessages, userMessage]
    set({ messages, isStreaming: true, streamingContent: '' })

    // Track this session as active
    set((s) => ({
      activeSessions: new Set(s.activeSessions).add(sessionId!),
    }))

    if (messages.filter((m) => m.role === 'user').length === 1) {
      const title = generateTitle(content)
      set((state) => ({
        sessions: state.sessions.map((s) =>
          s.id === sessionId ? { ...s, title } : s
        ),
      }))
    }

    const result = await window.electronAPI.sendMessage(sessionId!, content)

    // Remove from active sessions
    set((s) => {
      const active = new Set(s.activeSessions)
      active.delete(sessionId!)
      return { activeSessions: active }
    })

    const isCurrentSession = get().currentSessionId === sessionId

    if (result.success && result.content) {
      const assistantMessage: Message = {
        id: generateId(),
        role: 'assistant',
        content: result.content,
        timestamp: Date.now(),
      }

      const finalMessages = [...messages, assistantMessage]

      if (isCurrentSession) {
        set({ messages: finalMessages, isStreaming: false, streamingContent: '' })
      }

      // Update cache if we're not the current session (user switched away)
      if (!isCurrentSession) {
        set((s) => {
          const cache = new Map(s.sessionCache)
          cache.set(sessionId!, {
            messages: finalMessages,
            streamingContent: '',
            isStreaming: false,
          })
          return { sessionCache: cache }
        })
      }

      // Always save to disk
      const currentSessions = get().sessions
      const meta = currentSessions.find((s) => s.id === sessionId)
      const session: Session = {
        id: sessionId!,
        title: meta?.title ?? 'New Chat',
        createdAt: meta?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        messages: finalMessages,
        cwd: meta?.cwd || get().currentCwd,
        claudeSessionId: result.claudeSessionId,
      }
      window.electronAPI.saveSession(session)

      // Update session meta with claudeSessionId
      if (result.claudeSessionId) {
        set((s) => ({
          sessions: s.sessions.map((sm) =>
            sm.id === sessionId ? { ...sm, claudeSessionId: result.claudeSessionId } : sm
          ),
        }))
      }
    } else {
      const errorMessage: Message = {
        id: generateId(),
        role: 'assistant',
        content: `Error: ${result.error ?? 'Unknown error'}`,
        timestamp: Date.now(),
      }

      const finalMessages = [...messages, errorMessage]

      if (isCurrentSession) {
        set({
          messages: finalMessages,
          isStreaming: false,
          streamingContent: '',
        })
      }

      if (!isCurrentSession) {
        set((s) => {
          const cache = new Map(s.sessionCache)
          cache.set(sessionId!, {
            messages: finalMessages,
            streamingContent: '',
            isStreaming: false,
          })
          return { sessionCache: cache }
        })
      }
    }
  },

  abortMessage: () => {
    const sessionId = get().currentSessionId
    if (sessionId) {
      window.electronAPI.abortMessage(sessionId)
    }
    set({ isStreaming: false, streamingContent: '' })
  },

  appendStreamChunk: (chunk: string) => {
    set((state) => ({ streamingContent: state.streamingContent + chunk }))
  },
}))
