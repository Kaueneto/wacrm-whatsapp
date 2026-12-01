import type { CustomerAttendanceCategory } from '@/lib/collections/attendance-categories';

export function CustomerAttendanceLabels({
  categories,
  selected,
  loading,
}: {
  categories: CustomerAttendanceCategory[] | null | undefined;
  selected: string;
  loading: boolean;
}) {
  if (!categories)
    return (
      <p className="text-muted-foreground mt-2 text-[11px]">
        {loading
          ? 'Consultando categorias do cliente…'
          : 'Categorias do cliente indisponíveis'}
      </p>
    );
  const visible = selected
    ? categories.filter((c) => c.key === selected)
    : categories;
  if (!visible.length) return null;
  return (
    <div
      className="mt-2 flex flex-wrap gap-1"
      aria-label="Categorias de atendimento do cliente"
    >
      {visible.map((category) => (
        <span
          key={category.key}
          title={`Atendimento do cliente: ${category.label}. O vínculo é com o cliente, não com esta venda.`}
          className="max-w-full rounded-md bg-violet-500/10 px-2 py-1 text-[11px] font-medium break-words text-violet-700 dark:text-violet-300"
        >
          {category.label}
        </span>
      ))}
    </div>
  );
}
