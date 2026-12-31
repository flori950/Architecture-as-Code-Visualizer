import { describe, expect, it } from 'vitest';
import { exits, found, read, stops, ways } from './plan';

describe('Docker Compose', () => {
  it('finds needs in depends_on, settings, links and commands', () => {
    const plan = read(`
      services:
        web:
          image: nginx
          depends_on:
            api: { condition: service_healthy }
        api:
          build: .
          environment:
            - DATABASE_URL=postgres://user@db:5432/shop
            - CACHE=redis://cache
          links: ['mail:smtp']
        worker:
          image: worker
          command: sh -c "wait-for db:5432 && run"
        db: { image: postgres }
        cache: { image: redis }
        mail: { image: mailpit }
    `);
    expect(ways(plan)).toEqual([
      'api → cache',
      'api → db',
      'api → mail',
      'web → api',
      'worker → db',
    ]);
  });

  it('does not take every mention of a name for a need', () => {
    const plan = read(`
      services:
        shop:
          image: shop
          environment:
            POSTGRES_DB: orders
            GREETING: welcome to orders
            PUBLIC_URL: https://orders.example.com
        orders: { image: orders }
    `);
    expect(ways(plan)).toEqual([]);
  });

  it('keeps settings that come through anchors', () => {
    const plan = read(`
      x-app: &app
        image: app
        environment: &env
          DB_HOST: db
        networks: [back]
      services:
        web:
          <<: *app
          ports: ['80:80']
        worker:
          <<: *app
          environment:
            <<: *env
            QUEUE_HOST: queue
        db: { image: postgres, networks: [back] }
        queue: { image: rabbitmq, networks: [back] }
    `);
    expect(ways(plan)).toEqual(['web → db', 'worker → db', 'worker → queue']);
    expect(stops(plan)[0]).toBe('web: back');
  });

  it('knows which ports lead outside', () => {
    const plan = read(`
      services:
        a:
          image: a
          ports:
            - '8080:80'
            - '127.0.0.1:9000:9000'
            - '53:53/udp'
            - '\${PORT:-\${OLD_PORT:-7000}}:7000'
            - '\${ADMIN_PORT}:1'
            - { published: 443, target: 8443 }
            - { published: 1, target: 1, host_ip: 127.0.0.1 }
        b:
          image: b
          expose: ['3000']
    `);
    expect(exits(plan)).toEqual({
      a: ['8080', '53', '7000', 'ADMIN_PORT', '443'],
    });
  });

  it('notices needs without a way and services that do not exist', () => {
    const plan = read(`
      services:
        api: { image: api, networks: [front], depends_on: [db, gone] }
        db: { image: postgres, networks: [back] }
        other: { image: other, networks: [back] }
    `);
    expect(found(plan)).toEqual([
      'no-transfer',
      'unknown-station',
      'lonely-line',
    ]);
    expect(plan.needs[0].cut).toBe(true);
  });

  it('puts a container into the network it borrows', () => {
    const plan = read(`
      services:
        vpn: { image: gluetun, networks: [tunnel] }
        torrent: { image: app, network_mode: 'service:vpn' }
        agent: { image: app, network_mode: host }
    `);
    expect(stops(plan)).toEqual([
      'vpn: tunnel',
      'torrent: tunnel',
      'agent: host',
    ]);
    expect(ways(plan)).toEqual(['torrent → vpn']);
  });

  it('warns about open databases and typed passwords, not about placeholders', () => {
    const plan = read(`
      services:
        db:
          image: postgres
          ports: ['5432:5432']
          environment:
            POSTGRES_PASSWORD: hunter2
        safe:
          image: mariadb
          environment:
            MARIADB_PASSWORD: \${DB_PASSWORD}
            MARIADB_ROOT_PASSWORD_FILE: /run/secrets/root
            PASSWORD_POLICY: strict
            BYPASS: always
            TOKEN_TTL: 3600s
    `);
    expect(found(plan)).toEqual(['open-store', 'plain-secret']);
    const secret = plan.findings.find(f => f.id === 'plain-secret')!;
    expect(secret).toMatchObject({ key: 'POSTGRES_PASSWORD', users: ['db'] });
    expect('range' in secret && secret.range).toEqual([6, 6]);
  });

  it('names images so that they say something', () => {
    const plan = read(`
      services:
        a: { image: 'registry.example.com:5000/team/api:1.4@sha256:0123' }
        b: { build: ./b }
        cart: { image: '\${REGISTRY}/shop:\${VERSION}-cart', build: . }
        d: { image: '\${API_IMAGE}' }
        e: { image: 'postgres:\${PG_VERSION:-18}' }
    `);
    expect(plan.stations.map(s => s.detail)).toEqual([
      'api:1.4',
      '@build',
      '@build',
      'API_IMAGE',
      'postgres:18',
    ]);
  });
});
