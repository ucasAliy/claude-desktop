import { spawn, ChildProcess } from 'child_process'
import { EventEmitter } from 'events'
import fs from 'fs'
import path from 'path'

const CLAUDE_PATH = resolveClaudePath()
const ENV = buildEnv()

function resolveClaudePath(): string {
  const home = process.env.HOME || ''
  const candidates = [
    path.join(home, '.local/bin/claude'),
    '/usr/local/bin/claude',
    '/opt/homebrew/bin/claude',
    path.join(home, '.npm-global/bin/claude'),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return 'claude'
}

function buildEnv(): Record<string, string> {
  const env = { ...process.env } as Record<string, string>
  const home = process.env.HOME || ''
  const extraPaths = [
    path.join(home, '.local/bin'),
    '/usr/local/bin',
    '/opt/homebrew/bin',
  ]
  const currentPath = env.PATH || ''
  const missing = extraPaths.filter((p) => !currentPath.includes(p))
  if (missing.length > 0) {
    env.PATH = missing.join(':') + ':' + currentPath
  }
  return env
}

export interface StreamEvent {
  type: string
  subtype?: string
  session_id?: string
  slash_commands?: string[]
  message?: {
    role?: string
    content?: Array<{ type: string; text?: string; name?: string; input?: any }>
  }
  result?: string
  is_error?: boolean
  [key: string]: any
}

type MessageCallback = (event: {
  type: 'text' | 'result' | 'error' | 'tool'
  content: string
  claudeSessionId?: string
}) => void

// --- SessionProcess: manages a single Claude CLI subprocess ---

export class SessionProcess extends EventEmitter {
  private process: ChildProcess | null = null
  private buffer: string = ''
  private currentCallback: MessageCallback | null = null
  private claudeSessionId: string | null = null
  private ready: boolean = false
  private _slashCommands: string[] = []
  private startResolve: (() => void) | null = null
  private startReject: ((err: Error) => void) | null = null
  private abortTimer: ReturnType<typeof setTimeout> | null = null
  private spawnTime: number = 0

  readonly cwd: string
  uiSessionId: string
  private resumeId: string | null

  lastUsed: number = Date.now()

  constructor(uiSessionId: string, cwd: string, resumeId: string | null) {
    super()
    this.uiSessionId = uiSessionId
    this.cwd = cwd
    this.resumeId = resumeId
  }

  get isRunning(): boolean {
    return this.process !== null && this.ready
  }

  get isBusy(): boolean {
    return this.currentCallback !== null
  }

  get sessionId(): string | null {
    return this.claudeSessionId
  }

  get slashCommands(): string[] {
    return this._slashCommands
  }

  async spawn(): Promise<void> {
    if (this.process) {
      this.process.removeAllListeners()
      this.process.kill('SIGTERM')
      this.process = null
    }

    this.ready = false
    this.buffer = ''
    this.currentCallback = null
    this.startResolve = null
    this.startReject = null

    return new Promise<void>((resolve, reject) => {
      this.startResolve = resolve
      this.startReject = reject

      const args = ['--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose']
      if (this.resumeId) {
        args.push('--resume', this.resumeId)
      }

      const proc = spawn(CLAUDE_PATH, args, {
        env: ENV,
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: this.cwd,
      })

      this.process = proc
      const spawnTime = Date.now()
      this.spawnTime = spawnTime
      console.log(`[session:${this.uiSessionId}] Spawned PID: ${proc.pid}${this.resumeId ? ` (resume: ${this.resumeId})` : ''}`)

      proc.stdout?.on('data', (data: Buffer) => {
        this.handleStdout(data.toString())
      })

      proc.stderr?.on('data', (data: Buffer) => {
        console.error(`[session:${this.uiSessionId} stderr]`, data.toString().trim())
      })

      proc.on('close', (code, signal) => {
        console.log(`[session:${this.uiSessionId}] Closed, code: ${code}, signal: ${signal}`)
        if (this.process === proc) {
          this.process = null
          const wasReady = this.ready
          this.ready = false

          if (this.startResolve) {
            this.startResolve = null
            this.startReject = null
            reject(new Error(`Claude exited during startup (code: ${code})`))
          }

          if (this.currentCallback) {
            this.currentCallback({ type: 'error', content: 'Process exited unexpectedly.' })
            this.currentCallback = null
          }

          if (wasReady) {
            this.emit('closed', code)
          }
        }
      })

      proc.on('error', (err) => {
        console.error(`[session:${this.uiSessionId}] Process error:`, err)
        if (this.process === proc) {
          this.process = null
          this.ready = false
        }
        if (this.startResolve) {
          this.startResolve = null
          this.startReject = null
          reject(err)
        }
      })

      // CLI in stream-json mode only outputs init after receiving the first message,
      // so mark ready as soon as the process has spawned successfully.
      setTimeout(() => {
        if (this.process === proc && this.startResolve) {
          this.ready = true
          const r = this.startResolve
          this.startResolve = null
          this.startReject = null
          r()
        }
      }, 500)
    })
  }

  private handleStdout(raw: string) {
    this.buffer += raw
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() || ''

    for (const line of lines) {
      if (!line.trim()) continue
      try {
        const event: StreamEvent = JSON.parse(line)
        this.processEvent(event)
      } catch {
        console.warn(`[session:${this.uiSessionId}] Parse error:`, line.substring(0, 100))
      }
    }
  }

  private processEvent(event: StreamEvent) {
    if (event.session_id) {
      this.claudeSessionId = event.session_id
    }

    if (event.type === 'system' && event.subtype === 'init') {
      if (event.slash_commands) {
        this._slashCommands = event.slash_commands
      }
      console.log(`[session:${this.uiSessionId}] Init received in ${Date.now() - this.spawnTime}ms, claude session: ${this.claudeSessionId}`)
      this.ready = true
      if (this.startResolve) {
        const r = this.startResolve
        this.startResolve = null
        this.startReject = null
        r()
      }
      return
    }

    if (event.type === 'assistant' && event.message?.content) {
      if (!this.currentCallback) return
      for (const block of event.message.content) {
        if (block.type === 'text' && block.text) {
          this.currentCallback?.({
            type: 'text',
            content: block.text,
            claudeSessionId: this.claudeSessionId || undefined,
          })
        } else if (block.type === 'tool_use') {
          let detail = `**🔧 ${block.name}**`
          if (block.input) {
            const input = block.input as Record<string, any>
            const summary = Object.entries(input)
              .map(([k, v]) => {
                const str = typeof v === 'string' ? v : JSON.stringify(v)
                return `  \`${k}\`: ${str.length > 80 ? str.substring(0, 80) + '...' : str}`
              })
              .join('\n')
            if (summary) detail += '\n' + summary
          }
          this.currentCallback?.({
            type: 'tool',
            content: detail,
            claudeSessionId: this.claudeSessionId || undefined,
          })
        }
      }
      return
    }

    // Tool results from CLI
    if (event.type === 'user' && event.message?.content) {
      if (!this.currentCallback) return
      for (const block of event.message.content as any[]) {
        if (block.type === 'tool_result' && block.content) {
          const text = typeof block.content === 'string'
            ? block.content
            : JSON.stringify(block.content)
          const truncated = text.length > 300 ? text.substring(0, 300) + '...' : text
          this.currentCallback?.({
            type: 'tool',
            content: `> ✅ Result:\n> ${truncated.split('\n').join('\n> ')}`,
            claudeSessionId: this.claudeSessionId || undefined,
          })
        }
      }
      return
    }

    if (event.type === 'result') {
      if (this.currentCallback) {
        this.currentCallback({
          type: event.is_error ? 'error' : 'result',
          content: event.result || '',
          claudeSessionId: event.session_id || this.claudeSessionId || undefined,
        })
      }
      this.currentCallback = null
      return
    }
  }

  async sendMessage(prompt: string, callback: MessageCallback): Promise<void> {
    this.lastUsed = Date.now()
    const sendStart = Date.now()

    if (!this.ready || !this.process?.stdin) {
      console.log(`[session:${this.uiSessionId}] Waiting for process ready...`)
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 500))
        if (this.ready && this.process?.stdin) break
      }
      console.log(`[session:${this.uiSessionId}] Wait done after ${Date.now() - sendStart}ms, ready=${this.ready}`)
    }

    if (!this.process?.stdin || !this.ready) {
      callback({ type: 'error', content: 'Claude process failed to start. Please try again.' })
      return
    }

    if (this.currentCallback) {
      this.currentCallback({ type: 'error', content: 'Message aborted: new message sent.' })
      this.currentCallback = null
    }

    this.currentCallback = callback

    const msg = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: prompt },
    })

    console.log(`[session:${this.uiSessionId}] Sending: ${prompt.substring(0, 50)}`)
    this.process.stdin.write(msg + '\n')
  }

  abort(): void {
    if (!this.currentCallback) return

    console.log(`[session:${this.uiSessionId}] Aborting current message`)

    // Send SIGINT for graceful cancel
    if (this.process) {
      this.process.kill('SIGINT')
    }

    // 3s timeout: escalate to SIGTERM + restart with --resume
    this.abortTimer = setTimeout(() => {
      if (this.currentCallback && this.process) {
        console.log(`[session:${this.uiSessionId}] Abort timeout, killing and will resume`)
        this.currentCallback({ type: 'error', content: 'Message aborted.' })
        this.currentCallback = null
        this.process.removeAllListeners()
        this.process.kill('SIGTERM')
        this.process = null
        this.ready = false
        // Set resumeId so next spawn resumes
        if (this.claudeSessionId) {
          this.resumeId = this.claudeSessionId
        }
        this.emit('closed', null)
      }
    }, 3000)
  }

  kill(): void {
    if (this.abortTimer) {
      clearTimeout(this.abortTimer)
      this.abortTimer = null
    }
    if (this.currentCallback) {
      this.currentCallback({ type: 'error', content: 'Session terminated.' })
      this.currentCallback = null
    }
    if (this.process) {
      this.process.removeAllListeners()
      this.process.kill('SIGTERM')
      this.process = null
      this.ready = false
    }
  }
}

