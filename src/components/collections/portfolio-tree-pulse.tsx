'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';

import type { TreePulseRoute } from '@/lib/collections/tree-pulse';
const cycleMs = 3400;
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
  return (
    <g
      key={route.key + ':' + cycle}
      pointerEvents="none"
      aria-hidden="true"
      className="portfolio-tree-pulse"
      data-pulse-route={route.key}
    >
      <defs>
        <linearGradient
          id={id + '-beam'}
          gradientUnits="userSpaceOnUse"
          x1={route.start.x}
          y1={route.start.y}
          x2={route.end.x}
          y2={route.end.y}
        >
          <stop offset="0" stopColor="#bfffe0" />
          <stop offset=".5" stopColor="#e5fff1" />
          <stop offset="1" stopColor={route.color} />
        </linearGradient>
        <filter id={id + '-bloom'} x="-50%" y="-30%" width="200%" height="160%">
          <feGaussianBlur stdDeviation=".85" />
        </filter>
      </defs>
      {route.trunkPaths.map((path, index) => (
        <g key={index}>
          <path
            d={path}
            pathLength="1"
            fill="none"
            stroke="#bdf8df"
            strokeWidth="1"
            strokeOpacity=".4"
            strokeLinecap="round"
            strokeDasharray=".22 2"
            filter={`url(#${id}-bloom)`}
            className="portfolio-tree-trunk-pulse"
            style={{ animationPlayState: playState }}
          />
          <path
            d={path}
            pathLength="1"
            fill="none"
            stroke="#e7fff4"
            strokeWidth=".5"
            strokeLinecap="round"
            strokeDasharray=".22 2"
            className="portfolio-tree-trunk-pulse"
            style={{ animationPlayState: playState }}
          />
        </g>
      ))}
      <path
        d={route.branchPath}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth="1.1"
        strokeOpacity=".45"
        strokeLinecap="round"
        strokeDasharray=".025 2"
        filter={`url(#${id}-bloom)`}
        className="portfolio-tree-energy"
        style={{ animationPlayState: playState }}
      />
      <path
        d={route.branchPath}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth=".55"
        strokeLinecap="round"
        strokeDasharray=".025 2"
        className="portfolio-tree-energy"
        style={{ animationPlayState: playState }}
      />
    </g>
  );
}
