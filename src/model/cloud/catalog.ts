import type { Look } from '../types';

/**
 * What a cloud resource means for the map, by its Terraform type. The other
 * formats translate their types into these names first.
 *
 * - net: a line
 * - station: runs, stores or forwards something
 * - wire: connects others, `front` needs `back`
 * - extra: belongs to the resource named in `owner`, e.g. a policy to a role
 * - part: used by others, whatever it mentions they need as well
 * - place, guard: subnets and firewalls, they say where and who
 * - bridge: joins two networks
 * - skip: means nothing for the map
 */
export type Kind =
  | { role: 'station'; look: Look; label: string; about: string[] }
  | { role: 'wire'; front: string[]; back: string[] }
  | { role: 'extra'; owner: string[] }
  | { role: 'net' | 'part' | 'nic' | 'place' | 'guard' | 'bridge' | 'skip' };

/** Look, name on the map, and attributes that say more about it. */
const STATIONS: Record<
  string,
  [look: Look, label: string, ...about: string[]]
> = {
  // ---- AWS
  aws_instance: ['app', 'EC2', 'instance_type'],
  aws_spot_instance_request: ['app', 'EC2 Spot', 'instance_type'],
  aws_autoscaling_group: ['app', 'Auto Scaling'],
  aws_ecs_service: ['app', 'ECS', 'launch_type'],
  aws_eks_cluster: ['app', 'EKS', 'version'],
  aws_lambda_function: ['app', 'Lambda', 'runtime'],
  aws_apprunner_service: ['app', 'App Runner'],
  aws_elastic_beanstalk_environment: ['app', 'Beanstalk'],
  aws_lightsail_instance: ['app', 'Lightsail', 'bundle_id'],
  aws_amplify_app: ['web', 'Amplify'],
  aws_batch_job_definition: ['job', 'Batch'],
  aws_glue_job: ['job', 'Glue'],
  aws_sfn_state_machine: ['job', 'Step Functions'],
  aws_cloudwatch_event_rule: ['job', 'EventBridge', 'schedule_expression'],
  aws_scheduler_schedule: ['job', 'Scheduler', 'schedule_expression'],
  aws_lb: ['web', 'Load Balancer'],
  aws_elb: ['web', 'Load Balancer'],
  aws_api_gateway_rest_api: ['web', 'API Gateway'],
  aws_apigatewayv2_api: ['web', 'API Gateway', 'protocol_type'],
  aws_appsync_graphql_api: ['web', 'AppSync'],
  aws_cloudfront_distribution: ['web', 'CloudFront'],
  aws_cognito_user_pool: ['app', 'Cognito'],
  aws_db_instance: ['db', 'RDS', 'engine'],
  aws_rds_cluster: ['db', 'Aurora', 'engine'],
  aws_dynamodb_table: ['db', 'DynamoDB'],
  aws_docdb_cluster: ['db', 'DocumentDB'],
  aws_neptune_cluster: ['db', 'Neptune'],
  aws_redshift_cluster: ['db', 'Redshift'],
  aws_redshiftserverless_workgroup: ['db', 'Redshift'],
  aws_opensearch_domain: ['db', 'OpenSearch', 'engine_version'],
  aws_opensearchserverless_collection: ['db', 'OpenSearch'],
  aws_elasticache_cluster: ['cache', 'ElastiCache', 'engine'],
  aws_elasticache_replication_group: ['cache', 'ElastiCache', 'engine'],
  aws_elasticache_serverless_cache: ['cache', 'ElastiCache', 'engine'],
  aws_memorydb_cluster: ['cache', 'MemoryDB'],
  aws_s3_bucket: ['files', 'S3'],
  aws_efs_file_system: ['files', 'EFS'],
  aws_sqs_queue: ['queue', 'SQS'],
  aws_sns_topic: ['queue', 'SNS'],
  aws_kinesis_stream: ['queue', 'Kinesis'],
  aws_kinesis_firehose_delivery_stream: ['queue', 'Firehose'],
  aws_msk_cluster: ['queue', 'MSK'],
  aws_mq_broker: ['queue', 'Amazon MQ', 'engine_type'],
  aws_cloudwatch_event_bus: ['queue', 'EventBridge'],
  // ---- Azure
  azurerm_linux_virtual_machine: ['app', 'VM', 'size', 'vm_size'],
  azurerm_linux_virtual_machine_scale_set: ['app', 'VM Scale Set', 'sku'],
  azurerm_linux_web_app: ['app', 'App Service'],
  azurerm_linux_function_app: ['app', 'Functions'],
  azurerm_container_app: ['app', 'Container App'],
  azurerm_container_app_job: ['job', 'Container App Job'],
  azurerm_container_group: ['app', 'Container Instance'],
  azurerm_kubernetes_cluster: ['app', 'AKS', 'kubernetes_version'],
  azurerm_cognitive_account: ['app', 'AI Services', 'kind'],
  azurerm_logic_app_workflow: ['job', 'Logic App'],
  azurerm_static_web_app: ['web', 'Static Web App'],
  azurerm_application_gateway: ['web', 'App Gateway'],
  azurerm_lb: ['web', 'Load Balancer'],
  azurerm_cdn_frontdoor_profile: ['web', 'Front Door'],
  azurerm_traffic_manager_profile: ['web', 'Traffic Manager'],
  azurerm_api_management: ['web', 'API Management'],
  azurerm_mssql_server: ['db', 'Azure SQL'],
  azurerm_postgresql_flexible_server: ['db', 'PostgreSQL', 'version'],
  azurerm_mysql_flexible_server: ['db', 'MySQL', 'version'],
  azurerm_cosmosdb_account: ['db', 'Cosmos DB'],
  azurerm_search_service: ['db', 'AI Search'],
  azurerm_redis_cache: ['cache', 'Redis'],
  azurerm_storage_account: ['files', 'Storage'],
  azurerm_servicebus_namespace: ['queue', 'Service Bus'],
  azurerm_eventhub_namespace: ['queue', 'Event Hubs'],
  azurerm_eventgrid_topic: ['queue', 'Event Grid'],
  azurerm_signalr_service: ['queue', 'SignalR'],
  // ---- Google Cloud
  google_compute_instance: ['app', 'Compute Engine', 'machine_type'],
  google_compute_instance_group_manager: ['app', 'Instance Group'],
  google_container_cluster: ['app', 'GKE'],
  google_cloud_run_v2_service: ['app', 'Cloud Run'],
  google_cloudfunctions2_function: ['app', 'Cloud Functions', 'runtime'],
  google_app_engine_application: ['app', 'App Engine'],
  google_cloud_run_v2_job: ['job', 'Cloud Run Job'],
  google_cloud_scheduler_job: ['job', 'Cloud Scheduler', 'schedule'],
  google_compute_global_forwarding_rule: ['web', 'Load Balancer'],
  google_api_gateway_gateway: ['web', 'API Gateway'],
  google_sql_database_instance: ['db', 'Cloud SQL', 'database_version'],
  google_alloydb_cluster: ['db', 'AlloyDB'],
  google_firestore_database: ['db', 'Firestore'],
  google_bigquery_dataset: ['db', 'BigQuery'],
  google_spanner_instance: ['db', 'Spanner'],
  google_bigtable_instance: ['db', 'Bigtable'],
  google_redis_instance: ['cache', 'Memorystore'],
  google_storage_bucket: ['files', 'Cloud Storage'],
  google_filestore_instance: ['files', 'Filestore'],
  google_pubsub_topic: ['queue', 'Pub/Sub'],
  // ---- IBM Cloud
  ibm_is_instance: ['app', 'Virtual Server', 'profile'],
  ibm_container_vpc_cluster: ['app', 'Kubernetes', 'kube_version'],
  ibm_code_engine_app: ['app', 'Code Engine'],
  ibm_code_engine_job: ['job', 'Code Engine'],
  ibm_is_lb: ['web', 'Load Balancer'],
  ibm_database: ['db', 'Databases', 'service'],
  ibm_cos_bucket: ['files', 'Object Storage'],
  ibm_resource_instance: ['app', 'IBM Cloud', 'service'],
  // ---- Hetzner, DigitalOcean, Docker
  hcloud_server: ['app', 'Server', 'server_type'],
  hcloud_load_balancer: ['web', 'Load Balancer'],
  digitalocean_droplet: ['app', 'Droplet', 'size'],
  digitalocean_app: ['app', 'App Platform'],
  digitalocean_loadbalancer: ['web', 'Load Balancer'],
  digitalocean_kubernetes_cluster: ['app', 'Kubernetes'],
  digitalocean_database_cluster: ['db', 'Database', 'engine'],
  digitalocean_spaces_bucket: ['files', 'Spaces'],
  docker_container: ['app', 'Container', 'image'],
  // ---- Modules whose inside is not part of the text
  module_station: ['app', '@module'],
};

