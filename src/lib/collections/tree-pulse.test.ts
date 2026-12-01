import { describe, expect, it } from 'vitest';
import {
  portfolioTreeBranch,
  portfolioTreeCrown,
  portfolioTreeTwigs,
  portfolioTreeTrunk,
} from './tree';
import { portfolioTreeFilaments } from './tree-fibers';
import { portfolioTreePulseRoutes } from './tree-pulse';

describe('single tree pulse routes', () => {
  it('alternates works before choosing another tip of the same work', () => {
    const branches = ['17|FJLAG', '1|PSG01', '5|BE'].map((key, index) => {
      const curve = portfolioTreeBranch(index, 1 - index * 0.2, 7);
      const crown = portfolioTreeCrown(curve, key);
      return {
        key,
        color: '#ff3344',
        limbs: crown.limbs,
        twigs: crown.limbs.flatMap((limb) => portfolioTreeTwigs(limb, 7)),
      };
    });
    const routes = portfolioTreePulseRoutes(branches);
    expect(routes.slice(0, 3).map((route) => route.key)).toEqual([
      '17|FJLAG:0',
      '1|PSG01:0',
      '5|BE:0',
    ]);
    expect(routes.map((route) => route.path)).toEqual(
      portfolioTreePulseRoutes(branches).map((route) => route.path)
    );
    const rootStarts = portfolioTreeFilaments(portfolioTreeTrunk).map((root) =>
      root.point(0)
    );
    for (const route of routes) {
      expect(route.trunkPaths).toHaveLength(rootStarts.length);
      expect(new Set(route.trunkPaths).size).toBe(rootStarts.length);
      expect(
        route.trunkPaths.some((path) =>
          path.endsWith(`L ${route.joint.x} ${route.joint.y}`)
        )
      ).toBe(true);
      expect(
        route.branchPath.startsWith(`M ${route.joint.x} ${route.joint.y} L `)
      ).toBe(true);
      expect((route.branchPath.match(/M /g) ?? []).length).toBe(1);
      expect(route.branchPath).toContain(`L ${route.end.x} ${route.end.y}`);
      for (const root of rootStarts) {
        expect(
          route.trunkPaths.some((path) =>
            path.startsWith('M ' + root.x + ' ' + root.y + ' L ')
          )
        ).toBe(true);
      }
      expect((route.path.match(/M /g) ?? []).length).toBe(1);
      expect(route.path).not.toContain('NaN');
      expect(
        rootStarts.some(
          (root) =>
            Math.hypot(root.x - route.start.x, root.y - route.start.y) <
            0.000001
        )
      ).toBe(true);
      expect(route.end.y).toBeLessThan(route.start.y);
      expect(route.path).toContain(`L ${route.end.x} ${route.end.y}`);
    }
    expect(
      new Set(
        routes
          .filter((route) => route.key.startsWith('17|'))
          .map((route) => route.path)
      ).size
    ).toBeGreaterThan(1);
  });
  it('does not invent an animation route for an empty portfolio', () => {
    expect(portfolioTreePulseRoutes([])).toEqual([]);
  });
});
