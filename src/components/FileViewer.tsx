import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import { useFileStore } from '../stores/fileStore'

const EXT_TO_LANG: Record<string, string> = {
  '.ts': 'typescript', '.tsx': 'typescript', '.js': 'javascript', '.jsx': 'javascript',
  '.py': 'python', '.rs': 'rust', '.go': 'go', '.java': 'java',
  '.c': 'c', '.cpp': 'cpp', '.h': 'c', '.hpp': 'cpp',
  '.css': 'css', '.scss': 'scss', '.html': 'html',
  '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml', '.toml': 'toml',
  '.sh': 'bash', '.bash': 'bash', '.zsh': 'bash',
  '.sql': 'sql', '.rb': 'ruby', '.php': 'php', '.swift': 'swift',
  '.kt': 'kotlin', '.lua': 'lua', '.r': 'r',
  '.xml': 'xml', '.svg': 'xml',
}

export function FileViewer() {
  const { selectedFile, closeFile, openExternal } = useFileStore()

  if (!selectedFile) return null

  const fileName = selectedFile.path.split('/').pop() || ''
  const isMarkdown = selectedFile.ext === '.md' || selectedFile.ext === '.mdx'
  const isError = selectedFile.content.startsWith('Error: ')

  const lang = EXT_TO_LANG[selectedFile.ext] || ''
  const markdown = isError
    ? selectedFile.content
    : isMarkdown
      ? selectedFile.content
      : `\`\`\`${lang}\n${selectedFile.content}\n\`\`\``

  return (
    <div className="file-viewer">
      <div className="file-viewer-header">
        <span className="file-viewer-name" title={selectedFile.path}>{fileName}</span>
        <div className="file-viewer-actions">
          <button
            className="file-viewer-btn"
            onClick={() => openExternal(selectedFile.path)}
            title="Open in editor"
          >
            Open
          </button>
          <button className="file-viewer-btn" onClick={closeFile} title="Close">
            &times;
          </button>
        </div>
      </div>
      <div className="file-viewer-body">
        <ReactMarkdown rehypePlugins={[rehypeHighlight]}>
          {markdown}
        </ReactMarkdown>
      </div>
    </div>
  )
}