/** Types that mean the same as one of the above. */
const SAME: Record<string, string> = {
  aws_alb: 'aws_lb',
  aws_alb_listener: 'aws_lb_listener',
  aws_alb_listener_rule: 'aws_lb_listener_rule',
  aws_alb_target_group: 'aws_lb_target_group',
  aws_alb_target_group_attachment: 'aws_lb_target_group_attachment',
  aws_elasticsearch_domain: 'aws_opensearch_domain',
  aws_default_vpc: 'aws_vpc',
  aws_default_subnet: 'aws_subnet',
  aws_subnets: 'aws_subnet',
  aws_subnet_ids: 'aws_subnet',
  aws_vpcs: 'aws_vpc',
  aws_default_security_group: 'aws_security_group',
  azurerm_virtual_machine: 'azurerm_linux_virtual_machine',
  azurerm_windows_virtual_machine: 'azurerm_linux_virtual_machine',
  azurerm_virtual_machine_scale_set: 'azurerm_linux_virtual_machine_scale_set',
  azurerm_windows_virtual_machine_scale_set:
    'azurerm_linux_virtual_machine_scale_set',
  azurerm_app_service: 'azurerm_linux_web_app',
  azurerm_windows_web_app: 'azurerm_linux_web_app',
  azurerm_function_app: 'azurerm_linux_function_app',
  azurerm_windows_function_app: 'azurerm_linux_function_app',
  azurerm_function_app_flex_consumption: 'azurerm_linux_function_app',
  azurerm_static_site: 'azurerm_static_web_app',
  azurerm_frontdoor: 'azurerm_cdn_frontdoor_profile',
  azurerm_sql_server: 'azurerm_mssql_server',
  azurerm_postgresql_server: 'azurerm_postgresql_flexible_server',
  azurerm_mysql_server: 'azurerm_mysql_flexible_server',
  azurerm_managed_redis: 'azurerm_redis_cache',
  google_cloud_run_service: 'google_cloud_run_v2_service',
  google_cloudfunctions_function: 'google_cloudfunctions2_function',
  google_compute_forwarding_rule: 'google_compute_global_forwarding_rule',
  ibm_container_cluster: 'ibm_container_vpc_cluster',
};

