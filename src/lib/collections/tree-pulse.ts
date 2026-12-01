import {
  portfolioTreeTrunk,
  type PortfolioTreeCurve,
  type portfolioTreeTwigs,
} from './tree';
import { portfolioTreeFilaments } from './tree-fibers';

export interface TreePulseRoute {
  key: string;
  path: string;
  trunkPaths: string[];
  branchPath: string;
  joint: { x: number; y: number };
  color: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
}
interface PulseBranch {
  key: string;
  color: string;
  limbs: PortfolioTreeCurve[];
  twigs: ReturnType<typeof portfolioTreeTwigs>;
}

/** Alternate works before varying their tips, always using an existing strand. */
export function portfolioTreePulseRoutes(
  branches: PulseBranch[]
): TreePulseRoute[] {
  const rounds = Math.max(0, ...branches.map((branch) => branch.limbs.length));
  return Array.from({ length: rounds }, (_, round) =>
    branches.flatMap((branch) => {
      const limb = branch.limbs[round % branch.limbs.length];
      if (!limb) return [];
      const shoots = branch.twigs.filter((twig) => twig.parent === limb);
      const shoot =
        shoots[(shoots.length - 1 - round + shoots.length) % shoots.length];
      const target = shoot?.children[round % 2] ?? shoot ?? limb;
      const fibers = portfolioTreeFilaments(target);
      const fiber = fibers[Math.floor(fibers.length / 2)];
      // Follow the selected strand back to its exact trunk junction. Only the
      // animation is split here; no curve or inherited fiber is changed.
      let departing = fiber;
      while (departing.parent && departing.parent.curve !== portfolioTreeTrunk)
        departing = departing.parent;
      const trunk = departing.parent;
      if (!trunk) return [];
      const attachment = departing.attachT;
      const prefix = trunk.routeTo(attachment);
      const joint = prefix[prefix.length - 1];
      const path = (points: { x: number; y: number }[]) =>
        points
          .map((p, index) => `${index ? 'L' : 'M'} ${p.x} ${p.y}`)
          .join(' ');
      const roots = portfolioTreeFilaments(portfolioTreeTrunk);
      return [
        {
          key: branch.key + ':' + round,
          path: fiber.path,
          trunkPaths: roots.map((root) => path(root.routeTo(attachment))),
          branchPath: path(fiber.routeTo(1).slice(prefix.length - 1)),
          joint,
          color: branch.color,
          start: fiber.routeTo(1)[0],
          end: fiber.point(1),
        },
      ];
    })
  ).flat();
}
