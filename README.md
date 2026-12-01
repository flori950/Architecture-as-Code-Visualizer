# Architecture-as-Code Visualizer

Turns Infrastructure-as-Code into architecture diagrams. Paste a configuration, drop a file or pick an example, and get an interactive [Mermaid](https://mermaid.js.org) diagram you can pan, zoom and export.

**Live:** [aac.florian-hunter.de](https://aac.florian-hunter.de)

Everything runs in the browser. Configuration is never uploaded anywhere.

## Supported formats

| Format             | Input                                                            | What becomes a node                                                                  | What becomes an edge                                                                           |
| ------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| Docker Compose     | `compose.yml` (with or without the obsolete `version` key)       | services, networks, volumes                                                          | `depends_on`, network membership, volume mounts                                                |
| Kubernetes         | multi-document YAML                                              | Deployments, StatefulSets, Services, ConfigMaps, Secrets, PVCs, grouped by namespace | Service selectors                                                                              |
| Terraform          | HCL (`.tf`, comments, nested blocks, heredocs) or Terraform JSON | resources, data sources, variables                                                   | `depends_on` and references such as `aws_vpc.main.id`, `aws_subnet.public[*].id`, `var.region` |
| AWS CloudFormation | YAML (incl. `!Ref`, `!GetAtt`, `!Sub`, …) or JSON                | resources grouped by service, parameters                                             | `Ref`, `Fn::GetAtt`, `Fn::Sub` placeholders, `DependsOn`                                       |
| Azure ARM          | `azuredeploy.json`                                               | resources                                                                            | `dependsOn`                                                                                    |
| IBM Cloud          | resource JSON (`resources` list)                                 | VPC, subnets, instances, load balancers, security groups, storage                    | VPC, subnet, load balancer and security group references                                       |

## Features

- Editor with line numbers; drag and drop or open `.yml`, `.yaml`, `.json`, `.tf` (up to 5 MB)
- Format detection, validation messages with line numbers
- Diagram canvas: drag to pan, ⌘/Ctrl + scroll or pinch to zoom, fit to view, full screen
- Export as SVG, PNG (2×), Mermaid source (`.mmd`), or copy Mermaid for Markdown/GitHub
- Diagram styles: Studio (follows light/dark), Neutral, Mermaid, Forest, Night
- Light, dark or system appearance
- Six bundled examples, one per format, available offline

## Development

Requires Node.js 24 or newer (`.nvmrc` pins 26).

```bash
npm ci
npm run dev          # http://localhost:5173
npm run test:run     # Vitest
npm run lint         # oxlint
npm run format:check # Prettier
npm run build        # type-check + production build in dist/
```

## Stack

React 19, TypeScript 7, Vite 8, Tailwind CSS 4, Mermaid 12, js-yaml 5, Vitest 5, oxlint. Fonts (IBM Plex Sans and Mono) are self-hosted; the page loads nothing from third parties.

## Project layout

```
src/
  App.tsx                  layout and state: source → parse → Mermaid
  components/              Header, SourcePanel, CodeEditor, ExampleList, DiagramPanel
  utils/yamlParser.ts      format detection, parsing, validation
  utils/hcl.ts             Terraform HCL reader (blocks, comments, heredocs)
  utils/cfnSchema.ts       YAML schema for CloudFormation short-form intrinsics
  utils/mermaidGenerator.ts  one generator per format
  utils/diagramStyles.ts   Mermaid themes and security settings
  utils/exportUtils.ts     SVG/PNG/Mermaid export
  examples/                bundled example files
```

## Deployment

Pushes to `master` run the tests, build and upload `dist/` via FTP (`.github/workflows/deploy.yml`, secrets `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`). Pull requests run lint, formatting, tests, build and `npm audit`.

## License

MIT