// --- SessionProcessManager: manages pool of SessionProcess instances ---

const MAX_CONCURRENT = 5

export class SessionProcessManager {
  private sessions = new Map<string, SessionProcess>()
  private cachedSlashCommands: string[] = []
  private standbyProc: SessionProcess | null = null
  private standbySpawning: Promise<void> | null = null

  /** Pre-spawn a standby process so the first session is instant */
  preWarm(cwd: string): void {
    if (this.standbyProc || this.standbySpawning) return
    const standby = new SessionProcess('__standby__', cwd, null)
    this.standbyProc = standby
    console.log(`[manager] Pre-warming standby process (cwd: ${cwd})`)
    this.standbySpawning = standby.spawn().then(() => {
      console.log(`[manager] Standby process ready`)
      if (standby.slashCommands.length > 0) {
        this.cachedSlashCommands = standby.slashCommands
      }
    }).catch((err) => {
      console.warn(`[manager] Standby warmup failed:`, err.message)
      this.standbyProc = null
    }).finally(() => {
      this.standbySpawning = null
    })
  }

  async getOrSpawn(uiSessionId: string, cwd: string, claudeSessionId?: string | null): Promise<SessionProcess> {
    let proc = this.sessions.get(uiSessionId)

    // If process exists but cwd changed, kill and recreate
    if (proc && proc.cwd !== cwd) {
      console.log(`[manager] cwd changed for ${uiSessionId}, recreating process`)
      proc.kill()
      this.sessions.delete(uiSessionId)
      proc = undefined
    }

    if (proc) {
      // Respawn if dead
      if (!proc.isRunning) {
        await proc.spawn()
        if (proc.slashCommands.length > 0) {
          this.cachedSlashCommands = proc.slashCommands
        }
      }
      return proc
    }

    // Try to claim the standby process for new sessions (no resume needed)
    if (!claudeSessionId && this.standbyProc && this.standbyProc.cwd === cwd) {
      if (this.standbySpawning) await this.standbySpawning
      if (this.standbyProc && this.standbyProc.isRunning) {
        proc = this.standbyProc
        this.standbyProc = null
        // Re-assign the uiSessionId internally
        ;(proc as any).uiSessionId = uiSessionId
        this.sessions.set(uiSessionId, proc)
        console.log(`[manager] Reused standby process for ${uiSessionId}`)
        proc.on('closed', () => {
          console.log(`[manager] Process for ${uiSessionId} closed`)
        })
        return proc
      }
    }

    // Evict if pool full
    if (this.sessions.size >= MAX_CONCURRENT) {
      this.evictOne()
    }

    proc = new SessionProcess(uiSessionId, cwd, claudeSessionId || null)
    this.sessions.set(uiSessionId, proc)

    proc.on('closed', () => {
      // Don't remove from map — allow respawn on next sendMessage
      console.log(`[manager] Process for ${uiSessionId} closed`)
    })

    await proc.spawn()
    if (proc.slashCommands.length > 0) {
      this.cachedSlashCommands = proc.slashCommands
    }

    return proc
  }

