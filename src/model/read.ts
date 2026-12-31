import { readArm } from './cloud/arm';
import { readCloudFormation } from './cloud/cloudformation';
import { readTerraform, readTerraformJson } from './cloud/terraform';
import { readCompose } from './compose';
import { isKubernetes, readKubernetes } from './kubernetes';
import { isDict, readYaml, text as asText, type Source } from './source';
import { ReadError, type Format, type Plan } from './types';

/** A brace after a block header is Terraform, YAML and JSON never look so. */
const HCL =
  /^\s*(?:(?:resource|data)\s+"[^"]+"\s+"[^"]+"|(?:module|provider|variable|output)\s+"[^"]+"|terraform|locals)\s*\{/m;
const BICEP =
  /^\s*(?:resource|module)\s+\w+\s+'[^']+'\s*=|^\s*targetScope\s*=|^\s*param\s+\w+\s+\w+/m;
const HELM =
  /\{\{-?\s*(?:\.Values|\.Release|\.Chart|include|template|toYaml|if|range|with)\b/;

const formatOf = (sources: Source[]): Format => {
  const values = sources.map(source => source.value);
  if (values.some(isKubernetes)) return 'kubernetes';
  for (const value of values) {
    if (!isDict(value)) continue;
    if (isDict(value.services)) return 'compose';
    if (isDict(value.Resources)) return 'cloudformation';
    if (
      /deploymentTemplate\.json/i.test(asText(value.$schema)) ||
      (value.contentVersion && value.resources)
    )
      return 'arm';
    if (value.resource || value.module || value.data) return 'terraform';
  }
  throw new ReadError('unknown');
};

/** Text in, network out. Throws a `ReadError` that says what is wrong. */
export const readPlan = (input: string): Plan => {
  const source = input.replace(/^\uFEFF/, '');
  if (!source.trim()) throw new ReadError('empty');
  if (BICEP.test(source)) throw new ReadError('bicep');
  if (HCL.test(source)) return checked(readTerraform(source));
  if (HELM.test(source)) throw new ReadError('helm');

  const documents = readYaml(source);
  if (!documents.length) throw new ReadError('unknown');
  const one = (key: string) =>
    documents.find(d => isDict(d.value) && d.value[key]) ?? documents[0];
  switch (formatOf(documents)) {
    case 'compose':
      return checked(readCompose(one('services')));
    case 'kubernetes':
      return checked(
        readKubernetes(documents.filter(d => isKubernetes(d.value))),
        documents.some(d => isDict(d.value) && d.value.kind === 'Kustomization')
      );
    case 'cloudformation':
      return checked(readCloudFormation(one('Resources')));
    case 'arm':
      return checked(readArm(one('resources')));
    case 'terraform':
      return checked(readTerraformJson(documents));
  }
};

const checked = (plan: Plan, kustomize = false): Plan => {
  if (!plan.stations.length)
    throw new ReadError(kustomize ? 'kustomize' : 'no-stations');
  return plan;
};
