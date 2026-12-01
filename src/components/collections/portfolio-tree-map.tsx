'use client';

import { memo, useId, useMemo } from 'react';
import type { ProjectAnalysis } from '@/lib/collections/analytics';
import { PortfolioTreeReadout } from './portfolio-tree-readout';
import { PortfolioTreePulse } from './portfolio-tree-pulse';
import { portfolioTreePulseRoutes } from '@/lib/collections/tree-pulse';
import { portfolioTreeFiberSegments } from '@/lib/collections/tree-fibers';
import {
  portfolioTreeBranch,
  portfolioTreeCrown,
  portfolioTreeTone,
  portfolioTreeTrunk,
  portfolioTreeStructure,
  portfolioTreeTwigs,
  type PortfolioTreeCurve,
} from '@/lib/collections/tree';

function mixColor(from: string, to: string, t: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((offset) => {
        const a = parseInt(from.slice(offset, offset + 2), 16);
        const b = parseInt(to.slice(offset, offset + 2), 16);
        return Math.round(a + (b - a) * t)
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
  );
}

const trunkBase = '#29454b';
const trunkTop = '#749c96';

/** The background crown uses a few shared paths, independently of selection. */
const StructuralCrown = memo(function StructuralCrown({
  fadeId,
}: {
  fadeId: string;
}) {
  const drawing = useMemo(() => {
    const veins: string[] = [],
      leaves: string[] = [];
    veins.push(
      ...portfolioTreeFiberSegments(
        portfolioTreeStructure.filter((limb) => limb.leaf)
      ).map((fiber) => fiber.path)
    );
    for (const limb of portfolioTreeStructure) {
      if (limb.leaf) {
        const tip = limb.point(1),
          angle = (tip.angle * Math.PI) / 180;
        const dx = Math.cos(angle),
          dy = Math.sin(angle);
        const at = (x: number, y: number) =>
          `${tip.x + dx * x - dy * y} ${tip.y + dy * x + dx * y}`;
        leaves.push(
          `M ${at(0, 0)} C ${at(2, -3)} ${at(6, -2)} ${at(9, 0)} C ${at(5, 2)} ${at(2, 2)} ${at(0, 0)}`
        );
      }
    }
    return {
      veins: veins.join(' '),
      leaves: leaves.join(' '),
      body: portfolioTreeStructure.map((limb) => limb.outline).join(' '),
    };
  }, []);
  return (
    <g pointerEvents="none">
      <path d={drawing.body} fill="#65817b" opacity=".05" />
      <path
        d={drawing.veins}
        stroke={`url(#${fadeId})`}
        strokeWidth=".65"
        opacity=".7"
        fill="none"
      />
      <path d={drawing.leaves} fill="#658b7a" opacity=".6" />
    </g>
  );
});

const ShootCanopy = memo(function ShootCanopy({
  twigs,
  color,
}: {
  twigs: ReturnType<typeof portfolioTreeTwigs>;
  color: string;
}) {
  const drawing = useMemo(() => {
    const leaves: string[] = [],
      veins: string[] = [];
    for (const curve of twigs.flatMap((twig) => [twig, ...twig.children])) {
      const p = curve.point(1),
        a = (p.angle * Math.PI) / 180,
        dx = Math.cos(a),
        dy = Math.sin(a);
      const size = curve.parent?.parent === portfolioTreeTrunk ? 6 : 4;
      const at = (x: number, y: number) =>
        `${p.x + dx * x - dy * y} ${p.y + dy * x + dx * y}`;
      leaves.push(
        `M ${at(0, 0)} C ${at(size * 0.5, -size * 0.65)} ${at(size * 1.2, -size * 0.45)} ${at(size * 1.8, 0)} C ${at(size, size * 0.35)} ${at(size * 0.45, size * 0.45)} ${at(0, 0)}`
      );
      veins.push(
        `M ${at(0, 0)} Q ${at(size * 0.8, -size * 0.08)} ${at(size * 1.65, 0)}`
      );
    }
    return {
      leaves: leaves.join(' '),
      veins: veins.join(' '),
    };
  }, [twigs]);
  return (
    <g>
      <path d={drawing.leaves} fill={color} opacity=".7" />
      <path
        d={drawing.veins}
        fill="none"
        stroke="#d7eee2"
        strokeWidth=".3"
        opacity=".4"
      />
    </g>
  );
});

const WorkFibers = memo(function WorkFibers({
  curve,
  crown,
  twigs,
  id,
  startColor,
  endColor,
}: {
  curve: PortfolioTreeCurve;
  crown: ReturnType<typeof portfolioTreeCrown>;
  twigs: ReturnType<typeof portfolioTreeTwigs>;
  id: string;
  startColor: string;
  endColor: string;
}) {
  const drawing = useMemo(() => {
    const limbs = crown.limbs;
    const fibers = portfolioTreeFiberSegments([
      ...limbs,
      ...twigs.flatMap((twig) => [twig, ...twig.children]),
    ]);
    const branchFibers = fibers.filter((fiber) => !fiber.trunk);
    return {
      trunkHitArea: fibers
        .filter((fiber) => fiber.trunk)
        .map((fiber) => fiber.path)
        .join(' '),
      neutral: branchFibers
        .filter((fiber) => fiber.neutral)
        .map((fiber) => fiber.path)
        .join(' '),
      colored: branchFibers.map((fiber) => fiber.path).join(' '),
      body: [crown.stem?.outline, ...limbs.map((limb) => limb.outline)].join(
        ' '
      ),
    };
  }, [crown, twigs]);
  return (
    <g>
      <defs>
        <linearGradient
          id={id}
          x1={curve.start.x}
          y1={curve.start.y}
          x2={curve.end.x}
          y2={curve.end.y}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor={startColor} />
          <stop offset=".25" stopColor={endColor} />
          <stop offset="1" stopColor={endColor} />
        </linearGradient>
        <linearGradient
          id={id + '-neutral'}
          x1="0"
          y1="570"
          x2="0"
          y2="505"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="#718e87" stopOpacity="0" />
          <stop offset="1" stopColor="#718e87" />
        </linearGradient>
      </defs>
      <path d={drawing.body} fill="#65817b" opacity=".06" />
      <path
        d={drawing.trunkHitArea}
        fill="none"
        stroke="transparent"
        strokeWidth=".7"
      />
      <path
        d={drawing.neutral}
        fill="none"
        stroke={`url(#${id}-neutral)`}
        strokeWidth=".55"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity=".55"
      />
      <path
        d={drawing.colored}
        fill="none"
        stroke={`url(#${id})`}
        strokeWidth=".7"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity=".9"
      />
    </g>
  );
});
export function PortfolioTreeMap({
  projects,
  maxAmount,
  selectedKey,
  onSelect,
  onViewContracts,
  usesCalculated,
  motionEnabled = true,
}: {
  projects: ProjectAnalysis[];
  maxAmount: number;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  onViewContracts?: (key: string) => void;
  usesCalculated?: boolean;
  motionEnabled?: boolean;
}) {
  const id = useId().replaceAll(':', '');
  const branches = useMemo(
    () =>
      projects.map((project, index) => {
        const weight = Math.max(0, project.overdueCents) / maxAmount;
        const curve = portfolioTreeBranch(index, weight, projects.length);
        const crown = portfolioTreeCrown(curve, project.key);
        return {
          project,
          index,
          curve,
          crown,
          twigs: crown.limbs.flatMap((limb) =>
            portfolioTreeTwigs(limb, projects.length).filter(
              (_, shoot) => crown.limbs.length === 1 || shoot % 4 < 2
            )
          ),
        };
      }),
    [projects, maxAmount]
  );
  const focused = branches.find((branch) => branch.project.key === selectedKey);
  const trunkPath = useMemo(
    () =>
      portfolioTreeFiberSegments(branches.flatMap(({ crown }) => crown.limbs))
        .filter((fiber) => fiber.trunk)
        .map((fiber) => fiber.path)
        .join(' '),
    [branches]
  );
  const pulseRoutes = portfolioTreePulseRoutes(
    branches
      .filter((branch) => !selectedKey || branch.project.key === selectedKey)
      .map((branch) => ({
        key: branch.project.key,
        color: portfolioTreeTone(branch.project, maxAmount).color,
        limbs: branch.crown.limbs,
        twigs: branch.twigs,
      }))
  );
  const labels = useMemo(() => {
    // Reserve clear space beside the actual canopy at each tip's height.
    // This changes annotations only; the continuous fiber routes stay intact.
    const limbs = [
      portfolioTreeTrunk,
      ...portfolioTreeStructure,
      ...branches.flatMap(({ crown, twigs }) => [
        ...(crown.stem ? [crown.stem] : []),
        ...crown.limbs,
        ...twigs.flatMap((twig) => [twig, ...twig.children]),
      ]),
    ];
    const points = limbs.flatMap((limb) =>
      Array.from({ length: 65 }, (_, index) => limb.point(index / 64))
    );
    return branches.map(({ project, curve }) => {
      const words = project.project.split(/\s+/);
      const lines: string[] = [];
      for (const word of words) {
        const last = lines.at(-1);
        if (last && last.length + word.length < 29)
          lines[lines.length - 1] += ' ' + word;
        else lines.push(word);
      }
      const top = Math.max(38, curve.y - 30);
      const bottom = top + 15 + lines.length * 12;
      const nearby = points.filter(
        (point) => point.y >= top - 20 && point.y <= bottom + 20
      );
      const edge =
        curve.side < 0
          ? Math.min(
              curve.x,
              ...nearby.map((point) => point.x - point.width / 2)
            ) - 18
          : Math.max(
              curve.x,
              ...nearby.map((point) => point.x + point.width / 2)
            ) + 18;
      return { project, lines, top, x: edge, side: curve.side };
    });
  }, [branches]);
  const focusPoint = focused?.curve.point(0.65);
  const zoom = focusPoint ? 1.38 : 1;
  const translation = focusPoint
    ? `translate(${450 - focusPoint.x * zoom}px, ${325 - focusPoint.y * zoom}px)`
    : 'translate(0px, 0px)';
  const ordered = [...branches].sort(
    (a, b) =>
      Number(a.project.key === selectedKey) -
      Number(b.project.key === selectedKey)
  );
  const trunkColorAt = (y: number) =>
    mixColor(trunkBase, trunkTop, Math.max(0, Math.min(1, (570 - y) / 180)));

  const endX = focused ? (focused.curve.x - focusPoint!.x) * zoom + 450 : 450;
  const endY = focused ? (focused.curve.y - focusPoint!.y) * zoom + 325 : 325;
  const readoutX = endX < 450 ? endX - 280 : endX + 24;
  return (
    <div
      className="portfolio-tree-map"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onSelect(null);
      }}
    >
      <svg
        viewBox="0 20 900 600"
        className="block w-full"
        data-focused={!!focused}
        role="group"
        aria-labelledby={id + '-title'}
        onClick={() => onSelect(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') onSelect(null);
        }}
      >
        <title id={id + '-title'}>
          Árvore da carteira. Selecione uma obra para ver os detalhes.
        </title>
        <defs>
          <linearGradient
            id={id + '-structure-fade'}
            x1="0"
            y1="570"
            x2="0"
            y2="505"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="#648b82" stopOpacity="0" />
            <stop offset="1" stopColor="#648b82" />
          </linearGradient>
          <radialGradient id={id + '-halo'}>
            <stop offset="0" stopColor="#123238" stopOpacity=".7" />
            <stop offset="1" stopColor="#071318" stopOpacity="0" />
          </radialGradient>
          <linearGradient
            id={id + '-trunk'}
            x1="0"
            y1="570"
            x2="0"
            y2="390"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor={trunkBase} stopOpacity="0" />
            <stop offset=".2" stopColor={mixColor(trunkBase, trunkTop, 0.2)} />
            <stop offset="1" stopColor={trunkTop} />
          </linearGradient>
        </defs>
        <rect width="900" height="650" fill="transparent" />
        <g
          className="portfolio-tree-viewport"
          style={{ transform: `${translation} scale(${zoom})` }}
        >
          <g
            className="portfolio-tree-layer"
            pointerEvents="none"
            style={{
              transform: focusPoint
                ? `translate(${(450 - focusPoint.x) * 0.025}px, ${(325 - focusPoint.y) * 0.015}px)`
                : 'translate(0px, 0px)',
            }}
          >
            <ellipse
              cx="450"
              cy="320"
              rx="425"
              ry="300"
              fill={`url(#${id}-halo)`}
            />
            <g fill="none" stroke="#1c3439">
              {[150, 300, 450, 600, 750].map((x) => (
                <path key={x} d={`M ${x} 70 V 580`} strokeDasharray="2 10" />
              ))}
            </g>
          </g>
          <g
            aria-hidden="true"
            className="portfolio-tree-structure"
            opacity={focused ? 0.3 : 0.65}
          >
            <StructuralCrown fadeId={id + '-structure-fade'} />
          </g>
          <path
            d={trunkPath}
            stroke={`url(#${id}-trunk)`}
            strokeWidth=".7"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity=".9"
            fill="none"
            pointerEvents="none"
          />
          {ordered.map(({ project, curve, crown, index, twigs }) => {
            const tone = portfolioTreeTone(project, maxAmount);
            const active = selectedKey === project.key;
            const shade = trunkColorAt(curve.start.y);
            const core = mixColor(
              tone.color,
              '#fff1dd',
              0.04 + tone.intensity * 0.06
            );
            return (
              <g
                key={project.key}
                role="button"
                tabIndex={0}
                aria-pressed={active}
                aria-label={`${project.project}, empresa ${project.company}, obra ${project.work}. ${tone.label}.`}
                data-muted={!!focused && !active}
                className="portfolio-tree-branch cursor-pointer outline-none focus-visible:[&_.branch-focus]:opacity-100"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(project.key);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect(project.key);
                  }
                }}
              >
                <title>{`${project.project} · ${tone.label}`}</title>
                <WorkFibers
                  curve={curve}
                  crown={crown}
                  twigs={twigs}
                  id={id + '-work-' + index}
                  startColor={shade}
                  endColor={core}
                />
                <ShootCanopy twigs={twigs} color={core} />
                {[...(crown.stem ? [crown.stem] : []), ...crown.limbs].map(
                  (limb, n) => (
                    <path
                      key={n}
                      data-tree-work-limb={project.key}
                      d={limb.path}
                      stroke="transparent"
                      strokeWidth="26"
                      fill="none"
                    />
                  )
                )}
                <circle
                  className="branch-focus"
                  cx={curve.x}
                  cy={curve.y}
                  r="13"
                  fill="none"
                  stroke={tone.color}
                  opacity={active ? 0.8 : 0}
                />
                <circle
                  cx={curve.x}
                  cy={curve.y}
                  r={active ? 5 : 3.5}
                  fill={core}
                />
              </g>
            );
          })}
          <PortfolioTreePulse
            routes={pulseRoutes}
            id={id + '-pulse'}
            enabled={motionEnabled}
          />
        </g>
        {!focused && (
          <g className="hidden md:block" aria-label="Selecionar obra na árvore">
            {labels.map(({ project, lines, top, x, side }) => (
              <g
                key={project.key}
                role="button"
                tabIndex={0}
                aria-label={`Empresa ${project.company}, obra ${project.work}: ${project.project}`}
                className="cursor-pointer outline-none focus-visible:[&_text]:underline"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelect(project.key);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelect(project.key);
                  }
                }}
              >
                <text
                  x={x}
                  y={top}
                  textAnchor={side < 0 ? 'end' : 'start'}
                  fill="#aebdbd"
                  fontFamily="inherit"
                >
                  <tspan x={x} fontSize="9" fontWeight="400">
                    {project.company} | {project.work}
                  </tspan>
                  {lines.map((line, index) => (
                    <tspan
                      key={index}
                      x={x}
                      dy="13"
                      fontSize="10"
                      fontWeight="300"
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            ))}
          </g>
        )}
      </svg>
      {!focused && (
        <div
          className="grid gap-3 px-3 pb-4 sm:grid-cols-2 md:hidden"
          aria-label="Selecionar obra na árvore"
        >
          {branches.map(({ project }) => (
            <button
              key={project.key}
              type="button"
              onClick={() => onSelect(project.key)}
              className="min-w-0 py-2 text-left text-xs font-light text-[#aebdbd] focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <span className="min-w-0">
                <span className="block font-normal">
                  {project.company} | {project.work}
                </span>
                <span className="mt-1 block leading-relaxed break-words">
                  {project.project}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
      {focused && (
        <PortfolioTreeReadout
          key={focused.project.key}
          project={focused.project}
          onViewContracts={
            onViewContracts
              ? () => onViewContracts(focused.project.key)
              : undefined
          }
          usesCalculated={usesCalculated}
          x={Math.max(2, readoutX / 9)}
          y={Math.max(5, Math.min(35, (endY + 10) / 6))}
        />
      )}
    </div>
  );
}