/** Who asks whom: the resource in `front` needs the one in `back`. */
const WIRES: Record<string, [front: string, back: string]> = {
  aws_lb_listener: [
    'load_balancer_arn',
    'default_action default_actions target_group_arn',
  ],
  aws_lb_listener_rule: ['listener_arn', 'action actions'],
  aws_lb_target_group: ['', 'targets'],
  aws_lb_target_group_attachment: ['target_group_arn', 'target_id'],
  aws_elb_attachment: ['elb', 'instance'],
  aws_autoscaling_attachment: [
    'lb_target_group_arn alb_target_group_arn elb',
    'autoscaling_group_name',
  ],
  aws_lambda_event_source_mapping: ['function_name', 'event_source_arn'],
  aws_sns_topic_subscription: ['endpoint', 'topic_arn'],
  aws_cloudwatch_event_target: ['arn', 'rule event_bus_name'],
  aws_s3_bucket_notification: ['lambda_function queue topic', 'bucket'],
  aws_api_gateway_integration: ['rest_api_id', 'uri'],
  aws_api_gateway_method: ['rest_api_id', 'integration'],
  aws_apigatewayv2_integration: ['api_id', 'integration_uri'],
  aws_apigatewayv2_authorizer: ['api_id', 'jwt_configuration authorizer_uri'],
  aws_api_gateway_authorizer: ['rest_api_id', 'provider_arns authorizer_uri'],
  aws_appsync_datasource: [
    'api_id',
    'dynamodb_config lambda_config http_config relational_database_config',
  ],
  azurerm_lb_backend_address_pool: ['loadbalancer_id', ''],
  azurerm_lb_rule: ['loadbalancer_id', 'backend_address_pool_ids'],
  azurerm_network_interface_backend_address_pool_association: [
    'backend_address_pool_id',
    'network_interface_id',
  ],
  azurerm_cdn_frontdoor_origin_group: ['cdn_frontdoor_profile_id', ''],
  azurerm_cdn_frontdoor_origin: ['cdn_frontdoor_origin_group_id', 'host_name'],
  azurerm_api_management_api: ['api_management_name', 'service_url'],
  azurerm_traffic_manager_azure_endpoint: ['profile_id', 'target_resource_id'],
  azurerm_traffic_manager_external_endpoint: ['profile_id', 'target'],
  azurerm_eventgrid_event_subscription: [
    'azure_function_endpoint webhook_endpoint service_bus_queue_endpoint_id',
    'scope',
  ],
  google_compute_target_http_proxy: ['', 'url_map'],
  google_compute_target_https_proxy: ['', 'url_map'],
  google_compute_url_map: ['', 'default_service path_matcher'],
  google_compute_backend_service: ['', 'backend'],
  google_compute_backend_bucket: ['', 'bucket_name'],
  google_compute_region_network_endpoint_group: [
    '',
    'cloud_run cloud_function app_engine',
  ],
  google_pubsub_subscription: ['push_config', 'topic'],
  ibm_is_lb_listener: ['lb', 'default_pool'],
  ibm_is_lb_pool: ['lb', ''],
  ibm_is_lb_pool_member: ['pool', 'target_address target_id'],
  hcloud_load_balancer_target: ['load_balancer_id', 'server_id'],
};

