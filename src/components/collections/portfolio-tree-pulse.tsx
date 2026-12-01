'use client';

import {
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';

import type { TreePulseRoute } from '@/lib/collections/tree-pulse';
const cycleMs = 6200;
const mediaQuery = '(prefers-reduced-motion: reduce)';
const subscribeMotion = (listener: () => void) => {
  const media = window.matchMedia(mediaQuery);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
};
const reducedMotion = () => window.matchMedia(mediaQuery).matches;

/** One emission, one existing root-to-tip filament, then another work next cycle. */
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
        <radialGradient id={id + '-emission'}>
          <stop offset="0" stopColor="#d9ffeb" stopOpacity=".85" />
          <stop offset=".3" stopColor="#9fffcf" stopOpacity=".4" />
          <stop offset="1" stopColor="#9fffcf" stopOpacity="0" />
        </radialGradient>
        <filter id={id + '-bloom'} x="-50%" y="-30%" width="200%" height="160%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <ellipse
        cx={route.start.x}
        cy={route.start.y - 3}
        rx="19"
        ry="11"
        fill={`url(#${id}-emission)`}
        className="portfolio-tree-emission"
        style={{ animationPlayState: playState }}
      />
      <path
        d={route.path}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth="5"
        strokeLinecap="round"
        strokeDasharray=".2 1.6"
        filter={`url(#${id}-bloom)`}
        className="portfolio-tree-energy"
        style={{ animationPlayState: playState }}
      />
      <path
        d={route.path}
        pathLength="1"
        fill="none"
        stroke={`url(#${id}-beam)`}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeDasharray=".12 1.6"
        className="portfolio-tree-energy"
        style={
          {
            '--pulse-offset': '-.08',
            animationPlayState: playState,
          } as CSSProperties
        }
      />
    </g>
  );
}
