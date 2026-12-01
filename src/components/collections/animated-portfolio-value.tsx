'use client';

import { useLayoutEffect, useRef } from 'react';

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});
const integer = new Intl.NumberFormat('pt-BR');

/** Animate only the first arrival, without rerendering the Kanban each frame. */
export function AnimatedPortfolioValue({
  value,
  money = false,
}: {
  value: number | null;
  money?: boolean;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const completed = useRef(false);
  const formatted =
    value === null
      ? '—'
      : money
        ? currency.format(value / 100)
        : integer.format(value);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || value === null) return;
    const format = (amount: number) =>
      money
        ? currency.format(Math.round(amount) / 100)
        : integer.format(Math.round(amount));
    if (
      completed.current ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      node.textContent = format(value);
      completed.current = true;
      return;
    }
    node.textContent = format(0);
    let started: number | undefined;
    let frame: number;
    const tick = (time: number) => {
      started ??= time;
      const progress = Math.min(1, (time - started) / 650);
      node.textContent = format(value * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(tick);
      else completed.current = true;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, money]);
  return (
    <>
      <span className="sr-only">{formatted}</span>
      <span ref={element} aria-hidden>
        {formatted}
      </span>
    </>
  );
}
