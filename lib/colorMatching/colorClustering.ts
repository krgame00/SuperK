import {
  clampConfidence,
  getStyleConfidenceBand,
  type EvidenceAdmissionState,
  type StyleFallbackReason,
  type TextGradientStyle,
  type TextStyleProfile,
} from "./types";

export function colorDistance(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

export function rgbToHex(r: number, g: number, b: number): string {
  const hr = Math.max(0, Math.min(255, Math.round(r))).toString(16).padStart(2, "0");
  const hg = Math.max(0, Math.min(255, Math.round(g))).toString(16).padStart(2, "0");
  const hb = Math.max(0, Math.min(255, Math.round(b))).toString(16).padStart(2, "0");
  return `#${hr}${hg}${hb}`.toLowerCase();
}

export function estimateOutlineWidthRatio(fillPixels: number, outlinePixels: number): number {
  if (fillPixels <= 0 || outlinePixels <= 0) return 0.13;
  const total = fillPixels + outlinePixels;
  const innerLinearScale = Math.sqrt(fillPixels / total);
  // Approximate stroke thickness relative to the outer glyph diameter.
  return Math.max(0.10, Math.min(0.25, (1 - innerLinearScale) / 2));
}

export function finalizeColorProfile(
  profile: Omit<TextStyleProfile, "source" | "fillConfidence" | "confidenceBand"> & {
    source?: TextStyleProfile["source"];
    fillConfidence?: number;
    confidenceBand?: TextStyleProfile["confidenceBand"];
    evidenceState?: EvidenceAdmissionState;
    fallbackReason?: StyleFallbackReason;
  },
  baseConfidence: number,
  evidenceStrength: number,
): TextStyleProfile {
  let confidence = clampConfidence(baseConfidence);
  let band = getStyleConfidenceBand(confidence);
  let refinementAttempted = false;

  if (band === "medium") {
    refinementAttempted = true;
    const evidence = clampConfidence(evidenceStrength);
    if (evidence >= 0.65) {
      confidence = clampConfidence(confidence + Math.min(0.14, (evidence - 0.55) * 0.35));
      band = getStyleConfidenceBand(confidence);
    }
  }

  const isRejected = profile.evidenceState === "rejected" || band === "low";
  const source = isRejected
    ? (profile.evidenceState === "rejected" ? "fallback" : "global")
    : (band === "high" ? "auto" : "global");

  const evidenceState: EvidenceAdmissionState =
    profile.evidenceState ?? (source === "auto" ? "admitted" : "unverified");

  let fallbackReason = profile.fallbackReason;
  if (!fallbackReason && source !== "auto") {
    fallbackReason = band === "medium" ? "medium-unresolved" : "low-confidence";
  }

  return {
    ...profile,
    fillConfidence: confidence,
    outlineConfidence: Math.min(profile.outlineConfidence ?? confidence, confidence),
    confidenceBand: band,
    refinementAttempted,
    source,
    evidenceState,
    fallbackReason,
  };
}

export interface ColorBucket {
  r: number;
  g: number;
  b: number;
  chroma: number;
  count: number;
  centerScore: number;
  borderTouchCount?: number;
  outerMarginCount?: number;
  innerCoreCount?: number;
  sumX?: number;
  sumY?: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

export interface ColorCluster {
  r: number;
  g: number;
  b: number;
  chroma: number;
  count: number;
  centerScore: number;
  borderTouchCount?: number;
  outerMarginCount?: number;
  innerCoreCount?: number;
  sumX?: number;
  sumY?: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

export function clusterBuckets(
  buckets: ColorBucket[],
  threshold = 36,
): ColorCluster[] {
  const clusters: ColorCluster[] = [];
  const sorted = [...buckets].sort((a, b) => b.centerScore - a.centerScore);

  for (const b of sorted) {
    let matched: ColorCluster | null = null;
    let minDist = Infinity;

    for (const c of clusters) {
      const dist = colorDistance(b.r, b.g, b.b, c.r, c.g, c.b);
      if (dist <= threshold && dist < minDist) {
        minDist = dist;
        matched = c;
      }
    }

    if (matched) {
      const totalCount = matched.count + b.count;
      matched.r = (matched.r * matched.count + b.r * b.count) / totalCount;
      matched.g = (matched.g * matched.count + b.g * b.count) / totalCount;
      matched.b = (matched.b * matched.count + b.b * b.count) / totalCount;
      matched.chroma = Math.max(matched.chroma, b.chroma);
      matched.count += b.count;
      matched.centerScore += b.centerScore;
      matched.borderTouchCount = (matched.borderTouchCount ?? 0) + (b.borderTouchCount ?? 0);
      matched.outerMarginCount = (matched.outerMarginCount ?? 0) + (b.outerMarginCount ?? 0);
      matched.innerCoreCount = (matched.innerCoreCount ?? 0) + (b.innerCoreCount ?? 0);
      matched.sumX = (matched.sumX ?? 0) + (b.sumX ?? 0);
      matched.sumY = (matched.sumY ?? 0) + (b.sumY ?? 0);
      matched.minX = Math.min(matched.minX ?? (b.minX ?? 0), b.minX ?? 0);
      matched.maxX = Math.max(matched.maxX ?? (b.maxX ?? 0), b.maxX ?? 0);
      matched.minY = Math.min(matched.minY ?? (b.minY ?? 0), b.minY ?? 0);
      matched.maxY = Math.max(matched.maxY ?? (b.maxY ?? 0), b.maxY ?? 0);
    } else {
      clusters.push({
        r: b.r,
        g: b.g,
        b: b.b,
        chroma: b.chroma,
        count: b.count,
        centerScore: b.centerScore,
        borderTouchCount: b.borderTouchCount ?? 0,
        outerMarginCount: b.outerMarginCount ?? 0,
        innerCoreCount: b.innerCoreCount ?? 0,
        sumX: b.sumX,
        sumY: b.sumY,
        minX: b.minX,
        maxX: b.maxX,
        minY: b.minY,
        maxY: b.maxY,
      });
    }
  }

  return clusters;
}

export function detectDirectionalGradient(
  clusters: ColorCluster[],
  totalChromatic: number,
): TextGradientStyle | undefined {
  const valid = clusters.filter((c) => c.count >= 4 && c.chroma >= 25);
  if (valid.length < 2) return undefined;

  const sorted = [...valid].sort((a, b) => b.count - a.count);
  const c1 = sorted[0];
  const c2 = sorted[1];

  const dist = colorDistance(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
  if (dist < 35) return undefined;

  // The two clusters must account for at least 50% of chromatic pixels.
  if ((c1.count + c2.count) < totalChromatic * 0.50) return undefined;

  const meanX1 = (c1.sumX ?? 0) / c1.count;
  const meanY1 = (c1.sumY ?? 0) / c1.count;
  const meanX2 = (c2.sumX ?? 0) / c2.count;
  const meanY2 = (c2.sumY ?? 0) / c2.count;

  const spanY = Math.max(1, Math.max(c1.maxY ?? 0, c2.maxY ?? 0) - Math.min(c1.minY ?? 0, c2.minY ?? 0));
  const spanX = Math.max(1, Math.max(c1.maxX ?? 0, c2.maxX ?? 0) - Math.min(c1.minX ?? 0, c2.minX ?? 0));

  const dy = (meanY2 - meanY1) / spanY;
  const dx = (meanX2 - meanX1) / spanX;

  // Vertical gradient (top to bottom)
  if (Math.abs(dy) >= 0.20 && Math.abs(dy) >= Math.abs(dx) * 1.2) {
    const top = dy > 0 ? c1 : c2;
    const bottom = dy > 0 ? c2 : c1;
    return {
      angleDeg: 90,
      stops: [
        { offset: 0, color: rgbToHex(top.r, top.g, top.b) },
        { offset: 1, color: rgbToHex(bottom.r, bottom.g, bottom.b) },
      ],
    };
  }

  // Horizontal gradient (left to right)
  if (Math.abs(dx) >= 0.20 && Math.abs(dx) >= Math.abs(dy) * 1.2) {
    const left = dx > 0 ? c1 : c2;
    const right = dx > 0 ? c2 : c1;
    return {
      angleDeg: 0,
      stops: [
        { offset: 0, color: rgbToHex(left.r, left.g, left.b) },
        { offset: 1, color: rgbToHex(right.r, right.g, right.b) },
      ],
    };
  }

  return undefined;
}

export function discardBorderConnectedComponents(
  foreground: Uint8Array,
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): void {
  const visited = new Uint8Array(foreground.length);
  const neighbors = [
    [-1, -1], [0, -1], [1, -1],
    [-1, 0],           [1, 0],
    [-1, 1],  [0, 1],  [1, 1],
  ] as const;

  for (let start = 0; start < foreground.length; start++) {
    if (!foreground[start] || visited[start]) continue;
    const component: number[] = [];
    const queue = [start];
    visited[start] = 1;
    let touchesBorder = false;

    for (let head = 0; head < queue.length; head++) {
      const pixel = queue[head];
      component.push(pixel);
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        touchesBorder = true;
      }

      for (const [dx, dy] of neighbors) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const next = ny * width + nx;
        if (!foreground[next] || visited[next]) continue;
        const pixelOffset = pixel * 4;
        const nextOffset = next * 4;
        if (
          colorDistance(
            rgba[pixelOffset],
            rgba[pixelOffset + 1],
            rgba[pixelOffset + 2],
            rgba[nextOffset],
            rgba[nextOffset + 1],
            rgba[nextOffset + 2],
          ) > 48
        ) {
          continue;
        }
        visited[next] = 1;
        queue.push(next);
      }
    }

    if (touchesBorder) {
      for (const pixel of component) foreground[pixel] = 0;
    }
  }
}
