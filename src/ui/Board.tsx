import type { Ref } from 'react';
import type { Said, Texts } from '../texts';

interface Props {
  ref: Ref<HTMLElement>;
  state: 'ok' | 'closed' | 'error' | 'empty';
  said: Said;
  t: Texts;
  onReopen: () => void;
  onOpenFile: () => void;
}

/** The display on the platform: what is going on right now. */
const Board = ({ ref, state, said, t, onReopen, onOpenFile }: Props) => (
  <section className={`board ${state}`} ref={ref} aria-live="polite">
    <div className="sign" aria-hidden="true">
      <svg viewBox="0 0 40 40" width="40" height="40">
        {state === 'ok' ? (
          <path d="M7 21l9 9L33 11" strokeWidth="5" />
        ) : state === 'empty' ? (
          <path d="M20 6v28M6 20h28" strokeWidth="5" />
        ) : (
          <>
            <path d="M20 4L37 35H3z" strokeWidth="4" strokeLinejoin="round" />
            <path d="M20 15v9M20 29v1" strokeWidth="4" strokeLinecap="round" />
          </>
        )}
      </svg>
    </div>
    <div className="said">
      <h2>{said.title}</h2>
      <p>{said.text}</p>
    </div>
    {state === 'closed' && (
      <button type="button" onClick={onReopen}>
        {t.reopen}
      </button>
    )}
    {state === 'empty' && (
      <button type="button" onClick={onOpenFile}>
        {t.open}
      </button>
    )}
  </section>
);

export default Board;
