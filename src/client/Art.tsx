// The game's pieces as SVG, for the pages around the table: a flask, a cup and the screen that
// hides the rival's cup. Colours are the two seats' from data/palette.json.
import palette from '../../data/palette.json';

const [tide, ember] = palette.seats;
export type SeatName = 'tide' | 'ember';
const seatColours = { tide, ember };

/** A flask 64 wide and 182 tall, drawn from its top-left corner. `level` is 0 to 1. */
export function Flask(props: { x: number; y: number; seat: SeatName; level: number }) {
  const colours = seatColours[props.seat];
  const body = 156;
  const filled = body * Math.max(0, Math.min(1, props.level));
  const clip = `flask-${props.seat}-${props.x}`;
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <rect x="18" y="0" width="28" height="30" rx="5" fill={colours.dark} />
      <clipPath id={clip}>
        <rect x="0" y="26" width="64" height={body} rx="14" />
      </clipPath>
      <rect x="0" y="26" width="64" height={body} rx="14" fill={colours.dark} />
      <rect
        x="0"
        y={26 + body - filled}
        width="64"
        height={filled}
        fill={colours.main}
        clipPath={`url(#${clip})`}
        style={{ transition: 'y 300ms ease, height 300ms ease' }}
      />
      {props.seat === 'tide' ? (
        <circle cx="32" cy="76" r="12" fill={palette.text} />
      ) : (
        <path d="M32 62 L46 88 L18 88 Z" fill={palette.text} />
      )}
    </g>
  );
}

/** A cup 84 wide and 108 tall, drawn from its top-left corner. `level` is 0 to 1. */
export function Cup(props: {
  x: number;
  y: number;
  seat: SeatName;
  level: number;
  won?: boolean;
  slow?: boolean;
}) {
  const colours = seatColours[props.seat];
  const height = 100 * Math.max(0, Math.min(1, props.level));
  const clip = `cup-${props.seat}-${props.x}`;
  const ease = props.slow === true ? '700ms' : '60ms';
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <clipPath id={clip}>
        <path d="M4 4 L14 104 L70 104 L80 4 Z" />
      </clipPath>
      <rect
        x="0"
        y={104 - height}
        width="84"
        height={height}
        fill={colours.liquid}
        clipPath={`url(#${clip})`}
        style={{ transition: `y ${ease} ease-out, height ${ease} ease-out` }}
      />
      <path
        d="M4 4 L14 104 L70 104 L80 4"
        fill="none"
        stroke={props.won === true ? palette.alert : palette.glass}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {props.won === true && (
        <g stroke={palette.alert} strokeWidth="4" strokeLinecap="round" className="pop">
          <path d="M42 -8 V-22" />
          <path d="M18 -6 L10 -18" />
          <path d="M66 -6 L74 -18" />
        </g>
      )}
    </g>
  );
}

/** The screen a rival's cup hides behind: 96 wide and 124 tall. */
export function HiddenCup(props: { x: number; y: number }) {
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <rect
        width="96"
        height="124"
        rx="10"
        fill={palette.screen}
        stroke={palette.screenLine}
        strokeWidth="4"
      />
      <path
        d="M36 44a13 13 0 1 1 18 12c-5 3-6 6-6 12m0 14v2"
        fill="none"
        stroke={palette.textDim}
        strokeWidth="7"
        strokeLinecap="round"
      />
    </g>
  );
}

/** The counter everything stands on. */
export function Counter(props: { width: number; y: number }) {
  return <rect x="0" y={props.y} width={props.width} height="12" rx="4" fill={palette.counter} />;
}
