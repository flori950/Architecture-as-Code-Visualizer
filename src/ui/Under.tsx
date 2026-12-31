import { Fragment, useMemo, useState } from 'react';
import { ranking } from '../model/outage';
import type { Plan, Range } from '../model/types';
import type { Texts } from '../texts';

interface Props {
  plan: Plan;
  closed: ReadonlySet<string>;
  t: Texts;
  onOnly: (id: string) => void;
  onLine: (range: Range) => void;
}

const SHOWN = 10;

/** Long names may break after a separator, not in the middle of a word. */
const breakable = (name: string) =>
  name.split(/(?<=[-_/.])|(?<=[a-z])(?=[A-Z])/).map((part, i) => (
    <Fragment key={i}>
      {i ? (
        <>
          <wbr />
          {part}
        </>
      ) : (
        part
      )}
    </Fragment>
  ));

/** Below the map: which failure hurts most, and what else stands out. */
const Under = ({ plan, closed, t, onOnly, onLine }: Props) => {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => ranking(plan), [plan]);
  const most = Math.max(1, rows[0]?.count ?? 0);
  const name = new Map(plan.stations.map(s => [s.id, s.name]));
  const shown = all || rows.length <= SHOWN + 2 ? rows : rows.slice(0, SHOWN);

  return (
    <div className="under">
      <section>
        <h2>{t.ranking}</h2>
        <ol className="pain">
          {shown.map(({ id, count }) => (
            <li key={id}>
              <button
                type="button"
                aria-pressed={closed.size === 1 && closed.has(id)}
                onClick={() => onOnly(id)}
              >
                <b>{breakable(name.get(id) ?? id)}</b>
                <i
                  style={{ '--n': (count / most) * 78 } as React.CSSProperties}
                >
                  {count || t.none}
                </i>
              </button>
            </li>
          ))}
        </ol>
        {shown.length < rows.length && (
          <button type="button" className="text" onClick={() => setAll(true)}>
            {t.more(rows.length - shown.length)}
          </button>
        )}
      </section>
      <section className="hints">
        <h2>{t.findings}</h2>
        {!plan.findings.length && <p>{t.clean}</p>}
        {plan.findings.map((finding, i) => {
          const { title, text } = t.finding(finding);
          return (
            <div key={`${finding.id}|${i}`}>
              <h3>{title}</h3>
              <p>
                {text}
                {'range' in finding && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="text"
                      onClick={() => onLine(finding.range)}
                    >
                      {t.line(finding.range[0])}
                    </button>
                  </>
                )}
              </p>
            </div>
          );
        })}
      </section>
    </div>
  );
};

export default Under;
