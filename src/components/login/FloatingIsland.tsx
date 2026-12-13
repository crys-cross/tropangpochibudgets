// A 2.5D floating grass block for Pochi to stand on: a grass top face, a layered dirt front
// face, and a stepped underside tapering to a point. Generated on a symmetric 64-wide grid.
const W = 64;

type Band = { inset: number; fill: string; speck?: string; every?: number; offset?: number };

const BANDS: Band[] = [
  { inset: 6, fill: "o" },
  { inset: 4, fill: "G", speck: "g", every: 13, offset: 5 },
  { inset: 3, fill: "G", speck: "g", every: 17, offset: 11 },
  { inset: 2, fill: "G", speck: "g", every: 11, offset: 3 },
  { inset: 2, fill: "G" },
  { inset: 2, fill: "t" },
  { inset: 2, fill: "t", speck: "T", every: 7, offset: 2 },
  { inset: 2, fill: "d" },
  { inset: 2, fill: "d", speck: "D", every: 9, offset: 4 },
  { inset: 2, fill: "d" },
  { inset: 3, fill: "d", speck: "D", every: 12, offset: 8 },
  { inset: 4, fill: "d" },
  { inset: 5, fill: "k" },
  { inset: 6, fill: "k", speck: "K", every: 10, offset: 4 },
  { inset: 8, fill: "k" },
  { inset: 10, fill: "k", speck: "K", every: 14, offset: 6 },
  { inset: 12, fill: "k" },
  { inset: 14, fill: "k", speck: "K", every: 9, offset: 3 },
  { inset: 16, fill: "k" },
  { inset: 18, fill: "k" },
  { inset: 20, fill: "k", speck: "K", every: 8, offset: 5 },
  { inset: 23, fill: "k" },
  { inset: 26, fill: "k" },
  { inset: 28, fill: "k" },
  { inset: 30, fill: "o" },
];

const COLORS: Record<string, string> = {
  o: "#2a1c15",
  G: "#63a58a",
  g: "#8cc4a6",
  t: "#39715e",
  T: "#4f8a73",
  d: "#6b4a38",
  D: "#5a3d2e",
  k: "#4a3328",
  K: "#3a281f",
};

function rows(): string[] {
  return BANDS.map((b, y) => {
    const cells: string[] = [];
    for (let x = 0; x < W; x++) {
      const mirrored = Math.min(x, W - 1 - x);
      if (mirrored < b.inset) cells.push(".");
      else if (mirrored === b.inset && b.fill !== "o") cells.push("o");
      else if (b.speck && b.every && (x + (b.offset ?? 0) + y) % b.every === 0 && mirrored > b.inset + 1) cells.push(b.speck);
      else cells.push(b.fill);
    }
    return cells.join("");
  });
}

const RECTS = (() => {
  const out: { x: number; y: number; w: number; c: string }[] = [];
  rows().forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x]!;
      let n = 1;
      while (row[x + n] === ch) n++;
      if (COLORS[ch]) out.push({ x, y, w: n, c: COLORS[ch] });
      x += n;
    }
  });
  return out;
})();

export function FloatingIsland() {
  return (
    <svg className="island" viewBox={`0 0 ${W} ${BANDS.length}`} shapeRendering="crispEdges" aria-hidden="true">
      {RECTS.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={1} fill={r.c} />
      ))}
    </svg>
  );
}
