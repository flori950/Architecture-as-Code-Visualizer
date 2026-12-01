import { describe, it, expect } from 'vitest';
import { baseFilename, standaloneSvg, svgSize } from '../utils/exportUtils';
import { mermaidConfigFor, isDiagramStyle } from '../utils/diagramStyles';

const SVG =
  '<svg id="x" width="100%" style="max-width: 320px;" viewBox="0 0 320.5 180"><g/></svg>';

describe('export helpers', () => {
  it('reads the natural size from the viewBox', () => {
    expect(svgSize(SVG)).toEqual({ width: 320.5, height: 180 });
  });

  it('produces a standalone SVG with pixel size and namespace', () => {
    const out = standaloneSvg(SVG, '#ffffff');
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('width="321"');
    expect(out).toContain('height="180"');
    expect(out).toContain('background-color: #ffffff');
    expect(out).not.toContain('max-width');
  });

  it('turns HTML labels into well-formed XML', () => {
    const html =
      '<svg viewBox="0 0 10 10"><foreignObject><div><b>web</b><br>nginx</div></foreignObject></svg>';
    const out = standaloneSvg(html);
    expect(out).toContain('<br />');
    const parsed = new DOMParser().parseFromString(out, 'image/svg+xml');
    expect(parsed.querySelector('parsererror')).toBeNull();
  });

  it('derives safe download names', () => {
    expect(baseFilename('docker-compose.prod.yml')).toBe('docker-compose-prod');
    expect(baseFilename('My Stack!.json')).toBe('my-stack');
    expect(baseFilename('...')).toBe('architecture');
  });
});

describe('diagram styles', () => {
  it('never allows scripts in labels', () => {
    for (const style of [
      'studio',
      'neutral',
      'default',
      'forest',
      'dark',
    ] as const) {
      expect(mermaidConfigFor(style, 'light').securityLevel).toBe('antiscript');
    }
  });

  it('follows the colour scheme in the studio style', () => {
    const dark = mermaidConfigFor('studio', 'dark');
    expect(dark.theme).toBe('base');
    expect(dark.themeVariables?.darkMode).toBe(true);
  });

  it('validates stored style ids', () => {
    expect(isDiagramStyle('forest')).toBe(true);
    expect(isDiagramStyle('neon')).toBe(false);
  });
});
