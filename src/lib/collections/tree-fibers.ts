import { portfolioTreeTrunk, type PortfolioTreeCurve } from './tree';

type Point = { x: number; y: number };
interface Fiber {
  parent: Fiber | null;
  attachT: number;
  curve: PortfolioTreeCurve;
  parentStrand: number | null;
  neutral: boolean;
  path: string;
  point: (t: number) => Point;
  routeTo: (t: number) => Point[];
  segmentTo: (t: number, junctions?: Set<number>) => Point[];
}

const cache = new WeakMap<PortfolioTreeCurve, Fiber[]>();

/** Continuous root-to-tip routes, shared by the trunk, works and small shoots. */
export function portfolioTreeFilaments(curve: PortfolioTreeCurve): Fiber[] {
  const cached = cache.get(curve);
  if (cached) return cached;
  const parents = curve.parent ? portfolioTreeFilaments(curve.parent) : null;
  const count =
    curve.startWidth < 1.4
      ? 1
      : Math.min(9, 3 + 2 * Math.floor(curve.startWidth / 5));
  const fibers = Array.from({ length: count }, (_, strand): Fiber => {
    const lane = count === 1 ? 0 : (strand / (count - 1) - 0.5) * 0.8;
    const parentLane =
      curve.parent === portfolioTreeTrunk
        ? Math.sign(curve.end.x - curve.start.x) * 0.2 + lane * 0.5
        : lane;
    const parentStrand = parents
      ? Math.max(
          0,
          Math.min(
            parents.length - 1,
            Math.round((parentLane / 0.8 + 0.5) * (parents.length - 1))
          )
        )
      : null;
    const parent =
      parents && parentStrand !== null ? parents[parentStrand] : null;
    const start = curve.point(0);
    const inheritedPoint = parent?.point(curve.attachT);
    const startAngle = (start.angle * Math.PI) / 180;
    const inheritedOffset = inheritedPoint
      ? -(inheritedPoint.x - start.x) * Math.sin(startAngle) +
        (inheritedPoint.y - start.y) * Math.cos(startAngle)
      : lane * start.width;
    let slope = 0;
    if (parent && curve.parent) {
      const before = Math.max(0, curve.attachT - 0.0001);
      const after = Math.min(1, curve.attachT + 0.0001);
      const offsetAt = (t: number) => {
        const center = curve.parent!.point(t),
          fiber = parent.point(t);
        const angle = (center.angle * Math.PI) / 180;
        return (
          -(fiber.x - center.x) * Math.sin(angle) +
          (fiber.y - center.y) * Math.cos(angle)
        );
      };
      const distance =
        curve.parent.point(after).distance -
        curve.parent.point(before).distance;
      slope =
        distance > 0 ? (offsetAt(after) - offsetAt(before)) / distance : 0;
    }
    const point = (t: number): Point => {
      if (t === 0 && inheritedPoint) return inheritedPoint;
      const center = curve.point(t),
        angle = (center.angle * Math.PI) / 180;
      const weave =
        Math.sin(t * Math.PI * 3 + strand * 1.3) *
        Math.sin(t * Math.PI) ** 2 *
        0.09;
      const localOffset = (lane + weave) * center.width;
      const blend = Math.min(1, t / 0.24);
      const ease = parent ? blend * blend * (3 - 2 * blend) : 1;
      const inherited =
        inheritedOffset + slope * (center.distance - start.distance);
      const offset = inherited * (1 - ease) + localOffset * ease;
      return {
        x: center.x - Math.sin(angle) * offset,
        y: center.y + Math.cos(angle) * offset,
      };
    };
    const segmentTo = (t: number, junctions?: Set<number>) => {
      const steps = Math.max(2, Math.ceil((curve.length * t) / 5));
      const samples = Array.from(
        { length: steps + 1 },
        (_, i) => (t * i) / steps
      );
      if (!junctions?.size) return samples.map(point);
      return [...new Set([...samples, ...junctions])]
        .sort((a, b) => a - b)
        .map(point);
    };
    const routeTo = (t: number): Point[] => [
      ...(parent ? parent.routeTo(curve.attachT) : []),
      ...segmentTo(t),
    ];
    let fullPath: string | undefined;
    return {
      point,
      get path() {
        fullPath ??= routeTo(1)
          .map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`)
          .join(' ');
        return fullPath;
      },
      routeTo,
      parentStrand,
      neutral: count > 1 && strand % 3 === 1,
      parent,
      attachT: curve.attachT,
      curve,
      segmentTo,
    };
  });
  cache.set(curve, fibers);
  return fibers;
}

/** Each shared strand is emitted once, until its furthest visible child. */
export function portfolioTreeFiberSegments(curves: PortfolioTreeCurve[]) {
  const spans = new Map<Fiber, number>();
  const junctions = new Map<Fiber, Set<number>>();
  for (const curve of curves) {
    for (const terminal of portfolioTreeFilaments(curve)) {
      let fiber: Fiber | null = terminal,
        end = 1;
      while (fiber) {
        if ((spans.get(fiber) ?? -1) >= end) break;
        spans.set(fiber, end);
        end = fiber.attachT;
        fiber = fiber.parent;
        if (fiber) {
          const points = junctions.get(fiber) ?? new Set<number>();
          points.add(end);
          junctions.set(fiber, points);
        }
      }
    }
  }
  return [...spans].map(([fiber, end]) => ({
    path: fiber
      .segmentTo(end, junctions.get(fiber))
      .map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`)
      .join(' '),
    neutral: fiber.neutral,
    trunk: fiber.curve === portfolioTreeTrunk,
  }));
}