/** Belongs to the resource its attribute points at. */
const EXTRAS: Record<string, string> = {
  aws_iam_role_policy: 'role roles',
  aws_iam_role_policy_attachment: 'role',
  aws_iam_policy_attachment: 'roles',
  aws_iam_role_policies_exclusive: 'role_name',
  aws_secretsmanager_secret_version: 'secret_id',
  aws_eks_node_group: 'cluster_name',
  aws_eks_fargate_profile: 'cluster_name',
  aws_rds_cluster_instance: 'cluster_identifier',
  aws_docdb_cluster_instance: 'cluster_identifier',
  aws_neptune_cluster_instance: 'cluster_identifier',
  aws_efs_mount_target: 'file_system_id',
  aws_apigatewayv2_route: 'api_id',
  aws_apigatewayv2_stage: 'api_id',
  aws_api_gateway_stage: 'rest_api_id',
  aws_api_gateway_deployment: 'rest_api_id',
  aws_lambda_function_url: 'function_name target_function_arn',
  aws_lambda_alias: 'function_name',
  aws_s3_bucket_website_configuration: 'bucket',
  aws_s3_bucket_policy: 'bucket',
  aws_s3_object: 'bucket',
  aws_ecs_task_set: 'service',
  aws_eip: 'instance network_interface',
  aws_eip_association: 'instance_id network_interface_id',
  aws_security_group_rule: 'security_group_id',
  aws_vpc_security_group_ingress_rule: 'security_group_id group_id',
  aws_network_interface_attachment: 'instance_id',
  azurerm_mssql_database: 'server_id server_name',
  azurerm_sql_database: 'server_name',
  azurerm_mssql_firewall_rule: 'server_id',
  azurerm_postgresql_flexible_server_database: 'server_id',
  azurerm_postgresql_flexible_server_firewall_rule: 'server_id',
  azurerm_mysql_flexible_database: 'server_name',
  azurerm_mysql_flexible_server_firewall_rule: 'server_name',
  azurerm_storage_container: 'storage_account_id storage_account_name',
  azurerm_storage_share: 'storage_account_id storage_account_name',
  azurerm_storage_queue: 'storage_account_id storage_account_name',
  azurerm_storage_blob: 'storage_account_name',
  azurerm_servicebus_queue: 'namespace_id',
  azurerm_servicebus_topic: 'namespace_id',
  azurerm_servicebus_subscription: 'topic_id',
  azurerm_eventhub: 'namespace_id namespace_name',
  azurerm_cosmosdb_sql_database: 'account_name',
  azurerm_cosmosdb_sql_container: 'account_name',
  azurerm_kubernetes_cluster_node_pool: 'kubernetes_cluster_id',
  azurerm_key_vault_secret: 'key_vault_id',
  azurerm_app_service_virtual_network_swift_connection: 'app_service_id',
  azurerm_network_security_rule: 'network_security_group_name',
  azurerm_network_interface_security_group_association: 'network_interface_id',
  azurerm_subnet_network_security_group_association: 'subnet_id',
  azurerm_cdn_frontdoor_endpoint: 'cdn_frontdoor_profile_id',
  azurerm_cdn_frontdoor_route: 'cdn_frontdoor_endpoint_id',
  google_sql_database: 'instance',
  google_sql_user: 'instance',
  google_alloydb_instance: 'cluster',
  google_container_node_pool: 'cluster',
  google_cloud_run_service_iam_member: 'service',
  google_cloud_run_v2_service_iam_member: 'name',
  google_secret_manager_secret_version: 'secret',
  ibm_is_floating_ip: 'target',
  ibm_is_security_group_rule: 'group',
  ibm_container_vpc_worker_pool: 'cluster',
  hcloud_server_network: 'server_id',
  hcloud_load_balancer_network: 'load_balancer_id',
  hcloud_load_balancer_service: 'load_balancer_id',
  hcloud_firewall_attachment: 'server_ids',
  hcloud_volume_attachment: 'server_id',
  digitalocean_firewall: 'droplet_ids',
  azurerm_private_endpoint:
    'private_service_connection private_link_service_connections',
  /** Children of Azure resources, `parent` is filled in by the reader. */
  azurerm_child: 'parent',
};

