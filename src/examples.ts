import arm from './examples/azure-arm.json?raw';
import cloudformation from './examples/cloudformation.yaml?raw';
import compose from './examples/compose.yml?raw';
import ibm from './examples/ibm-cloud.tf?raw';
import kubernetes from './examples/kubernetes.yml?raw';
import terraform from './examples/terraform.tf?raw';

export interface Example {
  id: string;
  title: string;
  filename: string;
  content: string;
  /** Closed at the start, so the map shows at once what it can do. */
  closed: string[];
}

/** Bundled with the app, so they work offline and without a request. */
export const examples: Example[] = [
  {
    id: 'compose',
    title: 'Docker Compose',
    filename: 'compose.yml',
    content: compose,
    closed: ['queue'],
  },
  {
    id: 'kubernetes',
    title: 'Kubernetes',
    filename: 'kubernetes.yml',
    content: kubernetes,
    closed: [],
  },
  {
    id: 'terraform',
    title: 'Terraform',
    filename: 'terraform.tf',
    content: terraform,
    closed: [],
  },
  {
    id: 'cloudformation',
    title: 'CloudFormation',
    filename: 'cloudformation.yaml',
    content: cloudformation,
    closed: [],
  },
  {
    id: 'arm',
    title: 'Azure ARM',
    filename: 'azure-arm.json',
    content: arm,
    closed: [],
  },
  {
    id: 'ibm',
    title: 'IBM Cloud',
    filename: 'ibm-cloud.tf',
    content: ibm,
    closed: [],
  },
];
