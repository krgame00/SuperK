import { describe, expect, it } from "vitest";
import {
  clampMinOneRect,
  clampNonEmptyRect,
  clampRectToBounds,
} from "@/lib/geometry/rectClamp";

describe("rectClamp shared geometry utility", () => {
  it("clampRectToBounds rounds coordinates and allows zero size outside bounds", () => {
    expect(
      clampRectToBounds({ x: -10.4, y: 5.6, width: 120.2, height: 200 }, 100, 150),
    ).toEqual({ x: 0, y: 6, width: 100, height: 144 });

    expect(
      clampRectToBounds({ x: 120, y: 10, width: 20, height: 20 }, 100, 100),
    ).toEqual({ x: 100, y: 10, width: 0, height: 20 });
  });

  it("clampNonEmptyRect clamps corners and returns undefined for empty intersections", () => {
    expect(
      clampNonEmptyRect({ x: -5, y: 10, width: 35, height: 40 }, 100, 100),
    ).toEqual({ x: 0, y: 10, width: 30, height: 40 });

    expect(
      clampNonEmptyRect({ x: 100, y: 10, width: 20, height: 20 }, 100, 100),
    ).toBeUndefined();

    expect(
      clampNonEmptyRect({ x: 10, y: 10, width: 0, height: 20 }, 100, 100),
    ).toBeUndefined();
  });

  it("clampMinOneRect preserves at least a 1x1 crop inside image bounds", () => {
    expect(
      clampMinOneRect({ x: -10, y: 150, width: 200, height: 50 }, 100, 100),
    ).toEqual({ x: 0, y: 99, width: 100, height: 1 });

    expect(
      clampMinOneRect({ x: 20, y: 30, width: 0, height: -5 }, 100, 100),
    ).toEqual({ x: 20, y: 30, width: 1, height: 1 });
  });
});
