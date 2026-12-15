import type { CSSProperties, ReactNode } from "react";

/**
 * The block language: every illustration is built from one shape, the rounded block of the
 * logo (a square with a corner radius of 30% of its size). Pure SVG, server-safe, deterministic.
 */

export type Hue = "gold" | "mint" | "azure" | "iris" | "rose" | "brand";

export const HUES: Record<Hue, { solid: string; soft: string; text: string }> = {
  gold: { solid: "#e5a93c", soft: "#2a2010", text: "#f2c66e" },
  mint: { solid: "#5fbf8a", soft: "#11251a", text: "#8fd9ae" },
  azure: { solid: "#5b9cf0", soft: "#121f33", text: "#9cc3f7" },
  iris: { solid: "#9b85f2", soft: "#1d1832", text: "#c2b4fa" },
  rose: { solid: "#ec7b9a", soft: "#2c151d", text: "#f6a8bd" },
  brand: { solid: "#c96442", soft: "#2b1d17", text: "#e8a084" },
};
const ENTITY_HUES: Hue[] = ["gold", "mint", "azure", "iris", "rose"];
export const CREAM = "#f6f4ee";

/** One block. */
export function B({ x, y, s = 16, fill = CREAM, o = 1, className, style }: { x: number; y: number; s?: number; fill?: string; o?: number; className?: string; style?: CSSProperties }) {
  return <rect x={x} y={y} width={s} height={s} rx={s * 0.3} fill={fill} fillOpacity={o} className={className} style={style} />;
}

/* ───────────── seeded randomness (pure: same name, same art) ───────────── */

export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
export function prng(seed: number) {
  let a = seed || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A stable hue for an entity, from its name. */
export function hueFor(name: string): Hue {
  return ENTITY_HUES[hash(name) % ENTITY_HUES.length]!;
}

/* ───────────── feature scenes (240 × 120) ───────────── */

function Scene({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 240 120" className="pf-art" role="img" aria-label={label} xmlns="http://www.w3.org/2000/svg">
      {children}
    </svg>
  );
}

/** Two cards trading blocks along curved arrows: connecting an agent to the graph (azure, tools). */
export function SceneConnect() {
  const h = HUES.azure;
  return (
    <Scene label="Two blocks exchanging data">
      <rect x="34" y="28" width="58" height="64" rx="14" fill={CREAM} fillOpacity=".06" />
      <rect x="148" y="28" width="58" height="64" rx="14" fill={CREAM} fillOpacity=".06" />
      <B x={45} y={40} s={16} fill={CREAM} o={0.3} />
      <B x={65} y={40} s={16} fill={h.solid} />
      <B x={45} y={60} s={16} fill={CREAM} o={0.12} />
      <B x={65} y={60} s={16} fill={CREAM} o={0.3} />
      <B x={159} y={40} s={16} fill={CREAM} o={0.3} />
      <B x={179} y={40} s={16} fill={CREAM} o={0.12} />
      <B x={159} y={60} s={16} fill={h.solid} />
      <B x={179} y={60} s={16} fill={CREAM} o={0.3} />
      <path d="M98 40 C 118 14, 122 14, 142 40" fill="none" stroke={h.text} strokeWidth="2" strokeLinecap="round" strokeDasharray="1 6" />
      <path d="M137 35 l5 5 l-7 1" fill="none" stroke={h.text} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M142 80 C 122 106, 118 106, 98 80" fill="none" stroke={CREAM} strokeOpacity=".3" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 6" />
      <path d="M103 85 l-5 -5 l7 -1" fill="none" stroke={CREAM} strokeOpacity=".3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <B x={113} y={52} s={14} fill={h.solid} o={0.85} />
    </Scene>
  );
}

/** A plus cluster sending lines out to the files that depend on it (iris, matching). */
export function SceneAsk() {
  const h = HUES.iris;
  const cx = 120;
  const cy = 60;
  const leaves = [
    { x: 36, y: 22, on: true },
    { x: 30, y: 74, on: false },
    { x: 66, y: 94, on: true },
    { x: 186, y: 20, on: false },
    { x: 196, y: 64, on: true },
    { x: 168, y: 94, on: false },
  ];
  return (
    <Scene label="A file and everything that depends on it">
      {leaves.map((l) => (
        <line key={`${l.x}-${l.y}`} x1={cx} y1={cy} x2={l.x + 7} y2={l.y + 7} stroke={l.on ? h.text : CREAM} strokeOpacity={l.on ? 0.55 : 0.14} strokeWidth="1.5" />
      ))}
      {leaves.map((l) => (
        <B key={`b${l.x}`} x={l.x} y={l.y} s={14} fill={l.on ? h.solid : CREAM} o={l.on ? 1 : 0.22} />
      ))}
      <B x={cx - 7} y={cy - 27} s={14} fill={h.solid} />
      <B x={cx - 27} y={cy - 7} s={14} fill={h.solid} />
      <B x={cx + 13} y={cy - 7} s={14} fill={h.solid} />
      <B x={cx - 7} y={cy + 13} s={14} fill={h.solid} />
      <B x={cx - 7} y={cy - 7} s={14} fill={CREAM} />
    </Scene>
  );
}

/** A rising staircase of blocks with a flag on top: the work checked and finished (mint, done). */
export function SceneCheck() {
  const h = HUES.mint;
  const s = 15;
  const g = 4;
  const cols = 5;
  const x0 = 52;
  const base = 100;
  const blocks: ReactNode[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r <= c; r++) {
      const top = r === c;
      blocks.push(<B key={`${c}-${r}`} x={x0 + c * (s + g)} y={base - (r + 1) * (s + g) + g} s={s} fill={top ? h.solid : CREAM} o={top ? (c === cols - 1 ? 1 : 0.55) : 0.1 + r * 0.04} />);
    }
  }
  const topX = x0 + (cols - 1) * (s + g) + s / 2;
  const topY = base - cols * (s + g) + g;
  return (
    <Scene label="A staircase of blocks with a flag at the top">
      {blocks}
      <line x1={topX} y1={topY} x2={topX} y2={topY - 26} stroke={CREAM} strokeOpacity=".55" strokeWidth="1.6" strokeLinecap="round" />
      <path d={`M${topX} ${topY - 26} h18 l-5 6 l5 6 h-18 z`} fill={h.solid} />
      <B x={x0 + cols * (s + g) + 10} y={base - s} s={s} fill={CREAM} o={0.06} />
    </Scene>
  );
}

