import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import App from '../App';
import { examples } from '../examples';
import { hashOf } from '../share';

const stops = () => document.querySelectorAll('.stop');
const stop = (id: string) =>
  document.querySelector<SVGGElement>(`.stop[data-id="${id}"]`)!;
const board = () => document.querySelector('.board h2')!.textContent;
const editor = () => screen.getByLabelText('Quellcode');
const pause = () => act(() => new Promise(resolve => setTimeout(resolve, 320)));
const paste = (text: string) => {
  const event = new Event('paste', { bubbles: true });
  Object.assign(event, { clipboardData: { getData: () => text } });
  act(() => void window.dispatchEvent(event));
};

const SMALL =
  'services:\n  web:\n    image: nginx\n    depends_on: [db]\n  db:\n    image: postgres\n';

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/?lang=de');
});

describe('map', () => {
  it('starts with an example and one closed station', () => {
    render(<App />);
    expect(stops()).toHaveLength(14);
    expect(board()).toBe('queue gesperrt, sechs weitere fallen aus');
    expect(stop('queue')).toHaveAttribute('aria-pressed', 'true');
  });

  it('closes and opens stations with mouse and keyboard', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Alles öffnen' }));
    expect(board()).toBe('Alle Stationen offen');
    await user.click(stop('shop'));
    expect(board()).toBe('shop gesperrt, gateway fällt mit aus');
    stop('shop').focus();
    await user.keyboard('{Enter}');
    expect(board()).toBe('Alle Stationen offen');
    await user.keyboard(' ');
    expect(board()).toBe('shop gesperrt, gateway fällt mit aus');
  });

  it('shows every example', async () => {
    const user = userEvent.setup();
    render(<App />);
    for (const { title } of examples) {
      const tab = screen.getByRole('button', { name: title });
      await user.click(tab);
      expect(tab).toHaveAttribute('aria-pressed', 'true');
      expect(stops().length).toBeGreaterThan(4);
    }
  });

  it('leads from a finding to its line', async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Zeile 60' }));
    expect(document.querySelector('.first')).toHaveClass('with-code');
    expect(document.querySelector('.row.on')).toHaveTextContent(/^60/);
  });

  it('switches the language and remembers it', async () => {
    const user = userEvent.setup();
    const { unmount } = render(<App />);
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(document.documentElement.lang).toBe('en');
    expect(board()).toBe('queue closed, six more fail');
    unmount();
    window.history.replaceState(null, '', '/');
    render(<App />);
    expect(board()).toBe('queue closed, six more fail');
  });
});

describe('own code', () => {
  it('is drawn while typing and keeps the last map during a mistake', async () => {
    render(<App />);
    fireEvent.change(editor(), { target: { value: SMALL } });
    await pause();
    expect(stops()).toHaveLength(2);
    fireEvent.change(editor(), {
      target: { value: SMALL.replace('    depends', '   depends') },
    });
    await pause();
    expect(board()).toBe('Zeile 4 lässt sich nicht lesen');
    expect(stops()).toHaveLength(2);
    expect(document.querySelector('.row.bad')).toHaveTextContent(/^4/);
  });

  it('does not come back after something else was opened', async () => {
    const user = userEvent.setup();
    render(<App />);
    fireEvent.change(editor(), { target: { value: SMALL } });
    await user.click(screen.getByRole('button', { name: 'Kubernetes' }));
    await pause();
    expect(stops()).toHaveLength(8);
  });

  it('can be pasted anywhere, a single word is ignored', () => {
    render(<App />);
    paste('hello');
    expect(stops()).toHaveLength(14);
    paste(SMALL);
    expect(stops()).toHaveLength(2);
    expect(board()).toBe('Alle Stationen offen');
  });

  it('may come from several files, and says what does not work', async () => {
    const user = userEvent.setup();
    render(<App />);
    const picker = screen.getByTestId('picker');
    await user.upload(picker, [
      new File(['resource "aws_sqs_queue" "q" {}'], 'a.tf'),
      new File(['resource "aws_s3_bucket" "b" {}'], 'b.tf'),
    ]);
    await waitFor(() => expect(stops()).toHaveLength(2));
    expect(screen.getByRole('heading', { name: 'a.tf, b.tf' })).toBeVisible();
    fireEvent.change(picker, { target: { files: [new File([''], 'a.png')] } });
    expect(await screen.findByText(/^a\.png geht nicht/)).toBeVisible();
  });
});

describe('links', () => {
  it('open an example with its closed stations', () => {
    window.history.replaceState(
      null,
      '',
      '/?lang=de#example=compose&closed=db'
    );
    render(<App />);
    expect(board()).toBe('Alle Stationen offen');
    act(() => {
      window.location.hash = '#example=compose&closed=shop';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(board()).toBe('shop gesperrt, gateway fällt mit aus');
  });

  it('open code, and the address forgets it with the next example', async () => {
    const user = userEvent.setup();
    const hash = await hashOf({
      content: SMALL,
      name: 'x.yml',
      closed: ['db'],
    });
    window.history.replaceState(null, '', `/?lang=de${hash}`);
    render(<App />);
    await waitFor(() => expect(stops()).toHaveLength(2));
    expect(board()).toBe('db gesperrt, web fällt mit aus');
    await user.click(screen.getByRole('button', { name: 'Kubernetes' }));
    expect(window.location.hash).toBe('');
  });

  it('say so when they were cut off', async () => {
    window.history.replaceState(null, '', '/?lang=de#code=q1YqVrJ');
    render(<App />);
    expect(await screen.findByText(/unterwegs abgeschnitten/)).toBeVisible();
  });
});
