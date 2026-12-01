import type { MermaidConfig } from 'mermaid';
import type { ColorScheme } from '../hooks/useColorScheme';

export type DiagramStyle = 'studio' | 'neutral' | 'default' | 'forest' | 'dark';

export const DIAGRAM_STYLES: { id: DiagramStyle; label: string }[] = [
  { id: 'studio', label: 'Studio' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'default', label: 'Mermaid' },
  { id: 'forest', label: 'Forest' },
  { id: 'dark', label: 'Night' },
];

export const isDiagramStyle = (value: unknown): value is DiagramStyle =>
  DIAGRAM_STYLES.some(style => style.id === value);

const FONT = '"IBM Plex Sans", ui-sans-serif, system-ui, sans-serif';

/** Studio matches the app's own palette and follows light/dark mode. */
const studioVariables = (scheme: ColorScheme) =>
  scheme === 'dark'
    ? {
        darkMode: true,
        background: '#111315',
        primaryColor: '#1d2125',
        primaryBorderColor: '#aeb1b8',
        primaryTextColor: '#ebe8e1',
        secondaryColor: '#24282d',
        tertiaryColor: '#171a1d',
        lineColor: '#868a92',
        textColor: '#ebe8e1',
        clusterBkg: '#15181b',
        clusterBorder: '#353a41',
        edgeLabelBackground: '#111315',
        titleColor: '#ebe8e1',
        fontFamily: FONT,
        fontSize: '14px',
      }
    : {
        darkMode: false,
        background: '#f5f3ee',
        primaryColor: '#fdfcf9',
        primaryBorderColor: '#17191d',
        primaryTextColor: '#17191d',
        secondaryColor: '#efece5',
        tertiaryColor: '#f5f3ee',
        lineColor: '#474b54',
        textColor: '#17191d',
        clusterBkg: '#efece5',
        clusterBorder: '#c9c2b5',
        edgeLabelBackground: '#f5f3ee',
        titleColor: '#17191d',
        fontFamily: FONT,
        fontSize: '14px',
      };

/**
 * Mermaid configuration for a diagram style. `antiscript` keeps the simple
 * HTML the generator uses in labels (<b>, <br/>) but strips scripts and event
 * handlers, so pasted configuration cannot run code.
 */
export const mermaidConfigFor = (
  style: DiagramStyle,
  scheme: ColorScheme
): MermaidConfig => ({
  startOnLoad: false,
  securityLevel: 'antiscript',
  htmlLabels: true,
  fontFamily: FONT,
  flowchart: { useMaxWidth: false, curve: 'basis', padding: 12 },
  ...(style === 'studio'
    ? { theme: 'base', themeVariables: studioVariables(scheme) }
    : { theme: style }),
});

/** Background used behind PNG exports so they are not transparent. */
export const exportBackgroundFor = (
  style: DiagramStyle,
  scheme: ColorScheme
): string => {
  if (style === 'dark') return '#1f2020';
  if (style === 'studio') return scheme === 'dark' ? '#111315' : '#f5f3ee';
  return '#ffffff';
};
