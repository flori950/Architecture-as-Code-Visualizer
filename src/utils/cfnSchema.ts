import * as yaml from 'js-yaml';

/**
 * CloudFormation templates written in YAML use short-form intrinsic
 * functions such as `!Ref`, `!Sub` or `!GetAtt`. A plain YAML parser rejects
 * these unknown tags, so this schema maps every short form to its long JSON
 * form (`{ "Ref": … }`, `{ "Fn::Sub": … }`). The tags only apply when they
 * appear, so the schema is safe for every other format as well.
 */
const INTRINSICS = [
  'Ref',
  'Condition',
  'Sub',
  'GetAtt',
  'Join',
  'Select',
  'Split',
  'If',
  'Equals',
  'And',
  'Or',
  'Not',
  'FindInMap',
  'Base64',
  'Cidr',
  'GetAZs',
  'ImportValue',
  'Transform',
  'ToJsonString',
  'Length',
] as const;

const longName = (name: (typeof INTRINSICS)[number]): string =>
  name === 'Ref' || name === 'Condition' ? name : `Fn::${name}`;

const tagsFor = (name: (typeof INTRINSICS)[number]) => {
  const key = longName(name);
  return [
    yaml.defineScalarTag(`!${name}`, {
      // `!GetAtt Resource.Attribute` is the only scalar short form that
      // splits into a list in its long form.
      resolve: source => ({
        [key]: name === 'GetAtt' ? source.split('.') : source,
      }),
      identify: () => false,
    }),
    yaml.defineSequenceTag<unknown[], Record<string, unknown>>(`!${name}`, {
      create: () => [],
      addItem: (carrier, item) => {
        carrier.push(item);
      },
      finalize: carrier => ({ [key]: carrier }),
      identify: () => false,
    }),
    yaml.defineMappingTag<Record<string, unknown>, Record<string, unknown>>(
      `!${name}`,
      {
        create: () => ({}),
        addPair: (carrier, pairKey, value) => {
          carrier[String(pairKey)] = value;
          return '';
        },
        has: (carrier, pairKey) => String(pairKey) in carrier,
        keys: carrier => Object.keys(carrier),
        get: (carrier, pairKey) => carrier[String(pairKey)],
        finalize: carrier => ({ [key]: carrier }),
        identify: () => false,
      }
    ),
  ];
};

export const IAC_YAML_SCHEMA = new yaml.Schema([
  ...yaml.CORE_SCHEMA.tags,
  ...INTRINSICS.flatMap(tagsFor),
]);

export const loadYaml = (content: string): unknown =>
  yaml.load(content, { schema: IAC_YAML_SCHEMA });

export const loadAllYaml = (content: string): unknown[] =>
  yaml.loadAll(content, { schema: IAC_YAML_SCHEMA });
