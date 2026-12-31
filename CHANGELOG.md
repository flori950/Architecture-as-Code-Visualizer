# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.0.0] - 2026-12-31

### Changed

- The diagram is a transit map now. A line is a network, a station is a service, an exit is an open port. Mermaid no longer draws it.
- Connections come from the settings as well, not only from `depends_on`: host names, URLs, ConfigMaps, Secrets, listeners, event sources, roles and policies.
- Terraform, CloudFormation and Azure templates show what runs and stores data. Subnets, listeners, roles and policies become the way between two stations instead of boxes of their own.
- New look with one colour, German and English. The light, dark and diagram styles are gone.
- Bundled examples rewritten, one small story per format.

### Added

- Close one or several stations and see which services fail with them.
- Ranking of the most painful failures.
- Findings with their line in the code: open databases and administration ports, passwords in plain text, needs without a common network, blocking NetworkPolicies, missing Secrets and Services, single copies.
- Links that open exactly the same map, including closed stations.
- Several files at once, paste anywhere on the page.
- Terraform: modules, variables, locals, conditions, `dynamic` blocks and heredocs. Google Cloud, Hetzner, DigitalOcean and IBM Cloud next to AWS and Azure.
- Preview picture for shared links.

### Fixed

- Docker Compose settings inherited through YAML anchors (`<<: *base`) were lost.

### Removed

- The IBM Cloud JSON format (a `resources` list) that only the old example used. IBM Cloud is read from Terraform instead.
- Mermaid, Tailwind CSS, js-yaml, lucide-react and the @fontsource packages.

## [2.0.1] - 2026-12-01

### Fixed

- SVG export produced invalid XML (HTML labels with `<br>`), which also broke the PNG export.
- PNG export failed in Chrome because the canvas was tainted; PNGs are capped at 8000 px per side.
- ⌘/Ctrl + mouse wheel zoomed by almost 3× per notch; now about 20 %.
- Full screen now falls back to covering the window where the Fullscreen API is unavailable or refused (for example iPhone Safari).

## [2.0.0] - 2026-12-01

### Changed

- New interface: two-pane layout (source and diagram), drafting-paper canvas, IBM Plex type, light/dark/system appearance. Emoji removed from the UI and from generated diagrams.
- Diagram canvas rewritten: smooth pan and zoom without re-rendering, fit to view, real full screen. Mermaid is loaded on demand.
- Exports use the diagram on screen; PNG exports at 2× with the correct size and background.
- Generated class styles work on light and dark backgrounds.
- Docker Compose files no longer need the obsolete `version` key.
- CloudFormation: YAML short-form intrinsics (`!Ref`, `!GetAtt`, `!Sub`, …) are parsed; edges come from references, not only `DependsOn`; resources are grouped by AWS service.
- Examples are bundled into the app (no network request); new CloudFormation example; example images updated.
- Toolchain: Vite 8, TypeScript 7, Tailwind CSS 4, Mermaid 12, js-yaml 5, Vitest 5, React 19.3; ESLint replaced by oxlint; Node 26 in CI.
- Fonts are self-hosted; no requests to Google Fonts.

### Fixed

- Terraform: the HCL reader merged every block after a comment into the first resource, and references in Terraform 0.12+ syntax (`aws_vpc.main.id`) produced no edges. New block-based HCL reader; the AWS example now shows 25 links instead of none.
- Typing re-rendered the diagram on every keystroke: the debounce never cancelled pending updates.
- Pan and zoom listeners leaked on every render.
- Diagrams rendered with `securityLevel: loose`; now `antiscript`, so scripts in labels cannot run.
- The favicon was an HTML file.
- A caching service worker could serve outdated builds; it now removes itself.

### Removed

- Development-only performance monitor, bundle analysis scripts and outdated deployment docs.

### Added

- 📚 **Example Configurations** - Pre-built examples for Docker Compose, Kubernetes, and Terraform
  - Interactive examples section with load, copy, and download functionality
  - Real-world examples: Web application stack, microservices deployment, AWS infrastructure
  - Examples automatically included in build output for offline access

- 🚀 **FTP Deployment** - Complete GitHub Actions workflow for automated FTP deployment
  - Automated deployment to FTP servers on push to main branch
  - Comprehensive CI/CD pipeline with testing, linting, and building
  - Security-focused deployment with proper file exclusions
  - Detailed setup documentation in `FTP_DEPLOYMENT.md`

- 🔧 **Husky Pre-commit Hooks** - Automated code quality enforcement
  - ESLint with auto-fix on commit
  - Prettier formatting on commit
  - Type checking before commits
  - Prevents commits with code quality issues

- 🔄 **Renovate Auto-updates** - Automated dependency management
  - Weekly dependency update checks
  - Auto-merge for minor and patch updates
  - Grouped package updates for related dependencies
  - Security vulnerability alerts
  - Lock file maintenance

- 🎯 **Enhanced Theme Switching** - Improved theme functionality
  - Fixed theme switching logic for all themes (Default, Dark, Forest, Neutral, Base)
  - Better theme persistence and initialization
  - Improved dark mode toggle functionality
  - Consistent theme application across all components

### Changed

- 📖 **Documentation** - Completely rewritten README with comprehensive feature overview
  - Added detailed feature descriptions and usage instructions
  - Included setup instructions for all new features
  - Added contribution guidelines and development workflow
  - Enhanced project structure documentation

- 🏗️ **Development Workflow** - Improved development experience
  - Added lint-staged for staged file processing
  - Enhanced GitHub Actions with matrix testing
  - Added security scanning to CI pipeline
  - Improved error handling and user feedback

### Technical Improvements

- **Code Quality**: Enhanced ESLint configuration with better TypeScript support
- **Type Safety**: Improved type definitions and error handling
- **Performance**: Optimized build process and bundle size
- **Security**: Added security auditing to CI/CD pipeline
- **Maintainability**: Better project structure and documentation

### Files Added

- `src/components/Examples.tsx` - Example configurations component
- `public/examples/` - Directory with example configuration files
  - `docker-compose-example.yml` - Complete web application stack
  - `kubernetes-example.yml` - Microservices deployment
  - `terraform-example.tf` - AWS infrastructure setup
- `.github/workflows/deploy.yml` - FTP deployment workflow
- `.github/workflows/ci.yml` - Continuous integration workflow
- `.husky/pre-commit` - Pre-commit hook configuration
- `renovate.json` - Renovate configuration for auto-updates
- `.prettierrc` - Prettier formatting configuration
- `FTP_DEPLOYMENT.md` - FTP deployment setup guide
- `CHANGELOG.md` - This changelog file

### Dependencies Added

- `husky` - Git hooks made easy
- `lint-staged` - Run linters on staged files
- `prettier` - Code formatter

### Configuration Updates

- Enhanced `package.json` with lint-staged configuration
- Updated `tsconfig` files with consistent casing enforcement
- Improved GitHub Actions with better error handling and notifications

## [Previous Versions]

### Initial Release

- Basic React application with TypeScript
- Support for Docker Compose, Kubernetes, Terraform, CloudFormation, Azure ARM, IBM Cloud
- Drag & drop file upload functionality
- Interactive Mermaid diagram generation
- Multiple export options (SVG, PNG, Mermaid code)
- Theme support with light/dark modes
- Comprehensive testing with Vitest
- ESLint and TypeScript configuration
