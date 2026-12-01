"use client";

/**
 * A plate of smoky jollof rice with fried plantain (dodo) and a chicken drumstick, drawn for the
 * import drop zone. The rice is a heap of single grains so it reads as rice even small. `hot` makes
 * the steam rise faster and the food bob (a file is over the zone, or a manuscript is cooking).
 */

/** A small seeded random, so the grains land in the same places on every render (and on the server). */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// the heap: a dome from x 38 to 182, peaking at y 50, resting on the plate around y 112
const CX = 110;
const HALF = 72;
const top = (x: number) => 106 - 54 * Math.sqrt(Math.max(0, 1 - ((x - CX) / HALF) ** 2));
const bottom = (x: number) => 110 + 11 * Math.sqrt(Math.max(0, 1 - ((x - CX) / HALF) ** 2));

/** Party jollof colours: mostly tomato orange-red, some lighter, a few smoky charred grains. */
const GRAIN_COLOURS = ["#d9521f", "#e2642a", "#c8441a", "#e87835", "#d24a1c", "#ee8a42", "#bf3c16"];

const GRAINS = (() => {
  const rnd = seeded(7);
  const out: { x: number; y: number; r: number; c: string; hi: boolean }[] = [];
  while (out.length < 460) {
    const x = CX - HALF + rnd() * HALF * 2;
    const y = top(x) - 1 + rnd() * (bottom(x) - top(x) + 1);
    if (y > bottom(x) || y < top(x) - 1) continue;
    const roll = rnd();
    const c = roll < 0.035 ? "#8e3312" : roll < 0.11 ? "#f4a35e" : GRAIN_COLOURS[Math.floor(rnd() * GRAIN_COLOURS.length)];
    out.push({ x, y, r: Math.floor(rnd() * 180), c, hi: c !== "#8e3312" && rnd() < 0.45 });
  }
  // lower grains sit in front of the ones behind them
  return out.sort((a, b) => a.y - b.y);
})();

const HEAP_PATH = (() => {
  const pts: string[] = [];
  for (let x = CX - HALF + 3; x <= CX + HALF - 3; x += 4) pts.push(`${x.toFixed(1)},${(top(x) + 2).toFixed(1)}`);
  for (let x = CX + HALF - 3; x >= CX - HALF + 3; x -= 4) pts.push(`${x.toFixed(1)},${(bottom(x) - 1).toFixed(1)}`);
  return `M${pts.join("L")}Z`;
})();

/** Diagonal slices of fried ripe plantain, fanned at the front left of the plate. */
const PLANTAIN = [
  { x: 40, y: 120, r: -24 },
  { x: 56, y: 127, r: -10 },
  { x: 74, y: 131, r: 4 },
  { x: 92, y: 133, r: 14 },
];

