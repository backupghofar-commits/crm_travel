/* ============================================================================
   PASSPORT IMAGE QUALITY DETECTION & PERSPECTIVE CORRECTION
   ----------------------------------------------------------------------------
   Pure pixel-level pre-OCR quality analyzer + homography perspective warp.
   Runs entirely in the browser on downscaled canvases (~15–30 ms) without
   modifying OCR engines, dependencies, or database schemas.

   Detects:
   1. Passport bio-data page likelihood (portrait zone + MRZ band + aspect)
   2. All four document corners (background-contrast quad / border probing)
   3. Cropped or incomplete pages (clipped edges, border contact, missing MRZ)
   4. Blur & unreadable text (normalized Laplacian variance + edge density)
   5. Glare, specular reflection & excessive/uneven shadows (4×3 tile grid)
   6. Incorrect orientation (0° / 90° / 180° / 270° via MRZ band edge energy)
   7. Projective homography warp for manual/auto 4-corner perspective correction
   ============================================================================ */

export type PassportQualityStatus =
  | "Good"
  | "Warning"
  | "Failed"
  | "Manual Review";

export interface QualityPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export type DocumentEdge = "top" | "right" | "bottom" | "left";

export interface DocumentQuad {
  topLeft: QualityPoint;
  topRight: QualityPoint;
  bottomRight: QualityPoint;
  bottomLeft: QualityPoint;
  /** 0..1 confidence that all 4 corners lie cleanly on the document boundary */
  confidence: number;
  /** True when all 4 corners appear inside/complete on the frame */
  allDetected: boolean;
  /** True when foreground document pixels press right against the frame edge */
  touchesBorder: boolean;
  /** True when a distinct outer background (desk/table) surrounds the page */
  hasOuterBackground: boolean;
  clippedEdges: DocumentEdge[];
}

export interface PassportQualityCheck {
  key:
    | "biodata"
    | "corners"
    | "completeness"
    | "sharpness"
    | "glare"
    | "shadow"
    | "orientation";
  label: string;
  severity: "ok" | "warn" | "fail";
  detail: string;
  value?: string;
}

export interface PassportImageQualityReport {
  status: PassportQualityStatus;
  score: number; // 0..100
  width: number;
  height: number;
  isBioDataCandidate: boolean;
  bioDataConfidence: number; // 0..1
  corners: DocumentQuad;
  isCroppedOrIncomplete: boolean;
  blurScore: number; // Variance of Laplacian (normalized analysis scale)
  edgeDensity: number; // Fraction of strong gradient pixels inside quad
  isBlurry: boolean;
  glareRatio: number; // Fraction of clipped specular white pixels inside quad
  hotspotGlareRatio: number; // Max glare fraction inside any single 4×3 tile
  shadowRatio: number; // Fraction of dark underexposed pixels inside quad
  hotspotShadowRatio: number; // Max shadow fraction inside any single 4×3 tile
  unevenLighting: number; // Max-min tile luminance spread (0..255)
  hasGlare: boolean;
  hasExcessiveShadow: boolean;
  detectedOrientationDeg: 0 | 90 | 180 | 270;
  /** CW degrees required to make the passport upright */
  suggestedRotateDeg: 0 | 90 | 180 | 270;
  orientationConfidence: number; // 0..1
  skewRatio: number; // Side-length / diagonal asymmetry ratio (0 = perfect rect)
  needsPerspectiveCorrection: boolean;
  checks: PassportQualityCheck[];
  instructions: string[];
}

