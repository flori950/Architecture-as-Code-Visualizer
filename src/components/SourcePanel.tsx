import { useRef, useState } from 'react';
import { AlertTriangle, CircleAlert, FolderOpen, X } from 'lucide-react';
import CodeEditor from './CodeEditor';
import ExampleList from './ExampleList';
import { FORMAT_LABELS, type Example } from '../data/examples';
import type { ParsedData, ValidationError } from '../types';

export const ACCEPTED_EXTENSIONS = ['.yml', '.yaml', '.json', '.tf'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Tab = 'source' | 'examples';

interface SourcePanelProps {
  source: string;
  filename: string;
  format: ParsedData['format'] | null;
  problems: ValidationError[];
  activeExampleId: string | null;
  onSourceChange: (value: string) => void;
  onFileLoaded: (content: string, filename: string) => void;
  onExample: (example: Example) => void;
  onClear: () => void;
}

const SourcePanel = ({
  source,
  filename,
  format,
  problems,
  activeExampleId,
  onSourceChange,
  onFileLoaded,
  onExample,
  onClear,
}: SourcePanelProps) => {
  const [tab, setTab] = useState<Tab>('source');
  const [dragging, setDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const readFile = async (file: File) => {
    const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(extension)) {
      setFileError(
        `${file.name} is not supported. Use ${ACCEPTED_EXTENSIONS.join(', ')}.`
      );
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setFileError(`${file.name} is larger than 5 MB.`);
      return;
    }
    setFileError(null);
    onFileLoaded(await file.text(), file.name);
    setTab('source');
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const errors = problems.filter(p => p.type === 'error');
  const warnings = problems.filter(p => p.type === 'warning');
  const lines = source ? source.split('\n').length : 0;

  return (
    <section
      aria-label="Source"
      className="relative flex min-h-[420px] flex-col border-line bg-surface lg:min-h-0 lg:border-r"
      onDragEnter={event => {
        event.preventDefault();
        dragDepth.current += 1;
        setDragging(true);
      }}
      onDragOver={event => event.preventDefault()}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-line px-2">
        <div role="tablist" aria-label="Source panel" className="flex h-full">
          {(['source', 'examples'] as const).map(id => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`relative h-full px-3 text-[13px] font-medium transition-colors ${
                tab === id ? 'text-ink' : 'text-ink-3 hover:text-ink-2'
              }`}
            >
              {id === 'source' ? 'Source' : 'Examples'}
              {tab === id && (
                <span className="absolute inset-x-3 -bottom-px h-0.5 bg-accent" />
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <button
            className="icon-btn"
            onClick={() => inputRef.current?.click()}
            title="Open a file (.yml, .yaml, .json, .tf)"
          >
            <FolderOpen size={16} strokeWidth={1.75} />
            <span className="hidden text-[13px] sm:inline">Open file</span>
          </button>
          <button
            className="icon-btn"
            onClick={onClear}
            disabled={!source}
            title="Clear the editor"
            aria-label="Clear the editor"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPTED_EXTENSIONS.join(',')}
            className="sr-only"
            data-testid="file-input"
            onChange={event => {
              const file = event.target.files?.[0];
              if (file) void readFile(file);
              event.target.value = '';
            }}
          />
        </div>
      </div>

      {tab === 'source' ? (
        <CodeEditor
          value={source}
          onChange={onSourceChange}
          problems={problems}
        />
      ) : (
        <ExampleList
          activeId={activeExampleId}
          onSelect={example => {
            onExample(example);
            setTab('source');
          }}
        />
      )}

      {(fileError || problems.length > 0) && tab === 'source' && (
        <ul
          aria-label="Problems"
          className="max-h-40 shrink-0 overflow-auto border-t border-line bg-paper px-4 py-2 text-[13px]"
        >
          {fileError && (
            <li className="flex gap-2 py-1 text-danger">
              <CircleAlert size={15} className="mt-0.5 shrink-0" />
              {fileError}
            </li>
          )}
          {[...errors, ...warnings].map((problem, index) => (
            <li
              key={`${problem.message}-${index}`}
              className={`flex gap-2 py-1 ${problem.type === 'error' ? 'text-danger' : 'text-warn'}`}
            >
              {problem.type === 'error' ? (
                <CircleAlert size={15} className="mt-0.5 shrink-0" />
              ) : (
                <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              )}
              <span>
                {problem.line && (
                  <span className="mr-2 font-mono text-ink-3">
                    L{problem.line}
                  </span>
                )}
                {problem.message}
              </span>
            </li>
          ))}
        </ul>
      )}

      <footer className="flex h-8 shrink-0 items-center justify-between gap-4 border-t border-line px-4 font-mono text-[11px] text-ink-3">
        <span className="truncate">{filename || 'untitled'}</span>
        <span className="flex shrink-0 gap-4">
          {format && <span>{FORMAT_LABELS[format]}</span>}
          <span>
            {lines} {lines === 1 ? 'line' : 'lines'}
          </span>
        </span>
      </footer>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-surface/90">
          <div className="text-center">
            <p className="font-medium text-ink">Drop to open</p>
            <p className="mt-1 font-mono text-xs text-ink-3">
              {ACCEPTED_EXTENSIONS.join('  ')}
            </p>
          </div>
        </div>
      )}
    </section>
  );
};

export default SourcePanel;
