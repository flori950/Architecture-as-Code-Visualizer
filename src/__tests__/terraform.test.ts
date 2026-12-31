import { describe, expect, it } from 'vitest';
import { parseHcl } from '../model/cloud/hcl';
import { ReadError } from '../model/types';
import { exits, found, read, stops, ways } from './plan';

describe('HCL', () => {
  const line = (source: string) => {
    try {
      parseHcl(source);
    } catch (error) {
      if (error instanceof ReadError) return error.line;
    }
    return undefined;
  };

  it('understands comments, heredocs, templates and one-line blocks', () => {
    const { blocks } = parseHcl(`
# a comment with "quotes" and { braces
// another
/* and
   one more */
resource "a" "b" { name = "x" }
resource "c" "d" {
  text = <<-EOT
    resource "not" "real" { "
    \${a.b.id} and %{ if var.x }yes%{ endif }
  EOT
  list = [for s in var.items : upper(s) if s != ""]
  map  = { for k, v in var.map : k => v... }
  pick = var.on ? a.b[0].id : null
  sum  = -1 + 2 * (3 - 4) >= 5 && !var.off
  all  = a.b[*].id
  esc  = "costs $\${money} \\"now\\""
}
`);
    expect(blocks.map(b => b.labels)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(blocks[1].range).toEqual([7, 18]);
    expect(blocks[1].body.attributes.get('esc')?.expr).toEqual({
      kind: 'value',
      value: 'costs ${money} "now"',
    });
  });

  it('says in which line it got lost', () => {
    expect(line('resource "a" "b" {\n  x = 1\n')).toBe(1);
    expect(line('a "b" {\n  x = "open\n}')).toBe(2);
    expect(line('a "b" {\n  x = = 1\n}')).toBe(2);
    expect(line('a "b" {}\n')).toBeUndefined();
  });
});

describe('Terraform', () => {
  it('walks from the load balancer to the service behind it', () => {
    const plan = read(`
      resource "aws_vpc" "main" { tags = { Name = "shop" } }
      resource "aws_subnet" "a" { vpc_id = aws_vpc.main.id }
      resource "aws_lb" "front" { subnets = [aws_subnet.a.id] }
      resource "aws_lb_target_group" "web" { vpc_id = aws_vpc.main.id }
      resource "aws_lb_listener" "http" {
        load_balancer_arn = aws_lb.front.arn
        port              = 80
        default_action { target_group_arn = aws_lb_target_group.web.arn }
      }
      resource "aws_ecs_task_definition" "web" {
        container_definitions = jsonencode([{
          environment = [{ name = "DB", value = aws_db_instance.db.address }]
        }])
      }
      resource "aws_ecs_service" "web" {
        task_definition = aws_ecs_task_definition.web.arn
        network_configuration { subnets = aws_subnet.a[*].id }
        load_balancer { target_group_arn = aws_lb_target_group.web.arn }
      }
      resource "aws_db_instance" "db" { db_subnet_group_name = aws_db_subnet_group.db.name }
      resource "aws_db_subnet_group" "db" { subnet_ids = [aws_subnet.a.id] }
    `);
    expect(ways(plan)).toEqual(['front → web', 'web → db']);
    expect(stops(plan)).toEqual(['front: shop', 'web: shop', 'db: shop']);
    expect(exits(plan)).toEqual({ front: ['80'] });
  });

  it('follows locals, variables, conditions and dynamic blocks', () => {
    const plan = read(`
      variable "port" { default = 8443 }
      variable "own_vpc" { default = true }
      variable "vpc_id" {}
      locals {
        loop   = local.loop
        vpc_id = var.own_vpc ? aws_vpc.main[0].id : var.vpc_id
        rules  = { a = var.port, b = 9000 }
      }
      resource "aws_vpc" "main" { count = var.own_vpc ? 1 : 0 }
      resource "aws_security_group" "g" {
        vpc_id = local.vpc_id
        dynamic "ingress" {
          for_each = local.rules
          iterator = rule
          content {
            from_port   = rule.value
            to_port     = rule.value
            cidr_blocks = ["0.0.0.0/0"]
          }
        }
      }
      resource "aws_instance" "vm" {
        vpc_security_group_ids      = [aws_security_group.g.id]
        associate_public_ip_address = true
        count                       = 3
      }
    `);
    expect(exits(plan)).toEqual({ vm: ['8443', '9000'] });
    expect(stops(plan)).toEqual(['vm: VPC']);
    expect(plan.stations[0]).toMatchObject({ copies: 3, detail: '3× EC2' });
  });

  it('knows a network that is only handed in', () => {
    const plan = read(`
      variable "subnet_ids" { type = list(string) }
      variable "network_zone" {}
      resource "aws_lb" "a" { subnets = var.subnet_ids }
      resource "aws_s3_bucket" "b" {}
    `);
    expect(stops(plan)).toEqual(['a: VPC', 'b: AWS']);
  });

  it('counts a looked-up network and its original as one', () => {
    const plan = read(`
      resource "aws_vpc" "mine" {}
      data "aws_vpc" "again" { id = aws_vpc.mine.id }
      resource "aws_security_group" "g" {
        vpc_id = aws_vpc.mine.id
        ingress { cidr_blocks = [data.aws_vpc.again.cidr_block] }
      }
      resource "aws_instance" "a" { vpc_security_group_ids = [aws_security_group.g.id] }
      resource "aws_elasticache_subnet_group" "s" { subnet_ids = [data.aws_vpc.again.id] }
      resource "aws_elasticache_cluster" "c" { subnet_group_name = aws_elasticache_subnet_group.s.name }
    `);
    expect(plan.lines.map(l => l.name)).toEqual(['mine']);
  });

  it('connects a function with its queue and its table', () => {
    const plan = read(`
      variable "table" { default = "movies" }
      resource "aws_dynamodb_table" "t" { name = var.table }
      resource "aws_sqs_queue" "q" {}
      resource "aws_lambda_function" "f" {
        environment { variables = { TABLE = var.table } }
      }
      resource "aws_lambda_event_source_mapping" "m" {
        event_source_arn = aws_sqs_queue.q.arn
        function_name    = aws_lambda_function.f.arn
      }
      resource "aws_apigatewayv2_api" "api" {}
      resource "aws_apigatewayv2_integration" "i" {
        api_id          = aws_apigatewayv2_api.api.id
        integration_uri = aws_lambda_function.f.invoke_arn
      }
    `);
    expect(ways(plan)).toEqual(['api → f', 'f → q', 'f → t']);
  });

  it('believes settings more than the rights of a shared role', () => {
    const plan = read(`
      resource "aws_s3_bucket" "files" {}
      resource "aws_dynamodb_table" "log" {}
      resource "aws_iam_role" "all" {}
      resource "aws_iam_role_policy" "all" {
        role   = aws_iam_role.all.id
        policy = jsonencode({ Resource = [aws_s3_bucket.files.arn, aws_dynamodb_table.log.arn] })
      }
      resource "aws_lambda_function" "a" {
        role = aws_iam_role.all.arn
        environment { variables = { BUCKET = aws_s3_bucket.files.bucket } }
      }
      resource "aws_lambda_function" "b" { role = aws_iam_role.all.arn }
    `);
    // Nobody mentions the table, so both may need it. The bucket is settled.
    expect(ways(plan)).toEqual(['a → files', 'a → log', 'b → log']);
  });

  it('guesses from firewall rules only what nothing else explains', () => {
    const plan = (settings: string) =>
      read(`
      resource "aws_vpc" "v" {}
      resource "aws_security_group" "app" { vpc_id = aws_vpc.v.id }
      resource "aws_security_group" "db" {
        vpc_id = aws_vpc.v.id
        ingress { security_groups = [aws_security_group.app.id] }
      }
      resource "aws_instance" "one" { vpc_security_group_ids = [aws_security_group.app.id] }
      resource "aws_instance" "two" {
        vpc_security_group_ids = [aws_security_group.app.id]
        ${settings}
      }
      resource "aws_db_instance" "db" { vpc_security_group_ids = [aws_security_group.db.id] }
    `);
    expect(ways(plan(''))).toEqual(['one ⇢ db', 'two ⇢ db']);
    expect(ways(plan('user_data = aws_db_instance.db.address'))).toEqual([
      'two → db',
    ]);
  });

  it('turns modules of the registry into what they create', () => {
    const plan = read(`
      module "net" { source = "terraform-aws-modules/vpc/aws" }
      module "db" {
        source     = "terraform-aws-modules/rds/aws"
        subnet_ids = module.net.private_subnets
      }
      module "alb" {
        source    = "terraform-aws-modules/alb/aws"
        subnets   = module.net.public_subnets
        listeners = { https = { port = 443, forward = { target_group_key = "x" } } }
      }
      module "shop" {
        source        = "./modules/shop"
        subnets       = module.net.private_subnets
        database_url  = module.db.db_instance_address
        load_balancer = { target_group_arn = module.alb.target_groups["x"].arn }
        allow_from    = module.alb.security_group_id
      }
    `);
    expect(ways(plan)).toEqual(['alb → shop', 'shop → db']);
    expect(stops(plan)).toEqual(['db: net', 'alb: net', 'shop: net']);
    expect(exits(plan)).toEqual({ alb: ['443'] });
  });

  it('reads other providers the same way', () => {
    const plan = read(`
      resource "azurerm_virtual_network" "v" { name = "office" }
      resource "azurerm_subnet" "s" { virtual_network_name = azurerm_virtual_network.v.name }
      resource "azurerm_lb" "lb" { frontend_ip_configuration { subnet_id = azurerm_subnet.s.id } }
      resource "azurerm_lb_backend_address_pool" "p" { loadbalancer_id = azurerm_lb.lb.id }
      resource "azurerm_linux_virtual_machine_scale_set" "vms" {
        network_interface {
          ip_configuration {
            subnet_id                              = azurerm_subnet.s.id
            load_balancer_backend_address_pool_ids = [azurerm_lb_backend_address_pool.p.id]
          }
        }
      }
      resource "google_compute_region_url_map" "u" { default_service = google_compute_region_backend_service.b.id }
      resource "google_compute_region_target_http_proxy" "t" { url_map = google_compute_region_url_map.u.id }
      resource "google_compute_forwarding_rule" "f" {
        target     = google_compute_region_target_http_proxy.t.id
        port_range = "80"
      }
      resource "google_compute_region_backend_service" "b" {
        backend { group = google_compute_region_instance_group_manager.g.instance_group }
      }
      resource "google_compute_region_instance_group_manager" "g" {}
    `);
    expect(ways(plan)).toEqual(['f → g', 'lb → vms']);
    expect(plan.stations.map(s => s.name)).toEqual(['lb', 'vms', 'f', 'g']);
    expect(exits(plan)).toEqual({ f: ['80'] });
  });

  it('does not mistake the address of a server for the server itself', () => {
    const plan = read(`
      resource "azurerm_network_interface" "n" {}
      resource "azurerm_linux_virtual_machine" "db" { network_interface_ids = [azurerm_network_interface.n.id] }
      resource "azurerm_container_app" "api" {
        secret { value = "http://\${azurerm_network_interface.n.private_ip_address}" }
      }
    `);
    expect(ways(plan)).toEqual(['api → db']);
  });

  it('notices open administration ports, passwords and unknown types', () => {
    const plan = read(`
      resource "hcloud_firewall" "f" {
        rule {
          direction  = "in"
          protocol   = "tcp"
          port       = "22"
          source_ips = ["0.0.0.0/0", "::/0"]
        }
      }
      resource "hcloud_server" "a" { firewall_ids = [hcloud_firewall.f.id] }
      resource "hcloud_server" "b" {
        root_password            = "letmein"
        password_reset_required  = "yes"
        bypass                   = "AzureServices"
        master_password_rotation = "rate(15 days)"
      }
      resource "aws_brand_new_thing" "x" {}
      resource "aws_iam_role" "quiet" {}
      variable "db_password" { default = "sunshine" }
    `);
    expect(exits(plan)).toEqual({ a: ['22'], b: ['@public'] });
    expect(found(plan)).toEqual([
      'open-admin',
      'plain-secret',
      'plain-secret',
      'left-out',
    ]);
    expect(plan.findings.at(-1)).toMatchObject({
      types: ['aws_brand_new_thing'],
    });
  });

  it('says when two networks have no way to each other', () => {
    const plan = (more: string) =>
      read(`
      resource "aws_vpc" "a" {}
      resource "aws_vpc" "b" {}
      resource "aws_subnet" "a" { vpc_id = aws_vpc.a.id }
      resource "aws_subnet" "b" { vpc_id = aws_vpc.b.id }
      resource "aws_instance" "app" {
        subnet_id = aws_subnet.a.id
        user_data = aws_instance.db.private_ip
      }
      resource "aws_instance" "db" { subnet_id = aws_subnet.b.id }
      ${more}
    `);
    expect(found(plan(''))).toEqual(['no-transfer']);
    expect(plan('').needs[0].cut).toBe(true);
    const joined = plan(
      'resource "aws_vpc_peering_connection" "p" { vpc_id = aws_vpc.a.id }'
    );
    expect(found(joined)).toEqual([]);
    expect(joined.needs[0].cut).toBeUndefined();
  });

  it('reads the JSON form as well', () => {
    const plan = read(`{
      "resource": {
        "aws_sqs_queue": { "q": {} },
        "aws_lambda_function": {
          "f": { "environment": [{ "variables": { "Q": "\${aws_sqs_queue.q.url}" } }] }
        }
      }
    }`);
    expect(plan.format).toBe('terraform');
    expect(ways(plan)).toEqual(['f → q']);
    expect(plan.stations[1].range).toEqual([5, 5]);
  });
});
