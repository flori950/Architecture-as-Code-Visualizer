import { isPlainSecret } from '../hosts';
import type { Path, Source } from '../source';
import type { Plan } from '../types';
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

/** AWS names that differ from Terraform's by more than their spelling. */
const TYPES: Record<string, string> = {
  'EC2::VPC': 'aws_vpc',
  'EC2::Subnet': 'aws_subnet',
  'EC2::SecurityGroup': 'aws_security_group',
  'EC2::SecurityGroupIngress': 'aws_vpc_security_group_ingress_rule',
  'EC2::Instance': 'aws_instance',
  'EC2::LaunchTemplate': 'aws_launch_template',
  'EC2::EIP': 'aws_eip',
  'EC2::EIPAssociation': 'aws_eip_association',
  'EC2::NetworkInterface': 'aws_network_interface',
  'EC2::VPCPeeringConnection': 'aws_vpc_peering_connection',
  'EC2::TransitGateway': 'aws_ec2_transit_gateway',
  'AutoScaling::AutoScalingGroup': 'aws_autoscaling_group',
  'AutoScaling::LaunchConfiguration': 'aws_launch_configuration',
  'ElasticLoadBalancingV2::LoadBalancer': 'aws_lb',
  'ElasticLoadBalancingV2::Listener': 'aws_lb_listener',
  'ElasticLoadBalancingV2::ListenerRule': 'aws_lb_listener_rule',
  'ElasticLoadBalancingV2::TargetGroup': 'aws_lb_target_group',
  'ElasticLoadBalancing::LoadBalancer': 'aws_elb',
  'ECS::Service': 'aws_ecs_service',
  'ECS::TaskDefinition': 'aws_ecs_task_definition',
  'EKS::Cluster': 'aws_eks_cluster',
  'EKS::Nodegroup': 'aws_eks_node_group',
  'Lambda::Function': 'aws_lambda_function',
  'Lambda::EventSourceMapping': 'aws_lambda_event_source_mapping',
  'Lambda::Url': 'aws_lambda_function_url',
  'ApiGateway::RestApi': 'aws_api_gateway_rest_api',
  'ApiGateway::Method': 'aws_api_gateway_method',
  'ApiGatewayV2::Api': 'aws_apigatewayv2_api',
  'ApiGatewayV2::Integration': 'aws_apigatewayv2_integration',
  'ApiGatewayV2::Route': 'aws_apigatewayv2_route',
  'AppSync::GraphQLApi': 'aws_appsync_graphql_api',
  'AppSync::DataSource': 'aws_appsync_datasource',
  'AppRunner::Service': 'aws_apprunner_service',
  'Amplify::App': 'aws_amplify_app',
  'Batch::JobDefinition': 'aws_batch_job_definition',
  'CloudFront::Distribution': 'aws_cloudfront_distribution',
  'Cognito::UserPool': 'aws_cognito_user_pool',
  'RDS::DBInstance': 'aws_db_instance',
  'RDS::DBCluster': 'aws_rds_cluster',
  'RDS::DBSubnetGroup': 'aws_db_subnet_group',
  'DocDB::DBCluster': 'aws_docdb_cluster',
  'DynamoDB::Table': 'aws_dynamodb_table',
  'DynamoDB::GlobalTable': 'aws_dynamodb_table',
  'ElastiCache::CacheCluster': 'aws_elasticache_cluster',
  'ElastiCache::ReplicationGroup': 'aws_elasticache_replication_group',
  'ElastiCache::ServerlessCache': 'aws_elasticache_serverless_cache',
  'ElastiCache::SubnetGroup': 'aws_elasticache_subnet_group',
  'OpenSearchService::Domain': 'aws_opensearch_domain',
  'Redshift::Cluster': 'aws_redshift_cluster',
  'S3::Bucket': 'aws_s3_bucket',
  'S3::BucketPolicy': 'aws_s3_bucket_policy',
  'EFS::FileSystem': 'aws_efs_file_system',
  'SQS::Queue': 'aws_sqs_queue',
  'SNS::Topic': 'aws_sns_topic',
  'SNS::Subscription': 'aws_sns_topic_subscription',
  'Kinesis::Stream': 'aws_kinesis_stream',
  'KinesisFirehose::DeliveryStream': 'aws_kinesis_firehose_delivery_stream',
  'MSK::Cluster': 'aws_msk_cluster',
  'AmazonMQ::Broker': 'aws_mq_broker',
  'Events::Rule': 'aws_cloudwatch_event_rule',
  'Events::EventBus': 'aws_cloudwatch_event_bus',
  'Scheduler::Schedule': 'aws_scheduler_schedule',
  'StepFunctions::StateMachine': 'aws_sfn_state_machine',
  'ElasticBeanstalk::Environment': 'aws_elastic_beanstalk_environment',
  'IAM::Role': 'aws_iam_role',
  'IAM::Policy': 'aws_iam_role_policy',
  'IAM::ManagedPolicy': 'aws_iam_role_policy',
  'IAM::InstanceProfile': 'aws_iam_instance_profile',
  'SecretsManager::Secret': 'aws_secretsmanager_secret',
  'SSM::Parameter': 'aws_ssm_parameter',
  'Serverless::Function': 'aws_lambda_function',
  'Serverless::Api': 'aws_api_gateway_rest_api',
  'Serverless::HttpApi': 'aws_apigatewayv2_api',
  'Serverless::SimpleTable': 'aws_dynamodb_table',
  'Serverless::StateMachine': 'aws_sfn_state_machine',
};
/** Rights, logs, alarms and plumbing, as in the catalog for Terraform. */
const QUIET =
  /^(IAM|KMS|Logs|CloudWatch|CertificateManager|Route53|WAFv2|ECR|SSM|Backup|Budgets|ApplicationAutoScaling|CodeBuild|CodeDeploy|CodePipeline|ServiceDiscovery|SES|GuardDuty|Config|CloudTrail|SecretsManager|CloudFormation|SAM)::|^(EC2::(InternetGateway|VPCGatewayAttachment|Route|RouteTable|SubnetRouteTableAssociation|NatGateway|KeyPair|Volume|VPCEndpoint|FlowLog|NetworkAcl.*|SecurityGroupEgress)|CloudFront::(?!Distribution).*|ApiGateway(V2)?::.*|Lambda::(Permission|Version|Alias|Layer.*)|S3::.*|SQS::QueuePolicy|SNS::TopicPolicy|ECS::Cluster.*|Cognito::.*|RDS::(DBParameterGroup|DBClusterParameterGroup|OptionGroup)|AutoScaling::(ScalingPolicy|LifecycleHook|ScheduledAction)|ElastiCache::(ParameterGroup|User.*)|EFS::.*|Events::(Connection|ApiDestination)|AppSync::.*|Amplify::.*|Batch::.*|CDK::.*|Serverless::(LayerVersion|Connector|Application))$/;