function clamp01(v: number): number {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function dist(a: QualityPoint, b: QualityPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function pointInQuad(px: number, py: number, q: DocumentQuad): boolean {
  const pts = [q.topLeft, q.topRight, q.bottomRight, q.bottomLeft];
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;
    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildGrayAndStats(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number
): {
  gray: Float32Array;
  sat: Uint8Array;
  clippedWhite: Uint8Array;
} {
  const n = w * h;
  const gray = new Float32Array(n);
  const sat = new Uint8Array(n);
  const clippedWhite = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
    const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
    const s = mx - mn;
    gray[i] = l;
    sat[i] = s;
    clippedWhite[i] = (r >= 247 && g >= 247 && b >= 247) || (l >= 245 && s <= 18) ? 1 : 0;
  }
  return { gray, sat, clippedWhite };
}

/**
 * Computes edge-strip text-band strength and directional orientation scores
 * to detect both bio-data MRZ presence and 0°/90°/180°/270° rotation.
 */
function analyzeEdgeBandsAndOrientation(
  gray: Float32Array,
  w: number,
  h: number,
  quad: DocumentQuad
): {
  bottomMrz: number;
  topMrz: number;
  rightMrz: number;
  leftMrz: number;
  bestEdge: DocumentEdge;
  suggestedRotateDeg: 0 | 90 | 180 | 270;
  orientationConfidence: number;
  mrzPeakScore: number;
  portraitScore: number;
} {
  const minX = Math.max(2, Math.floor(Math.min(quad.topLeft.x, quad.bottomLeft.x) * w));
  const maxX = Math.min(w - 3, Math.ceil(Math.max(quad.topRight.x, quad.bottomRight.x) * w));
  const minY = Math.max(2, Math.floor(Math.min(quad.topLeft.y, quad.topRight.y) * h));
  const maxY = Math.min(h - 3, Math.ceil(Math.max(quad.bottomLeft.y, quad.bottomRight.y) * h));
  const qw = Math.max(16, maxX - minX);
  const qh = Math.max(16, maxY - minY);

  const bandScoreHorizontal = (y0: number, y1: number): number => {
    const xStart = minX + Math.floor(qw * 0.05);
    const xEnd = maxX - Math.floor(qw * 0.05);
    const spanX = Math.max(1, xEnd - xStart);
    const rowDarkDens: number[] = [];
    let gxSum = 0;
    let gySum = 0;
    let total = 0;
    // Measure row mean to build adaptive dark-stroke threshold (robust to shadows)
    let sumL = 0;
    let cntL = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * w;
      for (let x = xStart; x < xEnd; x++) {
        sumL += gray[row + x];
        cntL++;
      }
    }
    const meanL = cntL > 0 ? sumL / cntL : 180;
    if (meanL < 58) return 0; // pure shadow strip cannot be an MRZ band
    const darkThresh = Math.max(40, meanL - 36);

    let inkTransitions = 0;
    for (let y = y0; y < y1; y++) {
      const row = y * w;
      let dark = 0;
      let prevDark = false;
      for (let x = xStart; x < xEnd; x++) {
        const l = gray[row + x];
        const isDark = l < darkThresh;
        if (isDark) dark++;
        if (isDark !== prevDark) inkTransitions++;
        prevDark = isDark;
        const gx = Math.abs(gray[row + x + 1] - gray[row + x - 1]);
        const gy = Math.abs(gray[(y + 1) * w + x] - gray[(y - 1) * w + x]);
        gxSum += gx;
        gySum += gy;
        total++;
      }
      rowDarkDens.push(dark / spanX);
    }
    if (!total || rowDarkDens.length < 4) return 0;
    // Count alternating dark/light horizontal text rows (MRZ has 2 distinct dense lines)
    let activeRows = 0;
    let transitions = 0;
    let prevActive = false;
    for (const d of rowDarkDens) {
      const act = d > 0.08 && d < 0.65;
      if (act) activeRows++;
      if (act !== prevActive) transitions++;
      prevActive = act;
    }
    const avgTransPerRow = inkTransitions / rowDarkDens.length;
    const strokeRatio = gxSum / (gySum + 1);
    const activeFrac = activeRows / rowDarkDens.length;
    const twoLineBonus = transitions >= 3 && transitions <= 8 ? 1.35 : transitions >= 2 ? 1.1 : 0.7;
    const verticalStrokeFactor = Math.max(0.55, Math.min(1.6, strokeRatio));
    const inkFactor = Math.min(2.2, avgTransPerRow / 28);
    // Penalize pure empty margins or solid dark borders
    const fillFactor = activeFrac >= 0.14 && activeFrac <= 0.72 ? 1.0 : activeFrac * 1.4;
    return Math.min(10, inkFactor * verticalStrokeFactor * twoLineBonus * fillFactor * 2.2);
  };

  const bandScoreVertical = (x0: number, x1: number): number => {
    const yStart = minY + Math.floor(qh * 0.05);
    const yEnd = maxY - Math.floor(qh * 0.05);
    const spanY = Math.max(1, yEnd - yStart);
    const colDarkDens: number[] = [];
    let gxSum = 0;
    let gySum = 0;
    let total = 0;
    let sumL = 0;
    let cntL = 0;
    for (let x = x0; x < x1; x++) {
      for (let y = yStart; y < yEnd; y++) {
        sumL += gray[y * w + x];
        cntL++;
      }
    }
    const meanL = cntL > 0 ? sumL / cntL : 180;
    if (meanL < 58) return 0; // pure shadow strip cannot be an MRZ band
    const darkThresh = Math.max(40, meanL - 36);

    let inkTransitions = 0;
    for (let x = x0; x < x1; x++) {
      let dark = 0;
      let prevDark = false;
      for (let y = yStart; y < yEnd; y++) {
        const l = gray[y * w + x];
        const isDark = l < darkThresh;
        if (isDark) dark++;
        if (isDark !== prevDark) inkTransitions++;
        prevDark = isDark;
        const gx = Math.abs(gray[y * w + x + 1] - gray[y * w + x - 1]);
        const gy = Math.abs(gray[(y + 1) * w + x] - gray[(y - 1) * w + x]);
        gxSum += gx;
        gySum += gy;
        total++;
      }
      colDarkDens.push(dark / spanY);
    }
    if (!total || colDarkDens.length < 4) return 0;
    let activeCols = 0;
    let transitions = 0;
    let prevActive = false;
    for (const d of colDarkDens) {
      const act = d > 0.08 && d < 0.65;
      if (act) activeCols++;
      if (act !== prevActive) transitions++;
      prevActive = act;
    }
    const avgTransPerCol = inkTransitions / colDarkDens.length;
    const strokeRatio = gySum / (gxSum + 1);
    const activeFrac = activeCols / colDarkDens.length;
    const twoLineBonus = transitions >= 3 && transitions <= 8 ? 1.35 : transitions >= 2 ? 1.1 : 0.7;
    const horizStrokeFactor = Math.max(0.55, Math.min(1.6, strokeRatio));
    const inkFactor = Math.min(2.2, avgTransPerCol / 28);
    const fillFactor = activeFrac >= 0.14 && activeFrac <= 0.72 ? 1.0 : activeFrac * 1.4;
    return Math.min(10, inkFactor * horizStrokeFactor * twoLineBonus * fillFactor * 2.2);
  };

  const bottomMrz = bandScoreHorizontal(
    minY + Math.floor(qh * 0.78),
    Math.min(h - 2, maxY - Math.floor(qh * 0.01))
  );
  const topMrz = bandScoreHorizontal(
    Math.max(2, minY + Math.floor(qh * 0.01)),
    minY + Math.floor(qh * 0.22)
  );
  const rightMrz = bandScoreVertical(
    minX + Math.floor(qw * 0.78),
    Math.min(w - 2, maxX - Math.floor(qw * 0.01))
  );
  const leftMrz = bandScoreVertical(
    Math.max(2, minX + Math.floor(qw * 0.01)),
    minX + Math.floor(qw * 0.22)
  );

  // Small landscape prior because upright TD3 bio-data pages are wider than tall
  const aspect = qw / Math.max(1, qh);
  const landscapeBias = aspect >= 1.12 ? 1.18 : 1.0;
  const portraitBias = aspect <= 0.88 ? 1.18 : 1.0;

  const weighted: Array<{ edge: DocumentEdge; rotCw: 0 | 90 | 180 | 270; score: number }> = [
    { edge: "bottom", rotCw: 0, score: bottomMrz * landscapeBias },
    { edge: "right", rotCw: 90, score: rightMrz * portraitBias },
    { edge: "top", rotCw: 180, score: topMrz * landscapeBias },
    { edge: "left", rotCw: 270, score: leftMrz * portraitBias },
  ];
  weighted.sort((a, b) => b.score - a.score);

  const best = weighted[0];
  const second = weighted[1];
  const mrzPeakScore = Math.max(bottomMrz, topMrz, rightMrz, leftMrz);
  const sep = best.score > 0 ? (best.score - second.score) / best.score : 0;

  // Estimate portrait-region presence on expected opposite-left quadrant
  const regionDarkVariance = (rx0: number, ry0: number, rx1: number, ry1: number): number => {
    const x0 = Math.max(1, Math.min(w - 2, Math.floor(minX + qw * rx0)));
    const x1 = Math.max(x0 + 2, Math.min(w - 1, Math.floor(minX + qw * rx1)));
    const y0 = Math.max(1, Math.min(h - 2, Math.floor(minY + qh * ry0)));
    const y1 = Math.max(y0 + 2, Math.min(h - 1, Math.floor(minY + qh * ry1)));
    let sum = 0;
    let sum2 = 0;
    let c = 0;
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const v = gray[y * w + x];
        sum += v;
        sum2 += v * v;
        c++;
      }
    }
    if (c < 4) return 0;
    const mean = sum / c;
    return Math.sqrt(Math.max(0, sum2 / c - mean * mean));
  };

  let pStd = 0;
  if (best.edge === "bottom") pStd = regionDarkVariance(0.05, 0.25, 0.36, 0.78);
  else if (best.edge === "right") pStd = regionDarkVariance(0.22, 0.62, 0.78, 0.94);
  else if (best.edge === "top") pStd = regionDarkVariance(0.64, 0.22, 0.95, 0.75);
  else pStd = regionDarkVariance(0.22, 0.06, 0.78, 0.38);

  const portraitScore = clamp01((pStd - 18) / 38);

  let orientationConfidence = 0;
  if (mrzPeakScore >= 1.2) {
    orientationConfidence = clamp01(0.35 + sep * 0.65);
  } else if (aspect <= 0.88) {
    // Portrait-shaped passport scan without crisp MRZ — still flag sideways rotation
    orientationConfidence = 0.45;
  }

  const suggestedRotateDeg: 0 | 90 | 180 | 270 =
    orientationConfidence >= 0.38
      ? best.rotCw
      : aspect < 0.86
      ? 90
      : 0;

  return {
    bottomMrz,
    topMrz,
    rightMrz,
    leftMrz,
    bestEdge: best.edge,
    suggestedRotateDeg,
    orientationConfidence,
    mrzPeakScore,
    portraitScore,
  };
}