  async sendMessage(
    uiSessionId: string,
    prompt: string,
    cwd: string,
    claudeSessionId: string | null | undefined,
    callback: MessageCallback
  ): Promise<void> {
    const proc = await this.getOrSpawn(uiSessionId, cwd, claudeSessionId)
    await proc.sendMessage(prompt, callback)
  }

  abort(uiSessionId: string): void {
    const proc = this.sessions.get(uiSessionId)
    if (proc) {
      proc.abort()
    }
  }

  killSession(uiSessionId: string): void {
    const proc = this.sessions.get(uiSessionId)
    if (proc) {
      proc.kill()
      this.sessions.delete(uiSessionId)
    }
  }

  /** Pre-spawn a process so it's ready when the user sends the first message */
  warmup(uiSessionId: string, cwd: string, claudeSessionId?: string | null): void {
    this.getOrSpawn(uiSessionId, cwd, claudeSessionId).catch((err) => {
      console.warn(`[manager] Warmup failed for ${uiSessionId}:`, err.message)
    })
  }

  getSlashCommands(): string[] {
    return this.cachedSlashCommands
  }

  stopAll(): void {
    if (this.standbyProc) {
      this.standbyProc.kill()
      this.standbyProc = null
    }
    for (const [id, proc] of this.sessions) {
      console.log(`[manager] Stopping ${id}`)
      proc.kill()
    }
    this.sessions.clear()
  }

  private evictOne(): void {
    let oldest: SessionProcess | null = null
    let oldestId: string | null = null

    for (const [id, proc] of this.sessions) {
      if (proc.isBusy) continue
      if (!oldest || proc.lastUsed < oldest.lastUsed) {
        oldest = proc
        oldestId = id
      }
    }

    if (oldest && oldestId) {
      console.log(`[manager] Evicting idle session ${oldestId}`)
      oldest.kill()
      this.sessions.delete(oldestId)
    }
  }
}
