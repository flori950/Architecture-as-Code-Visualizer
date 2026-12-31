# Architecture-as-Code Visualizer

Turns infrastructure code into a transit map. A line is a network, a station is a service. Close a station and the map shows which other services fail with it.

[![Transit map of an online shop: the station queue is closed, six other stations are disrupted](public/preview.png)](https://aac.florian-hunter.de)

**Live:** [aac.florian-hunter.de](https://aac.florian-hunter.de)

Everything runs in the browser. Your code is never uploaded.

## What it reads

| Format                                | A line is                                   | A station is                                     | Two stations are connected by                                                                            |
| ------------------------------------- | ------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Docker Compose                        | a network                                   | a service                                        | `depends_on`, links, and host names in settings and commands                                             |
| Kubernetes                            | a namespace                                 | a workload (Deployment, StatefulSet, CronJob, …) | Service names in settings, ConfigMaps and Secrets                                                        |
| Terraform (`.tf`, JSON)               | a VPC or VNet, otherwise the cloud provider | anything that runs or stores data, or a module   | references, followed through listeners, target groups, event sources, roles and policies                 |
| CloudFormation and SAM (YAML or JSON) | same as Terraform                           | same as Terraform                                | `Ref`, `GetAtt`, `Sub`, events and policies                                                              |
| Azure Resource Manager (JSON)         | a VNet, otherwise Azure                     | same as Terraform                                | `dependsOn`, `resourceId`, `reference`, `listKeys` and names in settings, also inside nested deployments |

Terraform covers AWS, Azure, Google Cloud, IBM Cloud, Hetzner and DigitalOcean. Types the map does not know are listed below it instead of being dropped silently.

Several files can be opened at once, for example all `.tf` files of a project. Helm charts, Kustomize overlays and Bicep need one step before: `helm template .`, `kubectl kustomize .` or `az bicep build --file main.bicep`.

## What it shows

- **Outages.** A failure hits every service that builds on the closed one according to the code. If a connection is only likely, for example because nothing but a firewall rule hints at it, the page says so.
- **The most painful failure.** A ranking of how many services each one takes down.
- **Things worth a look**, each with its line in the code: databases and administration ports open to the internet, passwords in plain text, services that need each other without sharing a network, NetworkPolicies in the way, missing Secrets and more.
- **The map to take along** as PNG, SVG, Mermaid text or link. A link carries the code behind the `#`, which browsers never send to a server.

German and English, works with a keyboard, and stands still for people who prefer less motion.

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

## How it works

Three steps that know nothing about each other:

```
src/
  model/     text → plan. One reader per format, all return the same plan
    cloud/   Terraform, CloudFormation and ARM share one model of the cloud
  map/       plan → drawing. Pure functions: routes, places, lines, labels
  ui/        code pane, display, lists, export
  texts.ts   every sentence in both languages
  share.ts   links, image.ts pictures, mermaid.ts text
  examples/  one file per tab
```

To support another cloud service, add its type to `src/model/cloud/catalog.ts`. To support another format, write a reader that returns a `Plan` (`src/model/types.ts`) and connect it in `src/model/read.ts`.

The drawing is tested with the examples at eleven widths and with 90 random networks: no label may touch another one or a line, and on wide screens no line may hide behind another.

React 19, TypeScript 7, Vite 8 and [`yaml`](https://eemeli.org/yaml/). The page loads nothing from third parties.

## Deployment

Pushes to `master` run the tests, build and upload `dist/` via FTP (`.github/workflows/deploy.yml`, secrets `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`). Pull requests run lint, formatting, tests, build and `npm audit`.

## License

MIT. The fonts Special Gothic and IBM Plex Mono are licensed under the [SIL Open Font License](src/fonts/OFL.txt).