/**
 * Detects the 4 outer corners of the passport document.
 * Distinguishes between (a) passport placed on a darker/colored desk/background
 * and (b) full-bleed flatbed scans where passport paper fills the frame.
 */
function detectDocumentCorners(
  rgba: Uint8ClampedArray | Uint8Array,
  gray: Float32Array,
  w: number,
  h: number
): DocumentQuad {
  // 1. Sample thin perimeter strip to determine if a uniform desk/background exists
  const bThick = Math.max(2, Math.floor(Math.min(w, h) * 0.025));
  const br: number[] = [];
  const bg: number[] = [];
  const bb: number[] = [];
  const bl: number[] = [];
  const pushPx = (x: number, y: number) => {
    const o = (y * w + x) * 4;
    br.push(rgba[o]);
    bg.push(rgba[o + 1]);
    bb.push(rgba[o + 2]);
    bl.push(gray[y * w + x]);
  };
  const stepX = Math.max(1, Math.floor(w / 60));
  const stepY = Math.max(1, Math.floor(h / 60));
  for (let x = 0; x < w; x += stepX) {
    for (let t = 0; t < bThick; t++) {
      pushPx(x, t);
      pushPx(x, h - 1 - t);
    }
  }
  for (let y = 0; y < h; y += stepY) {
    for (let t = 0; t < bThick; t++) {
      pushPx(t, y);
      pushPx(w - 1 - t, y);
    }
  }

  const medR = median(br);
  const medG = median(bg);
  const medB = median(bb);
  const medL = median(bl);

  // Measure center luminance & color distance from border median
  const cX0 = Math.floor(w * 0.25);
  const cX1 = Math.floor(w * 0.75);
  const cY0 = Math.floor(h * 0.25);
  const cY1 = Math.floor(h * 0.75);
  let centerDistSum = 0;
  let centerLightSum = 0;
  let centerCount = 0;
  for (let y = cY0; y < cY1; y += 3) {
    for (let x = cX0; x < cX1; x += 3) {
      const o = (y * w + x) * 4;
      const d =
        Math.abs(rgba[o] - medR) +
        Math.abs(rgba[o + 1] - medG) +
        Math.abs(rgba[o + 2] - medB);
      centerDistSum += d;
      centerLightSum += gray[y * w + x];
      centerCount++;
    }
  }
  const avgCenterDist = centerCount ? centerDistSum / centerCount : 0;
  const avgCenterL = centerCount ? centerLightSum / centerCount : 180;

  // Border uniformity: fraction of border pixels close to border median
  let borderClose = 0;
  for (let i = 0; i < bl.length; i++) {
    const d = Math.abs(br[i] - medR) + Math.abs(bg[i] - medG) + Math.abs(bb[i] - medB);
    if (d < 48) borderClose++;
  }
  const borderUniformity = bl.length ? borderClose / bl.length : 0;

  const hasOuterBackground =
    borderUniformity >= 0.42 && (avgCenterDist >= 72 || avgCenterL - medL >= 38);

  if (hasOuterBackground) {
    const colorThresh = Math.max(42, Math.min(82, avgCenterDist * 0.55));
    const fgPoints: Array<{ x: number; y: number }> = [];
    const stride = Math.max(1, Math.floor(Math.min(w, h) / 220));
    let fgCount = 0;
    let totalCount = 0;

    // Track extreme quad points + border touches
    let minSum = Infinity;
    let maxSum = -Infinity;
    let minDiff = Infinity;
    let maxDiff = -Infinity;
    let tl = { x: 0, y: 0 };
    let brPt = { x: w - 1, y: h - 1 };
    let tr = { x: w - 1, y: 0 };
    let blPt = { x: 0, y: h - 1 };

    let edgeTouchTop = 0;
    let edgeTouchBottom = 0;
    let edgeTouchLeft = 0;
    let edgeTouchRight = 0;
    const edgeMarginPx = Math.max(2, Math.floor(Math.min(w, h) * 0.015));

    // Precompute coarse binary foreground grid so isolated dust specks are ignored
    const gw = Math.ceil(w / stride);
    const gh = Math.ceil(h / stride);
    const mask = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      const y = Math.min(h - 1, gy * stride);
      for (let gx = 0; gx < gw; gx++) {
        const x = Math.min(w - 1, gx * stride);
        const o = (y * w + x) * 4;
        const d =
          Math.abs(rgba[o] - medR) +
          Math.abs(rgba[o + 1] - medG) +
          Math.abs(rgba[o + 2] - medB);
        const brighter = gray[y * w + x] - medL >= 34;
        if (d >= colorThresh || brighter) {
          mask[gy * gw + gx] = 1;
        }
      }
    }

    // 3×3 majority filter eliminates stray background flecks
    for (let gy = 0; gy < gh; gy++) {
      const y = Math.min(h - 1, gy * stride);
      for (let gx = 0; gx < gw; gx++) {
        totalCount++;
        if (!mask[gy * gw + gx]) continue;
        let nbr = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = gy + dy;
          if (ny < 0 || ny >= gh) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = gx + dx;
            if (nx < 0 || nx >= gw) continue;
            nbr += mask[ny * gw + nx];
          }
        }
        if (nbr < 5) continue;
        const x = Math.min(w - 1, gx * stride);
        fgCount++;
        fgPoints.push({ x, y });

        if (y <= edgeMarginPx) edgeTouchTop++;
        if (y >= h - 1 - edgeMarginPx) edgeTouchBottom++;
        if (x <= edgeMarginPx) edgeTouchLeft++;
        if (x >= w - 1 - edgeMarginPx) edgeTouchRight++;

        const sum = x + y;
        const diff = x - y;
        if (sum < minSum) {
          minSum = sum;
          tl = { x, y };
        }
        if (sum > maxSum) {
          maxSum = sum;
          brPt = { x, y };
        }
        if (diff > maxDiff) {
          maxDiff = diff;
          tr = { x, y };
        }
        if (diff < minDiff) {
          minDiff = diff;
          blPt = { x, y };
        }
      }
    }

    const fgRatio = totalCount ? fgCount / totalCount : 0;
    if (fgPoints.length >= 40 && fgRatio >= 0.14 && fgRatio <= 0.98) {
      const clippedEdges: DocumentEdge[] = [];
      if (edgeTouchTop >= Math.max(3, gw * 0.08)) clippedEdges.push("top");
      if (edgeTouchBottom >= Math.max(3, gw * 0.08)) clippedEdges.push("bottom");
      if (edgeTouchLeft >= Math.max(3, gh * 0.08)) clippedEdges.push("left");
      if (edgeTouchRight >= Math.max(3, gh * 0.08)) clippedEdges.push("right");

      const touchesBorder = clippedEdges.length > 0;
      const topLeft = { x: clamp01(tl.x / (w - 1)), y: clamp01(tl.y / (h - 1)) };
      const topRight = { x: clamp01(tr.x / (w - 1)), y: clamp01(tr.y / (h - 1)) };
      const bottomRight = { x: clamp01(brPt.x / (w - 1)), y: clamp01(brPt.y / (h - 1)) };
      const bottomLeft = { x: clamp01(blPt.x / (w - 1)), y: clamp01(blPt.y / (h - 1)) };

      // Check quadrilateral area reasonableness
      const polyArea =
        0.5 *
        Math.abs(
          (topLeft.x * topRight.y - topRight.x * topLeft.y) +
            (topRight.x * bottomRight.y - bottomRight.x * topRight.y) +
            (bottomRight.x * bottomLeft.y - bottomLeft.x * bottomRight.y) +
            (bottomLeft.x * topLeft.y - topLeft.x * bottomLeft.y)
        );
      const validQuad = polyArea >= 0.18 && polyArea <= 0.99;

      return {
        topLeft,
        topRight,
        bottomRight,
        bottomLeft,
        confidence: validQuad ? (touchesBorder ? 0.68 : 0.92) : 0.35,
        allDetected: validQuad && !touchesBorder,
        touchesBorder,
        hasOuterBackground: true,
        clippedEdges,
      };
    }
  }

  // 2. Full-bleed scan fallback: inspect whether dark ink/text presses hard into outer borders
  const borderEdgeHit = (edge: DocumentEdge): number => {
    let strong = 0;
    let total = 0;
    const strip = Math.max(2, Math.floor(Math.min(w, h) * 0.015));
    if (edge === "top" || edge === "bottom") {
      const y0 = edge === "top" ? 1 : Math.max(1, h - 1 - strip);
      const y1 = edge === "top" ? Math.min(h - 2, strip) : h - 2;
      for (let y = y0; y <= y1; y++) {
        for (let x = 2; x < w - 2; x += 2) {
          const g = Math.abs(gray[y * w + x + 1] - gray[y * w + x - 1]);
          if (g >= 32) strong++;
          total++;
        }
      }
    } else {
      const x0 = edge === "left" ? 1 : Math.max(1, w - 1 - strip);
      const x1 = edge === "left" ? Math.min(w - 2, strip) : w - 2;
      for (let y = 2; y < h - 2; y += 2) {
        for (let x = x0; x <= x1; x++) {
          const g = Math.abs(gray[(y + 1) * w + x] - gray[(y - 1) * w + x]);
          if (g >= 32) strong++;
          total++;
        }
      }
    }
    return total ? strong / total : 0;
  };

  const clippedEdges: DocumentEdge[] = [];
  if (borderEdgeHit("top") >= 0.045) clippedEdges.push("top");
  if (borderEdgeHit("bottom") >= 0.045) clippedEdges.push("bottom");
  if (borderEdgeHit("left") >= 0.045) clippedEdges.push("left");
  if (borderEdgeHit("right") >= 0.045) clippedEdges.push("right");

  const touchesBorder = clippedEdges.length > 0;
  return {
    topLeft: { x: 0.01, y: 0.01 },
    topRight: { x: 0.99, y: 0.01 },
    bottomRight: { x: 0.99, y: 0.99 },
    bottomLeft: { x: 0.01, y: 0.99 },
    confidence: touchesBorder ? 0.58 : 0.85,
    allDetected: !touchesBorder,
    touchesBorder,
    hasOuterBackground: false,
    clippedEdges,
  };
}

