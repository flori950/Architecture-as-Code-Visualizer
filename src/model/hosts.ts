/**
 * Finds the services a setting points at.
 *
 * `depends_on` is often missing, while `REDIS_URL=redis://cache:6379` says the
 * same. A name only counts where a host name belongs, so `POSTGRES_DB=shop`
 * does not turn into a need for a service called `shop`.
 */

const HOST_KEY =
  /(HOST|HOSTS|HOSTNAME|SERVER|SERVERS|SERVICE|SERVICES|ADDR|ADDRESS|URL|URI|DSN|ENDPOINT|ENDPOINTS|BROKER|BROKERS|UPSTREAM|BACKEND|TARGET|TARGETS|NODES|PEERS|ORIGIN)(_?\d+)?$/i;

const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Does `value` contain `host` as a host name? `suffix` allows longer names. */
export const pointsAt = (
  key: string,
  value: string,
  host: string,
  suffix = ''
): boolean => {
  if (!value.includes(host)) return false;
  // `db-0.db` and `tasks.db` address single copies of `db`.
  const name = `(?:[\\w-]+\\.)?${escape(host)}${suffix}`;
  const end = '(?![\\w.-])';
  // redis://cache, user:pass@db, //api/v1
  if (new RegExp(`(?:\\/\\/|@)${name}${end}`).test(value)) return true;
  // db:5432, also in lists and in commands such as `nc -z db 5432`
  if (new RegExp(`(?:^|[\\s,;"'=([])${name}:\\d{2,5}(?!\\d)`).test(value))
    return true;
  if (new RegExp(`(?:^|\\s)${name}\\s+\\d{2,5}(?!\\d)`).test(value))
    return true;
  // DB_HOST=db, KAFKA_BROKERS=k1,k2
  return (
    HOST_KEY.test(key) &&
    value.split(/[\s,;]+/).some(item => new RegExp(`^${name}$`).test(item))
  );
};

/**
 * The end of a name says what it holds: `DB_PASSWORD` is a password, but
 * `password_policy`, `bypass` and `TOKEN_TTL` are not.
 */
const SECRET_KEY =
  /(^|_)(password|passwd|(?<!proxy_)pass|pwd|passphrase|password_wo|secret|token|((api|app|auth|account|access|encryption|jwt|license|master|private|secret|signing|storage)_?key)(_base)?|secret_(data|string|value))\d*$/;
const FILLED_IN_LATER = /\$\{|\$\(|\{\{|%\{|^\$\w+$|^%\w+%$|^<.*>$/;

/** Is this a password somebody typed into the file? */
export const isPlainSecret = (key: string, value: string): boolean => {
  if (/:\/\/[^:/\s@]*:[^@\s${}<>]+@/.test(value)) return true;
  if (!value || FILLED_IN_LATER.test(value)) return false;
  if (/^(true|false|yes|no|on|off|none|null|\d{1,5})$/i.test(value))
    return false;
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[-.]/g, '_')
    .toLowerCase();
  return SECRET_KEY.test(words);
};