export function JollofPlate({ hot = false, className }: { fill?: number; hot?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 220 160" className={className} role="img" aria-label="A plate of jollof rice with fried plantain and chicken">
      <style>{`
        .jp-steam path { animation: jp-steam 3s ease-in-out infinite; opacity: 0 }
        .jp-steam path:nth-child(2) { animation-delay: 1s } .jp-steam path:nth-child(3) { animation-delay: 2s }
        .jp-hot .jp-steam path { animation-duration: 1.6s }
        .jp-hot .jp-food { animation: jp-bob 1s ease-in-out infinite }
        @keyframes jp-steam { 0% { transform: translateY(8px); opacity: 0 } 40% { opacity: .55 } 100% { transform: translateY(-10px); opacity: 0 } }
        @keyframes jp-bob { 50% { transform: translateY(-2px) } }
        @media (prefers-reduced-motion: reduce) { .jp-steam path, .jp-hot .jp-food { animation: none } .jp-steam path { opacity: .4 } }
      `}</style>
      <defs>
        <radialGradient id="jp-rice" cx="45%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ea6d2e" />
          <stop offset="0.7" stopColor="#c9461b" />
          <stop offset="1" stopColor="#9e3212" />
        </radialGradient>
        <radialGradient id="jp-dodo" cx="45%" cy="40%" r="65%">
          <stop offset="0" stopColor="#f7c25a" />
          <stop offset="0.45" stopColor="#eb962a" />
          <stop offset="0.8" stopColor="#c9661a" />
          <stop offset="1" stopColor="#7e360c" />
        </radialGradient>
        <linearGradient id="jp-meat" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#c8642a" />
          <stop offset="0.5" stopColor="#9a3f14" />
          <stop offset="1" stopColor="#6a250b" />
        </linearGradient>
        <radialGradient id="jp-plate" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#f1e9de" />
        </radialGradient>
      </defs>
      <g className={hot ? "jp-hot" : undefined}>
        <g className="jp-steam" fill="none" stroke="#d6cbbf" strokeWidth="4" strokeLinecap="round">
          <path d="M86 40c-7-7 7-11 0-19s5-10 2-14" />
          <path d="M112 34c-7-7 7-11 0-19s5-10 2-14" />
          <path d="M138 40c-7-7 7-11 0-19s5-10 2-14" />
        </g>
        {/* the plate */}
        <ellipse cx="110" cy="124" rx="106" ry="30" fill="#2a1a14" opacity=".14" />
        <ellipse cx="110" cy="117" rx="105" ry="31" fill="url(#jp-plate)" stroke="#ddd0bf" strokeWidth="1.5" />
        <ellipse cx="110" cy="116" rx="84" ry="22" fill="#efe6da" />
        <ellipse cx="110" cy="117" rx="84" ry="22" fill="none" stroke="#e2d6c6" strokeWidth="1" />
        <g className="jp-food">
          {/* the rice: a tomato-red heap covered in single grains */}
          <ellipse cx="110" cy="114" rx="74" ry="9" fill="#7a2a10" opacity=".25" />
          <path d={HEAP_PATH} fill="url(#jp-rice)" />
          <g>
            {GRAINS.map((g, i) => (
              <g key={i} transform={`translate(${g.x.toFixed(1)} ${g.y.toFixed(1)}) rotate(${g.r})`}>
                <ellipse rx="3.7" ry="1.5" fill={g.c} stroke="#b13d16" strokeWidth=".25" />
                {g.hi && <ellipse cx="-.7" cy="-.45" rx="1.8" ry=".45" fill="#ffd3a8" opacity=".5" />}
              </g>
            ))}
          </g>
          {/* fried plantain (dodo): golden slices with caramelised edges */}
          {PLANTAIN.map((p, i) => (
            <g key={i} transform={`translate(${p.x} ${p.y}) rotate(${p.r})`}>
              <ellipse rx="15.5" ry="7.5" fill="url(#jp-dodo)" stroke="#6e2f0a" strokeWidth="1" />
              <ellipse cx="-3" cy="-1.8" rx="6.5" ry="2.2" fill="#fbd98a" opacity=".5" />
              <path d="M-9 2.5c3 1.5 7 1.8 11 .6M4-3.5c2 .4 4 1.2 6 2.6" fill="none" stroke="#8a3d0d" strokeWidth=".9" strokeLinecap="round" opacity=".55" />
              <circle cx="7" cy="2.2" r="1" fill="#7a330b" opacity=".6" />
            </g>
          ))}
          {/* the chicken: a glazed drumstick resting on the rice, bone pointing out */}
          <g transform="translate(150 98) rotate(-28)">
            <rect x="18" y="-4" width="26" height="8" rx="4" fill="#f4e8d4" stroke="#d8c6a8" strokeWidth=".8" />
            <circle cx="46" cy="-4" r="5.2" fill="#f4e8d4" stroke="#d8c6a8" strokeWidth=".8" />
            <circle cx="46" cy="4" r="5.2" fill="#f4e8d4" stroke="#d8c6a8" strokeWidth=".8" />
            <path d="M-27 0c0-15 13-21 26-18 10 2 15 8 23 13 3 2 3 8 0 10-8 5-13 11-23 13-13 3-26-3-26-18z" fill="url(#jp-meat)" stroke="#5a1f09" strokeWidth="1" />
            <path d="M-19-9c6-6 15-7 22-4" fill="none" stroke="#f0a060" strokeWidth="2.6" strokeLinecap="round" opacity=".75" />
            <g fill="#4a1806" opacity=".45">
              <circle cx="-14" cy="6" r="1.6" />
              <circle cx="-5" cy="10" r="1.3" />
              <circle cx="3" cy="4" r="1.4" />
              <circle cx="-9" cy="-2" r="1.1" />
              <circle cx="10" cy="8" r="1.1" />
            </g>
            <path d="M-23 8c4 6 12 9 20 8" fill="none" stroke="#3e1405" strokeWidth="1.4" strokeLinecap="round" opacity=".35" />
          </g>
        </g>
      </g>
    </svg>
  );
}
