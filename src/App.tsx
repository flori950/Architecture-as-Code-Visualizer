import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { examples, type Example } from './examples';
import { draw, type Label } from './map/draw';
import NetMap from './map/NetMap';
import { mermaidOf } from './mermaid';
import { outage } from './model/outage';
import { readPlan } from './model/read';
import { ReadError, type Plan, type Range } from './model/types';
import { codeIn, exampleIn, hashOf, hasCode, type Shared } from './share';
import { namesOf, texts } from './texts';
import Board from './ui/Board';
import CodePane from './ui/CodePane';
import { readFiles, FILE_TYPES } from './ui/files';
import { useLang, useMedia } from './ui/hooks';
import Take from './ui/Take';
import Under from './ui/Under';

interface Reading {
  plan: Plan | null;
  error: ReadError | null;
}

const read = (code: string, last: Plan | null): Reading => {
  try {
    return { plan: readPlan(code), error: null };
  } catch (error) {
    if (!(error instanceof ReadError)) throw error;
    // While somebody is typing, the last readable map stays on screen.
    return error.code === 'empty'
      ? { plan: null, error: null }
      : { plan: last, error };
  }
};

const exampleOf = (example: Example): Shared => ({
  content: example.content,
  name: example.filename,
  example,
  closed: example.closed,
});
const nothing: Shared = { content: '', name: '', closed: [] };

