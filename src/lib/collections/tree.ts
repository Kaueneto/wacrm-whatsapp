import type { ProjectAnalysis } from './analytics';

/** Known active contracts only. Unknown legacy denominators remain unavailable. */
export function portfolioTreeOverdueRate(project: ProjectAnalysis) {
  if (project.currentContracts === undefined) return null;
  const active = project.currentContracts + project.overdueContracts;
  return active > 0 ? project.overdueContracts / active : null;
}

/** Relative overdue principal in the filtered portfolio, as chosen for this view. */
export function portfolioTreeTone(project: ProjectAnalysis, maxAmount: number) {
  if (project.overdueContracts === 0) {
    return project.review > 0
      ? { color: '#94a3b8', label: 'Em conferência', intensity: 0 }
      : { color: '#34d399', label: 'Sem atraso operacional', intensity: 0 };
  }
  const intensity = Math.max(
    0,
    Math.min(1, project.overdueCents / Math.max(1, maxAmount))
  );
  // Use the same colour for the map, legend and details.
  const stops = [
    [112, 186, 145],
    [182, 204, 104],
    [244, 207, 112],
    [255, 137, 51],
    [240, 34, 56],
  ];
  const segment = Math.min(3, Math.floor(intensity * 4));
  const from = stops[segment],
    to = stops[segment + 1];
  const t = intensity * 4 - segment;
  const color =
    '#' +
    from
      .map((channel, index) =>
        Math.round(channel + (to[index] - channel) * t)
          .toString(16)
          .padStart(2, '0')
      )
      .join('');
  return {
    color,
    label: `Vencido: ${new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(project.overdueCents / 100)}`,
    intensity,
  };
}

type TreePoint = { x: number; y: number };
export interface PortfolioTreeCurve {
  start: TreePoint;
  control1: TreePoint;
  control2: TreePoint;
  end: TreePoint;
  startWidth: number;
  endWidth: number;
  parent: PortfolioTreeCurve | null;
  attachT: number;
  path: string;
  outline: string;
  length: number;
  point: (
    t: number
  ) => TreePoint & { angle: number; width: number; distance: number };
}

