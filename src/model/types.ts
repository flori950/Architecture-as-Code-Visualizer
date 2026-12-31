/**
 * The network every reader produces and every view draws.
 *
 * A line is a network, a station is something that runs or stores data, a need
 * points from a station to the one it relies on. Views never look at the
 * source text, readers never think about drawing.
 */

export type Format =
  'compose' | 'kubernetes' | 'terraform' | 'cloudformation' | 'arm';

/** What a station does. Decides which findings apply, never the drawing. */
export type Look =
  'web' | 'app' | 'job' | 'queue' | 'cache' | 'db' | 'files' | 'watch';

/** First and last source line, counted from 1. */
export type Range = [first: number, last: number];

/** A way in from outside: a published port or a public address. */
export interface Exit {
  label: string;
  range: Range;
}

export interface Station {
  id: string;
  name: string;
  /** Second line of the label. Starts with `@` when the view translates it. */
  detail: string;
  look: Look;
  /** Lines that stop here. Never empty. */
  lines: string[];
  exits: Exit[];
  copies: number;
  range: Range;
}

export interface Line {
  id: string;
  name: string;
  range?: Range;
}

export interface Need {
  from: string;
  to: string;
  /** Not written in the file, only likely. The view says so. */
  guess?: boolean;
  /** Both ends share no line and nothing else connects them. */
  cut?: boolean;
  range?: Range;
}

export type Finding =
  | {
      id: 'open-store';
      users: string[];
      exits: string[];
      redis: boolean;
      range: Range;
    }
  | { id: 'open-admin'; users: string[]; port: string; range: Range }
  | { id: 'plain-secret'; users: string[]; key: string; range: Range }
  | { id: 'no-transfer'; from: string; to: string; range: Range }
  | {
      id: 'policy-blocks';
      from: string;
      to: string;
      policy: string;
      range: Range;
    }
  | { id: 'unknown-station'; from: string; name: string; range: Range }
  | { id: 'missing-service'; station: string; name: string; range: Range }
  | { id: 'service-without-pods'; name: string; range: Range }
  | { id: 'missing-secret'; users: string[]; name: string; range: Range }
  | { id: 'lonely-line'; station: string; line: string; range: Range }
  | { id: 'single-copy'; users: string[]; range: Range }
  | { id: 'no-policies' }
  | { id: 'left-out'; types: string[]; range: Range };

export interface Plan {
  format: Format;
  stations: Station[];
  lines: Line[];
  needs: Need[];
  findings: Finding[];
}

export type ReadErrorCode =
  | 'empty'
  | 'syntax'
  | 'unknown'
  | 'no-stations'
  | 'helm'
  | 'kustomize'
  | 'bicep';

/** Why a text could not be read, with the line where it went wrong. */
export class ReadError extends Error {
  readonly code: ReadErrorCode;
  readonly line: number | undefined;
  /** Error code of the YAML library, for a translated message. */
  readonly reason: string | undefined;

  constructor(code: ReadErrorCode, line?: number, reason?: string) {
    super(reason ? `${code}: ${reason}` : code);
    this.name = 'ReadError';
    this.code = code;
    this.line = line;
    this.reason = reason;
  }
}
