import { describe, expect, it } from 'vitest';
import { examples } from '../examples';
import { readPlan } from '../model/read';
import { exits, ways } from './plan';

/** The examples are what visitors see first, so every detail is checked. */
const EXPECTED: Record<
  string,
  { lines: string[]; ways: string[]; found: string[]; exits: object }
> = {
  compose: {
    lines: ['edge', 'core', 'data', 'money', 'post'],
    ways: [
      'api → cart',
      'api → catalog',
      'api → checkout',
      'cart → cache',
      'catalog → catalog-db',
      'catalog → search',
      'checkout → payment',
      'checkout → payment-db',
      'checkout → queue',
      'gateway → api',
      'gateway → shop',
      'mail → queue',
      'shipping → queue',
      'shop → api',
    ],
    found: ['open-store', 'plain-secret'],
    exits: { gateway: ['443'], search: ['9200'] },
  },
  kubernetes: {
    lines: ['web', 'tickets', 'office', 'data'],
    ways: [
      'booking → postgres',
      'booking → rabbitmq',
      'program → postgres',
      'program → redis',
      'statistics → postgres',
      'ticket-mail → rabbitmq',
      'website → booking',
      'website → program',
    ],
    found: ['policy-blocks', 'single-copy'],
    exits: { website: ['cinema.example'] },
  },
  terraform: {
    lines: ['photos', 'AWS'],
    ways: [
      'cdn → entrance',
      'cdn → photos',
      'entrance → website',
      'maintenance ⇢ albums',
      'maintenance ⇢ sessions',
      'previews → photos',
      'previews → uploads',
      'website → albums',
      'website → photos',
      'website → sessions',
      'website → uploads',
    ],
    found: ['open-admin'],
    exits: { cdn: ['443'], entrance: ['443'], maintenance: ['22'] },
  },
  cloudformation: {
    lines: ['VPC', 'AWS'],
    ways: [
      'Api → Reserve',
      'Confirm → Confirmations',
      'CountGuests → Nightly',
      'CountGuests → Reservations',
      'CountGuests → Statistics',
      'Reserve → Confirmations',
      'Reserve → Reservations',
      'Website → Api',
      'Website → WebsiteFiles',
    ],
    found: ['plain-secret'],
    exits: { Website: ['443'], Api: ['443'] },
  },
  arm: {
    lines: ['office', 'Azure'],
    ways: [
      'invoices → documents',
      'invoices → orders',
      'portal → customers',
      'portal → orders',
      'portal → sessions',
      'portal → stock',
    ],
    found: ['open-store'],
    exits: { portal: ['443'], customers: ['@public'] },
  },
  ibm: {
    lines: ['campus', 'IBM Cloud'],
    ways: [
      'entrance → website',
      'planner → timetable',
      'website → handouts',
      'website → planner',
    ],
    found: ['open-admin'],
    exits: { entrance: ['443'], planner: ['3389'] },
  },
};

describe('examples', () => {
  it.each(examples)('$title reads completely', ({ id, content, closed }) => {
    const plan = readPlan(content);
    expect({
      lines: plan.lines.map(line => line.name),
      ways: ways(plan),
      found: plan.findings.map(finding => finding.id),
      exits: exits(plan),
    }).toEqual(EXPECTED[id]);
    const ids = plan.stations.map(s => s.id);
    expect(ids).toEqual(expect.arrayContaining(closed));
  });

  it.each(examples)('$title points at the right lines', ({ content }) => {
    const rows = content.split('\n');
    for (const finding of readPlan(content).findings) {
      if (!('range' in finding)) continue;
      const [first, last] = finding.range;
      const text = rows.slice(first - 1, last).join('\n');
      const wanted = {
        'open-store': /9200|0\.0\.0\.0|firewallRules|publicNetworkAccess/,
        'plain-secret': /password/i,
        'open-admin': /22|3389/,
        'policy-blocks': /NetworkPolicy|ingress/i,
        'single-copy': /replicas: 1|kind: \w+/,
      }[finding.id as string];
      expect(wanted, finding.id).toBeDefined();
      expect(text).toMatch(wanted!);
    }
  });
});
