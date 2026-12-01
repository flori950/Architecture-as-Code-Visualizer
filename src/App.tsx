import { useCallback, useEffect, useMemo, useState } from 'react';
import Header from './components/Header';
import SourcePanel from './components/SourcePanel';
import DiagramPanel from './components/DiagramPanel';
import { examples, FORMAT_LABELS, type Example } from './data/examples';
import { useColorScheme } from './hooks/useColorScheme';
import { parseContent } from './utils/yamlParser';
import { generateMermaidDiagram } from './utils/mermaidGenerator';
import { baseFilename } from './utils/exportUtils';
import { isDiagramStyle, type DiagramStyle } from './utils/diagramStyles';
import type { ParsedData, ValidationError } from './types';

const STYLE_KEY = 'aac-diagram-style';

interface Analysis {
  format: ParsedData['format'] | null;
  mermaidCode: string;
  error: string | null;
  problems: ValidationError[];
}

const EMPTY: Analysis = {
  format: null,
  mermaidCode: '',
  error: null,
  problems: [],
};

/** Parse → validate → generate. Pure, so it can run during render. */
const analyse = (source: string): Analysis => {
  if (!source.trim()) return EMPTY;
  const parsed = parseContent(source);
  if (!parsed.success || !parsed.data) {
    return {
      format: null,
      mermaidCode: '',
      error: parsed.error ?? 'The configuration could not be read.',
      problems: parsed.validationErrors ?? [],
    };
  }
  const diagram = generateMermaidDiagram(parsed.data);
  return {
    format: parsed.data.format,
    mermaidCode: diagram.success ? (diagram.mermaidCode ?? '') : '',
    error: diagram.success
      ? null
      : (diagram.error ?? 'No diagram could be generated.'),
    problems: parsed.validationErrors ?? [],
  };
};

const readStyle = (): DiagramStyle => {
  try {
    const stored = window.localStorage.getItem(STYLE_KEY);
    return isDiagramStyle(stored) ? stored : 'studio';
  } catch {
    return 'studio';
  }
};

const App = () => {
  const { preference, scheme, cycle } = useColorScheme();
  const [source, setSource] = useState('');
  const [filename, setFilename] = useState('');
  const [activeExampleId, setActiveExampleId] = useState<string | null>(null);
  const [diagramStyle, setDiagramStyle] = useState<DiagramStyle>(readStyle);

  // `committed` is what gets analysed. Typing commits after a short pause;
  // opening a file or an example commits immediately.
  const [committed, setCommitted] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setCommitted(source), 350);
    return () => window.clearTimeout(id);
  }, [source]);
  const analysis = useMemo(() => analyse(committed), [committed]);
  const formatLabel = analysis.format ? FORMAT_LABELS[analysis.format] : null;

  const applySource = useCallback((content: string, name: string) => {
    setSource(content);
    setCommitted(content);
    setFilename(name);
  }, []);

  const loadExample = useCallback(
    (example: Example) => {
      applySource(example.content, example.filename);
      setActiveExampleId(example.id);
    },
    [applySource]
  );

  const changeStyle = (style: DiagramStyle) => {
    setDiagramStyle(style);
    try {
      window.localStorage.setItem(STYLE_KEY, style);
    } catch {
      // Not persisted, but still applied.
    }
  };

  return (
    <div className="flex h-full min-h-screen flex-col lg:min-h-0">
      <Header
        formatLabel={formatLabel}
        diagramStyle={diagramStyle}
        onDiagramStyleChange={changeStyle}
        schemePreference={preference}
        onCycleScheme={cycle}
      />

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(380px,5fr)_7fr]">
        <SourcePanel
          source={source}
          filename={filename}
          format={analysis.format}
          problems={analysis.problems}
          activeExampleId={activeExampleId}
          onSourceChange={value => {
            setSource(value);
            setActiveExampleId(null);
          }}
          onFileLoaded={(content, name) => {
            applySource(content, name);
            setActiveExampleId(null);
          }}
          onExample={loadExample}
          onClear={() => {
            applySource('', '');
            setActiveExampleId(null);
          }}
        />
        <DiagramPanel
          mermaidCode={analysis.mermaidCode}
          style={diagramStyle}
          scheme={scheme}
          formatLabel={formatLabel}
          filenameBase={baseFilename(
            filename || analysis.format || 'architecture'
          )}
          error={analysis.error}
          onLoadFirstExample={() => loadExample(examples[0])}
        />
      </main>

      <footer className="flex h-9 shrink-0 items-center justify-between gap-4 border-t border-line bg-surface px-4 text-[12px] text-ink-3">
        <span>
          Runs entirely in your browser. Your configuration never leaves this
          page.
        </span>
        <span className="hidden sm:inline">
          by{' '}
          <a
            className="text-ink-2 underline decoration-line-strong underline-offset-2 hover:text-ink"
            href="https://florian-hunter.de"
          >
            Florian Jäger
          </a>
        </span>
      </footer>
    </div>
  );
};

export default App;