/** `VpcSecurityGroupIds` → `vpc_security_group_ids` */
export const snake = (key: string): string =>
  key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

const OUTSIDE = 'outside:vpc';
const NETWORK = /vpc|subnet/i;

type Raw = Record<string, unknown>;
const raw = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Raw)
    : {};

export const readCloudFormation = ({ value, at }: Source): Plan => {
  const template = raw(value);
  const all = raw(template.Resources);
  const parameters = raw(template.Parameters);
  let outside = false;

  const unknown = (parts: Value[]): Value => {
    const refs = parts.flatMap(part => mentions(part)).map(m => m.ref);
    return refs.length ? new Mixed(refs) : null;
  };
  const joined = (parts: Value[]): Value =>
    textOf(new Mixed(parts)) || unknown(parts);

  const named = (name: string, path: string[] = []): Value => {
    if (name in all) return new Ref(name, path);
    const parameter = raw(parameters[name]);
    const preset = parameter.Default;
    if (typeof preset === 'string' || typeof preset === 'number') return preset;
    if (
      name in parameters &&
      NETWORK.test(`${name} ${String(parameter.Type)}`)
    ) {
      outside = true;
      return new Ref(OUTSIDE);
    }
    return name in parameters ? new Ref(`var.${name}`) : null;
  };

  const intrinsic = (name: string, arg: unknown): Value => {
    const args = Array.isArray(arg) ? arg : [arg];
    switch (name) {
      case 'Ref':
        return named(String(arg));
      case 'Fn::GetAtt': {
        const [target, ...path] = args.flatMap(part => String(part).split('.'));
        return named(target, path);
      }
      case 'Fn::Sub': {
        const extra = raw(args[1]);
        return joined(
          String(args[0])
            .split(/(\$\{[^}]+\})/)
            .filter(Boolean)
            .map(piece => {
              const inner = /^\$\{([^!][^}]*)\}$/.exec(piece)?.[1].trim();
              if (!inner) return piece.replace('${!', '${');
              if (inner in extra) return convert(extra[inner]);
              const [target, ...path] = inner.split('.');
              return named(target, path);
            })
        );
      }
      case 'Fn::Join':
        return joined(
          listOf(convert(args[1])).flatMap((part, i) =>
            i && args[0] ? [String(args[0]), part] : [part]
          )
        );
      case 'Fn::If': {
        return firstKnown(args.slice(1).map(convert));
      }
      case 'Fn::Select': {
        const items = convert(args[1]);
        return Array.isArray(items)
          ? (items[Number(args[0])] ?? null)
          : unknown([items]);
      }
      case 'Fn::Base64':
        return convert(arg);
      case 'Fn::ImportValue': {
        const text = JSON.stringify(arg);
        if (!NETWORK.test(text)) return null;
        outside = true;
        return new Ref(OUTSIDE);
      }
      default:
        return unknown(args.map(convert));
    }
  };

  const convert = (item: unknown): Value => {
    if (Array.isArray(item)) return item.map(convert);
    if (typeof item !== 'object' || item === null)
      return (item as string | number | boolean | null | undefined) ?? null;
    const entries = Object.entries(item);
    const [first] = entries;
    if (entries.length === 1 && /^(Ref$|Condition$|Fn::)/.test(first[0]))
      return intrinsic(first[0], first[1]);
    return Object.fromEntries(
      entries.map(([key, inner]) => [snake(key), convert(inner)])
    );
  };

  // ---- Passwords typed into the template
  const secrets: Secret[] = [];
  const search = (item: unknown, key: string, path: Path): void => {
    if (typeof item === 'string') {
      if (isPlainSecret(key, item)) secrets.push({ key, range: at(path) });
      return;
    }
    if (Array.isArray(item)) {
      item.forEach((inner, i) => search(inner, key, [...path, i]));
      return;
    }
    const entry = raw(item);
    // Container definitions list `{Name: …, Value: …}`.
    if (typeof entry.Name === 'string' && typeof entry.Value === 'string') {
      search(entry.Value, entry.Name, [...path, 'Value']);
      return;
    }
    for (const [name, inner] of Object.entries(entry))
      if (!/^(Fn::|Ref$)/.test(name)) search(inner, name, [...path, name]);
  };
  for (const [name, parameter] of Object.entries(parameters))
    search(raw(parameter).Default, name, ['Parameters', name, 'Default']);

  // The CDK adds a checksum to every name: `ShopDB173FD65A` → `ShopDB`
  const isSynthesized = JSON.stringify(all).includes('"aws:cdk:path"');
  const nameOf = (id: string) =>
    (isSynthesized && /^(.+?)[0-9A-F]{8}$/.exec(id)?.[1]) || id;

  const globals = raw(raw(template.Globals).Function);
  const resources = Object.entries(all).map(([id, entry]): Resource => {
    const resource = raw(entry);
    const kind = String(resource.Type ?? '');
    const short = kind.replace(/^AWS::/, '');
    const serverless = short === 'Serverless::Function';
    const properties = raw(resource.Properties);
    search(properties, '', ['Resources', id, 'Properties']);
    const body = convert(
      serverless
        ? {
            ...globals,
            ...properties,
            // Both environments apply, not only the closer one.
            Globals: globals.Environment,
          }
        : properties
    );
    const data: Dict = isDict(body) ? body : {};
    if (serverless) {
      // An API event means that the API calls the function.
      const events = Object.entries(raw(properties.Events));
      const calls = events.filter(([, e]) =>
        /^(Http)?Api$/.test(String(raw(e).Type))
      );
      const gates = calls.flatMap(([, e]) =>
        mentions(convert(raw(e).Properties)).map(m => m.ref)
      );
      data.served_by = gates;
      data.events_without_api = calls.length > 0 && !gates.length;
      data.events = events
        .filter(event => !calls.includes(event))
        .map(([, e]) => convert(raw(e).Properties));
    }
    data.depends_on = listOf(resource.DependsOn as Value).map(name =>
      named(textOf(name))
    );
    return {
      id,
      type:
        TYPES[short] ??
        (QUIET.test(short) || !kind.startsWith('AWS::')
          ? 'aws_iam_other'
          : kind),
      name: nameOf(id),
      body: data,
      range: at(['Resources', id]),
    };
  });
  if (outside)
    resources.push({
      id: OUTSIDE,
      type: 'variable_net',
      name: 'VPC',
      body: {},
      range: [1, 1],
    });
  return networkOf('cloudformation', resources, secrets);
};
