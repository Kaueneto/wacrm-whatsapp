'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, Loader2, Plus, Send, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export interface DocumentAttachmentDraft {
  id: string;
  file: File;
  caption: string;
}

function FilePreview({ file }: { file: File }) {
  const t = useTranslations('Inbox.composer');
  const [url, setUrl] = useState<string>();
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  useEffect(() => {
    if (!pdf) return;
    let cancelled = false;
    let next: string | undefined;
    void file
      .slice(0, 5)
      .text()
      .then((header) => {
        if (cancelled || header !== '%PDF-') return;
        next = URL.createObjectURL(
          new Blob([file], { type: 'application/pdf' })
        );
        setUrl(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (next) URL.revokeObjectURL(next);
    };
  }, [file, pdf]);
  if (pdf && url)
    return (
      <iframe
        title={file.name}
        src={`${url}#toolbar=0&navpanes=0&view=FitH`}
        className="h-full min-h-0 w-full max-w-3xl rounded-lg border-0 bg-white"
      />
    );
  return (
    <div className="bg-muted/50 flex max-w-md flex-col items-center gap-4 rounded-2xl p-8 text-center">
      <FileText className="text-primary size-16" />
      <p className="text-foreground text-lg">
        {t('documentPreviewUnavailable')}
      </p>
      <p className="text-muted-foreground text-sm">
        {(file.size / 1024).toFixed(0)} KB ·{' '}
        {file.name.split('.').pop()?.toUpperCase()}
      </p>
    </div>
  );
}

export function DocumentAttachmentPreview({
  items,
  busy,
  disabled,
  onAdd,
  onCancel,
  onRemove,
  onCaption,
  onSend,
}: {
  items: DocumentAttachmentDraft[];
  busy: boolean;
  disabled: boolean;
  onAdd: () => void;
  onCancel: () => void;
  onRemove: (id: string) => void;
  onCaption: (id: string, caption: string) => void;
  onSend: () => void;
}) {
  const t = useTranslations('Inbox.composer');
  const [selectedId, setSelectedId] = useState(items[0]?.id);
  const active = items.find((item) => item.id === selectedId) ?? items[0];
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus();
  }, []);
  if (!active) return null;
  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label={t('documentPreviewTitle')}
      className="bg-background absolute inset-0 z-30 flex min-h-0 flex-col overflow-hidden"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.stopPropagation();
          onCancel();
        }
        if (event.key === 'Tab') {
          const controls = Array.from(
            event.currentTarget.querySelectorAll<HTMLElement>(
              'button:not(:disabled), textarea:not(:disabled), iframe'
            )
          ).filter((el) => el.offsetParent !== null);
          const first = controls[0],
            last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }
      }}
    >
      <header className="flex shrink-0 items-start gap-3 px-4 py-3">
        <Button
          ref={closeRef}
          size="icon"
          variant="ghost"
          disabled={busy}
          onClick={onCancel}
          aria-label={t('cancel')}
        >
          <X className="size-5" />
        </Button>
        <div className="min-w-0 flex-1 text-center">
          <h3 className="truncate text-sm font-medium">{active.file.name}</h3>
          <p className="text-muted-foreground mt-1 text-xs">
            {items.findIndex((item) => item.id === active.id) + 1} /{' '}
            {items.length}
          </p>
        </div>
        <Button
          size="icon"
          variant="ghost"
          disabled={busy}
          onClick={() => onRemove(active.id)}
          aria-label={t('removeAttachment')}
        >
          <Trash2 className="size-4" />
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center px-5 pb-4">
        <FilePreview key={active.id} file={active.file} />
      </div>
      <div className="mx-auto w-full max-w-3xl shrink-0 px-4 pb-4">
        <label className="sr-only" htmlFor="document-caption">
          {t('addCaption')}
        </label>
        <textarea
          id="document-caption"
          rows={2}
          value={active.caption}
          disabled={busy || disabled}
          maxLength={1024}
          onChange={(event) => onCaption(active.id, event.target.value)}
          placeholder={t('addCaption')}
          className="bg-muted text-foreground placeholder:text-muted-foreground focus:ring-primary/40 w-full resize-none rounded-xl px-4 py-3 text-sm outline-none focus:ring-2"
        />
        <p className="text-muted-foreground mt-1 text-right text-xs">
          {active.caption.length}/1024
        </p>
      </div>
      <footer className="border-border flex shrink-0 items-center gap-3 border-t p-3">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-1">
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => setSelectedId(item.id)}
              aria-label={item.file.name}
              aria-pressed={item.id === active.id}
              title={item.file.name}
              className={cn(
                'bg-muted relative flex size-14 shrink-0 flex-col items-center justify-center rounded-lg border-2 text-xs',
                item.id === active.id
                  ? 'border-primary text-primary'
                  : 'text-muted-foreground border-transparent'
              )}
            >
              <FileText className="size-6" />
              <span>{index + 1}</span>
            </button>
          ))}
          <Button
            variant="outline"
            className="size-14 shrink-0"
            disabled={busy || disabled}
            onClick={onAdd}
            aria-label={t('addMoreDocuments')}
          >
            <Plus className="size-5" />
          </Button>
        </div>
        <Button
          size="icon"
          className="relative size-12 shrink-0 rounded-full"
          disabled={busy || disabled}
          onClick={onSend}
          aria-label={t('sendDocuments', { count: items.length })}
        >
          {busy ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <Send className="size-5" />
          )}
          <span className="bg-foreground text-background absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full text-xs">
            {items.length}
          </span>
        </Button>
      </footer>
    </section>
  );
}
