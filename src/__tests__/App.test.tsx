import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from '@testing-library/react';
import App from '../App';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({
      svg: '<svg viewBox="0 0 200 100"><g><text>Mock Diagram</text></g></svg>',
    }),
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  vi.useRealTimers();
});

const editor = () =>
  screen.getByRole('textbox', { name: 'Infrastructure configuration' });

describe('App', () => {
  it('renders the shell with an empty state', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'Architecture-as-Code Visualizer' })
    ).toBeInTheDocument();
    expect(screen.getByText('Your diagram appears here')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export/ })).toBeDisabled();
  });

  it('loads an example immediately and renders a diagram', async () => {
    render(<App />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Try the Docker Compose example' })
    );
    expect((editor() as HTMLTextAreaElement).value).toContain('services:');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Export/ })).toBeEnabled()
    );
    expect(screen.getAllByText('Docker Compose').length).toBeGreaterThan(0);
    expect(screen.getByText(/nodes ·/)).toBeInTheDocument();
  });

  it('lists one example per supported format', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: 'Examples' }));
    for (const label of [
      'Docker Compose',
      'Kubernetes',
      'Terraform',
      'CloudFormation',
      'Azure ARM',
      'IBM Cloud',
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('debounces typing and detects Kubernetes', async () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(editor(), {
      target: {
        value:
          'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: web\n',
      },
    });
    expect(screen.queryByText('Kubernetes')).not.toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getAllByText('Kubernetes').length).toBeGreaterThan(0);
  });

  it('shows a readable error for unsupported input', async () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.change(editor(), { target: { value: 'just: [broken' } });
    await act(async () => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'No diagram for this input'
    );
  });

  it('opens a file chosen in the file picker', async () => {
    render(<App />);
    const file = new File(
      ['services:\n  web:\n    image: nginx\n'],
      'compose.yaml',
      { type: 'application/yaml' }
    );
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect((editor() as HTMLTextAreaElement).value).toContain('image: nginx')
    );
    expect(screen.getByText('compose.yaml')).toBeInTheDocument();
  });

  it('rejects unsupported file types', async () => {
    render(<App />);
    const file = new File(['x'], 'notes.txt', { type: 'text/plain' });
    fireEvent.change(screen.getByTestId('file-input'), {
      target: { files: [file] },
    });
    await waitFor(() =>
      expect(
        screen.getByText(/notes\.txt is not supported/)
      ).toBeInTheDocument()
    );
  });

  it('cycles the colour scheme and persists the choice', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Appearance: system' }));
    expect(window.localStorage.getItem('aac-color-scheme')).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByRole('button', { name: 'Appearance: light' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('persists the diagram style', () => {
    render(<App />);
    fireEvent.change(screen.getByRole('combobox', { name: 'Diagram style' }), {
      target: { value: 'forest' },
    });
    expect(window.localStorage.getItem('aac-diagram-style')).toBe('forest');
  });
});
