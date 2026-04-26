import { useEffect, useRef, useCallback } from 'react'
import { useFileStore } from '../stores/fileStore'
import type { FileEntry } from '../types'

function TreeNode({ entry, depth }: { entry: FileEntry; depth: number }) {
  const { expandedPaths, expandedDirs, toggleDir, selectFile, openExternal } = useFileStore()
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const isExpanded = expandedPaths.has(entry.path)
  const children = expandedDirs[entry.path]

  const handleClick = useCallback(() => {
    if (entry.isDirectory) {
      toggleDir(entry.path)
      return
    }
    if (clickTimer.current) {
      clearTimeout(clickTimer.current)
      clickTimer.current = null
      openExternal(entry.path)
    } else {
      clickTimer.current = setTimeout(() => {
        clickTimer.current = null
        selectFile(entry.path)
      }, 200)
    }
  }, [entry.path, entry.isDirectory, toggleDir, selectFile, openExternal])

  const icon = entry.isDirectory ? (isExpanded ? '▾ 📂' : '▸ 📁') : '  📄'

  return (
    <>
      <div
        className="tree-node"
        style={{ paddingLeft: depth * 16 + 8 }}
        onClick={handleClick}
        title={entry.path}
      >
        <span className="tree-icon">{icon}</span>
        <span className="tree-name">{entry.name}</span>
      </div>
      {entry.isDirectory && isExpanded && children && (
        children.map((child) => (
          <TreeNode key={child.path} entry={child} depth={depth + 1} />
        ))
      )}
    </>
  )
}

export function FileTree({ rootPath }: { rootPath: string }) {
  const { rootDir, rootEntries, setRoot } = useFileStore()

  useEffect(() => {
    if (rootPath) {
      setRoot(rootPath)
    }
  }, [rootPath])

  if (!rootEntries || rootDir !== rootPath) {
    return <div className="file-tree-empty">Loading...</div>
  }

  if (rootEntries.length === 0) {
    return <div className="file-tree-empty">Empty directory</div>
  }

  return (
    <div className="file-tree">
      {rootEntries.map((entry) => (
        <TreeNode key={entry.path} entry={entry} depth={0} />
      ))}
    </div>
  )
}
