// The dusk meadow everything sits on: sky glow, pixel stars, a coin moon, slow clouds,
// two parallax hill bands, a grass ledge, and a grain layer. Purely decorative.

/** Deterministic pseudo-random so server and client render the same scene. */
function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** Stepped (pixel) skyline: horizontal runs on an integer grid. */
function steppedPath(width: number, height: number, base: number, amp: number, seed: number, step = 4) {
  const r = rand(seed);
  const p1 = r() * Math.PI * 2;
  const p2 = r() * Math.PI * 2;
  let d = `M0 ${height}`;
  for (let x = 0; x <= width; x += step) {
    const y =
      base -
      amp * (0.6 * Math.sin((x / width) * Math.PI * 2.2 + p1) + 0.4 * Math.sin((x / width) * Math.PI * 5.3 + p2));
    const yy = Math.round(y / 2) * 2;
    d += ` V${yy} H${Math.min(width, x + step)}`;
  }
  return d + ` V${height} Z`;
}

const STARS = (() => {
  const r = rand(7);
  return Array.from({ length: 70 }, (_, i) => ({
    x: Math.floor(r() * 400),
    y: Math.floor(r() * 150),
    s: r() > 0.85 ? 2 : 1,
    o: 0.35 + r() * 0.6,
    gold: r() > 0.8,
    twinkle: i % 23 === 0,
  }));
})();

const FAR = steppedPath(480, 80, 44, 14, 11);
const NEAR = steppedPath(480, 80, 54, 10, 29, 6);

/* 16×16 pixel moon drawn as a coin, with a faint paw print. */
const MOON_ROWS = [
  "......oooo......",
  "....oohhhhoo....",
  "...ohhhhhhhho...",
  "..ohhhhhhhhhgo..",
  ".ohhhhhhhhhhhgo.",
  ".ohhhghhghhhhgo.",
  "ohhhhhhhhhghhhgo",
  "ohhghhhhhhhhhhgo",
  "ohhhhhggghhhhhgo",
  "ohhhhgggggghhhgo",
  ".ohhhgggggghhgo.",
  ".ohhhhhgghhhhgo.",
  "..ohhhhhhhhhgo..",
  "...oghhhhhhgo...",
  "....oogggggo....",
  "......oooo......",
];
const MOON_COLORS: Record<string, string> = { o: "#d9b66a", h: "#fff0c9", g: "#f3d48a" };

function pixelRects(rows: string[], colors: Record<string, string>) {
  const out: { x: number; y: number; w: number; fill: string }[] = [];
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x]!;
      let w = 1;
      while (row[x + w] === c) w++;
      if (colors[c]) out.push({ x, y, w, fill: colors[c] });
      x += w;
    }
  });
  return out;
}

const CLOUD_ROWS = [
  "......oooo..........",
  "....oowwwwoo..oooo..",
  "...owwwwwwwwoowwwwo.",
  ".oowwwwwwwwwwwwwwwwo",
  "owwwwwwwwwwwwwwwwwso",
  "osswwwwwwwwwwwwwssso",
  ".oosssssssssssssoo..",
  "...ooooooooooooo....",
];
const CLOUD_COLORS: Record<string, string> = { o: "#2b5b4c", w: "#4d8a72", s: "#3c705d" };

function Cloud({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 20 8" shapeRendering="crispEdges" aria-hidden="true">
      {pixelRects(CLOUD_ROWS, CLOUD_COLORS).map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
      ))}
    </svg>
  );
}

export function WorldBackdrop() {
  return (
    <div className="world" aria-hidden="true">
      <svg className="world__stars" viewBox="0 0 400 150" preserveAspectRatio="xMidYMin slice" shapeRendering="crispEdges">
        {STARS.map((s, i) => (
          <rect
            key={i}
            x={s.x}
            y={s.y}
            width={s.s}
            height={s.s}
            fill={s.gold ? "#ffe3a1" : "#cfe2c4"}
            opacity={s.o}
            className={s.twinkle ? "twinkle" : undefined}
            style={s.twinkle ? { animationDelay: `${(i % 5) * 0.9}s` } : undefined}
          />
        ))}
      </svg>

      <svg className="world__moon" viewBox="0 0 16 16" shapeRendering="crispEdges">
        {pixelRects(MOON_ROWS, MOON_COLORS).map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.fill} />
        ))}
      </svg>

      <Cloud className="world__cloud world__cloud--a" />
      <Cloud className="world__cloud world__cloud--b" />

      <svg className="world__hills world__hills--far" viewBox="0 0 480 80" preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges">
        <path d={FAR} fill="#183d34" />
      </svg>
      <svg className="world__hills world__hills--near" viewBox="0 0 480 80" preserveAspectRatio="xMidYMax slice" shapeRendering="crispEdges">
        <path d={NEAR} fill="#2f6352" />
        <path d={NEAR} fill="#214c40" transform="translate(0 2)" />
      </svg>
      <div className="world__ground" />

      <svg className="world__grain" width="100%" height="100%">
        <filter id="grain-filter">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#grain-filter)" />
      </svg>
    </div>
  );
}
