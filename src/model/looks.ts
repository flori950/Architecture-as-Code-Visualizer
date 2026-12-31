import type { Look } from './types';

const LOOKS: [RegExp, Look][] = [
  [
    /postgres(?!t|-meta)|postgis|timescale|pgvector|mysql|maria|mongo|percona|cockroach|couchdb|cassandra|scylla|clickhouse|influxdb|neo4j|elasticsearch|opensearch|solr|meilisearch|typesense|qdrant|weaviate|milvus|mssql|etcd|surrealdb/,
    'db',
  ],
  [/redis|valkey|memcached|dragonfly|keydb|varnish/, 'cache'],
  [
    /rabbitmq|kafka|redpanda|nats|activemq|artemis|pulsar|mosquitto|emqx/,
    'queue',
  ],
  [/minio|seaweedfs|nextcloud|ftp|samba/, 'files'],
  [
    /prometheus|grafana|loki|jaeger|tempo|zipkin|alertmanager|node-exporter|cadvisor|otel|opentelemetry|fluent-?bit|fluentd|vector|uptime-kuma|datadog/,
    'watch',
  ],
  [
    /nginx|httpd|caddy|traefik|haproxy|envoy|apache|kong|openresty|cloudflared/,
    'web',
  ],
];

/** Guesses what a container does, from its image first and its name second. */
export const lookOf = (image: string, name: string): Look => {
  // An exporter watches the thing it is named after.
  if (/exporter/.test(image)) return 'watch';
  const byImage = LOOKS.find(([pattern]) => pattern.test(image.toLowerCase()));
  if (byImage) return byImage[1];
  // A name such as `db` only counts when the image says nothing.
  const word = name.toLowerCase();
  if (image && !/\bbuild\b|^$/.test(image)) return 'app';
  return (
    LOOKS.find(([pattern]) => pattern.test(word))?.[1] ??
    (/(^|[-_])(db|database|datenbank)([-_]|$)/.test(word) ? 'db' : 'app')
  );
};

export const isStore = (look: Look): boolean =>
  look === 'db' || look === 'cache' || look === 'queue' || look === 'files';

/** `registry.example.com/team/api:1.4@sha256:…` → `api:1.4` */
export const shortImage = (image: string): string =>
  image.split('@')[0].split('/').at(-1) ?? image;
