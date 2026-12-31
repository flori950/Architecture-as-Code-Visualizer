import { describe, expect, it } from 'vitest';
import { isPlainSecret, pointsAt } from '../model/hosts';
import { outage, ranking } from '../model/outage';
import { readPlan } from '../model/read';
import { ReadError, type Plan } from '../model/types';

const failure = (text: string): [string, number | undefined] => {
  try {
    readPlan(text);
  } catch (error) {
    if (error instanceof ReadError) return [error.code, error.line];
    throw error;
  }
  return ['none', undefined];
};

describe('what cannot be read', () => {
  it.each([
    ['', 'empty'],
    ['  \n\n', 'empty'],
    ['just some words', 'unknown'],
    ['{"name": "a", "version": "1.0.0"}', 'unknown'],
    ['- 1\n- 2', 'unknown'],
    ['services: {}', 'no-stations'],
    ['resource "aws_iam_role" "r" {}', 'no-stations'],
    ["resource web 'Microsoft.Web/sites@2024-04-01' = {\n}", 'bicep'],
    ['kind: Deployment\nmetadata:\n  name: {{ .Values.name }}', 'helm'],
    [
      'apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\nresources: [a.yml]',
      'kustomize',
    ],
  ])('%j is %s', (text, code) => {
    expect(failure(text)[0]).toBe(code);
  });

  it('names the line of a mistake', () => {
    expect(failure('services:\n  a:\n    image: x\n   b: y')).toEqual([
      'syntax',
      4,
    ]);
    expect(failure('services:\n  a: { image: x\n')[0]).toBe('syntax');
    expect(failure('{\n  "Resources": {\n    "A": [}\n}')[0]).toBe('syntax');
    expect(failure('services:\n  a: *nowhere')).toEqual(['syntax', 2]);
  });

  it('does not mind a byte order mark and Windows line ends', () => {
    const plan = readPlan('\uFEFFservices:\r\n  a:\r\n    image: x\r\n');
    expect(plan.stations.map(s => s.name)).toEqual(['a']);
  });
});

describe('outage', () => {
  const plan = (...needs: [string, string, boolean?][]) =>
    ({
      stations: [...new Set(needs.flatMap(([a, b]) => [a, b]))].map(id => ({
        id,
      })),
      needs: needs.map(([from, to, guess]) => ({ from, to, guess })),
    }) as unknown as Plan;
  const hit = (p: Plan, ...closed: string[]) =>
    [...outage(p, new Set(closed))].map(([id, { guess }]) =>
      guess ? `${id}?` : id
    );

  it('follows the needs backwards, also around a circle', () => {
    const p = plan(['a', 'b'], ['b', 'c'], ['c', 'a'], ['d', 'c'], ['c', 'e']);
    expect(hit(p, 'c').sort()).toEqual(['a', 'b', 'd']);
    expect(hit(p, 'd')).toEqual([]);
    expect(hit(p, 'e', 'a').sort()).toEqual(['b', 'c', 'd']);
  });

  it('marks what is only reached through a guess', () => {
    const p = plan(['a', 'b'], ['b', 'c', true], ['x', 'c'], ['a', 'x']);
    // `a` is certain through `x`, `b` is not.
    expect(hit(p, 'c').sort()).toEqual(['a', 'b?', 'x']);
  });

  it('ranks the worst failure first', () => {
    const p = plan(['a', 'b'], ['b', 'c']);
    expect(ranking(p)).toEqual([
      { id: 'c', count: 2 },
      { id: 'b', count: 1 },
      { id: 'a', count: 0 },
    ]);
  });
});

describe('settings', () => {
  it.each([
    ['DATABASE_URL', 'postgres://user:pw@db:5432/x', true],
    ['DB_HOST', 'db', true],
    ['HOSTS', 'cache, db', true],
    ['', 'wait-for-it.sh db 5432', true],
    ['URL', 'http://db/path', true],
    ['HOST', 'db-0.db', true],
    ['DB_NAME', 'db', false],
    ['URL', 'http://db.example.com', false],
    ['HOST', 'mydb', false],
    ['TEXT', 'the db is down', false],
  ])('%s=%s mentions the host db: %s', (key, value, expected) => {
    expect(pointsAt(key, value, 'db')).toBe(expected);
  });

  it.each([
    ['DB_PASSWORD', 'hunter2', true],
    ['dbPassword', 'hunter2', true],
    ['API_KEY', 'abc', true],
    ['SECRET_KEY_BASE', 'abc', true],
    ['URL', 'postgres://me:hunter2@db', true],
    ['DB_PASSWORD', '${DB_PASSWORD}', false],
    ['DB_PASSWORD', '', false],
    ['URL', 'postgres://me:${PW}@db', false],
    ['DB_PASSWORD_FILE', '/run/secrets/db', false],
    ['password_policy', 'strict', false],
    ['bypass', 'AzureServices', false],
    ['TOKEN_TTL', '3600s', false],
    ['proxy_pass', 'http://api', false],
    ['ENABLE_PASSWORD', 'true', false],
  ])('%s=%s is a typed password: %s', (key, value, expected) => {
    expect(isPlainSecret(key, value)).toBe(expected);
  });
});
