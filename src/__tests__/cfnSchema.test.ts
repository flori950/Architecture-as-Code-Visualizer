import { describe, it, expect } from 'vitest';
import { loadYaml } from '../utils/cfnSchema';
import { detectFormat, parseContent } from '../utils/yamlParser';
import { generateMermaidDiagram } from '../utils/mermaidGenerator';

const TEMPLATE = `AWSTemplateFormatVersion: '2010-09-09'
Resources:
  Bucket:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Sub '\${AWS::StackName}-site'
  Fn:
    Type: AWS::Lambda::Function
    Properties:
      Role: !GetAtt Role.Arn
      Environment:
        Variables:
          BUCKET: !Ref Bucket
          LIST: !Join [',', [a, !Ref Bucket]]
`;

describe('CloudFormation short-form intrinsics', () => {
  it('maps scalar, sequence and nested tags to their long form', () => {
    const doc = loadYaml(TEMPLATE) as {
      Resources: Record<string, { Properties: Record<string, unknown> }>;
    };
    expect(doc.Resources.Bucket.Properties.BucketName).toEqual({
      'Fn::Sub': '${AWS::StackName}-site',
    });
    expect(doc.Resources.Fn.Properties.Role).toEqual({
      'Fn::GetAtt': ['Role', 'Arn'],
    });
    const vars = (
      doc.Resources.Fn.Properties.Environment as {
        Variables: Record<string, unknown>;
      }
    ).Variables;
    expect(vars.BUCKET).toEqual({ Ref: 'Bucket' });
    expect(vars.LIST).toEqual({ 'Fn::Join': [',', ['a', { Ref: 'Bucket' }]] });
  });

  it('detects, parses and diagrams a YAML template with short forms', () => {
    expect(detectFormat(TEMPLATE)).toBe('cloudformation');
    const parsed = parseContent(TEMPLATE);
    expect(parsed.success).toBe(true);
    const diagram = generateMermaidDiagram(parsed.data!);
    expect(diagram.success).toBe(true);
    expect(diagram.mermaidCode).toContain('Bucket');
    // !Ref and !GetAtt become edges between resources.
    expect(diagram.mermaidCode).toContain('Bucket --> Fn');
  });

  it('links parameters, Fn::Sub placeholders and DependsOn', () => {
    const parsed = parseContent(`Parameters:
  Domain:
    Type: String
Resources:
  Site:
    Type: AWS::S3::Bucket
  Cdn:
    Type: AWS::CloudFront::Distribution
    DependsOn: Site
    Properties:
      Alias: !Ref Domain
      Origin: !Sub '\${Site.RegionalDomainName}'
`);
    const code = generateMermaidDiagram(parsed.data!).mermaidCode!;
    expect(code).toContain('param_Domain -.-> Cdn');
    expect(code).toContain('Site --> Cdn');
    expect(code).toContain('Site -.->|depends on| Cdn');
    expect(code).toContain('subgraph svc_S3');
  });
});

describe('Compose Specification', () => {
  it('accepts compose files without the obsolete version key', () => {
    const compose = 'services:\n  web:\n    image: nginx\n';
    expect(detectFormat(compose)).toBe('docker-compose');
    expect(parseContent(compose).success).toBe(true);
  });
});

describe('Generated Mermaid', () => {
  it('contains no emoji and no hard-coded black label colour', () => {
    const parsed = parseContent(
      'services:\n  web:\n    image: nginx\n    ports: ["80:80"]\n  db:\n    image: postgres\n'
    );
    const code = generateMermaidDiagram(parsed.data!).mermaidCode!;
    expect(code).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(code).not.toContain('color:#000');
  });
});
