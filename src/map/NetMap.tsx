import { useMemo } from 'react';
import type { Plan } from '../model/types';
import type { Texts } from '../texts';
import type { Drawing, DrawnStop } from './draw';
import { disturbed } from './ways';

export const COLORS = {
  ground: '#06402f',
  ink: '#03291e',
  stop: '#ff6a4d',
  soft: '#cfe3d8',
};

/** Told apart by people who are colour-blind, too. Signs carry the names. */
const LINES = [
  '#d8f55a',
  '#ff86bb',
  '#45a8ff',
  '#ffa826',
  '#ffffff',
  '#b9a0ff',
  '#5fe0c0',
  '#ffe0a3',
  '#d6b48c',
  '#9fd3ff',
];

interface Props {
  plan: Plan;
  drawing: Drawing;
  closed: ReadonlySet<string>;
  hit: ReadonlyMap<string, { guess: boolean }>;
  /** Stations whose exit is a problem. */
  loud: ReadonlySet<string>;
  still: boolean;
  t: Texts;
  onToggle: (id: string) => void;
}

const NetMap = ({
  plan,
  drawing,
  closed,
  hit,
  loud,
  still,
  t,
  onToggle,
}: Props) => {
  const { width, height, stroke, size, tracks, trains, stops, signs } = drawing;
  const color = useMemo(
    () => new Map(plan.lines.map((l, i) => [l.id, LINES[i % LINES.length]])),
    [plan]
  );
  const down = new Set([...closed, ...hit.keys()]);
  const broken = disturbed(plan.needs, tracks, down);
  const lines = [...new Set(tracks.map(track => track.track.line))].filter(
    line => line !== null
  );
  const cap = drawing.mode === 'tall' ? 'round' : 'butt';

  return (
    <svg
      className="net"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="group"
      aria-label={t.map(plan.stations.length, plan.lines.length)}
    >
      <g fill="none" strokeLinecap="round">
        {tracks
          .filter(({ track }) => track.line === null)
          .map(({ key, track, d }) => (
            <path
              key={key}
              d={d}
              stroke={track.cut || broken.has(key) ? COLORS.stop : COLORS.soft}
              strokeWidth={stroke * 0.42}
              strokeDasharray={`0 ${stroke * 0.85}`}
            />
          ))}
      </g>
      {lines.map(line => {
        const own = tracks.filter(({ track }) => track.line === line);
        // Tracks that still run lie on top, so a branch never seems cut off.
        const bad = own.filter(({ key }) => broken.has(key));
        const good = own.filter(({ key }) => !broken.has(key));
        return (
          <g key={line} fill="none" strokeLinecap={cap}>
            {own.map(({ key, d }) => (
              <path
                key={key}
                d={d}
                stroke={COLORS.ground}
                strokeWidth={stroke + 7}
              />
            ))}
            {bad.map(({ key, d }) => (
              <path
                key={`${key}|bad`}
                d={d}
                stroke={COLORS.stop}
                strokeWidth={stroke}
                strokeLinecap="butt"
                strokeDasharray={`${stroke * 1.1} ${stroke * 0.7}`}
              />
            ))}
            {good.map(({ key, d }) => (
              <path
                key={`${key}|good`}
                d={d}
                stroke={color.get(line)}
                strokeWidth={stroke}
              />
            ))}
          </g>
        );
      })}
      {!still &&
        trains
          .filter(({ over }) => !over.some(key => broken.has(key)))
          .map(({ line, d, length }) => (
            <rect
              key={`${line}|${d}`}
              className="train"
              x={-stroke * 1.1}
              y={-stroke * 0.22}
              width={stroke * 2.2}
              height={stroke * 0.44}
              rx={stroke * 0.2}
              fill={COLORS.ink}
            >
              <animateMotion
                dur={`${Math.round(4 + length / 55)}s`}
                repeatCount="indefinite"
                rotate="auto"
                keyPoints="0;1;0"
                keyTimes="0;0.5;1"
                calcMode="linear"
                path={d}
              />
            </rect>
          ))}
      {signs.map(sign => (
        <g key={sign.line}>
          <rect
            x={sign.x}
            y={sign.y}
            width={sign.width}
            height={sign.height}
            fill={color.get(sign.line)}
          />
          <text
            x={sign.x + sign.width / 2}
            y={sign.y + sign.height / 2 + size.sign * 0.34}
            fontSize={size.sign}
            className="bold"
            textAnchor="middle"
            fill={COLORS.ink}
          >
            {sign.name}
          </text>
        </g>
      ))}
      {stops.map(stop => (
        <Stop
          key={stop.id}
          stop={stop}
          drawing={drawing}
          plan={plan}
          state={closed.has(stop.id) ? 'closed' : hit.has(stop.id) ? 'hit' : ''}
          loud={loud.has(stop.label.name)}
          t={t}
          onToggle={onToggle}
        />
      ))}
    </svg>
  );
};

