import { Monitor, Moon, Sun } from 'lucide-react';
import { DIAGRAM_STYLES, type DiagramStyle } from '../utils/diagramStyles';
import type { ColorSchemePreference } from '../hooks/useColorScheme';

interface HeaderProps {
  formatLabel: string | null;
  diagramStyle: DiagramStyle;
  onDiagramStyleChange: (style: DiagramStyle) => void;
  schemePreference: ColorSchemePreference;
  onCycleScheme: () => void;
}

const SCHEME_META: Record<
  ColorSchemePreference,
  { label: string; Icon: typeof Sun }
> = {
  system: { label: 'Appearance: system', Icon: Monitor },
  light: { label: 'Appearance: light', Icon: Sun },
  dark: { label: 'Appearance: dark', Icon: Moon },
};

const Logo = () => (
  <svg viewBox="0 0 28 28" className="h-7 w-7" aria-hidden="true">
    <rect x="1" y="1" width="26" height="26" rx="6" fill="var(--ink)" />
    <rect x="6" y="6.5" width="7" height="5" rx="1" fill="var(--paper)" />
    <rect x="15" y="6.5" width="7" height="5" rx="1" fill="var(--paper)" />
    <rect x="10.5" y="16.5" width="7" height="5" rx="1" fill="var(--accent)" />
    <path
      d="M9.5 11.5v2.5h9v-2.5M14 14v2.5"
      stroke="var(--paper)"
      strokeWidth="1.2"
      fill="none"
    />
  </svg>
);

// Lucide no longer ships brand marks, so the GitHub mark is inlined.
const GithubMark = () => (
  <svg
    viewBox="0 0 16 16"
    width="17"
    height="17"
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
  </svg>
);

const Header = ({
  formatLabel,
  diagramStyle,
  onDiagramStyleChange,
  schemePreference,
  onCycleScheme,
}: HeaderProps) => {
  const { label, Icon } = SCHEME_META[schemePreference];

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line bg-surface px-4">
      <div className="flex min-w-0 items-center gap-3">
        <Logo />
        <div className="min-w-0 leading-tight">
          <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink">
            Architecture-as-Code Visualizer
          </h1>
          <p className="hidden font-mono text-[11px] text-ink-3 sm:block">
            infrastructure code → diagrams, in your browser
          </p>
        </div>
        {formatLabel && (
          <span className="ml-1 hidden shrink-0 rounded-full border border-line-strong px-2.5 py-0.5 font-mono text-[11px] text-ink-2 md:inline">
            {formatLabel}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <label className="flex items-center gap-2">
          <span className="eyebrow hidden md:inline">Style</span>
          <select
            value={diagramStyle}
            onChange={event =>
              onDiagramStyleChange(event.target.value as DiagramStyle)
            }
            aria-label="Diagram style"
            className="h-8 rounded-md border border-line-strong bg-surface pr-7 pl-2.5 text-[13px] text-ink"
          >
            {DIAGRAM_STYLES.map(style => (
              <option key={style.id} value={style.id}>
                {style.label}
              </option>
            ))}
          </select>
        </label>
        <button
          className="icon-btn"
          onClick={onCycleScheme}
          title={`${label} (click to change)`}
          aria-label={label}
        >
          <Icon size={17} strokeWidth={1.75} />
        </button>
        <a
          className="icon-btn"
          href="https://github.com/flori950/Architecture-as-Code-Visualizer"
          target="_blank"
          rel="noopener noreferrer"
          title="Source code on GitHub"
          aria-label="Source code on GitHub"
        >
          <GithubMark />
        </a>
      </div>
    </header>
  );
};

export default Header;
