import { useEffect, useRef, useState } from 'react';
import { pngOf, save, svgOf } from '../image';
import { COLORS } from '../map/NetMap';
import type { Texts } from '../texts';

interface Props {
  /** Name of the source file, the picture gets a similar one. */
  filename: string;
  /** The code holds a password, so a link would, too. */
  hasSecret: boolean;
  t: Texts;
  map: () => SVGSVGElement | null | undefined;
  mermaid: () => string;
  /** Null if the code is too long for a link. */
  link: () => Promise<string | null>;
}

type Way = 'png' | 'svg' | 'mermaid' | 'link';

class TooLong extends Error {}

/** Safari only allows copying while the click itself is being handled. */
const copy = (text: Promise<string>): Promise<void> =>
  typeof ClipboardItem === 'undefined'
    ? text.then(value => navigator.clipboard.writeText(value))
    : navigator.clipboard.write([
        new ClipboardItem({
          'text/plain': text.then(
            value => new Blob([value], { type: 'text/plain' })
          ),
        }),
      ]);

const Take = ({ filename, hasSecret, t, map, mermaid, link }: Props) => {
  const [said, setSaid] = useState<{ way: Way; text: string } | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const base =
    filename
      .split(',')[0]
      .replace(/\.[^.]*$/, '')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .replace(/^-+|-+$/g, '') || t.fileName;

  const act: Record<Way, () => Promise<void>> = {
    png: async () => {
      const node = map()!;
      const { width, height } = node.viewBox.baseVal;
      const svg = await svgOf(node, COLORS.ground);
      save(await pngOf(svg, width, height), `${base}.png`);
    },
    svg: async () => {
      const svg = await svgOf(map()!, COLORS.ground);
      save(new Blob([svg], { type: 'image/svg+xml' }), `${base}.svg`);
    },
    mermaid: () => copy(Promise.resolve(mermaid())),
    link: async () => {
      let tooLong = false;
      const url = link().then(hash => {
        if (hash === null) {
          tooLong = true;
          throw new TooLong();
        }
        return `${window.location.origin}${window.location.pathname}${hash}`;
      });
      try {
        await copy(url);
      } catch (error) {
        throw tooLong ? new TooLong() : error;
      }
    },
  };
  const take = async (way: Way) => {
    window.clearTimeout(timer.current);
    let text: string;
    try {
      await act[way]();
      text = way === 'png' || way === 'svg' ? t.saved : t.copied;
    } catch (error) {
      text = error instanceof TooLong ? t.tooLong : t.failed;
    }
    setSaid({ way, text });
    timer.current = window.setTimeout(() => setSaid(null), 4000);
  };

  return (
    <section className="take" id="take">
      <h2>{t.take}</h2>
      <ul>
        {(['png', 'svg', 'mermaid', 'link'] as const).map(way => (
          <li key={way}>
            <button type="button" onClick={() => void take(way)}>
              {t.takes[way].title}
            </button>
            <p>
              {way === 'link' && hasSecret
                ? t.linkWithSecret
                : t.takes[way].text}
            </p>
            <p role="status">{said?.way === way ? said.text : ''}</p>
          </li>
        ))}
      </ul>
    </section>
  );
};

export default Take;
