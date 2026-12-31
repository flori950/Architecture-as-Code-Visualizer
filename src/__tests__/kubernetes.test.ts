import { describe, expect, it } from 'vitest';
import { exits, found, read, stops, ways } from './plan';

const deployment = (ns: string, name: string, env = '', image = name) => `
apiVersion: apps/v1
kind: Deployment
metadata: { name: ${name}, namespace: ${ns} }
spec:
  replicas: 2
  selector: { matchLabels: { app: ${name} } }
  template:
    metadata: { labels: { app: ${name} } }
    spec:
      containers:
        - name: main
          image: ${image}
          env: [${env}]
`;
const service = (ns: string, name: string, more = '') => `
apiVersion: v1
kind: Service
metadata: { name: ${name}, namespace: ${ns} }
spec: { selector: { app: ${name} }, ports: [{ port: 80 }]${more} }
`;
const files = (...parts: string[]) => read(parts.join('\n---\n'));

describe('Kubernetes', () => {
  it('follows service names across namespaces', () => {
    const plan = files(
      deployment(
        'web',
        'site',
        '{ name: API, value: "http://api.shop.svc.cluster.local:80" }, { name: X_HOST, value: db }'
      ),
      deployment('shop', 'api', '{ name: DB_HOST, value: db }'),
      service('shop', 'api'),
      deployment('shop', 'db', '', 'postgres'),
      service('shop', 'db')
    );
    // `db` without a namespace does not exist in `web`.
    expect(ways(plan)).toEqual(['api → db', 'site → api']);
    expect(stops(plan)).toEqual(['site: web', 'api: shop', 'db: shop']);
  });

  it('reads settings from ConfigMaps and Secrets', () => {
    const plan = files(
      'apiVersion: v1\nkind: ConfigMap\nmetadata: { name: c }\ndata: { CACHE_URL: "redis://cache:6379" }',
      `apiVersion: v1\nkind: Secret\nmetadata: { name: s }\ndata: { url: ${btoa('postgres://db:5432')} }`,
      deployment(
        'default',
        'api',
        '{ name: DB, valueFrom: { secretKeyRef: { name: s, key: url } } }'
      ).replace(
        'env:',
        'envFrom: [{ configMapRef: { name: c } }]\n          env:'
      ),
      deployment('default', 'cache'),
      service('default', 'cache'),
      deployment('default', 'db'),
      service('default', 'db')
    );
    expect(ways(plan)).toEqual(['api → cache', 'api → db']);
    expect(found(plan)).not.toContain('missing-secret');
  });

  it('finds the network policy that stands in the way', () => {
    const policy = (from: string) => `
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: guard, namespace: data }
spec:
  podSelector: {}
  ingress: [{ from: [{ namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: ${from} } } }] }]`;
    const rest = [
      deployment('shop', 'api', '{ name: DB_HOST, value: db.data }'),
      deployment('data', 'db', '', 'postgres'),
      service('data', 'db'),
    ];
    expect(found(files(policy('shop'), ...rest))).toEqual([]);
    const blocked = files(policy('office'), ...rest);
    expect(found(blocked)).toEqual(['policy-blocks']);
    expect(blocked.needs[0].cut).toBe(true);
  });

  it('shows public addresses as exits', () => {
    const plan = files(
      deployment('default', 'a'),
      service('default', 'a', ', type: LoadBalancer'),
      deployment('default', 'b'),
      service('default', 'b'),
      `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: i }
spec: { rules: [{ host: shop.example, http: { paths: [{ backend: { service: { name: b } } }] } }] }`
    );
    expect(exits(plan)).toEqual({ a: ['80'], b: ['shop.example'] });
  });

  it('opens lists and counts the copies of an autoscaler', () => {
    const plan = read(`
      apiVersion: v1
      kind: List
      items:
        - apiVersion: apps/v1
          kind: Deployment
          metadata: { name: api }
          spec: { template: { spec: { containers: [{ image: api:1 }] } } }
        - apiVersion: autoscaling/v2
          kind: HorizontalPodAutoscaler
          metadata: { name: api }
          spec: { minReplicas: 3, scaleTargetRef: { kind: Deployment, name: api } }
    `);
    expect(plan.stations[0]).toMatchObject({ copies: 3, detail: '3× api:1' });
  });

  it('points out what is missing', () => {
    const plan = files(
      deployment(
        'default',
        'api',
        '{ name: DATABASE_URL, valueFrom: { secretKeyRef: { name: nowhere, key: url } } }'
      ),
      deployment('default', 'db', '', 'postgres').replace(
        'replicas: 2',
        'replicas: 1'
      ),
      service('default', 'ghost')
    );
    expect(found(plan)).toEqual([
      'service-without-pods',
      'missing-secret',
      'single-copy',
      'no-policies',
    ]);
    // The secret is not in the file, but there is only one database.
    expect(ways(plan)).toEqual(['api ⇢ db']);
  });
});
