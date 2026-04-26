import { useEffect, useRef } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { useChatStore } from '../stores/chatStore'
import { MessageBubble } from './MessageBubble'
import { InputBox } from './InputBox'

export function ChatView() {
  const { messages, isStreaming, streamingContent, currentSessionId } = useChatStore()
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent])

  if (!currentSessionId) {
    return (
      <div className="chat-view">
        <div className="empty-state">
          <h1>Claude Desktop</h1>
          <p>Start a new conversation to begin</p>
        </div>
        <InputBox />
      </div>
    )
  }

  return (
    <div className="chat-view">
      <div className="messages-container">
        {messages.map((msg) => (
          <MessageBubble key={msg.id} message={msg} />
        ))}
        {isStreaming && streamingContent && (
          <div className="message message-assistant">
            <div className="message-avatar">C</div>
            <div className="message-content">
              <ReactMarkdown
                rehypePlugins={[rehypeHighlight]}
                remarkPlugins={[remarkGfm]}
              >
                {streamingContent}
              </ReactMarkdown>
            </div>
          </div>
        )}
        {isStreaming && !streamingContent && (
          <div className="message message-assistant">
            <div className="message-avatar">C</div>
            <div className="message-content">
              <div className="typing-indicator">
                <span></span><span></span><span></span>
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>
      <InputBox />
    </div>
  )
}
