'use client';

import type { CSSProperties } from 'react';
import { Select } from '@base-ui/react/select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import styles from './morph-menu.module.css';

/** Single choice control with the same glass surface and motion as MorphMenu. */
export function MorphSelect<Value extends string>({
  label,
  value,
  options,
  onValueChange,
}: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onValueChange: (value: Value) => void;
}) {
  return (
    <Select.Root
      value={value}
      items={options}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <Select.Trigger
        aria-label={label}
        className="border-input bg-muted/30 hover:bg-muted/60 focus-visible:ring-ring flex h-10 w-full min-w-0 items-center justify-between gap-3 rounded-xl border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 sm:w-72"
      >
        <Select.Value className="truncate" />
        <Select.Icon>
          <ChevronDown className="text-muted-foreground size-4" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Positioner
          align="end"
          sideOffset={6}
          collisionPadding={8}
          alignItemWithTrigger={false}
          className={styles.positioner}
          style={
            {
              '--morph-size': '40px',
              '--morph-width': 'max(18rem, var(--anchor-width))',
            } as CSSProperties
          }
        >
          <Select.Popup className={styles.popup}>
            <div className={styles.surface} aria-hidden="true" />
            <Select.List
              className={cn(
                styles.content,
                'max-h-[min(24rem,var(--available-height))] overflow-y-auto'
              )}
            >
              {options.map((option, index) => (
                <Select.Item
                  key={option.value}
                  value={option.value}
                  className={styles.item}
                  style={
                    {
                      '--morph-delay': `${100 + index * 40}ms`,
                    } as CSSProperties
                  }
                >
                  <Select.ItemText className="flex-1">
                    {option.label}
                  </Select.ItemText>
                  <Select.ItemIndicator>
                    <Check className="text-primary size-4" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.List>
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