const roles = (role: Kind['role'], types: string) =>
  types
    .trim()
    .split(/\s+/)
    .map((type): [string, Kind] => [type, { role } as Kind]);

const KINDS = new Map<string, Kind>([
  ...roles(
    'net',
    `aws_vpc azurerm_virtual_network google_compute_network ibm_is_vpc
     hcloud_network digitalocean_vpc docker_network module_net variable_net`
  ),
  ...roles(
    'place',
    `aws_subnet aws_db_subnet_group aws_elasticache_subnet_group
     aws_docdb_subnet_group aws_neptune_subnet_group aws_redshift_subnet_group
     aws_memorydb_subnet_group aws_apprunner_vpc_connector
     aws_apigatewayv2_vpc_link azurerm_subnet azurerm_container_app_environment
     google_compute_subnetwork google_vpc_access_connector
     google_service_networking_connection ibm_is_subnet hcloud_network_subnet`
  ),
  ...roles(
    'guard',
    `aws_security_group azurerm_network_security_group google_compute_firewall
     ibm_is_security_group hcloud_firewall`
  ),
  ...roles(
    'part',
    `aws_launch_template aws_launch_configuration aws_ecs_task_definition
     aws_iam_role aws_iam_policy aws_iam_policy_document aws_iam_instance_profile
     aws_secretsmanager_secret aws_ssm_parameter aws_cloudfront_vpc_origin
     azurerm_key_vault azurerm_user_assigned_identity
     google_compute_instance_template google_secret_manager_secret ibm_is_instance_template docker_image
     module_part`
  ),
  ...roles(
    'nic',
    `aws_network_interface azurerm_network_interface
     ibm_is_virtual_network_interface`
  ),
  ...roles(
    'bridge',
    `aws_vpc_peering_connection aws_vpc_peering_connection_accepter
     aws_ec2_transit_gateway aws_ec2_transit_gateway_vpc_attachment
     aws_vpc_endpoint_service azurerm_virtual_network_peering azurerm_virtual_hub
     google_compute_network_peering ibm_tg_gateway`
  ),
  ...Object.entries(STATIONS).map(
    ([type, [look, label, ...about]]): [string, Kind] => [
      type,
      { role: 'station', look, label, about },
    ]
  ),
  ...Object.entries(WIRES).map(([type, [front, back]]): [string, Kind] => [
    type,
    {
      role: 'wire',
      front: front.split(' ').filter(Boolean),
      back: back.split(' ').filter(Boolean),
    },
  ]),
  ...Object.entries(EXTRAS).map(([type, owner]): [string, Kind] => [
    type,
    { role: 'extra', owner: [...owner.split(' '), 'parent'] },
  ]),
]);

