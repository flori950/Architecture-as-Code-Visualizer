import { isPlainSecret } from '../hosts';
import type { Plan, Range } from '../types';
import {
  parseHcl,
  parseTemplate,
  type Block,
  type Body,
  type Expr,
} from './hcl';
import { networkOf, type Resource, type Secret } from './network';
import {
  firstKnown,
  isDict,
  listOf,
  mentions,
  Mixed,
  Ref,
  textOf,
  type Dict,
  type Value,
} from './values';

/** What a name stands for while an expression is worked out. */
interface Scope {
  variables: Map<string, Body>;
  locals: Map<string, Expr>;
  /** `each`, `count` and the iterators of dynamic blocks. */
  loops: Dict;
  /** Locals being worked out right now, so that none waits for itself. */
  open: Set<string>;
  /** Set as soon as a network comes in from outside. */
  outside: { network: boolean };
}

/** A network handed in as a variable. It exists, but not in this text. */
const OUTSIDE = 'var.network';
const NETWORK =
  /(^|_)(vpc|vnet|network|subnetwork|subnet|subnets)(_(ids?|names?|self_link))?$/;

const dig = (value: Value, path: string[]): Value => {
  if (!path.length) return value;
  if (value instanceof Ref) return new Ref(value.to, [...value.path, ...path]);
  if (!isDict(value)) return null;
  return path[0] in value ? dig(value[path[0]], path.slice(1)) : null;
};

/** Unknown, except for the resources it was made from. */
const about = (parts: Value[]): Value => {
  const refs = parts.flatMap(part => mentions(part)).map(m => m.ref);
  return refs.length ? new Mixed(refs) : null;
};

const joined = (parts: Value[]): Value => {
  const text = textOf(new Mixed(parts));
  if (text) return text;
  return parts.some(part => mentions(part).length) ? new Mixed(parts) : null;
};

const call = (name: string, args: Value[]): Value => {
  const [first = null, ...rest] = args;
  switch (name) {
    case 'jsonencode':
    case 'yamlencode':
    case 'tostring':
    case 'tonumber':
    case 'tolist':
    case 'toset':
    case 'tomap':
    case 'sensitive':
    case 'nonsensitive':
    case 'one':
    case 'distinct':
    case 'compact':
    case 'sort':
    case 'trimspace':
      return first;
    case 'try':
    case 'coalesce':
      return firstKnown(args);
    case 'concat':
    case 'flatten':
    case 'setunion':
      return args.flatMap(arg => listOf(arg));
    case 'merge':
      return Object.assign({}, ...args.filter(isDict)) as Dict;
    case 'join':
      return joined(
        rest
          .flatMap(listOf)
          .flatMap((part, i) => (i && first ? [first, part] : [part]))
      );
    case 'lower':
    case 'upper': {
      const text = textOf(first);
      return (
        text && (name === 'lower' ? text.toLowerCase() : text.toUpperCase())
      );
    }
    case 'format': {
      let next = 0;
      const pieces = textOf(first).split(/(%[a-z])/);
      return joined(
        pieces
          .filter(Boolean)
          .map(piece =>
            /^%[a-z]$/.test(piece) ? (rest[next++] ?? null) : piece
          )
      );
    }
    default:
      return about(args);
  }
};

const evaluate = (expr: Expr, scope: Scope): Value => {
  switch (expr.kind) {
    case 'value':
      return expr.value;
    case 'template': {
      const parts = expr.parts.map(part => evaluate(part, scope));
      return joined(parts);
    }
    case 'list':
      return expr.items.map(item => evaluate(item, scope));
    case 'object': {
      const dict: Dict = {};
      for (const [key, value] of expr.entries) {
        const name = textOf(evaluate(key, scope));
        if (name) dict[name] = evaluate(value, scope);
      }
      return dict;
    }
    case 'call':
      return call(
        expr.name,
        expr.args.map(arg => evaluate(arg, scope))
      );
    case 'choice': {
      const test = evaluate(expr.test, scope);
      const options = expr.options.map(option => evaluate(option, scope));
      if (test === true || test === false) return options[test ? 0 : 1];
      return firstKnown(options);
    }
    case 'other':
      return about(expr.parts.map(part => evaluate(part, scope)));
    case 'path':
      return follow(expr.path, scope);
  }
};

