// A visual finger map for the English QWERTY exercise; it never handles input.
const FINGER_BY_KEY = {
  q: 'left-pinky',
  '1': 'left-pinky',
  a: 'left-pinky',
  z: 'left-pinky',
  '`': 'left-pinky',
  w: 'left-ring',
  '2': 'left-ring',
  s: 'left-ring',
  x: 'left-ring',
  e: 'left-middle',
  '3': 'left-middle',
  d: 'left-middle',
  c: 'left-middle',
  r: 'left-index',
  '4': 'left-index',
  '5': 'left-index',
  f: 'left-index',
  v: 'left-index',
  t: 'left-index',
  g: 'left-index',
  b: 'left-index',
  y: 'right-index',
  '6': 'right-index',
  '7': 'right-index',
  h: 'right-index',
  n: 'right-index',
  u: 'right-index',
  j: 'right-index',
  m: 'right-index',
  i: 'right-middle',
  '8': 'right-middle',
  k: 'right-middle',
  ',': 'right-middle',
  o: 'right-ring',
  '9': 'right-ring',
  l: 'right-ring',
  '.': 'right-ring',
  p: 'right-pinky',
  '0': 'right-pinky',
  ';': 'right-pinky',
  '/': 'right-pinky',
  '-': 'right-pinky',
  '=': 'right-pinky',
  '[': 'right-pinky',
  ']': 'right-pinky',
  '\\': 'right-pinky',
  "'": 'right-pinky',
  ' ': 'thumb',
};

const BASE_KEY_BY_SHIFTED_CHARACTER = {
  '~': '`',
  '!': '1',
  '@': '2',
  '#': '3',
  '$': '4',
  '%': '5',
  '^': '6',
  '&': '7',
  '*': '8',
  '(': '9',
  ')': '0',
  '_': '-',
  '+': '=',
  '{': '[',
  '}': ']',
  '|': '\\',
  ':': ';',
  '"': "'",
  '<': ',',
  '>': '.',
  '?': '/',
};

const FINGER_LABELS = {
  'left-pinky': 'Left pinky',
  'left-ring': 'Left ring',
  'left-middle': 'Left middle',
  'left-index': 'Left index',
  'right-index': 'Right index',
  'right-middle': 'Right middle',
  'right-ring': 'Right ring',
  'right-pinky': 'Right pinky',
  thumb: 'Thumb',
};

/**
 * Anatomical left-hand finger paths in viewBox 0..460 x 0..176.
 * Right hand is rendered as a horizontal mirror across x = 230.
 */
const FINGERS = [
  {
    id: 'pinky',
    d: 'M 65 98 C 60 80, 56 64, 57 52 C 58 43, 71 42, 74 51 C 77 62, 80 78, 82 94 Z',
    tipX: 65,
    tipY: 51,
    nailD: 'M 61 52 Q 65 48 69 51',
    jointD: 'M 64 72 Q 70 70 75 71',
    seam: { x1: 66, y1: 96, x2: 81, y2: 93 },
  },
  {
    id: 'ring',
    d: 'M 83 94 C 81 70, 79 47, 81 33 C 82 23, 97 23, 99 33 C 101 47, 102 70, 102 91 Z',
    tipX: 90,
    tipY: 32,
    nailD: 'M 85 33 Q 90 29 95 33',
    jointD: 'M 85 59 Q 91 57 97 59',
    seam: { x1: 84, y1: 93, x2: 101, y2: 90 },
  },
  {
    id: 'middle',
    d: 'M 103 91 C 103 64, 103 38, 105 22 C 106 12, 122 12, 123 22 C 125 38, 124 64, 123 90 Z',
    tipX: 114,
    tipY: 22,
    nailD: 'M 109 23 Q 114 19 119 23',
    jointD: 'M 108 53 Q 114 51 120 53',
    seam: { x1: 104, y1: 90, x2: 122, y2: 89 },
  },
  {
    id: 'index',
    d: 'M 124 91 C 126 68, 129 45, 132 32 C 134 22, 149 24, 149 34 C 149 48, 146 71, 143 93 Z',
    tipX: 140,
    tipY: 32,
    nailD: 'M 135 33 Q 140 29 145 33',
    jointD: 'M 131 60 Q 137 59 143 61',
    seam: { x1: 125, y1: 90, x2: 142, y2: 92 },
  },
  {
    id: 'thumb',
    d: 'M 145 106 C 157 98, 171 91, 182 91 C 192 91, 196 102, 188 110 C 178 120, 165 129, 151 135 Z',
    tipX: 182,
    tipY: 101,
    nailD: 'M 178 96 Q 184 97 186 103',
    jointD: 'M 161 107 Q 166 112 169 118',
    seam: { x1: 146, y1: 107, x2: 151, y2: 133 },
  },
];