/**
 * Attributes that point the other way: a server names the load balancer that
 * sends it its traffic, but it is the load balancer that needs the server.
 */
const SERVED =
  /^(served_by|load_balancers?|load_balancer_names|(alb_|lb_)?target_group_arns?|traffic_sources?|\w*backend_address_pools?(_ids?)?)$/;
const TRIGGERS: Record<string, string> = {
  aws_cloudwatch_event_rule: 'targets',
  aws_scheduler_schedule: 'target',
  aws_s3_bucket: 'notification_configuration',
  aws_sns_topic: 'subscription',
  google_cloud_scheduler_job: 'http_target',
};

export const isServed = (type: string, path: string[]): boolean =>
  path.some(key => SERVED.test(key)) || TRIGGERS[canonical(type)] === path[0];

/** Reachable from the internet by nature, always over HTTPS. */
export const PUBLIC = new Set([
  'aws_cloudfront_distribution',
  'aws_api_gateway_rest_api',
  'aws_apigatewayv2_api',
  'aws_appsync_graphql_api',
  'aws_apprunner_service',
  'aws_amplify_app',
  'aws_elastic_beanstalk_environment',
  'azurerm_linux_web_app',
  'azurerm_linux_function_app',
  'azurerm_static_web_app',
  'azurerm_cdn_frontdoor_profile',
  'azurerm_traffic_manager_profile',
  'azurerm_api_management',
  'google_cloud_run_v2_service',
  'google_cloudfunctions2_function',
  'google_app_engine_application',
  'google_api_gateway_gateway',
  'ibm_code_engine_app',
  'digitalocean_app',
]);

