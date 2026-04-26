import { useEffect } from 'react'
import { Sidebar } from './components/Sidebar'
import { ChatView } from './components/ChatView'
import { FileViewer } from './components/FileViewer'
import { useChatStore } from './stores/chatStore'
import { useFileStore } from './stores/fileStore'

export default function App() {
  const { loadSessions, appendStreamChunk } = useChatStore()
  const { selectedFile } = useFileStore()

  useEffect(() => {
    loadSessions()

    const cleanupStream = window.electronAPI.onStreamChunk((sessionId, chunk) => {
      const state = useChatStore.getState()
      if (sessionId === state.currentSessionId) {
        appendStreamChunk(chunk)
      } else {
        // Cache streaming content for background sessions
        const cache = new Map(state.sessionCache)
        const existing = cache.get(sessionId)
        if (existing) {
          cache.set(sessionId, {
            ...existing,
            streamingContent: existing.streamingContent + chunk,
          })
          useChatStore.setState({ sessionCache: cache })
        }
      }
    })

    const cleanupFs = window.electronAPI.onFsChanged((dirPath) => {
      useFileStore.getState().refreshDir(dirPath)
    })

    return () => {
      cleanupStream()
      cleanupFs()
    }
  }, [])

  return (
    <div className="app">
      <Sidebar />
      {selectedFile ? <FileViewer /> : <ChatView />}
    </div>
  )
}
