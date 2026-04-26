import { useState, useRef, useEffect } from 'react'
import { useChatStore } from '../stores/chatStore'

export function InputBox() {
  const [input, setInput] = useState('')
  const [commands, setCommands] = useState<string[]>([])
  const [showHints, setShowHints] = useState(false)
  const [filteredCmds, setFilteredCmds] = useState<string[]>([])
  const [selectedIndex, setSelectedIndex] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const { sendMessage, abortMessage, isStreaming } = useChatStore()

  useEffect(() => {
    textareaRef.current?.focus()
    window.electronAPI.getSlashCommands().then((cmds) => {
      if (cmds?.length) setCommands(cmds)
    })
  }, [])

  useEffect(() => {
    if (input.startsWith('/')) {
      const query = input.slice(1).toLowerCase()
      const matches = commands.filter((c) => c.toLowerCase().startsWith(query))
      setFilteredCmds(matches)
      setShowHints(matches.length > 0)
      setSelectedIndex(0)
    } else {
      setShowHints(false)
    }
  }, [input, commands])

  const handleSubmit = () => {
    const trimmed = input.trim()
    if (!trimmed || isStreaming) return
    setInput('')
    setShowHints(false)
    sendMessage(trimmed)
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
    }
  }

  const selectCommand = (cmd: string) => {
    setInput('/' + cmd)
    setShowHints(false)
    textareaRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return

    if (showHints) {
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelectedIndex((i) => (i > 0 ? i - 1 : filteredCmds.length - 1))
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelectedIndex((i) => (i < filteredCmds.length - 1 ? i + 1 : 0))
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        if (filteredCmds[selectedIndex]) {
          const cmd = filteredCmds[selectedIndex]
          if (e.key === 'Tab') {
            selectCommand(cmd)
          } else {
            // Enter: directly send the command
            setInput('')
            setShowHints(false)
            sendMessage('/' + cmd)
          }
        }
        return
      }
      if (e.key === 'Escape') {
        setShowHints(false)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const handleInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value)
    const el = e.target
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 200) + 'px'
  }

  return (
    <div className="input-box">
      <div className="input-wrapper">
        {showHints && (
          <div className="slash-hints">
            {filteredCmds.map((cmd, i) => (
              <div
                key={cmd}
                className={`slash-hint-item ${i === selectedIndex ? 'selected' : ''}`}
                onClick={() => {
                  setInput('')
                  setShowHints(false)
                  sendMessage('/' + cmd)
                }}
                onMouseEnter={() => setSelectedIndex(i)}
              >
                <span className="slash-hint-cmd">/{cmd}</span>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={handleInput}
          onKeyDown={handleKeyDown}
          placeholder="Send a message... (type / for commands)"
          rows={1}
          disabled={isStreaming}
        />
        {isStreaming ? (
          <button className="send-btn abort-btn" onClick={abortMessage} title="Stop">
            &#9632;
          </button>
        ) : (
          <button
            className="send-btn"
            onClick={handleSubmit}
            disabled={!input.trim()}
            title="Send"
          >
            &#9654;
          </button>
        )}
      </div>
    </div>
  )
}
