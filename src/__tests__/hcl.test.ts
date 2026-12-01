import { describe, it, expect } from 'vitest';
import { parseHCL, stripComments } from '../utils/hcl';
import { parseContent } from '../utils/yamlParser';
import { generateMermaidDiagram } from '../utils/mermaidGenerator';

const TF = `
# Network
resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16" # inline comment
  tags = {
    Name = "main"
  }
}

// Subnets
resource "aws_subnet" "public" {
  count  = 2
  vpc_id = aws_vpc.main.id
  cidr_block = cidrsubnet(aws_vpc.main.cidr_block, 8, count.index)
}

/* Security */
resource "aws_security_group" "web" {
  vpc_id = aws_vpc.main.id
  ingress {
    from_port = 80
    to_port   = 80
  }
  ingress {
    from_port = 443
    to_port   = 443
  }
}

resource "aws_instance" "app" {
  subnet_id              = aws_subnet.public[0].id
  vpc_security_group_ids = [aws_security_group.web.id]
  instance_type          = var.instance_type
  user_data = <<-EOT
    #!/bin/bash
    echo "} not a brace"
  EOT
}

variable "instance_type" {
  type    = string
  default = "t3.micro"
}
`;

describe('HCL parser', () => {
  it('keeps strings and drops comments', () => {
    expect(stripComments('a = "x # y" # comment\nb = 1')).toBe(
      'a = "x # y" \nb = 1'
    );
  });

  it('reads every block even with comments between them', () => {
    const hcl = parseHCL(TF) as {
      resource: Record<string, Record<string, Record<string, unknown>>>;
      variable: Record<string, Record<string, unknown>>;
    };
    expect(Object.keys(hcl.resource)).toEqual([
      'aws_vpc',
      'aws_subnet',
      'aws_security_group',
      'aws_instance',
    ]);
    expect(hcl.resource.aws_vpc.main.cidr_block).toBe('10.0.0.0/16');
    expect(hcl.resource.aws_vpc.main.tags).toEqual({ Name: 'main' });
    expect(hcl.resource.aws_subnet.public.vpc_id).toBe('aws_vpc.main.id');
    expect(hcl.resource.aws_security_group.web.ingress).toHaveLength(2);
    expect(hcl.resource.aws_instance.app.vpc_security_group_ids).toBe(
      '[aws_security_group.web.id]'
    );
    expect(hcl.variable.instance_type.default).toBe('t3.micro');
  });

  it('turns references into edges', () => {
    const parsed = parseContent(TF);
    expect(parsed.success).toBe(true);
    const code = generateMermaidDiagram(parsed.data!).mermaidCode!;
    expect(code).toContain(
      'aws_vpc_main -.->|referenced by| aws_subnet_public'
    );
    expect(code).toContain(
      'aws_subnet_public -.->|referenced by| aws_instance_app'
    );
    expect(code).toContain(
      'aws_security_group_web -.->|referenced by| aws_instance_app'
    );
    expect(code).toContain(
      'var_instance_type -.->|referenced by| aws_instance_app'
    );
  });
});
