import { ArrowRight } from 'lucide-react';
import { examples, FORMAT_LABELS, type Example } from '../data/examples';

interface ExampleListProps {
  activeId: string | null;
  onSelect: (example: Example) => void;
}

const ExampleList = ({ activeId, onSelect }: ExampleListProps) => (
  <div className="min-h-0 flex-1 overflow-auto">
    <p className="eyebrow px-4 pt-4 pb-2">One per supported format</p>
    <ul>
      {examples.map(example => {
        const active = example.id === activeId;
        return (
          <li key={example.id}>
            <button
              onClick={() => onSelect(example)}
              aria-current={active || undefined}
              className={`group flex w-full items-start gap-4 border-b border-line px-4 py-3.5 text-left transition-colors hover:bg-paper ${
                active ? 'bg-paper' : ''
              }`}
            >
              <span
                className={`mt-0.5 w-28 shrink-0 font-mono text-[11px] tracking-wide uppercase ${
                  active ? 'text-accent' : 'text-ink-3'
                }`}
              >
                {FORMAT_LABELS[example.format]}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-ink">
                  {example.title}
                </span>
                <span className="mt-0.5 block text-[13px] text-ink-2">
                  {example.summary}
                </span>
              </span>
              <ArrowRight
                size={16}
                className="mt-1 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                aria-hidden="true"
              />
            </button>
          </li>
        );
      })}
    </ul>
  </div>
);

export default ExampleList;