/** A loop of blocks with one red link: a cycle caught (gold, then danger). */
export function SceneFlag() {
  const pts = [
    { x: 62, y: 30 },
    { x: 150, y: 22 },
    { x: 178, y: 74 },
    { x: 96, y: 86 },
  ];
  return (
    <Scene label="Four blocks in a loop with one bad link highlighted">
      {pts.map((p, i) => {
        const q = pts[(i + 1) % pts.length]!;
        const bad = i === 2;
        return <line key={i} x1={p.x + 8} y1={p.y + 8} x2={q.x + 8} y2={q.y + 8} stroke={bad ? "#f0866d" : CREAM} strokeOpacity={bad ? 0.9 : 0.2} strokeWidth={bad ? 2 : 1.5} strokeDasharray={bad ? "4 4" : undefined} />;
      })}
      {pts.map((p, i) => (
        <B key={`b${i}`} x={p.x} y={p.y} s={16} fill={i === 2 || i === 3 ? HUES.gold.solid : CREAM} o={i === 2 || i === 3 ? 1 : 0.3} />
      ))}
      <B x={30} y={70} s={12} fill={CREAM} o={0.08} />
      <B x={200} y={30} s={12} fill={CREAM} o={0.08} />
    </Scene>
  );
}

/* ───────────── empty states: an unfinished plus ───────────── */

export function EmptyArt({ hue = "brand", size = 120, label = "Nothing here yet" }: { hue?: Hue; size?: number; label?: string }) {
  const h = HUES[hue];
  const s = 22;
  const slot = (x: number, y: number) => <rect x={x} y={y} width={s} height={s} rx={s * 0.3} fill="none" stroke={CREAM} strokeOpacity=".22" strokeWidth="1.4" strokeDasharray="3 4" />;
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={label} xmlns="http://www.w3.org/2000/svg">
      {slot(49, 23)}
      {slot(23, 49)}
      {slot(75, 49)}
      {slot(49, 75)}
      <B x={49} y={49} s={s} fill={h.solid} />
      <path d="M82 30 l8 -8 M88 36 l8 -8" stroke={h.text} strokeOpacity=".35" strokeWidth="1.6" strokeLinecap="round" />
      <g transform="rotate(18 100 16)">
        <B x={92} y={6} s={18} fill={CREAM} o={0.85} />
      </g>
    </svg>
  );
}

/* ───────────── generated covers ───────────── */

/**
 * A deterministic cover for an entity: a seeded grid of blocks in its hue on the hue's soft
 * colour, one full plus motif in the right half, and a fade to the left so text can sit beside it.
 */
