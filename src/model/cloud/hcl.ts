import { ReadError, type Range } from '../types';

/**
 * Reader for HCL, the language of Terraform and OpenTofu. It keeps line
 * numbers and understands the full syntax of expressions, but works out
 * nothing itself: that is the job of `terraform.ts`.
 */

export type Expr =
  | { kind: 'value'; value: string | number | boolean | null }
  | { kind: 'template'; parts: Expr[] }
  | { kind: 'list'; items: Expr[] }
  | { kind: 'object'; entries: [key: Expr, value: Expr, line: number][] }
  /** `aws_instance.web[0].id`, numbers in brackets are left out. */
  | { kind: 'path'; path: string[] }
  | { kind: 'call'; name: string; args: Expr[] }
  | { kind: 'choice'; test: Expr; options: [Expr, Expr] }
  /** Sums, comparisons and loops: only what they mention matters. */
  | { kind: 'other'; parts: Expr[] };

export interface Attribute {
  expr: Expr;
  range: Range;
}

export interface Body {
  attributes: Map<string, Attribute>;
  blocks: Block[];
}

export interface Block {
  type: string;
  labels: string[];
  body: Body;
  range: Range;
}

const NAME = /[\p{L}_][\p{L}\p{N}_-]*/uy;
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const OPERATOR = /\|\||&&|==|!=|<=|>=|[<>+*/%-]/y;
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t' };

