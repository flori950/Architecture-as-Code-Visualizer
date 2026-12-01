/**
 * A small HCL (Terraform) reader. It is not a full HCL implementation: it
 * finds top-level blocks (resource, data, variable, provider, module, output),
 * matches braces while respecting strings, heredocs and comments, and turns
 * block bodies into plain objects:
 *
 *   key = "literal"          → "literal"
 *   key = aws_vpc.main.id    → "aws_vpc.main.id"   (expression kept as text)
 *   key = [a.b, "c"]         → "[a.b, \"c\"]"       (expression kept as text)
 *   tags = { Name = "web" }  → { Name: "web" }
 *   ingress { … }            → nested object (array when repeated)
 *
 * Expressions are kept as text so the diagram generator can find references
 * such as `aws_subnet.public[*].id` or `var.region` inside them.
 */

type Body = Record<string, unknown>;

/** Removes comments while leaving strings and heredocs intact. */
export const stripComments = (source: string): string => {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '"') {
      const end = endOfString(source, i);
      out += source.slice(i, end);
      i = end;
    } else if (ch === '<' && next === '<') {
      const heredoc = /^<<-?([A-Za-z_][A-Za-z0-9_]*)\n/.exec(source.slice(i));
      if (heredoc) {
        const terminator = new RegExp(`\\n\\s*${heredoc[1]}\\s*(\\n|$)`, 'g');
        terminator.lastIndex = i + heredoc[0].length - 1;
        const match = terminator.exec(source);
        const end = match ? match.index + match[0].length : source.length;
        out += source.slice(i, end);
        i = end;
      } else {
        out += ch;
        i += 1;
      }
    } else if (ch === '#' || (ch === '/' && next === '/')) {
      while (i < source.length && source[i] !== '\n') i += 1;
    } else if (ch === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end === -1 ? source.length : end + 2;
    } else {
      out += ch;
      i += 1;
    }
  }
  return out;
};

const endOfString = (source: string, start: number): number => {
  let i = start + 1;
  while (i < source.length) {
    if (source[i] === '\\') i += 2;
    else if (source[i] === '"') return i + 1;
    else i += 1;
  }
  return source.length;
};

/** Index just after the bracket that closes the one at `open`. */
const matchBracket = (source: string, open: number): number => {
  const pairs: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
  const stack: string[] = [];
  let i = open;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"') {
      i = endOfString(source, i);
      continue;
    }
    if (pairs[ch]) stack.push(pairs[ch]);
    else if (ch === stack[stack.length - 1]) {
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
    i += 1;
  }
  return source.length;
};

const unquote = (value: string): string => {
  const trimmed = value.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(trimmed)) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"');
  }
  return trimmed;
};

/** Parses the inside of a `{ … }` block. */
export const parseBody = (body: string): Body => {
  const result: Body = {};
  let i = 0;
  const add = (key: string, value: unknown) => {
    if (key in result) {
      const existing = result[key];
      result[key] = Array.isArray(existing)
        ? [...existing, value]
        : [existing, value];
    } else {
      result[key] = value;
    }
  };

  while (i < body.length) {
    const rest = body.slice(i);
    const attribute = /^\s*([A-Za-z_][\w-]*)\s*=\s*/.exec(rest);
    const block = /^\s*([A-Za-z_][\w-]*)((?:\s+"[^"]*")*)\s*\{/.exec(rest);

    if (attribute) {
      const key = attribute[1];
      let start = i + attribute[0].length;
      let end: number;
      if (body[start] === '{') {
        end = matchBracket(body, start);
        add(key, parseBody(body.slice(start + 1, end - 1)));
        i = end;
        continue;
      }
      // Value runs to the end of the line, extended over open brackets.
      end = start;
      while (end < body.length && body[end] !== '\n') {
        if (body[end] === '"') end = endOfString(body, end);
        else if ('[({'.includes(body[end])) end = matchBracket(body, end);
        else end += 1;
      }
      add(key, unquote(body.slice(start, end)));
      i = end;
      start = end;
    } else if (block) {
      const open = i + block[0].length - 1;
      const end = matchBracket(body, open);
      add(block[1], parseBody(body.slice(open + 1, end - 1)));
      i = end;
    } else {
      const newline = body.indexOf('\n', i);
      i = newline === -1 ? body.length : newline + 1;
    }
  }
  return result;
};

/** Terraform HCL → the same shape as Terraform's JSON configuration syntax. */
export const parseHCL = (source: string): Body => {
  const text = stripComments(source);
  const result: Record<string, Body> = {};
  const header = /(^|\n)\s*([A-Za-z_][\w-]*)((?:\s+"[^"]*")*)\s*\{/g;
  let match: RegExpExecArray | null;

  while ((match = header.exec(text))) {
    const kind = match[2];
    const labels = [...match[3].matchAll(/"([^"]*)"/g)].map(m => m[1]);
    const open = match.index + match[0].length - 1;
    const end = matchBracket(text, open);
    const body = parseBody(text.slice(open + 1, end - 1));
    header.lastIndex = end;

    const section = (result[kind] ??= {});
    if ((kind === 'resource' || kind === 'data') && labels.length >= 2) {
      const [type, name] = labels;
      const byType = (section[type] ??= {}) as Body;
      byType[name] = body;
    } else if (labels.length >= 1) {
      section[labels[0]] = { name: labels[0], ...body };
    } else {
      Object.assign(section, body);
    }
  }
  return result;
};
