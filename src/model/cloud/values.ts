/**
 * Values the way all cloud formats are read into: plain data in which a
 * reference to another resource stays visible. `null` stands for everything
 * that is only known once somebody runs the code.
 */
export type Value =
  string | number | boolean | null | Ref | Mixed | Value[] | Dict;

export interface Dict {
  [key: string]: Value;
}

/** Points at another resource. `path` says which part of it is meant. */
export class Ref {
  readonly to: string;
  readonly path: string[];

  constructor(to: string, path: string[] = []) {
    this.to = to;
    this.path = path;
  }
}

/** Text with references inside, such as `redis://${aws_x.cache.address}`. */
export class Mixed {
  readonly parts: Value[];

  constructor(parts: Value[]) {
    this.parts = parts;
  }
}

/** Handed in from outside, so nobody knows it yet: `var.table_name`. */
export const isOutside = (value: Value | undefined): value is Ref =>
  value instanceof Ref && value.to.startsWith('var.');

/** The first value of several that is certain enough to go on with. */
export const firstKnown = (values: Value[]): Value =>
  values.find(value => value !== null && value !== '' && !isOutside(value)) ??
  values.find(isOutside) ??
  null;

export const isDict = (value: unknown): value is Dict =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof Ref) &&
  !(value instanceof Mixed);

/** The text of a value if all of it is known, otherwise an empty string. */
export const textOf = (value: Value | undefined): string => {
  if (value instanceof Mixed) {
    const parts = value.parts.map(textOf);
    return parts.every(Boolean) ? parts.join('') : '';
  }
  return typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
    ? String(value)
    : '';
};

/** One value or many, blocks may be written either way. */
export const listOf = (value: Value | undefined): Value[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value.flat(2)
      : [value];

export interface Mention {
  ref: Ref;
  /** Keys on the way to the reference, lists do not count. */
  path: string[];
}

/** All references anywhere inside a value. */
export const mentions = (value: Value, path: string[] = []): Mention[] => {
  if (value instanceof Ref) return [{ ref: value, path }];
  if (value instanceof Mixed)
    return value.parts.flatMap(part => mentions(part, path));
  if (Array.isArray(value)) return value.flatMap(item => mentions(item, path));
  if (!isDict(value)) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    mentions(item, [...path, key])
  );
};
