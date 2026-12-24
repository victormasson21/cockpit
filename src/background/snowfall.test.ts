import { describe, it, expect } from "vitest";
import { SNOWFALL, makeFlake, flakeStyle } from "./snowfall";
import type { Rng } from "./nightSky";

const scripted = (...values: number[]): Rng => {
  let i = 0;
  return () => values[i++ % values.length];
};

describe("makeFlake", () => {
  it("makes the farthest flake the smallest, faintest and slowest", () => {
    const far = makeFlake("a", scripted(0));
    expect([far.size, far.opacity, far.fall]).toEqual([SNOWFALL.size[0], SNOWFALL.opacity[0], SNOWFALL.fall[0]]);
  });

  it("makes a nearer flake bigger, brighter and faster", () => {
    const far = makeFlake("a", scripted(0.1, 0.5));
    const near = makeFlake("b", scripted(0.9, 0.5));
    expect(near.size).toBeGreaterThan(far.size);
    expect(near.opacity).toBeGreaterThan(far.opacity);
    expect(near.fall).toBeLessThan(far.fall);
  });
});

describe("flakeStyle", () => {
  it("starts both loops part-way through, so the snow is already falling on the first frame", () => {
    const style = flakeStyle({
      id: "a", leftPct: 25, size: 2, opacity: 0.5, fall: 20, sway: 10, swayDuration: 6, phase: 0.5,
    });
    expect(style.animationDuration).toBe("20s, 6s");
    expect(style.animationDelay).toBe("-10s, -3s");
  });
});
