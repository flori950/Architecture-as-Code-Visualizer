import { describe, expect, it } from 'vitest';
import { examples } from '../examples';
import { mermaidOf } from '../mermaid';
import { codeIn, exampleIn, hasCode, hashOf } from '../share';
import { read } from './plan';

describe('links', () => {
  it('bring code, file name and closed stations back', async () => {
    const shared = {
      content: 'services:\n  büro: { image: "a+b/c" }\n',
      name: 'mein netz.yml',
      closed: ['shop/api', 'büro'],
    };
    const hash = (await hashOf(shared))!;
    expect(hasCode(hash)).toBe(true);
    expect(await codeIn(hash)).toEqual(shared);
  });

  it('name an example instead of carrying it', async () => {
    const example = examples[0];
    const { content, filename: name } = example;
    const link = (closed: string[]) =>
      hashOf({ content, name, example, closed });
    expect(await link(['db'])).toBe('#example=compose&closed=db');
    // All open is something else than the start of the example.
    expect(exampleIn((await link([]))!)?.closed).toEqual([]);
    expect(exampleIn('#example=compose')?.closed).toEqual(example.closed);
  });

  it('refuse what is cut off, too long or not a link at all', async () => {
    const content = examples[1].content;
    const hash = (await hashOf({ content, name: '', closed: [] }))!;
    await expect(codeIn(hash.slice(0, hash.length / 2))).rejects.toThrow();
    const noise = Array.from({ length: 60_000 }, () =>
      String.fromCharCode(33 + Math.random() * 90)
    ).join('');
    expect(await hashOf({ content: noise, name: '', closed: [] })).toBeNull();
    expect(exampleIn('#take')).toBeNull();
    expect(hasCode('')).toBe(false);
  });
});

describe('Mermaid', () => {
  it('writes boxes for lines, shapes for stores and safe ids', () => {
    const plan = read(`
      services:
        end: { image: 'nginx', ports: ['80:80'], networks: [web], depends_on: [api] }
        api: { image: 'a"b', networks: [web, data], depends_on: [my-db] }
        my-db: { image: postgres, networks: [data] }
    `);
    expect(mermaidOf(plan, s => s.detail)).toBe(`flowchart LR
  internet(("Internet"))
  subgraph net_web["web"]
    n_end["end<br/>nginx"]
  end
  subgraph net_data["data"]
    my_db[("my-db<br/>postgres")]
  end
  api["api<br/>a#34;b<br/>web + data"]
  internet -->|"80"| n_end
  n_end --> api
  api --> my_db
`);
  });
});
