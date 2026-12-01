import { describe, expect, it } from 'vitest';
import {
  portfolioTreeBranch,
  portfolioTreeCrown,
  portfolioTreeTone,
  portfolioTreeTwigs,
  portfolioTreeTrunk,
  portfolioTreeStructure,
  portfolioTreeOverdueRate,
  type PortfolioTreeCurve,
} from './tree';
import type { ProjectAnalysis } from './analytics';
import {
  portfolioTreeFilaments,
  portfolioTreeFiberSegments,
} from './tree-fibers';

const project: ProjectAnalysis = {
  key: '1|1',
  company: '1',
  work: '1',
  project: 'Obra',
  contracts: 10,
  overdueContracts: 1,
  overdueCents: 10000,
  openCents: 20000,
  review: 0,
  cancelled: 0,
  lateCents: 0,
  maxDelay: 1,
  share: 1,
};

describe('portfolio tree interpretation', () => {
  it('fills the upper center with a taller fork while retaining the lateral tip and continuous root routes', () => {
    const branch = portfolioTreeBranch(0, 1, 7);
    const crown = portfolioTreeCrown(branch, '17|FJLAG');
    expect(crown.stem).not.toBeNull();
    expect(crown.limbs[0].end).toMatchObject(branch.end);
    const inward = crown.limbs[1];
    expect(inward.end.y).toBeLessThan(branch.end.y);
    expect(Math.abs(inward.end.x - 450)).toBeLessThan(
      Math.abs(branch.end.x - 450)
    );
    const joint = crown.stem!.point(1);
    for (const limb of crown.limbs) {
      expect(limb.parent).toBe(crown.stem);
      const start = limb.point(0);
      expect(start.x).toBeCloseTo(joint.x, 8);
      expect(start.y).toBeCloseTo(joint.y, 8);
      expect(start.angle).toBeCloseTo(joint.angle, 8);
      // Arc lengths are independently sampled for the exact cubic sections.
      expect(start.distance).toBeCloseTo(joint.distance, 2);
      for (const fiber of portfolioTreeFilaments(limb)) {
        expect((fiber.path.match(/M /g) ?? []).length).toBe(1);
        expect(fiber.routeTo(1).at(-1)).toEqual(fiber.point(1));
        expect(
          portfolioTreeFilaments(portfolioTreeTrunk).some((root) => {
            const start = fiber.routeTo(1)[0];
            return (
              Math.hypot(root.point(0).x - start.x, root.point(0).y - start.y) <
              0.000001
            );
          })
        ).toBe(true);
      }
    }
  });
  it('varies major limb counts by work without multiplying the financial thickness', () => {
    const counts = new Set<number>();
    for (let index = 0; index < 24; index++) {
      const branch = portfolioTreeBranch(index % 8, 0.7, 8);
      const crown = portfolioTreeCrown(branch, `101|work-${index}`);
      counts.add(crown.limbs.length);
      expect(
        portfolioTreeCrown(branch, `101|work-${index}`).limbs.map(
          (limb) => limb.path
        )
      ).toEqual(crown.limbs.map((limb) => limb.path));
      if (!crown.stem) {
        expect(crown.limbs[0]).toBe(branch);
        continue;
      }
      expect(crown.stem.startWidth).toBe(branch.startWidth);
      expect(crown.limbs[0].parent).toBe(crown.stem);
      expect(crown.stem.point(1).width).toBeCloseTo(
        crown.limbs[0].parent!.point(1).width
      );
      const parentArea = crown.stem.endWidth ** 2;
      const splitArea = crown.limbs.reduce(
        (sum, limb) => sum + limb.startWidth ** 2,
        0
      );
      expect(splitArea).toBeLessThanOrEqual(parentArea);
      for (const limb of crown.limbs) {
        const point = limb.point(0),
          joint = crown.stem.point(1);
        expect(point.x).toBeCloseTo(joint.x);
        expect(point.y).toBeCloseTo(joint.y);
        expect(point.angle).toBeCloseTo(joint.angle);
      }
    }
    expect([...counts].sort()).toEqual([1, 2, 3]);
  });
  it('draws uninterrupted root-to-tip fibers that meet the exact parent strand', () => {
    const crown = portfolioTreeCrown(
      portfolioTreeBranch(0, 0.7, 3),
      '101|work-1'
    );
    const limbs = [
      ...crown.limbs,
      ...crown.limbs.flatMap((limb) =>
        portfolioTreeTwigs(limb, 3).flatMap((twig) => [twig, ...twig.children])
      ),
      ...portfolioTreeStructure,
    ];
    for (const limb of limbs) {
      const fibers = portfolioTreeFilaments(limb);
      expect(portfolioTreeFilaments(limb)).toBe(fibers);
      for (const fiber of fibers) {
        const parent = portfolioTreeFilaments(limb.parent!)[
          fiber.parentStrand!
        ];
        const joint = parent.point(limb.attachT);
        expect(fiber.point(0).x).toBeCloseTo(joint.x, 8);
        expect(fiber.point(0).y).toBeCloseTo(joint.y, 8);
        const route = fiber.routeTo(1);
        expect(
          portfolioTreeFilaments(portfolioTreeTrunk).some(
            (root) =>
              Math.hypot(
                root.point(0).x - route[0].x,
                root.point(0).y - route[0].y
              ) < 0.000001
          )
        ).toBe(true);
        expect(route.at(-1)).toEqual(fiber.point(1));
        expect((fiber.path.match(/M /g) ?? []).length).toBe(1);
        expect(fiber.path).not.toContain('NaN');
      }
    }
  });
  it('includes every visible branch attachment in its shared trunk stroke', () => {
    const branches = Array.from({ length: 8 }, (_, i) =>
      portfolioTreeBranch(i, 0.7, 8)
    );
    const trunks = portfolioTreeFiberSegments(branches).filter(
      (fiber) => fiber.trunk
    );
    for (const branch of branches) {
      for (const fiber of portfolioTreeFilaments(branch)) {
        const root = fiber.parent!.point(0);
        const joint = fiber.point(0);
        const strokes = trunks.filter(({ path }) =>
          path.startsWith(`M ${root.x} ${root.y} L `)
        );
        expect(strokes).toHaveLength(1);
        expect(strokes[0].path).toContain(`L ${joint.x} ${joint.y}`);
      }
    }
  });
  it('emits shared root strands only once when render inputs repeat', () => {
    const crown = portfolioTreeCrown(
      portfolioTreeBranch(0, 0.7, 3),
      '101|work-1'
    );
    const curves = [
      ...crown.limbs,
      ...crown.limbs.flatMap((limb) =>
        portfolioTreeTwigs(limb, 3).flatMap((twig) => [twig, ...twig.children])
      ),
    ];
    expect(portfolioTreeFiberSegments([...curves, ...curves])).toEqual(
      portfolioTreeFiberSegments(curves)
    );
  });
  it('keeps active-contract rate separate from financial concentration and unknown denominators', () => {
    expect(
      portfolioTreeOverdueRate({
        ...project,
        overdueContracts: 1,
        currentContracts: 3,
        share: 0.743,
      })
    ).toBe(0.25);
    expect(portfolioTreeOverdueRate(project)).toBeNull();
    expect(
      portfolioTreeOverdueRate({
        ...project,
        overdueContracts: 0,
        currentContracts: 0,
      })
    ).toBeNull();
  });
  it('passes smoothly through the five financial exposure colours', () => {
    const expected = ['#70ba91', '#b6cc68', '#f4cf70', '#ff8933', '#f02238'];
    for (let i = 0; i < expected.length; i++) {
      expect(
        portfolioTreeTone({ ...project, overdueCents: i * 2500 }, 10000).color
      ).toBe(expected[i]);
    }
  });
  it('colours by overdue principal independently of delay and participation', () => {
    const small = portfolioTreeTone(
      { ...project, overdueCents: 1000, share: 0.743, maxDelay: 400 },
      10000
    );
    const large = portfolioTreeTone(
      { ...project, overdueCents: 10000, share: 0.2, maxDelay: 10 },
      10000
    );
    expect(large.intensity).toBeGreaterThan(small.intensity);
    expect(large.color).toBe('#f02238');
    expect(
      portfolioTreeTone(
        { ...project, overdueCents: 10000, share: 0.743, maxDelay: 400 },
        10000
      ).color
    ).toBe(large.color);
    expect(large.label).toContain('100,00');
  });
  it('uses the same reference for works on different pages and clamps exceptional amounts', () => {
    expect(
      portfolioTreeTone({ ...project, overdueCents: 5000 }, 10000).intensity
    ).toBe(0.5);
    expect(
      portfolioTreeTone({ ...project, overdueCents: 20000 }, 10000).intensity
    ).toBe(1);
    expect(
      Number.isFinite(
        portfolioTreeTone({ ...project, overdueCents: 0 }, 0).intensity
      )
    ).toBe(true);
  });
  it('keeps secondary shoots inside the frame for one to eight works', () => {
    for (let count = 1; count <= 8; count++) {
      for (let index = 0; index < count; index++) {
        const branch = portfolioTreeBranch(index, 0.7, count);
        const shoots = portfolioTreeTwigs(branch, count).flatMap((twig) => [
          twig,
          ...twig.children,
        ]);
        for (const shoot of shoots) {
          expect(shoot.x).toBeGreaterThan(10);
          expect(shoot.x).toBeLessThan(890);
          expect(shoot.y).toBeGreaterThan(20);
          expect(shoot.y).toBeLessThan(620);
        }
      }
    }
  });
  it('places leaves on the original branch curves across all eight works', () => {
    for (let index = 0; index < 8; index++) {
      const branch = portfolioTreeBranch(index, 0.7);
      expect(branch.point(0)).toMatchObject({
        x: branch.start.x,
        y: branch.startY,
      });
      expect(branch.point(1)).toMatchObject({ x: branch.x, y: branch.y });
      for (const t of [0.58, 0.68, 0.78, 0.88, 0.97]) {
        const point = branch.point(t);
        expect(point.x).toBeGreaterThan(0);
        expect(point.x).toBeLessThan(900);
        expect(point.y).toBeGreaterThan(0);
        expect(point.y).toBeLessThan(650);
        expect(Number.isFinite(point.angle)).toBe(true);
      }
    }
  });
  it('inherits position, tangency, taper and travelled distance at every fork', () => {
    const limbs: PortfolioTreeCurve[] = [...portfolioTreeStructure];
    for (let count = 1; count <= 8; count++) {
      for (let index = 0; index < count; index++) {
        const branch = portfolioTreeBranch(index, 0.7, count);
        limbs.push(
          branch,
          ...portfolioTreeTwigs(branch, count).flatMap((twig) => [
            twig,
            ...twig.children,
          ])
        );
        expect(branch.parent).toBe(portfolioTreeTrunk);
      }
    }
    for (const limb of limbs) {
      const parent = limb.parent!;
      const joint = parent.point(limb.attachT);
      const start = limb.point(0);
      expect(start.x).toBeCloseTo(joint.x, 8);
      expect(start.y).toBeCloseTo(joint.y, 8);
      expect(
        Math.sin(((start.angle - joint.angle) * Math.PI) / 180)
      ).toBeCloseTo(0, 8);
      expect(
        Math.cos(((start.angle - joint.angle) * Math.PI) / 180)
      ).toBeGreaterThan(0.999);
      expect(start.distance).toBeCloseTo(joint.distance, 8);
      expect(limb.startWidth).toBeLessThanOrEqual(joint.width);
      expect(limb.endWidth).toBeLessThan(limb.startWidth);
      expect(limb.point(1).distance).toBeCloseTo(
        joint.distance + limb.length,
        8
      );
    }
  });
  it('does not turn an uncertain balance into an overdue risk or a healthy branch', () => {
    expect(
      portfolioTreeTone(
        {
          ...project,
          overdueContracts: 0,
          review: 2,
          maxDelay: 0,
        },
        10000
      ).label
    ).toBe('Em conferência');
  });
  it('uses operational contracts, not a stale delay on a paid or cancelled contract', () => {
    expect(
      portfolioTreeTone(
        {
          ...project,
          overdueContracts: 0,
          cancelled: 3,
          maxDelay: 200,
        },
        10000
      ).label
    ).toBe('Sem atraso operacional');
  });
});