/**
 * Pure pixel-level Passport Image Quality Analyzer.
 * Evaluates a raw RGBA image buffer (typically downscaled to <= 640px long side).
 */
export function analyzePassportRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): PassportImageQualityReport {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const { gray, clippedWhite } = buildGrayAndStats(rgba, w, h);

  // 1. Document corners
  const corners = detectDocumentCorners(rgba, gray, w, h);

  // Compute quad asymmetry / skew ratio
  const topLen = dist(corners.topLeft, corners.topRight);
  const botLen = dist(corners.bottomLeft, corners.bottomRight);
  const leftLen = dist(corners.topLeft, corners.bottomLeft);
  const rightLen = dist(corners.topRight, corners.bottomRight);
  const hDiff = Math.abs(topLen - botLen) / Math.max(0.05, Math.max(topLen, botLen));
  const vDiff = Math.abs(leftLen - rightLen) / Math.max(0.05, Math.max(leftLen, rightLen));
  const skewRatio = Math.max(hDiff, vDiff);
  const needsPerspectiveCorrection = corners.hasOuterBackground && skewRatio >= 0.08;

  // 2. Orientation & MRZ / Bio-data detection
  const orient = analyzeEdgeBandsAndOrientation(gray, w, h, corners);

  const avgQuadW = (topLen + botLen) * 0.5 * w;
  const avgQuadH = (leftLen + rightLen) * 0.5 * h;
  const rawAspect = avgQuadW / Math.max(1, avgQuadH);
  const normalizedAspect =
    orient.suggestedRotateDeg === 90 || orient.suggestedRotateDeg === 270
      ? 1 / Math.max(0.01, rawAspect)
      : rawAspect;

  // 3. Sharpness (Laplacian variance), Edge Density, Glare & Shadow inside the quad
  const minX = Math.max(1, Math.floor(Math.min(corners.topLeft.x, corners.bottomLeft.x) * w));
  const maxX = Math.min(w - 2, Math.ceil(Math.max(corners.topRight.x, corners.bottomRight.x) * w));
  const minY = Math.max(1, Math.floor(Math.min(corners.topLeft.y, corners.topRight.y) * h));
  const maxY = Math.min(h - 2, Math.ceil(Math.max(corners.bottomLeft.y, corners.bottomRight.y) * h));
  const qw = Math.max(1, maxX - minX);
  const qh = Math.max(1, maxY - minY);

  let lapSum = 0;
  let lapSum2 = 0;
  let strongEdges = 0;
  let pxCount = 0;
  let glareCount = 0;
  let shadowCount = 0;

  // 4×3 grid tiles for hotspot glare, shadow & uneven illumination
  const cols = 4;
  const rows = 3;
  const tileN = new Float32Array(cols * rows);
  const tileL = new Float32Array(cols * rows);
  const tileG = new Float32Array(cols * rows);
  const tileS = new Float32Array(cols * rows);

  // Subtle inward inset so quad border edges don't artificially inflate sharpness
  const insetX = Math.floor(qw * 0.03);
  const insetY = Math.floor(qh * 0.03);
  const ax0 = Math.max(1, minX + insetX);
  const ax1 = Math.min(w - 2, maxX - insetX);
  const ay0 = Math.max(1, minY + insetY);
  const ay1 = Math.min(h - 2, maxY - insetY);

  for (let y = ay0; y <= ay1; y++) {
    const r = y * w;
    const ty = Math.min(rows - 1, Math.max(0, Math.floor(((y - ay0) / Math.max(1, ay1 - ay0)) * rows)));
    for (let x = ax0; x <= ax1; x++) {
      if (corners.hasOuterBackground && !pointInQuad(x / (w - 1), y / (h - 1), corners)) {
        continue;
      }
      const idx = r + x;
      const l = gray[idx];
      // 4-neighbor discrete Laplacian
      const lap =
        gray[idx - w] + gray[idx + w] + gray[idx - 1] + gray[idx + 1] - 4 * l;
      lapSum += lap;
      lapSum2 += lap * lap;

      const gx = gray[idx + 1] - gray[idx - 1];
      const gy = gray[idx + w] - gray[idx - w];
      if (Math.abs(gx) + Math.abs(gy) > 48) strongEdges++;

      const tx = Math.min(cols - 1, Math.max(0, Math.floor(((x - ax0) / Math.max(1, ax1 - ax0)) * cols)));
      const ti = ty * cols + tx;
      tileN[ti]++;
      tileL[ti] += l;

      if (clippedWhite[idx]) {
        glareCount++;
        tileG[ti]++;
      }
      if (l < 58) {
        shadowCount++;
        tileS[ti]++;
      }
      pxCount++;
    }
  }

  const safeN = Math.max(1, pxCount);
  const lapMean = lapSum / safeN;
  const blurScore = Math.max(0, lapSum2 / safeN - lapMean * lapMean);
  const edgeDensity = strongEdges / safeN;
  const glareRatio = glareCount / safeN;
  const shadowRatio = shadowCount / safeN;

  let hotspotGlareRatio = 0;
  let hotspotShadowRatio = 0;
  let minTileL = 255;
  let maxTileL = 0;
  for (let i = 0; i < cols * rows; i++) {
    if (tileN[i] < 20) continue;
    const g = tileG[i] / tileN[i];
    const s = tileS[i] / tileN[i];
    const mean = tileL[i] / tileN[i];
    if (g > hotspotGlareRatio) hotspotGlareRatio = g;
    if (s > hotspotShadowRatio) hotspotShadowRatio = s;
    if (mean < minTileL) minTileL = mean;
    if (mean > maxTileL) maxTileL = mean;
  }
  const unevenLighting = maxTileL >= minTileL ? maxTileL - minTileL : 0;

  // 4. Bio-data page detection
  const aspectOk = normalizedAspect >= 1.12 && normalizedAspect <= 1.78;
  const bioDataConfidence = clamp01(
    (orient.mrzPeakScore >= 1.3 ? 0.48 : orient.mrzPeakScore * 0.25) +
      (aspectOk ? 0.25 : 0.05) +
      orient.portraitScore * 0.17 +
      (edgeDensity >= 0.04 ? 0.1 : 0.0)
  );
  const isBioDataCandidate =
    bioDataConfidence >= 0.48 && orient.mrzPeakScore >= 0.9 && normalizedAspect >= 1.02;

  // 5. Completeness / cropped check
  const tinyImage = Math.max(w, h) < 280;
  const aspectExtreme = normalizedAspect < 1.08 || normalizedAspect > 1.88;
  const missingMrz = orient.mrzPeakScore < 0.75;
  const isCroppedOrIncomplete =
    corners.touchesBorder || aspectExtreme || tinyImage || (missingMrz && !isBioDataCandidate);

  // 6. Individual checks
  const checks: PassportQualityCheck[] = [];
  const instructions: string[] = [];
  let score = 100;

  // Check 1: Bio-data page
  if (isBioDataCandidate && bioDataConfidence >= 0.62) {
    checks.push({
      key: "biodata",
      label: "Halaman Bio-Data",
      severity: "ok",
      detail: "Terdeteksi tata letak halaman identitas paspor (MRZ & area foto).",
      value: `${Math.round(bioDataConfidence * 100)}%`,
    });
  } else if (isBioDataCandidate) {
    score -= 10;
    checks.push({
      key: "biodata",
      label: "Halaman Bio-Data",
      severity: "warn",
      detail: "Halaman identitas terdeteksi namun struktur MRZ/foto kurang kontras.",
      value: `${Math.round(bioDataConfidence * 100)}%`,
    });
    instructions.push(
      "Pastikan halaman yang dipindai adalah halaman identitas (Hal. 2–3) lengkap dengan foto dan 2 baris MRZ."
    );
  } else {
    score -= 26;
    checks.push({
      key: "biodata",
      label: "Halaman Bio-Data",
      severity: "fail",
      detail: "Belum jelas apakah ini halaman identitas paspor (MRZ / proporsi tidak terdeteksi).",
      value: `${Math.round(bioDataConfidence * 100)}%`,
    });
    instructions.push(
      "Pastikan seluruh halaman identitas paspor (bukan sampul/halaman kosong) terlihat jelas beserta baris MRZ di bagian bawah."
    );
  }

  // Check 2: Four corners
  if (corners.allDetected && !needsPerspectiveCorrection) {
    checks.push({
      key: "corners",
      label: "4 Sudut Dokumen",
      severity: "ok",
      detail: corners.hasOuterBackground
        ? "Keempat sudut paspor terdeteksi utuh dan rapi."
        : "Bingkai dokumen penuh (flatbed/crop rapi).",
      value: `${Math.round(corners.confidence * 100)}%`,
    });
  } else if (corners.allDetected && needsPerspectiveCorrection) {
    score -= 12;
    checks.push({
      key: "corners",
      label: "4 Sudut Dokumen",
      severity: "warn",
      detail: `Keempat sudut terdeteksi, namun dokumen miring/perspektif (${Math.round(
        skewRatio * 100
      )}%).`,
      value: `Skew ${Math.round(skewRatio * 100)}%`,
    });
    instructions.push(
      "Gunakan tombol Koreksi Perspektif agar keempat sudut paspor menjadi lurus sebelum OCR."
    );
  } else {
    score -= corners.clippedEdges.length >= 2 ? 26 : 16;
    const edgeNames = corners.clippedEdges
      .map((e) =>
        e === "top" ? "atas" : e === "bottom" ? "bawah" : e === "left" ? "kiri" : "kanan"
      )
      .join(", ");
    checks.push({
      key: "corners",
      label: "4 Sudut Dokumen",
      severity: corners.clippedEdges.length >= 2 ? "fail" : "warn",
      detail: edgeNames
        ? `Tepi dokumen menyentuh/terpotong di sisi: ${edgeNames}.`
        : "Tidak semua 4 sudut paspor terdeteksi jelas.",
      value: corners.clippedEdges.length ? `${corners.clippedEdges.length} sisi tepi` : "Cek sudut",
    });
    instructions.push(
      `Tarik kamera sedikit menjauh sehingga keempat sudut paspor (${edgeNames || "semua sisi"}) masuk utuh ke dalam frame dengan sedikit ruang kosong di sekelilingnya.`
    );
  }

  // Check 3: Cropped / incomplete
  if (!isCroppedOrIncomplete) {
    checks.push({
      key: "completeness",
      label: "Kelengkapan Halaman",
      severity: "ok",
      detail: `Proporsi halaman lengkap (${normalizedAspect.toFixed(2)}:1).`,
      value: `${normalizedAspect.toFixed(2)}:1`,
    });
  } else if (tinyImage || aspectExtreme || corners.clippedEdges.length >= 2) {
    score -= 28;
    checks.push({
      key: "completeness",
      label: "Kelengkapan Halaman",
      severity: "fail",
      detail: tinyImage
        ? "Resolusi gambar terlalu kecil untuk dibaca akurat."
        : aspectExtreme
        ? `Proporsi terpotong/tidak lengkap (${normalizedAspect.toFixed(2)}:1, standar ~1.42:1).`
        : "Lebih dari 1 sisi halaman paspor terpotong.",
      value: `${normalizedAspect.toFixed(2)}:1`,
    });
    instructions.push(
      "Foto ulang halaman paspor secara penuh tanpa memotong bagian tepi, foto wajah, atau baris MRZ di bagian bawah."
    );
  } else {
    score -= 10;
    checks.push({
      key: "completeness",
      label: "Kelengkapan Halaman",
      severity: "warn",
      detail: "Sebagian tepi paspor sangat dekat dengan batas gambar.",
      value: `${normalizedAspect.toFixed(2)}:1`,
    });
    instructions.push(
      "Periksa apakah tidak ada huruf MRZ atau sudut paspor yang terpotong di tepi gambar."
    );
  }

  // Check 4: Blur & readability
  const isBlurry = blurScore < 140 || (blurScore < 200 && edgeDensity < 0.045);
  if (blurScore >= 210 && edgeDensity >= 0.04) {
    checks.push({
      key: "sharpness",
      label: "Ketajaman & Teks",
      severity: "ok",
      detail: "Teks dan detail paspor tajam, siap dibaca OCR.",
      value: `${Math.round(blurScore)}`,
    });
  } else if (blurScore >= 105) {
    score -= 16;
    checks.push({
      key: "sharpness",
      label: "Ketajaman & Teks",
      severity: "warn",
      detail: "Gambar agak buram/kurang fokus — sebagian karakter kecil berisiko salah baca.",
      value: `${Math.round(blurScore)}`,
    });
    instructions.push(
      "Pegang kamera lebih stabil, ketuk layar untuk fokus pada teks paspor & baris MRZ, lalu foto ulang bila teks kurang tajam."
    );
  } else {
    score -= 36;
    checks.push({
      key: "sharpness",
      label: "Ketajaman & Teks",
      severity: "fail",
      detail: "Gambar terlalu buram / teks tidak terbaca jelas.",
      value: `${Math.round(blurScore)}`,
    });
    instructions.push(
      "Bersihkan lensa kamera, pastikan tangan tidak bergerak saat memotret, dan ambil ulang foto dengan fokus tajam pada teks paspor."
    );
  }

  // Check 5: Glare / reflection
  const hasGlare = glareRatio >= 0.05 || hotspotGlareRatio >= 0.18;
  if (glareRatio >= 0.14 || hotspotGlareRatio >= 0.36) {
    score -= 34;
    checks.push({
      key: "glare",
      label: "Glare / Pantulan",
      severity: "fail",
      detail: `Pantulan cahaya/flash berlebih (${Math.round(glareRatio * 100)}% area, hotspot ${Math.round(
        hotspotGlareRatio * 100
      )}%).`,
      value: `${Math.round(glareRatio * 100)}%`,
    });
    instructions.push(
      "Matikan flash kamera dan miringkan sedikit posisi lampu/kamera agar pantulan putih pada laminasi paspor hilang."
    );
  } else if (hasGlare) {
    score -= 14;
    checks.push({
      key: "glare",
      label: "Glare / Pantulan",
      severity: "warn",
      detail: `Terdeteksi pantulan cahaya ringan (${Math.round(glareRatio * 100)}% area).`,
      value: `${Math.round(glareRatio * 100)}%`,
    });
    instructions.push(
      "Pastikan pantulan cahaya ringan tidak menutupi nomor paspor, wajah, atau baris MRZ."
    );
  } else {
    checks.push({
      key: "glare",
      label: "Glare / Pantulan",
      severity: "ok",
      detail: "Tidak ada pantulan cahaya/glare yang mengganggu.",
      value: `${Math.round(glareRatio * 100)}%`,
    });
  }

  // Check 6: Shadows & uneven lighting
  const hasExcessiveShadow =
    shadowRatio >= 0.22 || hotspotShadowRatio >= 0.55 || unevenLighting >= 115;
  if (shadowRatio >= 0.32 || hotspotShadowRatio >= 0.68 || unevenLighting >= 135) {
    score -= 28;
    checks.push({
      key: "shadow",
      label: "Bayangan & Pencahayaan",
      severity: "fail",
      detail: `Bayangan gelap berlebih (${Math.round(shadowRatio * 100)}% gelap, kontras ${Math.round(
        unevenLighting
      )}).`,
      value: `${Math.round(shadowRatio * 100)}%`,
    });
    instructions.push(
      "Pindah ke area yang terang dan merata tanpa bayangan tangan/HP menutupi halaman paspor."
    );
  } else if (shadowRatio >= 0.14 || unevenLighting >= 82) {
    score -= 10;
    checks.push({
      key: "shadow",
      label: "Bayangan & Pencahayaan",
      severity: "warn",
      detail: `Pencahayaan kurang merata (${Math.round(shadowRatio * 100)}% area gelap).`,
      value: `${Math.round(shadowRatio * 100)}%`,
    });
    instructions.push(
      "Usahakan pencahayaan lebih merata dari depan/samping untuk hasil OCR terbaik."
    );
  } else {
    checks.push({
      key: "shadow",
      label: "Bayangan & Pencahayaan",
      severity: "ok",
      detail: "Pencahayaan merata tanpa bayangan gelap berlebih.",
      value: `${Math.round(shadowRatio * 100)}%`,
    });
  }

  // Check 7: Orientation
  if (orient.suggestedRotateDeg === 0) {
    checks.push({
      key: "orientation",
      label: "Orientasi",
      severity: "ok",
      detail: "Posisi paspor sudah tegak (0°).",
      value: "0°",
    });
  } else {
    score -= 12;
    checks.push({
      key: "orientation",
      label: "Orientasi",
      severity: "warn",
      detail: `Paspor terdeteksi miring/terbalik — disarankan putar ${orient.suggestedRotateDeg}° searah jarum jam.`,
      value: `Putar ${orient.suggestedRotateDeg}°`,
    });
    instructions.push(
      `Klik tombol Auto-Rotasi ${orient.suggestedRotateDeg}° agar posisi paspor tegak sebelum OCR.`
    );
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  const failCount = checks.filter((c) => c.severity === "fail").length;
  const warnCount = checks.filter((c) => c.severity === "warn").length;
  const criticalFail =
    checks.some(
      (c) =>
        (c.key === "sharpness" || c.key === "glare" || c.key === "shadow") &&
        c.severity === "fail"
    ) || tinyImage;

  let status: PassportQualityStatus;
  if (criticalFail || failCount >= 2 || score < 45) {
    status = "Failed";
  } else if (failCount === 1 || (!isBioDataCandidate && score < 72) || score < 65) {
    status = "Manual Review";
  } else if (warnCount > 0 || score < 88) {
    status = "Warning";
  } else {
    status = "Good";
  }

  const detectedOrientationDeg: 0 | 90 | 180 | 270 =
    orient.suggestedRotateDeg === 90
      ? 270
      : orient.suggestedRotateDeg === 270
      ? 90
      : orient.suggestedRotateDeg;

  return {
    status,
    score,
    width: w,
    height: h,
    isBioDataCandidate,
    bioDataConfidence,
    corners,
    isCroppedOrIncomplete,
    blurScore,
    edgeDensity,
    isBlurry,
    glareRatio,
    hotspotGlareRatio,
    shadowRatio,
    hotspotShadowRatio,
    unevenLighting,
    hasGlare,
    hasExcessiveShadow,
    detectedOrientationDeg,
    suggestedRotateDeg: orient.suggestedRotateDeg,
    orientationConfidence: orient.orientationConfidence,
    skewRatio,
    needsPerspectiveCorrection,
    checks,
    instructions,
  };
}

/* ------------------------ PERSPECTIVE CORRECTION -------------------------- */

/**
 * Solves an 8×8 linear system via Gaussian elimination with partial pivoting
 * to find the planar homography H mapping destination (u,v) -> source (x,y).
 */
export function computeHomography(
  dstPts: [QualityPoint, QualityPoint, QualityPoint, QualityPoint],
  srcPts: [QualityPoint, QualityPoint, QualityPoint, QualityPoint]
): number[] | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcPts[i].x;
    const y = srcPts[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
    }
    if (Math.abs(A[pivot][col]) < 1e-10) return null;
    if (pivot !== col) {
      [A[col], A[pivot]] = [A[pivot], A[col]];
      [b[col], b[pivot]] = [b[pivot], b[col]];
    }
    const div = A[col][col];
    for (let j = col; j < n; j++) A[col][j] /= div;
    b[col] /= div;
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = A[row][col];
      for (let j = col; j < n; j++) A[row][j] -= factor * A[col][j];
      b[row] -= factor * b[col];
    }
  }
  return [b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], 1];
}

