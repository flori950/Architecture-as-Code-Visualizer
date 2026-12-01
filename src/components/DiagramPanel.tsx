import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Check,
  Copy,
  Download,
  Maximize,
  Minimize,
  Minus,
  Plus,
  Scan,
} from 'lucide-react';
import {
  exportBackgroundFor,
  mermaidConfigFor,
  type DiagramStyle,
} from '../utils/diagramStyles';
import {
  downloadFile,
  mermaidSource,
  standaloneSvg,
  svgSize,
  svgToPng,
} from '../utils/exportUtils';
import type { ColorScheme } from '../hooks/useColorScheme';

interface DiagramPanelProps {
  mermaidCode: string;
  style: DiagramStyle;
  scheme: ColorScheme;
  formatLabel: string | null;
  filenameBase: string;
  error: string | null;
  onLoadFirstExample: () => void;
}

interface View {
  x: number;
  y: number;
  k: number;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const clamp = (k: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

let renderCounter = 0;

/** Rough node and link counts for the toolbar, read from the Mermaid source. */
const countGraph = (code: string) => {
  const nodes = new Set<string>();
  for (const match of code.matchAll(/^\s*([A-Za-z][\w-]*)\s*[[({>]/gm)) {
    if (match[1] !== 'subgraph' && match[1] !== 'classDef') nodes.add(match[1]);
  }
  const links = (code.match(/(-->|-\.->|==>|---|--\s|-\.-)/g) ?? []).length;
  return { nodes: nodes.size, links };
};

const DiagramPanel = ({
  mermaidCode,
  style,
  scheme,
  formatLabel,
  filenameBase,
  error,
  onLoadFirstExample,
}: DiagramPanelProps) => {
  const panelRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, k: 1 });
  const [exportOpen, setExportOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  // Fallback when the Fullscreen API is missing or refused (iPhone Safari,
  // embedded browsers): the panel covers the window instead.
  const [overlay, setOverlay] = useState(false);

  // The last finished render, tagged with the input it belongs to. While a
  // new render is in flight the previous diagram stays visible.
  const renderKey = `${style}|${scheme}|${mermaidCode}`;
  const [result, setResult] = useState<{
    key: string;
    svg: string;
    error: string | null;
  }>({ key: '', svg: '', error: null });
  const rendering = Boolean(mermaidCode) && result.key !== renderKey;
  const svg = mermaidCode ? result.svg : '';
  const renderError =
    mermaidCode && result.key === renderKey ? result.error : null;

  // Render with Mermaid, loaded on demand so the first paint stays light.
  useEffect(() => {
    if (!mermaidCode) return;
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import('mermaid')).default;
        mermaid.initialize(mermaidConfigFor(style, scheme));
        renderCounter += 1;
        const { svg: output } = await mermaid.render(
          `aac-diagram-${renderCounter}`,
          mermaidCode
        );
        if (!cancelled) setResult({ key: renderKey, svg: output, error: null });
      } catch (err) {
        if (!cancelled) {
          setResult({
            key: renderKey,
            svg: '',
            error:
              (err as Error).message ||
              'Mermaid could not render this diagram.',
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mermaidCode, style, scheme, renderKey]);

  const fit = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || !svg) return;
    const { width, height } = svgSize(svg);
    const box = viewport.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const padding = 48;
    const k = clamp(
      Math.min(
        (box.width - padding * 2) / width,
        (box.height - padding * 2) / height,
        1.25
      )
    );
    setView({
      k,
      x: (box.width - width * k) / 2,
      y: (box.height - height * k) / 2,
    });
  }, [svg]);

  // Every new diagram starts fitted to the available space.
  useLayoutEffect(() => {
    fit();
  }, [fit]);

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === panelRef.current);
      requestAnimationFrame(fit);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [fit]);

  // Zoom around a point of the viewport (cursor or centre).
  const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
    const box = viewportRef.current?.getBoundingClientRect();
    setView(current => {
      const k = clamp(current.k * factor);
      const cx = px ?? (box ? box.width / 2 : 0);
      const cy = py ?? (box ? box.height / 2 : 0);
      return {
        k,
        x: cx - ((cx - current.x) * k) / current.k,
        y: cy - ((cy - current.y) * k) / current.k,
      };
    });
  }, []);

  // Wheel: pinch or Ctrl/⌘ + wheel zooms, a plain wheel or two-finger
  // scroll pans. Registered natively because React's wheel listener is
  // passive and cannot prevent page scrolling.
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      if (!svg) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        const box = viewport.getBoundingClientRect();
        // Pinch gestures send small deltas, mouse wheels ~100 per notch;
        // clamping keeps one notch at about 20 %.
        const delta = Math.max(-40, Math.min(40, event.deltaY));
        zoomAt(
          Math.exp(-delta * 0.005),
          event.clientX - box.left,
          event.clientY - box.top
        );
      } else {
        setView(current => ({
          ...current,
          x: current.x - event.deltaX,
          y: current.y - event.deltaY,
        }));
      }
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, [svg, zoomAt]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (!svg || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, view };
  };
  const onPointerMove = (event: React.PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    setView({
      ...start.view,
      x: start.view.x + event.clientX - start.x,
      y: start.view.y + event.clientY - start.y,
    });
  };
  const endDrag = () => {
    drag.current = null;
  };

  const flash = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 1800);
  };

  const background = exportBackgroundFor(style, scheme);
  const exportAs = async (kind: 'svg' | 'png' | 'mmd' | 'copy') => {
    setExportOpen(false);
    try {
      if (kind === 'svg') {
        downloadFile(
          standaloneSvg(svg, background),
          `${filenameBase}.svg`,
          'image/svg+xml;charset=utf-8'
        );
      } else if (kind === 'png') {
        downloadFile(await svgToPng(svg, background), `${filenameBase}.png`);
      } else if (kind === 'mmd') {
        downloadFile(
          mermaidSource(mermaidCode, formatLabel ?? 'unknown'),
          `${filenameBase}.mmd`
        );
      } else {
        await navigator.clipboard.writeText(mermaidCode);
        flash('Mermaid source copied');
      }
    } catch (err) {
      flash((err as Error).message);
    }
  };

  const toggleFullscreen = async () => {
    if (overlay) {
      setOverlay(false);
      requestAnimationFrame(fit);
      return;
    }
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
      return;
    }
    try {
      if (!panelRef.current?.requestFullscreen) throw new Error('unsupported');
      await panelRef.current.requestFullscreen();
    } catch {
      setOverlay(true);
      requestAnimationFrame(fit);
    }
  };

  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOverlay(false);
        requestAnimationFrame(fit);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, fit]);

  const expanded = fullscreen || overlay;

  const shownError = error ?? renderError;
  const { nodes, links } = countGraph(mermaidCode);
  const hasDiagram = Boolean(svg) && !shownError;

  return (
    <section
      ref={panelRef}
      aria-label="Diagram"
      className={`flex flex-col bg-paper ${overlay ? 'fixed inset-0 z-50' : 'relative min-h-[520px] lg:min-h-0'}`}
    >
      <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-line bg-surface px-3">
        <div className="flex min-w-0 items-baseline gap-3">
          <h2 className="text-[13px] font-medium text-ink">Diagram</h2>
          {hasDiagram && (
            <span className="truncate font-mono text-[11px] text-ink-3">
              {nodes} nodes · {links} links
            </span>
          )}
          {rendering && (
            <span className="font-mono text-[11px] text-ink-3">rendering…</span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <button
            className="icon-btn"
            onClick={() => zoomAt(1 / 1.2)}
            disabled={!hasDiagram || view.k <= MIN_ZOOM}
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus size={16} strokeWidth={1.75} />
          </button>
          <button
            className="icon-btn w-14 font-mono text-[12px] tabular-nums"
            onClick={() => setView(v => ({ ...v, k: 1 }))}
            disabled={!hasDiagram}
            title="Reset to 100 %"
          >
            {Math.round(view.k * 100)}%
          </button>
          <button
            className="icon-btn"
            onClick={() => zoomAt(1.2)}
            disabled={!hasDiagram || view.k >= MAX_ZOOM}
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus size={16} strokeWidth={1.75} />
          </button>
          <button
            className="icon-btn"
            onClick={fit}
            disabled={!hasDiagram}
            title="Fit to view"
            aria-label="Fit to view"
          >
            <Scan size={16} strokeWidth={1.75} />
          </button>
          <span className="mx-1.5 h-5 w-px bg-line" aria-hidden="true" />
          <button
            className="icon-btn"
            onClick={toggleFullscreen}
            disabled={!hasDiagram}
            title={expanded ? 'Exit full screen' : 'Full screen'}
            aria-label={expanded ? 'Exit full screen' : 'Full screen'}
          >
            {expanded ? (
              <Minimize size={16} strokeWidth={1.75} />
            ) : (
              <Maximize size={16} strokeWidth={1.75} />
            )}
          </button>
          <div className="relative ml-1">
            <button
              className="btn btn-accent h-8"
              onClick={() => setExportOpen(open => !open)}
              disabled={!hasDiagram}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
            >
              <Download size={15} strokeWidth={2} />
              Export
            </button>
            {exportOpen && (
              <>
                <button
                  className="fixed inset-0 z-20 cursor-default"
                  aria-label="Close export menu"
                  onClick={() => setExportOpen(false)}
                />
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-1.5 w-60 overflow-hidden rounded-lg border border-line-strong bg-surface py-1 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.25)]"
                >
                  {(
                    [
                      ['svg', 'SVG', 'Vector, for docs and slides'],
                      ['png', 'PNG', 'Image at 2× resolution'],
                      ['mmd', 'Mermaid', 'Source file (.mmd)'],
                      ['copy', 'Copy Mermaid', 'For Markdown, GitHub, Notion'],
                    ] as const
                  ).map(([kind, label, hint]) => (
                    <button
                      key={kind}
                      role="menuitem"
                      onClick={() => void exportAs(kind)}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left hover:bg-paper"
                    >
                      <span className="font-medium text-ink">{label}</span>
                      <span className="text-[12px] text-ink-3">{hint}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div
        ref={viewportRef}
        className={`canvas-grid relative min-h-0 flex-1 overflow-hidden ${
          hasDiagram ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => hasDiagram && fit()}
      >
        {hasDiagram && (
          <div
            className="absolute top-0 left-0 origin-top-left [&_svg]:block [&_svg]:max-w-none"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
              width: svgSize(svg).width,
            }}
            // Mermaid's own output, rendered with securityLevel "antiscript".
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}

        {!hasDiagram && !shownError && !rendering && (
          <EmptyState onLoadFirstExample={onLoadFirstExample} />
        )}

        {shownError && (
          <div className="absolute inset-0 flex items-center justify-center p-8">
            <div
              role="alert"
              className="max-w-md border-l-2 border-danger bg-surface px-5 py-4"
            >
              <p className="font-medium text-ink">No diagram for this input</p>
              <p className="mt-1 text-[13px] break-words text-ink-2">
                {shownError}
              </p>
            </div>
          </div>
        )}

        {hasDiagram && (
          <p className="pointer-events-none absolute bottom-3 left-3 font-mono text-[11px] text-ink-3">
            drag to pan · ⌘/Ctrl + scroll to zoom · double-click to fit
          </p>
        )}

        {notice && (
          <div
            role="status"
            className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md bg-ink px-3 py-1.5 text-[13px] text-paper"
          >
            {notice.includes('copied') ? (
              <Check size={14} />
            ) : (
              <Copy size={14} />
            )}
            {notice}
          </div>
        )}
      </div>
    </section>
  );
};

const EmptyState = ({
  onLoadFirstExample,
}: {
  onLoadFirstExample: () => void;
}) => (
  <div className="absolute inset-0 flex items-center justify-center p-8">
    <div className="max-w-sm text-center">
      <svg
        viewBox="0 0 160 96"
        className="mx-auto mb-6 h-24 w-40 text-ink-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.25"
        aria-hidden="true"
      >
        <rect x="8" y="8" width="44" height="24" rx="3" />
        <rect x="108" y="8" width="44" height="24" rx="3" />
        <rect
          x="58"
          y="64"
          width="44"
          height="24"
          rx="3"
          className="text-accent"
          stroke="var(--accent)"
        />
        <path d="M30 32v14h50v18M130 32v14H80" strokeDasharray="3 3" />
      </svg>
      <p className="font-medium text-ink">Your diagram appears here</p>
      <p className="mt-1 text-[13px] text-ink-2">
        Paste configuration on the left, drop a file, or start with an example.
        Everything runs in your browser; nothing is uploaded.
      </p>
      <button className="btn mt-5" onClick={onLoadFirstExample}>
        Try the Docker Compose example
      </button>
    </div>
  </div>
);

export default DiagramPanel;