const App = () => {
  const [lang, setLang] = useLang();
  const t = texts[lang];
  const still = useMedia('(prefers-reduced-motion: reduce)');
  useEffect(() => {
    document.title = `${t.title} · Architecture-as-Code Visualizer`;
  }, [t]);

  // A link with code has to be unpacked first, the page starts empty then.
  const [start] = useState<Shared>(() =>
    hasCode(window.location.hash)
      ? nothing
      : (exampleIn(window.location.hash) ?? exampleOf(examples[0]))
  );
  const [code, setCode] = useState(start.content);
  const [filename, setFilename] = useState(start.name);
  const [example, setExample] = useState(start.example);
  const [reading, setReading] = useState<Reading>(() =>
    read(start.content, null)
  );
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () => new Set(start.closed)
  );
  const [picked, setPicked] = useState<Range | null>(null);
  const [codeOpen, setCodeOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const { plan, error } = reading;

  /** An opened link stays in the address until something else is shown. */
  const forgetLink = () => {
    if (window.location.hash)
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      );
  };
  const typing = useRef(0);
  const show = useCallback((shared: Shared) => {
    // What was typed a moment ago must not replace this.
    window.clearTimeout(typing.current);
    setCode(shared.content);
    setFilename(shared.name);
    setExample(shared.example);
    setReading(read(shared.content, null));
    setClosed(new Set(shared.closed));
    setPicked(null);
    setNotice(null);
  }, []);
  /** Somebody's own code: the code stays beside the map. */
  const open = useCallback(
    (content: string, name: string) => {
      forgetLink();
      show({ content, name, closed: [] });
      setCodeOpen(true);
    },
    [show]
  );

  // ---- Typing: read again after a short pause
  const type = (value: string) => {
    forgetLink();
    setCode(value);
    setExample(undefined);
    setPicked(null);
    setNotice(null);
    window.clearTimeout(typing.current);
    typing.current = window.setTimeout(
      () => setReading(before => read(value, before.plan)),
      250
    );
  };
  useEffect(() => () => window.clearTimeout(typing.current), []);

  // ---- Files: picker, drop anywhere, paste anywhere
  const picker = useRef<HTMLInputElement>(null);
  const load = useCallback(
    async (files: Iterable<File>) => {
      const result = await readFiles(files);
      if ('tooBig' in result) setNotice(t.tooBig(result.tooBig));
      else if ('wrongType' in result) setNotice(t.wrongType(result.wrongType));
      else if (result.content) {
        open(result.content, result.name);
        return;
      }
      setCodeOpen(true);
    },
    [open, t]
  );
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes('Files');
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDropping(true);
    };
    const over = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setDropping(false);
      const files = event.dataTransfer?.files;
      if (!files?.length) return;
      event.preventDefault();
      void load(files);
    };
    const paste = (event: ClipboardEvent) => {
      if ((event.target as Element | null)?.closest?.('textarea, input'))
        return;
      const text = event.clipboardData?.getData('text/plain');
      if (text && text.includes('\n')) open(text, '');
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
    };
  }, [load, open]);

  // ---- Links that carry an example or code
  const broken = t.brokenLink;
  useEffect(() => {
    const follow = async () => {
      const { hash } = window.location;
      if (!hasCode(hash)) {
        const shared = exampleIn(hash);
        if (shared) show(shared);
        return;
      }
      try {
        show(await codeIn(hash));
      } catch {
        setNotice(broken);
        setCodeOpen(true);
      }
    };
    if (hasCode(window.location.hash)) void follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
    // Another language must not open the link again.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [show]);

  // ---- Space for the map
  const stage = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLElement>(null);
  const [space, setSpace] = useState({ width: 1200, height: 520 });
  useLayoutEffect(() => {
    const measure = () => {
      const [map, foot] = [stage.current, board.current];
      if (!map || !map.clientWidth) return;
      const top = map.getBoundingClientRect().top + window.scrollY;
      const height = Math.max(
        380,
        window.innerHeight - top - (foot?.offsetHeight ?? 0) - 28
      );
      setSpace(before =>
        before.width === map.clientWidth && Math.abs(before.height - height) < 8
          ? before
          : { width: map.clientWidth, height }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    if (stage.current) observer.observe(stage.current);
    window.addEventListener('resize', measure);
    void document.fonts?.ready.then(measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const labels = useMemo(() => {
    const all = new Map<string, Label>();
    for (const s of plan?.stations ?? [])
      all.set(s.id, {
        name: s.name,
        detail: t.detail[s.detail] ?? s.detail,
        exit: s.exits.length
          ? t.exit(s.exits.map(exit => exit.label).join(', '))
          : '',
      });
    return all;
  }, [plan, t]);
  const drawing = useMemo(
    () => plan && draw(plan, labels, space.width, space.height),
    [plan, labels, space]
  );

  // Stations may vanish while the code changes.
  const shut = useMemo(
    () =>
      new Set([...closed].filter(id => plan?.stations.some(s => s.id === id))),
    [closed, plan]
  );
  const hit = useMemo(
    () => (plan ? outage(plan, shut) : new Map<string, { guess: boolean }>()),
    [plan, shut]
  );
  const loud = useMemo(
    () =>
      new Set(
        plan?.findings.flatMap(f =>
          f.id === 'open-store' || f.id === 'open-admin' ? f.users : []
        )
      ),
    [plan]
  );

  const toggle = (id: string) => {
    setClosed(before => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
    setPicked(plan?.stations.find(s => s.id === id)?.range ?? null);
  };
  const goTo = (range: Range) => {
    setPicked([range[0], Math.min(range[1], range[0] + 40)]);
    setCodeOpen(true);
    if (window.innerWidth < 1100)
      document.getElementById('code')?.scrollIntoView();
  };

  const said = error
    ? {
        ...t.error(error),
        text: `${t.error(error).text}${plan ? ` ${t.lastGood}` : ''}`,
      }
    : !plan
      ? t.empty
      : shut.size
        ? t.outage(
            namesOf(plan, shut),
            namesOf(plan, hit.keys()),
            plan.stations
              .filter(s => !shut.has(s.id) && !hit.has(s.id))
              .map(s => s.name),
            namesOf(
              plan,
              [...hit].filter(([, { guess }]) => guess).map(([id]) => id)
            )
          )
        : t.allOpen;

  return (
    <>
      <main>
        <div className={`first ${codeOpen ? 'with-code' : ''}`}>
          <header className="top">
            <a href="https://florian-hunter.de">{t.home}</a>
            <nav>
              <a href="https://github.com/flori950/Architecture-as-Code-Visualizer">
                {t.source}
              </a>
              <button
                type="button"
                className="text"
                lang={lang === 'de' ? 'en' : 'de'}
                onClick={() => setLang(lang === 'de' ? 'en' : 'de')}
              >
                {t.other}
              </button>
            </nav>
          </header>
          <div className="head">
            <div>
              <h1>{t.title}</h1>
              <p className="key">{t.key(plan?.format ?? 'compose')}</p>
            </div>
            <div className="pick">
              <div className="tabs" role="group" aria-label={t.examples}>
                {examples.map(one => (
                  <button
                    key={one.id}
                    type="button"
                    aria-pressed={one === example}
                    onClick={() => {
                      forgetLink();
                      show(exampleOf(one));
                    }}
                  >
                    {one.title}
                  </button>
                ))}
              </div>
              <div className="mine">
                <button
                  type="button"
                  className="own"
                  onClick={() => {
                    if (example) open('', '');
                    else setCodeOpen(true);
                    requestAnimationFrame(() =>
                      document
                        .querySelector<HTMLTextAreaElement>('#code textarea')
                        ?.focus()
                    );
                  }}
                >
                  {t.own}
                </button>
                <button
                  type="button"
                  className="text show-code"
                  aria-expanded={codeOpen}
                  onClick={() => setCodeOpen(open => !open)}
                >
                  {codeOpen ? t.hideCode : t.showCode}
                </button>
                {plan && (
                  <button
                    type="button"
                    className="text"
                    onClick={() =>
                      document.getElementById('take')?.scrollIntoView()
                    }
                  >
                    {t.take}
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="map" ref={stage}>
            {plan && drawing ? (
              <NetMap
                plan={plan}
                drawing={drawing}
                closed={shut}
                hit={hit}
                loud={loud}
                still={still}
                t={t}
                onToggle={toggle}
              />
            ) : (
              <EmptyMap />
            )}
          </div>
          <Board
            ref={board}
            state={
              error ? 'error' : !plan ? 'empty' : shut.size ? 'closed' : 'ok'
            }
            said={said}
            t={t}
            onReopen={() => setClosed(new Set())}
            onOpenFile={() => picker.current?.click()}
          />
          <CodePane
            value={code}
            filename={filename}
            picked={picked}
            problem={error ? { ...t.error(error), line: error.line } : null}
            notice={notice}
            t={t}
            onChange={type}
            onOpen={() => picker.current?.click()}
            onClear={() => open('', '')}
            onClose={() => setCodeOpen(false)}
          />
        </div>
        {plan && (
          <Under
            plan={plan}
            closed={shut}
            t={t}
            onOnly={id =>
              setClosed(before =>
                before.size === 1 && before.has(id) ? new Set() : new Set([id])
              )
            }
            onLine={goTo}
          />
        )}
        {plan && (
          <Take
            filename={filename}
            hasSecret={
              !example && plan.findings.some(f => f.id === 'plain-secret')
            }
            t={t}
            map={() => stage.current?.querySelector<SVGSVGElement>('svg.net')}
            mermaid={() => mermaidOf(plan, s => t.detail[s.detail] ?? s.detail)}
            link={() =>
              hashOf({
                content: code,
                name: filename,
                example,
                closed: [...shut],
              })
            }
          />
        )}
      </main>
      <footer>
        <span>{t.privacy}</span>
        <span>{t.method}</span>
      </footer>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        data-testid="picker"
        accept={FILE_TYPES.join(',')}
        onChange={event => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          if (files.length) void load(files);
        }}
      />
      {dropping && <div className="drop">{t.drop}</div>}
    </>
  );
};

/** A line under construction. */
const EmptyMap = () => (
  <svg className="planned" viewBox="0 0 600 120" aria-hidden="true">
    <path d="M40 40H220L300 90H560" />
    {[
      [40, 40],
      [220, 40],
      [300, 90],
      [560, 90],
    ].map(([x, y]) => (
      <circle key={x} cx={x} cy={y} r="12" />
    ))}
  </svg>
);

export default App;
