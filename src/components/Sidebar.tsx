import { useState, useCallback, useRef } from 'react'
import { useChatStore } from '../stores/chatStore'
import { FileTree } from './FileTree'

export function Sidebar() {
  const { sessions, currentSessionId, currentCwd, activeSessions, createSession, switchSession, deleteSession, changeDirectory } =
    useChatStore()

  const [splitHeight, setSplitHeight] = useState(250)
  const dragging = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    dragging.current = true

    const onMouseMove = (e: MouseEvent) => {
      if (!dragging.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const newHeight = e.clientY - rect.top
      setSplitHeight(Math.max(80, Math.min(newHeight, rect.height - 80)))
    }

    const onMouseUp = () => {
      dragging.current = false
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }

    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
  }, [])

  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <h2>Claude Desktop</h2>
        <button className="new-chat-btn" onClick={() => createSession()} title="New Chat">
          +
        </button>
      </div>

      <div className="cwd-bar" onClick={changeDirectory} title="Click to change working directory">
        <span className="cwd-icon">&#128193;</span>
        <span className="cwd-path">{currentCwd}</span>
      </div>

      <div className="sidebar-split" ref={containerRef}>
        <div className="file-tree-pane" style={{ height: splitHeight }}>
          <FileTree rootPath={currentCwd} />
        </div>

        <div className="resize-handle" onMouseDown={onMouseDown} />

        <div className="session-pane">
          <div className="session-list">
            {sessions.map((session) => (
              <div
                key={session.id}
                className={`session-item ${session.id === currentSessionId ? 'active' : ''}`}
                onClick={() => switchSession(session.id)}
              >
                <div className="session-info">
                  <span className="session-title">
                    {activeSessions.has(session.id) && (
                      <span className="session-active-indicator" title="Running">&#9679; </span>
                    )}
                    {session.title}
                  </span>
                  {session.cwd && (
                    <span className="session-cwd">{session.cwd.split('/').pop()}</span>
                  )}
                </div>
                <button
                  className="delete-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    deleteSession(session.id)
                  }}
                  title="Delete"
                >
                  &times;
                </button>
              </div>
            ))}
            {sessions.length === 0 && (
              <div className="empty-hint">No conversations yet</div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
