import { describe, expect, it } from 'vitest';
import { exits, found, read, stops, ways } from './plan';

describe('CloudFormation', () => {
  it('understands short and long intrinsic functions', () => {
    const plan = read(`
      Resources:
        Table: { Type: AWS::DynamoDB::Table }
        Queue: { Type: AWS::SQS::Queue }
        Bucket: { Type: AWS::S3::Bucket }
        Topic: { Type: AWS::SNS::Topic }
        Fn:
          Type: AWS::Lambda::Function
          Properties:
            Environment:
              Variables:
                A: !Ref Table
                B: { 'Fn::GetAtt': [Queue, Arn] }
                C: !Sub 's3://\${Bucket}/\${AWS::Region}/\${!Literal}'
                D: !Join ['', ['x-', !Ref Topic]]
    `);
    expect(ways(plan)).toEqual([
      'Fn → Bucket',
      'Fn → Queue',
      'Fn → Table',
      'Fn → Topic',
    ]);
  });

  it('knows serverless events, policies and globals', () => {
    const plan = read(`
      Transform: AWS::Serverless-2016-10-31
      Parameters:
        TableName: { Type: String }
      Globals:
        Function:
          Runtime: nodejs24.x
          Environment: { Variables: { LOG: !Ref Log } }
      Resources:
        Api: { Type: AWS::Serverless::HttpApi }
        Log: { Type: AWS::S3::Bucket }
        Table:
          Type: AWS::DynamoDB::Table
          Properties: { TableName: !Ref TableName }
        Get:
          Type: AWS::Serverless::Function
          Properties:
            Environment: { Variables: { TABLE: !Ref TableName } }
            Events:
              Http: { Type: HttpApi, Properties: { ApiId: !Ref Api } }
        Hook:
          Type: AWS::Serverless::Function
          Properties:
            Events:
              Http: { Type: Api, Properties: { Path: / } }
    `);
    expect(ways(plan)).toEqual([
      'Api → Get',
      'Get → Log',
      'Get → Table',
      'Hook → Log',
    ]);
    expect(exits(plan)).toEqual({ Api: ['443'], Hook: ['443'] });
    expect(plan.stations.find(s => s.name === 'Get')?.detail).toBe(
      'Lambda nodejs24.x'
    );
  });

  it('puts what stands in a network on its line', () => {
    const plan = read(`
      Parameters:
        SubnetIds: { Type: 'List<AWS::EC2::Subnet::Id>' }
      Resources:
        Db:
          Type: AWS::RDS::DBInstance
          Properties:
            Engine: postgres
            DBSubnetGroupName: !Ref Group
            MasterUserPassword: secret123
        Group:
          Type: AWS::RDS::DBSubnetGroup
          Properties: { SubnetIds: !Ref SubnetIds }
        Files: { Type: AWS::S3::Bucket }
        Odd: { Type: AWS::Brand::NewThing }
        Role: { Type: AWS::IAM::Role }
        Mine: { Type: Custom::Whatever }
    `);
    expect(stops(plan)).toEqual(['Db: VPC', 'Files: AWS']);
    expect(plan.stations[0].detail).toBe('RDS postgres');
    expect(found(plan)).toEqual(['plain-secret', 'left-out']);
    expect(plan.findings[0]).toMatchObject({
      key: 'MasterUserPassword',
      range: [9, 9],
    });
  });

  it('drops the checksums that the CDK adds to names', () => {
    const plan = read(`{
      "Resources": {
        "ShopQueue1A2B3C4D": {
          "Type": "AWS::SQS::Queue",
          "Metadata": { "aws:cdk:path": "Stack/ShopQueue/Resource" }
        },
        "CDKMetadata": { "Type": "AWS::CDK::Metadata" }
      }
    }`);
    expect(plan.stations.map(s => s.name)).toEqual(['ShopQueue']);
    expect(found(plan)).toEqual([]);
  });
});
