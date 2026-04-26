import { create } from 'zustand'
import type { FileEntry } from '../types'

interface SelectedFile {
  path: string
  content: string
  ext: string
}

interface FileState {
  rootDir: string
  rootEntries: FileEntry[]
  expandedDirs: Record<string, FileEntry[]>
  expandedPaths: Set<string>
  selectedFile: SelectedFile | null

  setRoot: (cwd: string) => Promise<void>
  toggleDir: (dirPath: string) => Promise<void>
  refreshDir: (dirPath: string) => Promise<void>
  selectFile: (filePath: string) => Promise<void>
  openExternal: (filePath: string) => void
  closeFile: () => void
}

export const useFileStore = create<FileState>((set, get) => ({
  rootDir: '',
  rootEntries: [],
  expandedDirs: {},
  expandedPaths: new Set(),
  selectedFile: null,

  setRoot: async (cwd: string) => {
    // Unwatch all previous dirs
    window.electronAPI.unwatchAll()

    const entries = await window.electronAPI.readDir(cwd)

    // Watch the root dir
    window.electronAPI.watchDir(cwd)

    set({
      rootDir: cwd,
      rootEntries: entries,
      expandedDirs: { [cwd]: entries },
      expandedPaths: new Set([cwd]),
      selectedFile: null,
    })
  },

  toggleDir: async (dirPath: string) => {
    const { expandedPaths, expandedDirs } = get()
    const newPaths = new Set(expandedPaths)

    if (newPaths.has(dirPath)) {
      newPaths.delete(dirPath)
      window.electronAPI.unwatchDir(dirPath)
      set({ expandedPaths: newPaths })
    } else {
      if (!expandedDirs[dirPath]) {
        const entries = await window.electronAPI.readDir(dirPath)
        window.electronAPI.watchDir(dirPath)
        set((s) => ({
          expandedDirs: { ...s.expandedDirs, [dirPath]: entries },
          expandedPaths: new Set(s.expandedPaths).add(dirPath),
        }))
      } else {
        newPaths.add(dirPath)
        window.electronAPI.watchDir(dirPath)
        set({ expandedPaths: newPaths })
      }
    }
  },

  refreshDir: async (dirPath: string) => {
    const { expandedPaths, rootDir } = get()
    if (!expandedPaths.has(dirPath)) return

    const entries = await window.electronAPI.readDir(dirPath)
    set((s) => {
      const newState: Partial<FileState> = {
        expandedDirs: { ...s.expandedDirs, [dirPath]: entries },
      }
      if (dirPath === rootDir) {
        newState.rootEntries = entries
      }
      return newState
    })
  },

  selectFile: async (filePath: string) => {
    const result = await window.electronAPI.readFile(filePath)
    if (result.error) {
      set({
        selectedFile: {
          path: filePath,
          content: `Error: ${result.error}`,
          ext: result.ext,
        },
      })
    } else {
      set({
        selectedFile: {
          path: filePath,
          content: result.content || '',
          ext: result.ext,
        },
      })
    }
  },

  openExternal: (filePath: string) => {
    window.electronAPI.openExternal(filePath)
  },

  closeFile: () => {
    set({ selectedFile: null })
  },
}))