interface StopProps {
  stop: DrawnStop;
  drawing: Drawing;
  plan: Plan;
  state: '' | 'closed' | 'hit';
  loud: boolean;
  t: Texts;
  onToggle: (id: string) => void;
}

const Stop = ({
  stop,
  drawing: { stroke, size },
  plan,
  state,
  loud,
  t,
  onToggle,
}: StopProps) => {
  const { id, x, y, marker, label, text, exit, hit } = stop;
  const station = plan.stations.find(s => s.id === id)!;
  const lineNames = plan.lines
    .filter(line => station.lines.includes(line.id))
    .map(line => line.name);
  const said =
    state === 'closed' ? t.closed : state === 'hit' ? t.disrupted : '';
  const arm = marker.radius * 0.45;
  return (
    <g
      className="stop"
      role="button"
      tabIndex={0}
      data-id={id}
      aria-pressed={state === 'closed'}
      aria-label={t.station(
        [station.name, said || label.detail, label.exit],
        lineNames
      )}
      onClick={() => onToggle(id)}
      onKeyDown={event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        onToggle(id);
      }}
    >
      {label.name !== station.name && <title>{station.name}</title>}
      <rect className="hit" {...hit} fill="transparent" />
      <rect
        x={marker.x}
        y={marker.y}
        width={marker.width}
        height={marker.height}
        rx={marker.radius}
        fill={state === 'closed' ? COLORS.stop : '#fff'}
        stroke={state === 'closed' ? '#fff' : state ? COLORS.stop : COLORS.ink}
        strokeWidth={stroke * (state === 'hit' ? 0.5 : 0.34)}
      />
      {state === 'closed' && (
        <path
          d={`M${x - arm} ${y - arm}l${2 * arm} ${2 * arm}m0 ${-2 * arm}l${-2 * arm} ${2 * arm}`}
          stroke={COLORS.ink}
          strokeWidth={stroke * 0.3}
          strokeLinecap="round"
        />
      )}
      <text
        x={text.x}
        y={text.name}
        fontSize={size.name}
        className="name"
        textAnchor={text.anchor}
        fill="#fff"
      >
        {label.name}
      </text>
      {/* Spaces keep the words apart for tools that read the text. */ ' '}
      <text
        x={text.x}
        y={text.detail}
        fontSize={size.detail}
        className={said ? 'bold' : undefined}
        textAnchor={text.anchor}
        fill={said ? COLORS.stop : COLORS.soft}
      >
        {said || label.detail}
      </text>{' '}
      {exit && (
        <>
          {exit.stem && (
            <path
              d={exit.stem}
              stroke="#fff"
              strokeWidth={3}
              strokeDasharray="4 4"
            />
          )}
          <rect
            x={exit.x}
            y={exit.y}
            width={exit.width}
            height={exit.height}
            fill={loud ? '#fff' : COLORS.ground}
            stroke="#fff"
            strokeWidth={2}
          />
          <text
            x={exit.x + exit.width / 2}
            y={exit.y + exit.height / 2 + size.exit * 0.34}
            fontSize={size.exit}
            className="bold"
            textAnchor="middle"
            fill={loud ? COLORS.ink : '#fff'}
          >
            {label.exit}
          </text>
        </>
      )}
    </g>
  );
};

export default NetMap;