class Parser {
  private pos = 0;
  /** Line breaks end an expression, except between brackets. */
  private depth = 0;
  private readonly starts: number[] = [0];
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
    for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1))
      this.starts.push(i + 1);
  }

  private line(pos = this.pos): number {
    let [low, high] = [0, this.starts.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle] <= pos) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  }

  private fail(reason: string, pos = this.pos): never {
    throw new ReadError('syntax', this.line(pos), reason);
  }

  private is(text: string): boolean {
    return this.source.startsWith(text, this.pos);
  }

  private take(pattern: RegExp): string | null {
    pattern.lastIndex = this.pos;
    const match = pattern.exec(this.source)?.[0] ?? null;
    if (match) this.pos += match.length;
    return match;
  }

  private expect(text: string, reason = 'UNEXPECTED_TOKEN'): void {
    if (!this.is(text)) this.fail(reason);
    this.pos += text.length;
  }

  /** Skips blanks and comments, and line breaks where they mean nothing. */
  private space(breaks = this.depth > 0): void {
    for (;;) {
      const char = this.source[this.pos];
      if (char === ' ' || char === '\t' || char === '\r') this.pos += 1;
      else if (char === '\n' && breaks) this.pos += 1;
      else if (char === '#' || this.is('//')) {
        const end = this.source.indexOf('\n', this.pos);
        this.pos = end < 0 ? this.source.length : end;
      } else if (this.is('/*')) {
        const end = this.source.indexOf('*/', this.pos + 2);
        this.pos = end < 0 ? this.source.length : end + 2;
      } else return;
    }
  }

  /** Runs `read` between brackets, where line breaks do not count. */
  private inside<T>(open: string, close: string, read: () => T): T {
    const start = this.pos;
    this.expect(open);
    this.depth += 1;
    this.space();
    const result = read();
    this.space();
    if (!this.is(close))
      this.fail(
        this.pos >= this.source.length ? 'BRACE' : 'UNEXPECTED_TOKEN',
        this.pos >= this.source.length ? start : this.pos
      );
    this.pos += close.length;
    this.depth -= 1;
    return result;
  }

  body(nested = false): Body {
    const body: Body = { attributes: new Map(), blocks: [] };
    const opened = this.pos;
    for (;;) {
      this.space(true);
      if (this.pos >= this.source.length) {
        if (nested) this.fail('BRACE', opened);
        return body;
      }
      if (nested && this.is('}')) {
        this.pos += 1;
        return body;
      }
      const start = this.pos;
      const name = this.take(NAME) ?? (this.is('"') ? this.label() : null);
      if (!name) this.fail('UNEXPECTED_TOKEN');
      this.space();
      if (this.is('=') && !this.is('==')) {
        this.pos += 1;
        this.space(true);
        const expr = this.expression();
        const range: Range = [this.line(start), this.line(this.pos - 1)];
        this.space();
        // One-line blocks may separate attributes with commas.
        if (this.is(',')) this.pos += 1;
        else if (
          this.pos < this.source.length &&
          !this.is('\n') &&
          !this.is('}')
        )
          this.fail('UNEXPECTED_TOKEN');
        body.attributes.set(name, { expr, range });
        continue;
      }
      const labels: string[] = [];
      while (!this.is('{')) {
        const label = this.is('"') ? this.label() : this.take(NAME);
        if (label === null) this.fail('UNEXPECTED_TOKEN');
        labels.push(label);
        this.space();
      }
      this.pos += 1;
      const inner = this.body(true);
      body.blocks.push({
        type: name,
        labels,
        body: inner,
        range: [this.line(start), this.line(this.pos - 1)],
      });
    }
  }

  private label(): string {
    const expr = this.text();
    return expr.kind === 'value' ? String(expr.value) : '';
  }

  private expression(): Expr {
    const test = this.sum();
    this.space();
    if (!this.is('?')) return test;
    this.pos += 1;
    this.space(true);
    const yes = this.expression();
    this.space(true);
    this.expect(':');
    this.space(true);
    return { kind: 'choice', test, options: [yes, this.expression()] };
  }

  private sum(): Expr {
    const parts = [this.operand()];
    for (;;) {
      this.space();
      if (!this.take(OPERATOR)) break;
      this.space(true);
      parts.push(this.operand());
    }
    return parts.length === 1 ? parts[0] : { kind: 'other', parts };
  }

  private operand(): Expr {
    if (this.is('!') || this.is('-')) {
      const minus = this.is('-');
      this.pos += 1;
      this.space();
      const expr = this.operand();
      return minus && expr.kind === 'value' && typeof expr.value === 'number'
        ? { kind: 'value', value: -expr.value }
        : { kind: 'other', parts: [expr] };
    }
    return this.access(this.primary());
  }

  /** Everything that can follow a value: `.name`, `[0]`, `["key"]`, `[*]`. */
  private access(expr: Expr): Expr {
    let result = expr;
    const step = (key: string | null) => {
      if (result.kind === 'path' && key !== null)
        result = { kind: 'path', path: [...result.path, key] };
      else if (result.kind !== 'path')
        result = { kind: 'other', parts: [expr] };
    };
    for (;;) {
      if (this.is('...')) {
        this.pos += 3;
        return result;
      }
      if (this.is('.')) {
        this.pos += 1;
        if (this.is('*') || /\d/.test(this.source[this.pos] ?? '')) {
          this.pos += 1;
          this.take(NUMBER);
          continue;
        }
        step(this.take(NAME) ?? this.fail('UNEXPECTED_TOKEN'));
      } else if (this.is('[')) {
        const key = this.inside('[', ']', () => {
          if (this.is('*')) {
            this.pos += 1;
            return null;
          }
          const index = this.expression();
          return index.kind === 'value' && typeof index.value === 'string'
            ? index.value
            : null;
        });
        step(key);
      } else return result;
    }
  }

  private primary(): Expr {
    if (this.is('"')) return this.text();
    if (this.is('<<')) return this.heredoc();
    if (this.is('['))
      return this.inside('[', ']', () => {
        if (this.isLoop()) return this.loop();
        const items: Expr[] = [];
        while (!this.is(']') && this.pos < this.source.length) {
          items.push(this.expression());
          this.space();
          if (!this.is(',')) break;
          this.pos += 1;
          this.space();
        }
        return { kind: 'list', items };
      });
    if (this.is('{'))
      return this.inside('{', '}', () => {
        if (this.isLoop()) return this.loop();
        const entries: [Expr, Expr, number][] = [];
        while (!this.is('}') && this.pos < this.source.length) {
          const line = this.line();
          const name = this.isPlainKey() ? this.take(NAME) : null;
          const key: Expr = name
            ? { kind: 'value', value: name }
            : this.operand();
          this.space();
          if (!this.is('=') && !this.is(':')) this.fail('UNEXPECTED_TOKEN');
          this.pos += 1;
          this.space();
          entries.push([key, this.expression(), line]);
          this.space();
          if (this.is(',')) this.pos += 1;
          this.space();
        }
        return { kind: 'object', entries };
      });
    if (this.is('(')) return this.inside('(', ')', () => this.expression());
    const number = this.take(NUMBER);
    if (number) return { kind: 'value', value: Number(number) };

    const name = this.take(NAME);
    if (!name) this.fail('UNEXPECTED_TOKEN');
    if (name === 'true' || name === 'false')
      return { kind: 'value', value: name === 'true' };
    if (name === 'null') return { kind: 'value', value: null };
    // Provider functions look like `provider::aws::arn_parse(…)`.
    while (this.is('::')) {
      this.pos += 2;
      this.take(NAME);
    }
    if (!this.is('(')) return { kind: 'path', path: [name] };
    return this.inside('(', ')', () => {
      const args: Expr[] = [];
      while (!this.is(')') && this.pos < this.source.length) {
        args.push(this.expression());
        this.space();
        if (!this.is(',')) break;
        this.pos += 1;
        this.space();
      }
      return { kind: 'call', name, args };
    });
  }

  /** `Name = "x"` uses the word itself, `(var.key) = "x"` its value. */
  private isPlainKey(): boolean {
    const pattern = new RegExp(`${NAME.source}[ \\t]*[=:]`, 'uy');
    pattern.lastIndex = this.pos;
    return pattern.test(this.source);
  }

  private isLoop(): boolean {
    return /^for\s/.test(this.source.slice(this.pos, this.pos + 4));
  }

  /** `for name, x in list : key => value... if test` */
  private loop(): Expr {
    this.pos += 3;
    this.space();
    this.take(NAME);
    this.space();
    if (this.is(',')) {
      this.pos += 1;
      this.space();
      this.take(NAME);
      this.space();
    }
    this.expect('in');
    this.space();
    const parts = [this.expression()];
    this.space();
    this.expect(':');
    this.space();
    parts.push(this.expression());
    this.space();
    if (this.is('=>')) {
      this.pos += 2;
      this.space();
      parts.push(this.expression());
      this.space();
    }
    if (this.is('...')) this.pos += 3;
    this.space();
    if (/^if\b/.test(this.source.slice(this.pos, this.pos + 3))) {
      this.pos += 2;
      this.space();
      parts.push(this.expression());
    }
    return { kind: 'other', parts };
  }

  private text(): Expr {
    const start = this.pos;
    this.pos += 1;
    const expr = this.template(() => {
      if (this.pos >= this.source.length || this.is('\n'))
        this.fail('QUOTE', start);
      return this.is('"');
    }, true);
    this.pos += 1;
    return expr;
  }

  private heredoc(): Expr {
    const start = this.pos;
    this.pos += this.is('<<-') ? 3 : 2;
    const marker = this.take(NAME);
    if (!marker) this.fail('UNEXPECTED_TOKEN');
    const begin = this.source.indexOf('\n', this.pos) + 1;
    const closing = new RegExp(`^[ \\t]*${marker}[ \\t]*\\r?$`, 'gm');
    closing.lastIndex = begin;
    const end = begin ? closing.exec(this.source) : null;
    if (!end) this.fail('QUOTE', start);
    this.pos = begin;
    const expr = this.template(() => this.pos >= end.index, false);
    this.pos = end.index + end[0].trimEnd().length;
    return expr;
  }

  /** Text with `${…}` and `%{…}` in it, up to where `done` says. */
  private template(done: () => boolean, escapes: boolean): Expr {
    const parts: Expr[] = [];
    let text = '';
    const flush = () => {
      if (text) parts.push({ kind: 'value', value: text });
      text = '';
    };
    while (!done()) {
      const char = this.source[this.pos];
      if (this.is('$${') || this.is('%%{')) {
        text += `${char}{`;
        this.pos += 3;
      } else if (this.is('${')) {
        flush();
        parts.push(
          this.inside(this.is('${~') ? '${~' : '${', '}', () => {
            const expr = this.expression();
            this.space();
            if (this.is('~')) this.pos += 1;
            return expr;
          })
        );
      } else if (this.is('%{')) {
        flush();
        parts.push(this.directive());
      } else if (escapes && char === '\\') {
        const next = this.source[this.pos + 1] ?? '';
        text += ESCAPES[next] ?? next;
        this.pos += 2;
      } else {
        text += char;
        this.pos += 1;
      }
    }
    flush();
    if (!parts.length) return { kind: 'value', value: '' };
    return parts.length === 1 ? parts[0] : { kind: 'template', parts };
  }

  /** `%{ if … }`, `%{ for x in … }`, `%{ else }` and their ends. */
  private directive(): Expr {
    return this.inside('%{', '}', () => {
      if (this.is('~')) this.pos += 1;
      this.space();
      const word = this.take(NAME);
      this.space();
      const parts: Expr[] = [];
      if (word === 'if') parts.push(this.expression());
      if (word === 'for') {
        const end = this.source.indexOf(' in ', this.pos);
        if (end < 0) this.fail('UNEXPECTED_TOKEN');
        this.pos = end + 4;
        this.space();
        parts.push(this.expression());
      }
      this.space();
      if (this.is('~')) this.pos += 1;
      return { kind: 'other', parts };
    });
  }

  /** A whole string as template, for Terraform written as JSON. */
  whole(): Expr {
    return this.template(() => this.pos >= this.source.length, false);
  }
}

export const parseHcl = (source: string): Body => new Parser(source).body();

export const parseTemplate = (text: string): Expr => new Parser(text).whole();
