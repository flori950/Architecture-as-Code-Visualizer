import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '../model/types';
import type { Said, Texts } from '../texts';

const ROW = 20;
const KEY = /^(\s*(?:- )?)([^\s:#'"][^:]*:|"[^"]+"\s*:)(\s.*|)$/;

interface Props {
  value: string;
  filename: string;
  /** Lines that belong to what was clicked last. */
  picked: Range | null;
  problem: (Said & { line?: number }) | null;
  notice: string | null;
  t: Texts;
  onChange: (value: string) => void;
  onOpen: () => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * A plain textarea on top of its own coloured copy. No heavyweight editor:
 * the input is short, and a textarea works with every assistive technology.
 */
const CodePane = ({
  value,
  filename,
  picked,
  problem,
  notice,
  t,
  onChange,
  onOpen,
  onClear,
  onClose,
}: Props) => {
  const area = useRef<HTMLTextAreaElement>(null);
  const leaving = useRef(false);
  const [scroll, setScroll] = useState({ x: 0, y: 0, rows: 60 });
  const lines = useMemo(() => value.split('\n'), [value]);

  // Only the visible lines are drawn, long files stay quick.
  const first = Math.max(0, Math.floor(scroll.y / ROW) - 10);
  const shown = lines.slice(first, first + scroll.rows + 20);

  const follow = () => {
    const node = area.current;
    if (!node) return;
    setScroll({
      x: node.scrollLeft,
      y: node.scrollTop,
      rows: Math.ceil(node.clientHeight / ROW) || 60,
    });
  };
  useEffect(() => {
    const node = area.current;
    if (!node || !picked) return;
    node.scrollTop = Math.max(0, (picked[0] - 4) * ROW);
    follow();
  }, [picked]);
  useEffect(() => {
    const node = area.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(follow);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Tab indents. Escape and then Tab leaves the editor, so nobody is trapped.
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const node = event.currentTarget;
    if (event.key === 'Tab' && !event.shiftKey && !leaving.current) {
      event.preventDefault();
      const { selectionStart: from, selectionEnd: to } = node;
      onChange(`${value.slice(0, from)}  ${value.slice(to)}`);
      requestAnimationFrame(() => {
        node.selectionStart = from + 2;
        node.selectionEnd = from + 2;
      });
    }
    leaving.current = event.key === 'Escape';
  };

  return (
    <section className="code" id="code" aria-label={t.code}>
      <div className="code-head">
        <h2>{filename || t.untitled}</h2>
        <button type="button" className="text" onClick={onOpen}>
          {t.open}
        </button>
        <button
          type="button"
          className="text"
          onClick={onClear}
          disabled={!value}
        >
          {t.clear}
        </button>
        <button type="button" className="text close" onClick={onClose}>
          {t.hideCode}
        </button>
      </div>
      <div className="editor">
        <pre
          aria-hidden="true"
          style={{
            transform: `translate(${-scroll.x}px, ${first * ROW - scroll.y}px)`,
          }}
        >
          {shown.map((line, i) => {
            const n = first + i + 1;
            const key = KEY.exec(line);
            const state =
              problem?.line === n
                ? 'bad'
                : picked && n >= picked[0] && n <= picked[1]
                  ? 'on'
                  : '';
            return (
              <span key={n} className={`row ${state}`}>
                <i>{n}</i>
                {key ? (
                  <>
                    {key[1]}
                    <b>{key[2]}</b>
                    {key[3]}
                  </>
                ) : (
                  line || ' '
                )}
              </span>
            );
          })}
        </pre>
        <textarea
          ref={area}
          aria-label={t.editor}
          aria-invalid={problem ? true : undefined}
          aria-describedby="code-message"
          value={value}
          placeholder={t.placeholder}
          onChange={event => onChange(event.target.value)}
          onScroll={follow}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          wrap="off"
        />
      </div>
      <p className="message" id="code-message" role="status">
        {notice ?? (problem && `${problem.title}. ${problem.text}`)}
      </p>
    </section>
  );
};

export default CodePane;