/**
 * Pure bilinear perspective warp mapping the normalized 4-corner quad
 * in srcRgba onto an upright rectangular RGBA buffer of size dstW × dstH.
 */
export function warpPerspectiveRgba(
  srcRgba: Uint8ClampedArray | Uint8Array,
  srcW: number,
  srcH: number,
  quad: Pick<DocumentQuad, "topLeft" | "topRight" | "bottomRight" | "bottomLeft">,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const srcPts: [QualityPoint, QualityPoint, QualityPoint, QualityPoint] = [
    { x: quad.topLeft.x * (srcW - 1), y: quad.topLeft.y * (srcH - 1) },
    { x: quad.topRight.x * (srcW - 1), y: quad.topRight.y * (srcH - 1) },
    { x: quad.bottomRight.x * (srcW - 1), y: quad.bottomRight.y * (srcH - 1) },
    { x: quad.bottomLeft.x * (srcW - 1), y: quad.bottomLeft.y * (srcH - 1) },
  ];
  const dstPts: [QualityPoint, QualityPoint, QualityPoint, QualityPoint] = [
    { x: 0, y: 0 },
    { x: dstW - 1, y: 0 },
    { x: dstW - 1, y: dstH - 1 },
    { x: 0, y: dstH - 1 },
  ];

  const H = computeHomography(dstPts, srcPts);
  if (!H) {
    // Identity fallback fill white
    dst.fill(255);
    return dst;
  }

  for (let v = 0; v < dstH; v++) {
    for (let u = 0; u < dstW; u++) {
      const denom = H[6] * u + H[7] * v + H[8];
      const sx = (H[0] * u + H[1] * v + H[2]) / denom;
      const sy = (H[3] * u + H[4] * v + H[5]) / denom;
      const doff = (v * dstW + u) * 4;
      if (sx < 0 || sy < 0 || sx >= srcW - 1 || sy >= srcH - 1) {
        dst[doff] = 255;
        dst[doff + 1] = 255;
        dst[doff + 2] = 255;
        dst[doff + 3] = 255;
        continue;
      }
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const fx = sx - x0;
      const fy = sy - y0;
      const o00 = (y0 * srcW + x0) * 4;
      const o10 = o00 + 4;
      const o01 = o00 + srcW * 4;
      const o11 = o01 + 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      dst[doff] = Math.round(
        srcRgba[o00] * w00 + srcRgba[o10] * w10 + srcRgba[o01] * w01 + srcRgba[o11] * w11
      );
      dst[doff + 1] = Math.round(
        srcRgba[o00 + 1] * w00 +
          srcRgba[o10 + 1] * w10 +
          srcRgba[o01 + 1] * w01 +
          srcRgba[o11 + 1] * w11
      );
      dst[doff + 2] = Math.round(
        srcRgba[o00 + 2] * w00 +
          srcRgba[o10 + 2] * w10 +
          srcRgba[o01 + 2] * w01 +
          srcRgba[o11 + 2] * w11
      );
      dst[doff + 3] = 255;
    }
  }
  return dst;
}

