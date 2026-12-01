'use client';

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';

import type { TreePulseRoute } from '@/lib/collections/tree-pulse';
const cycleMs = 2200;
const mediaQuery = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (listener: () => void) => {
  const media = window.matchMedia(mediaQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};
const reducedMotion = () => window.matchMedia(mediaQuery).matches;

/** All trunk strands carry a shared pulse; one point exits into a chosen branch. */
export function PortfolioTreePulse({
  routes,
  id,
  enabled,
}: {
  routes: TreePulseRoute[];
  id: string;
  enabled: boolean;
}) {
  const reduced = useSyncExternalStore(
    subscribeMotion,
    reducedMotion,
    () => true
  );
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    if (!enabled || reduced || !routes.length) return;
    const timer = setInterval(() => setCycle((value) => value + 1), cycleMs);
    return () => clearInterval(timer);
  }, [enabled, reduced, routes.length]);
  if (reduced || !routes.length) return null;
  const route = routes[cycle % routes.length];
  const playState = enabled ? 'running' : 'paused';
  const direction = {
    x: route.end.x - route.start.x,
    y: route.end.y - route.start.y,
  };
  const colorJoin = Math.max(
    0.08,
    Math.min(
      0.8,
      ((route.joint.x - route.start.x) * direction.x +
        (route.joint.y - route.start.y) * direction.y) /
        (direction.x ** 2 + direction.y ** 2)
    )
  );
  return (
    <g
      key={route.key + ':' + cycle}
      pointerEvents="none"
      aria-hidden="true"
      className="portfolio-tree-pulse"
      data-pulse-route={route.key}
    >
      <defs>
        <linearGradient id={id + '-trunk-envelope'} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="white" stopOpacity="0" />
          <stop offset=".22" stopColor="white" stopOpacity=".3" />
          <stop offset=".55" stopColor="white" stopOpacity="1" />
          <stop offset=".8" stopColor="white" stopOpacity=".45" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <linearGradient
          id={id + '-beam'}
          gradientUnits="userSpaceOnUse"
          x1={route.start.x}
          y1={route.start.y}
          x2={route.end.x}
          y2={route.end.y}
        >
          <stop offset="0" stopColor="#bfffe0" />
          <stop offset={Math.max(0, colorJoin - 0.04)} stopColor="#e5fff1" />
          <stop offset={Math.min(1, colorJoin + 0.1)} stopColor={route.color} />
          <stop offset="1" stopColor={route.color} />
        </linearGradient>
        <mask
          id={id + '-flow-mask'}
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="900"
          height="650"
        >
          {Array.from({ length: 18 }, (_, index) => {
            // Nested translucent lengths feather both ends along the path's
            // arc length, including every bend, instead of a moving dot.
            const length = 0.24 * (1 - index / 18);
            return (
              <path
                key={index}
                d={route.path}
                pathLength="1"
                fill="none"
                stroke="white"
                strokeOpacity=".1"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={`${length} 2`}
                className="portfolio-tree-energy"
                style={
                  {
                    // CSS stroke-dashoffset calculations require lengths.
                    // Unitless calc() values can leave the mask at the root.
                    '--beam-half': `${length / 2}px`,
                    animationPlayState: playState,
                  } as CSSProperties
                }
              />
            );
          })}
        </mask>
        <filter id={id + '-bloom'} x="-50%" y="-30%" width="200%" height="160%">
          <feGaussianBlur stdDeviation=".85" />
        </filter>
      </defs>
      {route.trunkPaths.map((path, index) =>
        path.endsWith(`L ${route.joint.x} ${route.joint.y}`) ? null : (
          <g
            key={index}
            style={
              {
                '--trunk-duration': `${620 + ((index * 47 + cycle * 29) % 140)}ms`,
                '--trunk-delay': `${(index * 61 + cycle * 23) % 180}ms`,
                '--trunk-start': `${route.start.y + 48}px`,
                '--trunk-end': `${route.joint.y - 54}px`,
              } as CSSProperties
            }
          >
            <defs>
              <mask
                id={`${id}-trunk-mask-${index}`}
                maskUnits="userSpaceOnUse"
                x="0"
                y="0"
                width="900"
                height="650"
              >
                <rect
                  x="0"
                  y="-50"
                  width="900"
                  height="100"
                  fill={`url(#${id}-trunk-envelope)`}
                  className="portfolio-tree-trunk-pulse"
                  style={{ animationPlayState: playState }}
                />
              </mask>
            </defs>
            <path
              d={path}
              pathLength="1"
              fill="none"
              stroke="#d8f9ed"
              strokeWidth=".5"
              strokeLinecap="round"
              mask={`url(#${id}-trunk-mask-${index})`}
            />
          </g>
        )
      )}
      <path
        d={route.path}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth="1.1"
        strokeOpacity=".7"
        strokeLinecap="round"
        mask={`url(#${id}-flow-mask)`}
        filter={`url(#${id}-bloom)`}
        style={{ mixBlendMode: 'screen' }}
      />
      <path
        d={route.path}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth=".55"
        strokeLinecap="round"
        mask={`url(#${id}-flow-mask)`}
        style={{ mixBlendMode: 'screen' }}
      />
    </g>
  );
}