const PALM_PATH =
  'M 75 162 C 72 148, 66 126, 65 100 C 65 93, 72 88, 84 87 L 138 87 C 148 88, 152 94, 151 104 L 154 128 C 153 142, 146 153, 142 162 Z';

/**
 * Highlight the conventional finger for the next physical QWERTY key.
 * When `overlay` is true, renders translucent hands directly on top of the
 * on-screen keyboard so fingertips align with the home-row keys while keeping
 * keycaps readable underneath. Never handles input or alters timing.
 */
export function HandGuide({ nextChar = '', label, overlay = false }) {
  const baseKey =
    BASE_KEY_BY_SHIFTED_CHARACTER[nextChar] ?? nextChar.toLowerCase();
  const activeFinger = FINGER_BY_KEY[baseKey] ?? null;
  const fingerCaption = activeFinger ? FINGER_LABELS[activeFinger] : null;
  const keyCaption =
    nextChar === ' ' ? 'Space' : nextChar ? nextChar : null;

  if (overlay) {
    return (
      <div
        role="img"
        aria-label={label}
        className="pointer-events-none absolute inset-x-0 -bottom-4 z-10 flex flex-col items-center select-none"
      >
        <svg
          viewBox="0 0 540 176"
          className="block h-auto w-[84%] max-w-[620px]"
          aria-hidden="true"
        >
          {[0, 1].map((hand) => {
            const handSide = hand === 0 ? 'left' : 'right';
            return (
              <g
                key={handSide}
                transform={
                  hand === 0
                    ? 'translate(26 6)'
                    : 'translate(514 6) scale(-1 1)'
                }
              >
                {/* Organic translucent palm & wrist resting over bottom rows */}
                <path
                  d={PALM_PATH}
                  fill="var(--tf-color-learning-soft)"
                  fillOpacity="0.48"
                  stroke="var(--tf-color-border-control)"
                  strokeOpacity="0.58"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />

                {/* Five anatomical fingers resting over home-row keys */}
                {FINGERS.map((finger) => {
                  const isActive =
                    activeFinger === `${handSide}-${finger.id}` ||
                    (activeFinger === 'thumb' && finger.id === 'thumb');

                  return (
                    <g key={finger.id}>
                      {isActive && (
                        <circle
                          cx={finger.tipX}
                          cy={finger.tipY}
                          r="13"
                          fill="var(--tf-color-illustration-tangerine)"
                          opacity="0.26"
                        />
                      )}
                      <path
                        d={finger.d}
                        fill={
                          isActive
                            ? 'var(--tf-color-illustration-tangerine)'
                            : 'var(--tf-color-learning-soft)'
                        }
                        fillOpacity={isActive ? '0.84' : '0.48'}
                        stroke={
                          isActive
                            ? 'var(--tf-color-illustration-tangerine)'
                            : 'var(--tf-color-border-control)'
                        }
                        strokeOpacity={isActive ? '0.95' : '0.58'}
                        strokeWidth={isActive ? '2' : '1.6'}
                        strokeLinejoin="round"
                      />
                      <path
                        d={finger.jointD}
                        fill="none"
                        stroke={
                          isActive
                            ? 'var(--tf-color-action-foreground)'
                            : 'var(--tf-color-border-subtle)'
                        }
                        strokeWidth="1.25"
                        strokeLinecap="round"
                        opacity={isActive ? '0.5' : '0.55'}
                      />
                      <path
                        d={finger.nailD}
                        fill="none"
                        stroke={
                          isActive
                            ? 'var(--tf-color-action-foreground)'
                            : 'var(--tf-color-border-control)'
                        }
                        strokeWidth={isActive ? '2' : '1.25'}
                        strokeLinecap="round"
                        opacity={isActive ? '0.95' : '0.4'}
                      />
                    </g>
                  );
                })}

                <path
                  d="M 85 120 Q 110 112 134 122"
                  fill="none"
                  stroke="var(--tf-color-border-subtle)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  opacity="0.55"
                />
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={label}
      className="mx-auto mt-6 max-w-[520px] rounded-card border border-border-subtle bg-surface px-4 py-3"
    >
      <svg
        viewBox="0 0 460 172"
        className="mx-auto block h-auto w-full max-w-[440px]"
        aria-hidden="true"
      >
        {[0, 1].map((hand) => {
          const handSide = hand === 0 ? 'left' : 'right';
          return (
            <g
              key={handSide}
              transform={
                hand === 0 ? undefined : 'translate(460 0) scale(-1 1)'
              }
            >
              {/* Soft base shadow under wrist */}
              <ellipse
                cx="109"
                cy="163"
                rx="38"
                ry="4"
                fill="var(--tf-color-border-subtle)"
                opacity="0.35"
              />

              {/* Organic palm & wrist silhouette */}
              <path
                d={PALM_PATH}
                fill="var(--tf-color-learning-soft)"
                stroke="var(--tf-color-border-control)"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />

              {/* Five anatomical fingers */}
              {FINGERS.map((finger) => {
                const isActive =
                  activeFinger === `${handSide}-${finger.id}` ||
                  (activeFinger === 'thumb' && finger.id === 'thumb');

                return (
                  <g key={finger.id}>
                    {isActive && (
                      <circle
                        cx={finger.tipX}
                        cy={finger.tipY}
                        r="13"
                        fill="var(--tf-color-illustration-tangerine)"
                        opacity="0.22"
                      />
                    )}
                    <path
                      d={finger.d}
                      fill={
                        isActive
                          ? 'var(--tf-color-illustration-tangerine)'
                          : 'var(--tf-color-learning-soft)'
                      }
                      stroke={
                        isActive
                          ? 'var(--tf-color-illustration-tangerine)'
                          : 'var(--tf-color-border-control)'
                      }
                      strokeWidth={isActive ? '2' : '1.75'}
                      strokeLinejoin="round"
                    />
                    {/* Seam blend so inactive fingers merge naturally into the palm */}
                    {!isActive && (
                      <line
                        x1={finger.seam.x1}
                        y1={finger.seam.y1}
                        x2={finger.seam.x2}
                        y2={finger.seam.y2}
                        stroke="var(--tf-color-learning-soft)"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                    )}
                    {/* Subtle knuckle crease */}
                    <path
                      d={finger.jointD}
                      fill="none"
                      stroke={
                        isActive
                          ? 'var(--tf-color-action-foreground)'
                          : 'var(--tf-color-border-subtle)'
                      }
                      strokeWidth="1.25"
                      strokeLinecap="round"
                      opacity={isActive ? '0.45' : '0.8'}
                    />
                    {/* Fingernail / active fingertip highlight */}
                    <path
                      d={finger.nailD}
                      fill="none"
                      stroke={
                        isActive
                          ? 'var(--tf-color-action-foreground)'
                          : 'var(--tf-color-border-control)'
                      }
                      strokeWidth={isActive ? '2' : '1.25'}
                      strokeLinecap="round"
                      opacity={isActive ? '0.95' : '0.45'}
                    />
                  </g>
                );
              })}

              {/* Gentle palm contour & wrist cuff */}
              <path
                d="M 85 120 Q 110 112 134 122"
                fill="none"
                stroke="var(--tf-color-border-subtle)"
                strokeWidth="1.4"
                strokeLinecap="round"
              />
              <path
                d="M 75 162 L 142 162"
                fill="none"
                stroke="var(--tf-color-border-control)"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </g>
          );
        })}

        {/* Subtle center divider between left and right hand zones */}
        <path
          d="M 230 34 V 144"
          fill="none"
          stroke="var(--tf-color-border-subtle)"
          strokeWidth="1.25"
          strokeDasharray="4 6"
        />
      </svg>

      {fingerCaption && keyCaption && (
        <div
          dir="ltr"
          className="mt-1 flex items-center justify-center gap-2 text-xs font-semibold text-muted"
        >
          <span
            className="inline-block h-2 w-2 rounded-full bg-[var(--tf-color-illustration-tangerine)]"
            aria-hidden="true"
          />
          <span>{fingerCaption}</span>
          <span aria-hidden="true">·</span>
          <kbd className="rounded-sm border border-border-control bg-page px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink">
            {keyCaption}
          </kbd>
        </div>
      )}
    </div>
  );
}
