import type { ParsedData } from '../types';
import dockerCompose from '../examples/docker-compose-example.yml?raw';
import kubernetes from '../examples/kubernetes-example.yml?raw';
import terraform from '../examples/terraform-example.tf?raw';
import cloudFormation from '../examples/cloudformation-example.yaml?raw';
import azureArm from '../examples/azure-arm-example.json?raw';
import ibmCloud from '../examples/ibm-cloud-example.json?raw';

export interface Example {
  id: string;
  title: string;
  format: ParsedData['format'];
  filename: string;
  summary: string;
  content: string;
}

/**
 * Bundled with the app (Vite `?raw` imports), so loading an example needs no
 * network request and works offline.
 */
export const examples: Example[] = [
  {
    id: 'compose',
    title: 'Web application stack',
    format: 'docker-compose',
    filename: 'compose.yml',
    summary:
      'nginx, Node API, PostgreSQL, Redis and Prometheus on three networks',
    content: dockerCompose,
  },
  {
    id: 'kubernetes',
    title: 'Microservices on Kubernetes',
    format: 'kubernetes',
    filename: 'kubernetes.yml',
    summary: 'Deployments, Services and a StatefulSet database',
    content: kubernetes,
  },
  {
    id: 'terraform',
    title: 'AWS network and database',
    format: 'terraform',
    filename: 'main.tf',
    summary: 'VPC, subnets, security groups, load balancer and RDS',
    content: terraform,
  },
  {
    id: 'cloudformation',
    title: 'Static site with contact API',
    format: 'cloudformation',
    filename: 'template.yaml',
    summary:
      'S3, CloudFront, Lambda, API Gateway and DynamoDB, short-form tags',
    content: cloudFormation,
  },
  {
    id: 'azure-arm',
    title: 'Azure virtual machine',
    format: 'azure-arm',
    filename: 'azuredeploy.json',
    summary: 'VM, virtual network, storage account and network security group',
    content: azureArm,
  },
  {
    id: 'ibm-cloud',
    title: 'IBM Cloud VPC',
    format: 'ibm-cloud',
    filename: 'ibm-cloud.json',
    summary: 'VPC, virtual server, load balancer and Cloud Object Storage',
    content: ibmCloud,
  },
];

export const FORMAT_LABELS: Record<ParsedData['format'], string> = {
  'docker-compose': 'Docker Compose',
  kubernetes: 'Kubernetes',
  terraform: 'Terraform',
  cloudformation: 'CloudFormation',
  'azure-arm': 'Azure ARM',
  'ibm-cloud': 'IBM Cloud',
  unknown: 'Unknown',
};