const follow = (path: string[], scope: Scope): Value => {
  const [head, name, ...rest] = path;
  if (head in scope.loops)
    return dig(scope.loops[head], name === undefined ? [] : [name, ...rest]);
  if (name === undefined || /^(path|terraform|self|each|count)$/.test(head))
    return null;
  if (head === 'var') {
    const preset = scope.variables.get(name)?.attributes.get('default');
    const value = preset ? evaluate(preset.expr, scope) : null;
    const known = Array.isArray(value) ? value.length > 0 : Boolean(value);
    if (known || value === false || value === 0) return dig(value, rest);
    if (NETWORK.test(name)) {
      scope.outside.network = true;
      return new Ref(OUTSIDE, [name]);
    }
    return preset ? value : new Ref(`var.${name}`, rest);
  }
  if (head === 'local') {
    const local = scope.locals.get(name);
    if (!local || scope.open.has(name)) return null;
    scope.open.add(name);
    const value = evaluate(local, scope);
    scope.open.delete(name);
    return dig(value, rest);
  }
  if (head === 'data' && rest.length)
    return new Ref(`data.${name}.${rest[0]}`, rest.slice(1));
  return new Ref(`${head}.${name}`, rest);
};

const IGNORED = /^(lifecycle|timeouts|provisioner|connection)$/;

/** Attributes and nested blocks as one piece of data. */
const dataOf = (body: Body, scope: Scope): Dict => {
  const dict: Dict = {};
  for (const [name, { expr }] of body.attributes)
    dict[name] = evaluate(expr, scope);
  const add = (name: string, value: Dict) => {
    const before = dict[name];
    dict[name] = Array.isArray(before) ? [...before, value] : [value];
  };
  for (const { type, labels, body: inner } of body.blocks) {
    if (IGNORED.test(type)) continue;
    if (type !== 'dynamic') {
      add(type, dataOf(inner, scope));
      continue;
    }
    const content = inner.blocks.find(block => block.type === 'content');
    if (!content) continue;
    const each = inner.attributes.get('for_each');
    const items = each ? evaluate(each.expr, scope) : null;
    const pairs: [Value, Value][] = isDict(items)
      ? Object.entries(items)
      : Array.isArray(items)
        ? items.map((item): [Value, Value] => [item, item])
        : [[null, null]];
    const name =
      inner.attributes.get('iterator')?.expr.kind === 'path'
        ? (inner.attributes.get('iterator')!.expr as { path: string[] }).path[0]
        : labels[0];
    for (const [key, value] of pairs.slice(0, 40))
      add(
        labels[0],
        dataOf(content.body, {
          ...scope,
          loops: { ...scope.loops, [name]: { key, value } },
        })
      );
  }
  return dict;
};

/** Well-known modules of the registry stand for the resource they create. */
const MODULES: [RegExp, string][] = [
  [/(^|\/)(vpc|network|vnet)(\/|$)/, 'module_net'],
  [/security-group/, 'aws_security_group'],
  [/rds-aurora/, 'aws_rds_cluster'],
  [/(^|\/)rds(\/|$)/, 'aws_db_instance'],
  [/(^|\/)(alb|elb)(\/|$)/, 'aws_lb'],
  [/(^|\/)eks(\/|$)/, 'aws_eks_cluster'],
  [/(^|\/)ecs(\/|$)/, 'aws_ecs_service'],
  [/(^|\/)lambda(\/|$)/, 'aws_lambda_function'],
  [/s3-bucket/, 'aws_s3_bucket'],
  [/ec2-instance/, 'aws_instance'],
  [/(^|\/)autoscaling(\/|$)/, 'aws_autoscaling_group'],
  [/elasticache/, 'aws_elasticache_replication_group'],
  [/dynamodb-table/, 'aws_dynamodb_table'],
  [/(^|\/)sqs(\/|$)/, 'aws_sqs_queue'],
  [/(^|\/)sns(\/|$)/, 'aws_sns_topic'],
  [/cloudfront/, 'aws_cloudfront_distribution'],
  [/apigateway/, 'aws_apigatewayv2_api'],
  [/kubernetes-engine/, 'google_container_cluster'],
  [/sql-db/, 'google_sql_database_instance'],
  [
    /iam|kms|acm|route53|dns|ecr|label|tags|naming|budget|cloudwatch|log/,
    'module_part',
  ],
];

const typeOfModule = (source: string, name: string): string => {
  const registry = /^[\w-]+\/[\w-]+\/[\w-]+$/.test(source);
  if (registry) {
    const found = MODULES.find(([pattern]) => pattern.test(source));
    if (found) return found[1];
  }
  const words = `${source.split('?')[0].split('/').at(-1)} ${name}`;
  if (/\b(vpc|vnet|network|networking|netzwerk)\b/i.test(words))
    return 'module_net';
  return /\b(iam|dns|tags|labels?|naming|kms|logs?|monitoring)\b/i.test(words)
    ? 'module_part'
    : 'module_station';
};

/** Types that depend on more than their name. */
const typeOf = (type: string, name: string, data: Dict): string => {
  if (type === 'terraform_remote_state')
    return NETWORK.test(name) ? 'module_net' : 'module_part';
  // The buckets inside are stations, the account around them is not.
  if (
    type === 'ibm_resource_instance' &&
    /object-storage|kms|log|sysdig|secrets|internet/.test(textOf(data.service))
  )
    return 'module_part';
  return type;
};

