import { useMemo, useRef } from 'react';
import type { ValidationError } from '../types';

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  problems: ValidationError[];
}

const PLACEHOLDER = `# Paste Docker Compose, Kubernetes, Terraform,
# CloudFormation, Azure ARM or IBM Cloud here,
# drop a file onto this panel, or load an example.

services:
  web:
    image: nginx
    depends_on: [api]
  api:
    image: node:24-alpine`;

/**
 * A plain textarea with a line-number gutter. Deliberately no heavyweight
 * editor: the input is short configuration, and a textarea keeps the bundle
 * small, works with every assistive technology and never loses keystrokes.
 */
const CodeEditor = ({ value, onChange, problems }: CodeEditorProps) => {
  const gutterRef = useRef<HTMLDivElement>(null);
  const lineCount = useMemo(
    () => Math.max(1, value.split('\n').length),
    [value]
  );
  const problemLines = useMemo(
    () => new Set(problems.map(p => p.line).filter((l): l is number => !!l)),
    [problems]
  );

  const syncScroll = (event: React.UIEvent<HTMLTextAreaElement>) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = event.currentTarget.scrollTop;
    }
  };

  // Tab inserts two spaces instead of moving focus; Shift+Tab and Escape
  // still leave the editor, so keyboard users are never trapped.
  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Tab' || event.shiftKey) return;
    event.preventDefault();
    const target = event.currentTarget;
    const { selectionStart, selectionEnd } = target;
    const next = `${value.slice(0, selectionStart)}  ${value.slice(selectionEnd)}`;
    onChange(next);
    requestAnimationFrame(() => {
      target.selectionStart = target.selectionEnd = selectionStart + 2;
    });
  };

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-surface font-mono text-[13px] leading-[1.6]">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 select-none overflow-hidden border-r border-line bg-paper py-3 pr-3 text-right text-ink-3"
      >
        {Array.from({ length: lineCount }, (_, index) => (
          <div
            key={index}
            className={problemLines.has(index + 1) ? 'text-danger' : undefined}
          >
            {index + 1}
          </div>
        ))}
      </div>
      <textarea
        aria-label="Infrastructure configuration"
        value={value}
        onChange={event => onChange(event.target.value)}
        onScroll={syncScroll}
        onKeyDown={onKeyDown}
        placeholder={PLACEHOLDER}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        wrap="off"
        className="min-h-0 flex-1 resize-none bg-transparent px-4 py-3 text-ink outline-none placeholder:text-ink-3"
      />
    </div>
  );
};

export default CodeEditor;
