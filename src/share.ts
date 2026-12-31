import { examples, type Example } from './examples';

/** What a link opens: an example, or code with its file name. */
export interface Shared {
  content: string;
  name: string;
  example?: Example;
  /** Closed stations. */
  closed: string[];
}

/** Longer links get cut off by chats and mail programs. */
const MAX_LINK = 30_000;
const MAX_CODE = 5 * 1024 * 1024;

const bytesOf = async (
  source: BlobPart,
  through: ReadableWritablePair<Uint8Array, BufferSource>,
  max = Infinity
): Promise<Uint8Array<ArrayBuffer>[]> => {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = new Response(source).body!.pipeThrough(through).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return parts;
    size += value.length;
    // A few characters can unpack to gigabytes.
    if (size > max) throw new RangeError('The link holds too much.');
    parts.push(new Uint8Array(value));
  }
};

const pack = async (text: string): Promise<string> => {
  const parts = await bytesOf(text, new CompressionStream('deflate-raw'));
  const binary = parts
    .flatMap(part => Array.from(part, byte => String.fromCharCode(byte)))
    .join('');
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
};

const unpack = async (packed: string): Promise<string> => {
  const binary = atob(packed.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const parts = await bytesOf(
    bytes,
    new DecompressionStream('deflate-raw'),
    MAX_CODE
  );
  return new Blob(parts).text();
};

/**
 * Everything stands behind the `#`. Browsers never send that part of an
 * address, so a shared file reaches no server either.
 */
export const hashOf = async (shared: Shared): Promise<string | null> => {
  const { content, name, example, closed } = shared;
  const hash = new URLSearchParams();
  if (example) hash.set('example', example.id);
  else {
    hash.set('code', await pack(content));
    if (name) hash.set('name', name);
  }
  for (const id of closed) hash.append('closed', id);
  // An example starts with its own closed stations unless the link says so.
  if (example && !closed.length) hash.set('closed', '');
  const text = `#${hash}`;
  return text.length > MAX_LINK ? null : text;
};

const closedIn = (hash: URLSearchParams): string[] =>
  hash.getAll('closed').filter(Boolean);

/** An example can be shown at once, without unpacking anything. */
export const exampleIn = (text: string): Shared | null => {
  const hash = new URLSearchParams(text.slice(1));
  const example = examples.find(e => e.id === hash.get('example'));
  return example
    ? {
        content: example.content,
        name: example.filename,
        example,
        closed: hash.has('closed') ? closedIn(hash) : example.closed,
      }
    : null;
};

export const hasCode = (text: string): boolean =>
  new URLSearchParams(text.slice(1)).has('code');

/** Rejects if the link was cut off on its way. */
export const codeIn = async (text: string): Promise<Shared> => {
  const hash = new URLSearchParams(text.slice(1));
  return {
    content: await unpack(hash.get('code') ?? ''),
    name: hash.get('name') ?? '',
    closed: closedIn(hash),
  };
};