/** Passwords typed into the code, with their line. */
const secretsOf = (body: Body): Secret[] => {
  const found: Secret[] = [];
  const look = (key: string, expr: Expr, range: Range) => {
    if (expr.kind === 'value' && typeof expr.value === 'string') {
      if (isPlainSecret(key, expr.value)) found.push({ key, range });
    } else if (expr.kind === 'object')
      for (const [name, value, line] of expr.entries)
        look(name.kind === 'value' ? String(name.value) : '', value, [
          line,
          line,
        ]);
    else if (expr.kind === 'list')
      for (const item of expr.items) look(key, item, range);
    else if (expr.kind === 'call')
      for (const arg of expr.args) look(key, arg, range);
  };
  for (const [key, { expr, range }] of body.attributes) look(key, expr, range);
  for (const block of body.blocks) found.push(...secretsOf(block.body));
  return found;
};

export const readTerraform = (source: string): Plan =>
  planOf(parseHcl(source).blocks);

/** The JSON form: `{"resource": {"aws_instance": {"web": {…}}}}` */
export const readTerraformJson = (
  documents: { value: unknown; at: (path: string[]) => Range }[]
): Plan => {
  const toExpr = (value: unknown): Expr => {
    if (typeof value === 'string') return parseTemplate(value);
    if (Array.isArray(value)) return { kind: 'list', items: value.map(toExpr) };
    if (typeof value === 'object' && value !== null)
      return {
        kind: 'object',
        entries: Object.entries(value).map(([key, item]) => [
          { kind: 'value', value: key },
          toExpr(item),
          1,
        ]),
      };
    return { kind: 'value', value: value as number | boolean | null };
  };
  const blocks: Block[] = [];
  const bodyOf = (value: object, range: Range): Body => ({
    attributes: new Map(
      Object.entries(value).map(([key, item]) => [
        key,
        { expr: toExpr(item), range },
      ])
    ),
    blocks: [],
  });
  const add = (
    type: string,
    value: unknown,
    depth: number,
    labels: string[],
    at: (path: string[]) => Range
  ) => {
    if (Array.isArray(value))
      for (const item of value) add(type, item, depth, labels, at);
    else if (typeof value !== 'object' || !value) return;
    else if (!depth) {
      const range = at([type, ...labels]);
      blocks.push({ type, labels, body: bodyOf(value, range), range });
    } else
      for (const [label, item] of Object.entries(value))
        add(type, item, depth - 1, [...labels, label], at);
  };
  const DEPTH: Record<string, number> = {
    resource: 2,
    data: 2,
    module: 1,
    variable: 1,
    locals: 0,
  };
  for (const { value, at } of documents)
    for (const [type, item] of Object.entries(value as object))
      if (type in DEPTH) add(type, item, DEPTH[type], [], at);
  return planOf(blocks);
};

const planOf = (blocks: Block[]): Plan => {
  const scope: Scope = {
    variables: new Map(),
    locals: new Map(),
    loops: {},
    open: new Set(),
    outside: { network: false },
  };
  const secrets: Secret[] = [];
  for (const { type, labels, body } of blocks) {
    if (type === 'variable') {
      scope.variables.set(labels[0], body);
      const preset = body.attributes.get('default');
      if (
        preset?.expr.kind === 'value' &&
        typeof preset.expr.value === 'string' &&
        isPlainSecret(labels[0], preset.expr.value)
      )
        secrets.push({ key: labels[0], range: preset.range });
    }
    if (type === 'locals')
      for (const [name, { expr }] of body.attributes)
        scope.locals.set(name, expr);
  }

  const resources: Resource[] = [];
  for (const { type, labels, body, range } of blocks) {
    if (type !== 'resource' && type !== 'data' && type !== 'module') continue;
    secrets.push(...secretsOf(body));
    const data = dataOf(body, scope);
    if (type === 'module') {
      const [name] = labels;
      resources.push({
        id: `module.${name}`,
        type: typeOfModule(textOf(data.source), name),
        name,
        body: { ...data, source: null },
        range,
      });
      continue;
    }
    const [kind, name] = labels;
    if (textOf(data.count) === '0') continue;
    resources.push({
      id: `${type === 'data' ? 'data.' : ''}${kind}.${name}`,
      type: typeOf(kind, name, data),
      name,
      body: data,
      range,
    });
  }
  if (scope.outside.network)
    resources.push({
      id: OUTSIDE,
      type: 'variable_net',
      name: 'VPC',
      body: {},
      range: [1, 1],
    });
  return networkOf('terraform', resources, secrets);
};