function treeCurve(
  start: TreePoint,
  control1: TreePoint,
  control2: TreePoint,
  end: TreePoint,
  startWidth: number,
  endWidth: number,
  parent: PortfolioTreeCurve | null = null,
  attachT = 0
): PortfolioTreeCurve {
  const coordinates = (t: number) => {
    const u = 1 - t;
    return {
      x:
        u ** 3 * start.x +
        3 * u * u * t * control1.x +
        3 * u * t * t * control2.x +
        t ** 3 * end.x,
      y:
        u ** 3 * start.y +
        3 * u * u * t * control1.y +
        3 * u * t * t * control2.y +
        t ** 3 * end.y,
      angle:
        (Math.atan2(
          3 * u * u * (control1.y - start.y) +
            6 * u * t * (control2.y - control1.y) +
            3 * t * t * (end.y - control2.y),
          3 * u * u * (control1.x - start.x) +
            6 * u * t * (control2.x - control1.x) +
            3 * t * t * (end.x - control2.x)
        ) *
          180) /
        Math.PI,
    };
  };
  const distances = [0];
  for (let i = 1; i <= 64; i++) {
    const a = coordinates((i - 1) / 64),
      b = coordinates(i / 64);
    distances.push(distances[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const prefix = parent?.point(attachT).distance ?? 0;
  const point = (t: number) => {
    const p = coordinates(t);
    const index = Math.min(63, Math.floor(t * 64));
    const local = t * 64 - index;
    return {
      ...p,
      width: startWidth + (endWidth - startWidth) * t,
      distance:
        prefix +
        distances[index] +
        (distances[index + 1] - distances[index]) * local,
    };
  };
  const edges = [-1, 1].map((side) =>
    Array.from({ length: 49 }, (_, i) => {
      const p = point(i / 48),
        angle = (p.angle * Math.PI) / 180;
      return `${p.x - ((Math.sin(angle) * p.width) / 2) * side},${p.y + ((Math.cos(angle) * p.width) / 2) * side}`;
    })
  );
  return {
    start,
    control1,
    control2,
    end,
    startWidth,
    endWidth,
    parent,
    attachT,
    path: `M ${start.x} ${start.y} C ${control1.x} ${control1.y}, ${control2.x} ${control2.y}, ${end.x} ${end.y}`,
    outline: `M ${edges[0].join(' L ')} L ${edges[1].reverse().join(' L ')} Z`,
    length: distances[64],
    point,
  };
}

/** Every junction inherits its exact position and tangent from its parent curve. */
export function portfolioTreeChild(
  parent: PortfolioTreeCurve,
  t: number,
  end: TreePoint,
  desiredWidth: number,
  taper = 0.12,
  junctionRatio = 0.7
) {
  const joint = parent.point(t);
  const angle = (joint.angle * Math.PI) / 180;
  const distance = Math.hypot(end.x - joint.x, end.y - joint.y);
  const handle = distance * 0.36;
  const width = Math.min(joint.width * junctionRatio, desiredWidth);
  const endDirection = {
    x: ((end.x - joint.x) / distance) * 0.45 + Math.cos(angle) * 0.55,
    y: ((end.y - joint.y) / distance) * 0.45 + Math.sin(angle) * 0.55,
  };
  const endLength = Math.hypot(endDirection.x, endDirection.y);
  return treeCurve(
    joint,
    {
      x: joint.x + Math.cos(angle) * handle,
      y: joint.y + Math.sin(angle) * handle,
    },
    {
      x: end.x - (endDirection.x / endLength) * distance * 0.38,
      y: end.y - (endDirection.y / endLength) * distance * 0.38,
    },
    end,
    width,
    Math.min(width * 0.85, Math.max(0.35, width * taper)),
    parent,
    t
  );
}

export const portfolioTreeTrunk = treeCurve(
  { x: 450, y: 570 },
  { x: 436, y: 510 },
  { x: 463, y: 448 },
  { x: 450, y: 390 },
  34,
  10
);

/** Preserve the rounded crown silhouette while deriving every fork from its parent. */
function treeStructure() {
  const limbs: (PortfolioTreeCurve & { leaf: boolean })[] = [];
  function grow(
    parent: PortfolioTreeCurve,
    t: number,
    x: number,
    y: number,
    length: number,
    angle: number,
    width: number,
    depth: number,
    seed: number
  ) {
    const endX = x + Math.cos(angle) * length;
    const endY = y + Math.sin(angle) * length;
    // Compact only the crown endpoints. The inherited junction, tangent and
    // root-to-tip filament routing remain managed by portfolioTreeChild.
    const limb = portfolioTreeChild(
      parent,
      t,
      { x: 450 + (endX - 450) * 0.7, y: 85 + endY * 0.84 },
      width,
      0.65,
      0.98
    );
    limbs.push({ ...limb, leaf: depth === 0 });
    if (depth === 0) return;
    grow(
      limb,
      1,
      endX,
      endY,
      length * 0.79,
      angle - 0.48 - (seed % 3) * 0.035,
      width * 0.65,
      depth - 1,
      seed + 1
    );
    grow(
      limb,
      1,
      endX,
      endY,
      length * 0.83,
      angle + 0.46 + (seed % 4) * 0.025,
      width * 0.66,
      depth - 1,
      seed + 3
    );
  }
  grow(portfolioTreeTrunk, 0.73, 450, 420, 105, -Math.PI / 2 - 0.515, 17, 5, 2);
  grow(portfolioTreeTrunk, 0.73, 450, 420, 110, -Math.PI / 2 + 0.485, 17, 5, 4);
  grow(portfolioTreeTrunk, 0.5, 450, 465, 84, -Math.PI + 0.2, 10, 3, 7);
  grow(portfolioTreeTrunk, 0.5, 450, 465, 84, -0.2, 10, 3, 9);
  return limbs;
}
export const portfolioTreeStructure = treeStructure();

/** Financial branches share the same trunk, with bounded widths from overdue amounts. */
export function portfolioTreeBranch(
  index: number,
  relativeAmount = 1,
  projectCount = 8
) {
  const side = index % 2 === 0 ? -1 : 1;
  const level = Math.floor(index / 2);
  const weight = Math.max(0, Math.min(1, relativeAmount));
  const levels = Math.ceil(projectCount / 2);
  const spread =
    projectCount === 1
      ? 0
      : levels <= 1
        ? 185
        : 125 + (110 * level) / (levels - 1);
  const height = levels <= 1 ? 145 : 100 + (310 * level) / (levels - 1);
  const x = 450 + side * spread * (0.8 + weight * 0.2);
  const y = height + (1 - weight) * 26;
  const curve = portfolioTreeChild(
    portfolioTreeTrunk,
    0.84 - level * 0.16,
    { x, y },
    4 + weight * 10
  );
  return { ...curve, x, y, side, startY: curve.start.y };
}

/** Extract an exact cubic section, preserving the original trajectory. */
function treeCurveSection(
  curve: PortfolioTreeCurve,
  from: number,
  to: number,
  widthScale = 1
) {
  const derivative = (t: number) => {
    const u = 1 - t;
    return {
      x:
        3 * u * u * (curve.control1.x - curve.start.x) +
        6 * u * t * (curve.control2.x - curve.control1.x) +
        3 * t * t * (curve.end.x - curve.control2.x),
      y:
        3 * u * u * (curve.control1.y - curve.start.y) +
        6 * u * t * (curve.control2.y - curve.control1.y) +
        3 * t * t * (curve.end.y - curve.control2.y),
    };
  };
  const start = curve.point(from),
    end = curve.point(to);
  const a = derivative(from),
    b = derivative(to),
    span = (to - from) / 3;
  return treeCurve(
    start,
    { x: start.x + a.x * span, y: start.y + a.y * span },
    { x: end.x - b.x * span, y: end.y - b.y * span },
    end,
    start.width * widthScale,
    end.width * widthScale,
    from === 0 ? curve.parent : curve,
    from === 0 ? curve.attachT : from
  );
}

/** A stable one-to-three-limb crown still represents one financial work. */
export function portfolioTreeCrown(
  branch: ReturnType<typeof portfolioTreeBranch>,
  key: string
) {
  let seed = 2166136261;
  for (const character of key)
    seed = Math.imul(seed ^ character.charCodeAt(0), 16777619) >>> 0;
  const upperFork = branch.y < 185 && Math.abs(branch.x - 450) > 40;
  const count = upperFork ? Math.max(2, 1 + (seed % 3)) : 1 + (seed % 3);
  if (count === 1)
    return { stem: null, limbs: [branch] as PortfolioTreeCurve[] };
  const split = 0.46 + ((seed >>> 4) % 3) * 0.045;
  const scale = 0.96 / Math.sqrt(count);
  const stem = treeCurveSection(branch, 0, split);
  const continuation = treeCurveSection(branch, split, 1, scale);
  continuation.parent = stem;
  continuation.attachT = 1;
  const limbs = [continuation];
  for (let index = 1; index < count; index++) {
    const at = branch.point(0.78 + index * 0.045);
    const angle = (at.angle * Math.PI) / 180;
    const side = count === 3 ? (index === 1 ? -1 : 1) : seed & 1 ? -1 : 1;
    const spread = 46 + ((seed >>> (index * 3)) % 28);
    // Upper works keep the original lateral tip and gain an inward, taller
    // continuation. Both inherit the same stem junction and filament routes.
    const end =
      upperFork && index === 1
        ? {
            x: 450 + branch.side * 32,
            y: Math.max(78, branch.y - 18),
          }
        : {
            x: Math.max(
              75,
              Math.min(
                825,
                at.x - Math.sin(angle) * side * spread + Math.cos(angle) * 16
              )
            ),
            y: Math.max(
              80,
              Math.min(
                490,
                at.y + Math.cos(angle) * side * spread + Math.sin(angle) * 16
              )
            ),
          };
    const fork = portfolioTreeChild(
      branch,
      split,
      end,
      branch.point(split).width * scale
    );
    fork.parent = stem;
    fork.attachT = 1;
    limbs.push(fork);
  }
  return { stem, limbs };
}

/** Decorative shoots inherit their own parent's tangent and tapered thickness. */
export function portfolioTreeTwigs(
  branch: PortfolioTreeCurve,
  projectCount: number
) {
  const spread = 27 + Math.max(0, 8 - projectCount) * 3;
  const positions = [0.46, 0.57, 0.68, 0.79, 0.9];
  return positions.flatMap((t, index) => {
    const joint = branch.point(t),
      angle = (joint.angle * Math.PI) / 180;
    const tangent = { x: Math.cos(angle), y: Math.sin(angle) };
    const normal = { x: -tangent.y, y: tangent.x };
    return [-1, 1].map((side) => {
      const length = spread + index * 2;
      const end = {
        x:
          joint.x + tangent.x * length * 0.95 + normal.x * side * length * 0.55,
        y:
          joint.y + tangent.y * length * 0.95 + normal.y * side * length * 0.55,
      };
      const curve = portfolioTreeChild(branch, t, end, joint.width * 0.4);
      const children = [0.54, 0.8].map((u) => {
        const attachment = curve.point(u),
          direction = (attachment.angle * Math.PI) / 180;
        const tip = {
          x: attachment.x + Math.cos(direction + side * 0.28) * length * 0.42,
          y: attachment.y + Math.sin(direction + side * 0.28) * length * 0.42,
        };
        const child = portfolioTreeChild(
          curve,
          u,
          tip,
          attachment.width * 0.55
        );
        return { ...child, x: tip.x, y: tip.y, angle: child.point(1).angle };
      });
      return {
        ...curve,
        t,
        x: end.x,
        y: end.y,
        angle: curve.point(1).angle,
        children,
      };
    });
  });
}
