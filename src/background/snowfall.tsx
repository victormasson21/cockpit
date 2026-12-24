// snowfall.tsx — the "snowfall" background variant: soft white dots falling and swaying.
// Pure CSS loops: flakes are built once and reused for ever, so there are no births, timers or clean-up.
import { useState, type CSSProperties } from "react";
import { pick, type Rng } from "./nightSky";
import "./snowfall.css";

// Ranges run [far, near]: one depth per flake drives size, opacity and fall time together, so small
// flakes are also the faint, slow ones. That is what reads as distance.
export const SNOWFALL = {
  count: 140,
  size: [4, 12], // px, soft edge included: the solid-looking part is about half of it
  opacity: [0.3, 0.85],
  fall: [42, 15], // seconds to cross the window
  sway: [8, 36], // px either side of the flake's own line, independent of depth
  swayDuration: [4, 9], // seconds from one side to the other
} as const;

export interface Flake {
  id: string;
  leftPct: number;
  size: number; opacity: number;
  fall: number; sway: number; swayDuration: number;
  phase: number; // 0..1, how far through its loops the flake starts
}

export function makeFlake(id: string, rng: Rng, cfg = SNOWFALL): Flake {
  const depth = rng();
  const atDepth = () => depth;
  return {
    id,
    leftPct: rng() * 100,
    size: pick(cfg.size, atDepth),
    opacity: pick(cfg.opacity, atDepth),
    fall: pick(cfg.fall, atDepth),
    sway: pick(cfg.sway, rng),
    swayDuration: pick(cfg.swayDuration, rng),
    phase: rng(),
  };
}

// Negative delays start each flake part-way down, so the snow is already falling on the first frame.
export function flakeStyle(f: Flake): CSSProperties {
  return {
    left: `${f.leftPct}%`,
    width: `${f.size}px`, height: `${f.size}px`,
    opacity: f.opacity,
    animationDuration: `${f.fall}s, ${f.swayDuration}s`,
    animationDelay: `-${f.phase * f.fall}s, -${f.phase * f.swayDuration}s`,
    "--sway": `${f.sway}px`,
  } as CSSProperties;
}

export function Snowfall() {
  const [flakes] = useState(() =>
    Array.from({ length: SNOWFALL.count }, (_, i) => makeFlake(`f${i}`, Math.random)),
  );
  return (
    <div className="sf">
      {flakes.map((f) => <div key={f.id} className="sf__flake" style={flakeStyle(f)} />)}
    </div>
  );
}