/** Left out on purpose: names, rights, logs, keys and plumbing. */
const SKIP =
  /^(random|null|tls|local|archive|time|external|http|template|cloudinit|terraform|acme|dns|github|gitlab)(_|$)|^aws_(iam|kms|athena|cloudwatch|acm|route|route53|internet_gateway|nat_gateway|egress_only|main_route|network_acl|default|key_pair|ami|availability_zones|caller_identity|region|partition|ecr|ecs_cluster|ecs_capacity|wafv2|waf|guardduty|config|cloudtrail|backup|budgets|appautoscaling|autoscaling|lambda_(permission|layer|provisioned|code)|s3_bucket|s3_account|sqs_queue|sns_topic|db_(parameter|option|snapshot|proxy)|rds_(cluster_parameter|orderable|engine)|elasticache_(parameter|user)|api_gateway|apigatewayv2|cognito|ssm|secretsmanager|cloudfront|vpc|flow_log|ebs|volume|dynamodb|eks|codebuild|codepipeline|codedeploy|codestar|service_discovery|placement|launch|ses|sesv2|shield|xray|lb|elb|opensearch|inspector|securityhub|organizations|ssoadmin|sfn|msk|kinesis|efs|elastic_beanstalk|canonical|prefix|ip_ranges|arn|customer|dhcp|ec2)(_|$)|^azurerm_(resource_group|dashboard_grafana|container_app|client_config|subscription|service_plan|app_service_plan|public_ip|log_analytics|application_insights|monitor|role|private_dns|dns|route|nat_gateway|managed_disk|availability_set|key_vault|container_registry|firewall_policy|storage|network_watcher|user_assigned|policy|management|bastion|virtual_machine_(data|extension)|subnet|network_interface|lb|cdn|frontdoor|application_security|backup|recovery|automation|consumption|cosmosdb|mssql|postgresql|mysql|redis|api_management|linux|windows|app_service|eventgrid|web_application_firewall|proximity|image|shared_image|ssh)(_|$)|^google_(project|service_account|iam|storage|compute_(address|global_address|router|route|ssl|managed_ssl|health_check|http_health|region_health|disk|firewall_policy|security_policy|network_endpoint|project|zones|regions|image|snapshot|resource_policy|autoscaler|region_autoscaler|instance_iam)|dns|kms|logging|monitoring|artifact_registry|container_registry|cloudbuild|secret_manager|certificate_manager|pubsub|cloud_run|cloudfunctions|cloudfunctions2|bigquery|client|organization|billing|folder|sql|vpc_access|service_networking|firebase|app_engine|endpoints)(_|$)|^ibm_(resource_group|iam|is_(ssh_key|image|images|public_gateway|network_acl|volume|zones|instance_profile|vpc_address_prefix|subnet|security_group|lb|vpc_routing|flow_log|instance_volume)|cis|kms|kp|resource_key|cos|code_engine_project|container|sm|schematics|en)(_|$)|^hcloud_(ssh_key|volume|floating_ip|primary_ip|certificate|managed_certificate|uploaded_certificate|placement_group|image|location|datacenter|rdns|snapshot|network_route|zone)|^digitalocean_(ssh_key|project|domain|record|certificate|volume|firewall|reserved_ip|floating_ip|tag|container_registry|database_)|^docker_(volume|registry|config|secret|network|image)|^(cloudflare|kubernetes|helm|kubectl|argocd|vault|datadog|newrelic|grafana|sentry|pagerduty)_/;

export const canonical = (type: string): string =>
  SAME[type] ??
  // Google has most parts of a load balancer twice, also as a regional one.
  type.replace(
    /^google_compute_region_(?!network_endpoint)/,
    'google_compute_'
  );

/** `undefined` for types nobody has thought of yet. */
export const kindOf = (type: string): Kind | undefined =>
  KINDS.get(canonical(type)) ??
  (SKIP.test(canonical(type)) ? { role: 'skip' } : undefined);

/** Names of the provider lines, for services without a network of their own. */
const PROVIDERS: Record<string, string> = {
  aws: 'AWS',
  azurerm: 'Azure',
  google: 'Google Cloud',
  ibm: 'IBM Cloud',
  hcloud: 'Hetzner',
  digitalocean: 'DigitalOcean',
  docker: 'Docker',
};

export const providerOf = (type: string): string | undefined =>
  PROVIDERS[type.split('_')[0]];