/* --------------------------- BROWSER WRAPPERS ----------------------------- */

function loadBrowserImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Gagal memuat gambar untuk pemeriksaan kualitas."));
    img.src = dataUrl;
  });
}

/**
 * Downscales the image to <= 640px long side and runs pure pixel quality checks.
 * Returns original dimensions inside the report so tiny images still trigger Failed.
 */
export async function analyzePassportImageQuality(
  imageDataUrl: string
): Promise<PassportImageQualityReport> {
  const img = await loadBrowserImage(imageDataUrl);
  const natW = img.naturalWidth || 1;
  const natH = img.naturalHeight || 1;
  const maxSide = 640;
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const aw = Math.max(1, Math.round(natW * scale));
  const ah = Math.max(1, Math.round(natH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = aw;
  canvas.height = ah;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas tidak tersedia untuk analisis kualitas gambar.");
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, aw, ah);
  ctx.drawImage(img, 0, 0, aw, ah);

  const imageData = ctx.getImageData(0, 0, aw, ah);
  const report = analyzePassportRgba(imageData.data, aw, ah);
  // Preserve real image resolution for tiny-image warnings & UI display
  if (Math.max(natW, natH) < 480 && report.status === "Good") {
    report.status = "Warning";
    report.instructions.unshift(
      `Resolusi gambar rendah (${natW}×${natH}px). Disarankan minimal 800px sisi panjang untuk OCR terbaik.`
    );
  }
  return { ...report, width: natW, height: natH };
}

/**
 * Warps the full-resolution passport image using the given 4 normalized corners
 * into an upright rectangular ICAO TD3 bio-data scan (1.42 : 1 ratio).
 */
export async function applyPerspectiveCorrection(
  imageDataUrl: string,
  quad: Pick<DocumentQuad, "topLeft" | "topRight" | "bottomRight" | "bottomLeft">,
  outputWidth = 1420
): Promise<string> {
  const img = await loadBrowserImage(imageDataUrl);
  const srcW = Math.min(img.naturalWidth || 1, 2000);
  const srcH = Math.max(
    1,
    Math.round(((img.naturalHeight || 1) / (img.naturalWidth || 1)) * srcW)
  );

  const srcCanvas = document.createElement("canvas");
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sCtx = srcCanvas.getContext("2d");
  if (!sCtx) throw new Error("Canvas tidak tersedia untuk koreksi perspektif.");
  sCtx.fillStyle = "#ffffff";
  sCtx.fillRect(0, 0, srcW, srcH);
  sCtx.drawImage(img, 0, 0, srcW, srcH);
  const srcData = sCtx.getImageData(0, 0, srcW, srcH);

  // Determine aspect ratio from the quad (landscape TD3 ~1.42:1, or portrait if unrotated)
  const topW = dist(quad.topLeft, quad.topRight) * srcW;
  const botW = dist(quad.bottomLeft, quad.bottomRight) * srcW;
  const leftH = dist(quad.topLeft, quad.bottomLeft) * srcH;
  const rightH = dist(quad.topRight, quad.bottomRight) * srcH;
  const estW = Math.max(1, (topW + botW) / 2);
  const estH = Math.max(1, (leftH + rightH) / 2);
  const estAspect = estW / estH;
  const safeAspect = estAspect < 1 ? Math.max(0.55, Math.min(0.85, estAspect)) : Math.max(1.18, Math.min(1.65, estAspect));

  const dstW = estAspect < 1 ? Math.round(outputWidth * safeAspect) : outputWidth;
  const dstH = estAspect < 1 ? outputWidth : Math.round(outputWidth / safeAspect);

  const warped = warpPerspectiveRgba(srcData.data, srcW, srcH, quad, dstW, dstH);

  const dstCanvas = document.createElement("canvas");
  dstCanvas.width = dstW;
  dstCanvas.height = dstH;
  const dCtx = dstCanvas.getContext("2d");
  if (!dCtx) throw new Error("Canvas tujuan tidak tersedia.");
  const outImg = dCtx.createImageData(dstW, dstH);
  outImg.data.set(warped);
  dCtx.putImageData(outImg, 0, 0);

  return dstCanvas.toDataURL("image/jpeg", 0.92);
}