export function Cover({ name, hue, width = 360, height = 140, className = "" }: { name: string; hue?: Hue; width?: number; height?: number; className?: string }) {
  const hk = hue ?? hueFor(name);
  const h = HUES[hk];
  const cell = 26;
  const s = 18;
  const cols = Math.max(6, Math.round(width / cell));
  const rows = Math.max(3, Math.ceil(height / cell));
  const W = cols * cell;
  const H = rows * cell;
  const rand = prng(hash(name));
  const pc = Math.round(cols * 0.74);
  const pr = Math.floor(rows / 2);
  const plus = new Set([`${pc},${pr}`, `${pc - 1},${pr}`, `${pc + 1},${pr}`, `${pc},${pr - 1}`, `${pc},${pr + 1}`]);
  const near = (c: number, r: number) => Math.abs(c - pc) <= 2 && Math.abs(r - pr) <= 2;
  const blocks: ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cell + (cell - s) / 2;
      const y = r * cell + (cell - s) / 2;
      if (plus.has(`${c},${r}`)) {
        const centre = c === pc && r === pr;
        blocks.push(<B key={`${c},${r}`} x={x} y={y} s={s} fill={centre ? CREAM : h.solid} />);
        continue;
      }
      const v = rand();
      if (near(c, r)) continue;
      if (v < 0.14) blocks.push(<B key={`${c},${r}`} x={x} y={y} s={s} fill={h.solid} o={0.85} />);
      else if (v < 0.42) blocks.push(<B key={`${c},${r}`} x={x} y={y} s={s} fill={h.solid} o={0.22} />);
      else if (v < 0.52) blocks.push(<B key={`${c},${r}`} x={x} y={y} s={s} fill={CREAM} o={0.1} />);
    }
  }
  const gid = `cv-${hash(name).toString(36)}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={gid} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor={h.soft} stopOpacity="1" />
          <stop offset=".35" stopColor={h.soft} stopOpacity=".85" />
          <stop offset=".62" stopColor={h.soft} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width={W} height={H} fill={h.soft} />
      {blocks}
      <rect width={W} height={H} fill={`url(#${gid})`} />
    </svg>
  );
}

/* ───────────── sign-in and hero art: a field radiating from a big plus ───────────── */

/**
 * Blocks radiate from a large logo plus at the centre. Opacity falls off with distance, outer
 * blocks take the five hues by angle sector, and every block scales in from the centre outward.
 */
export function BlockField({ className = "", size = 640 }: { className?: string; size?: number }) {
  const cell = 34;
  const s = 24;
  const n = Math.round(size / cell);
  const c = (n - 1) / 2;
  const R = n / 2;
  const rand = prng(42);
  const sectors: Hue[] = ["azure", "iris", "rose", "gold", "mint"];
  const blocks: ReactNode[] = [];
  for (let r = 0; r < n; r++) {
    for (let q = 0; q < n; q++) {
      const dx = q - c;
      const dy = r - c;
      const d = Math.hypot(dx, dy);
      const v = rand();
      if (d < 3.2 || d > R + 0.5) continue;
      const fall = Math.max(0, 1 - d / (R + 0.6));
      if (v > 0.35 + fall * 0.75) continue;
      const outer = d > R * 0.42;
      const angle = (Math.atan2(dy, dx) + Math.PI) / (2 * Math.PI);
      const hue = sectors[Math.floor(angle * sectors.length) % sectors.length]!;
      const tinted = outer && v < 0.55;
      const fill = tinted ? HUES[hue].solid : CREAM;
      const o = tinted ? 0.25 + fall * 0.75 : 0.05 + fall * 0.3;
      blocks.push(
        <B key={`${r}-${q}`} x={q * cell + (cell - s) / 2} y={r * cell + (cell - s) / 2} s={s} fill={fill} o={o} className="pf-block-in" style={{ "--d": `${Math.round(d * 70)}ms` } as CSSProperties} />,
      );
    }
  }
  const W = n * cell;
  const mid = W / 2;
  const L = 50;
  const gap = 6;
  const at = (dx: number, dy: number) => ({ x: mid - L / 2 + dx * (L + gap), y: mid - L / 2 + dy * (L + gap) });
  const big = [at(0, -1), at(-1, 0), at(1, 0), at(0, 1)];
  return (
    <svg viewBox={`0 0 ${W} ${W}`} preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      {blocks}
      {big.map((p, i) => (
        <B key={i} x={p.x} y={p.y} s={L} fill={CREAM} className="pf-block-in" style={{ "--d": "80ms" } as CSSProperties} />
      ))}
      <B x={at(0, 0).x} y={at(0, 0).y} s={L} fill={HUES.brand.solid} className="pf-block-in" />
    </svg>
  );
}
