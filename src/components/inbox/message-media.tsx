'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  ImageOff,
  Loader2,
  Maximize2,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { Message } from '@/types';
import { downloadMediaMessage } from '@/lib/media/download';
import { shouldDownloadDocumentClick } from '@/lib/media/document-click';
import { useMediaBlobUrl } from '@/hooks/use-media-blob-url';
import { mediaFilename } from '@/lib/media/filename';
import { WhatsAppFormattedText } from '@/lib/whatsapp/formatted-text';
import { loadMediaBlob } from '@/lib/media/blob-cache';

/**
 * The media renderers behind `<MessageBubble>`'s image / video / audio /
 * document cases. Split out of message-bubble.tsx so that file stays a
 * thin content switch — everything here is about the two affordances
 * issue #373 asked for: open it full-size, and save it.
 *
 * Both are less trivial than they look, because the two flavours of
 * `media_url` behave differently in the browser. See
 * `@/lib/media/blob-cache` for the proxy-vs-bucket split and
 * `@/lib/media/download` for why `<a download>` alone isn't enough.
 */

type Translator = ReturnType<typeof useTranslations>;

/** Inline media size cap, shared so the four bubbles can't drift apart. */
const MEDIA_BOX = 'max-h-72 max-w-full sm:max-w-72';

export function MediaUnavailable({
  label,
  t,
}: {
  label: string;
  t: Translator;
}) {
  return (
    <div className="bg-muted/40 text-muted-foreground flex items-center gap-2 rounded-lg px-3 py-2 text-xs">
      <ImageOff className="text-muted-foreground h-4 w-4 shrink-0" />
      <span>{t('unavailable', { label })}</span>
    </div>
  );
}

/**
 * Kicks off a download and reports failure as a toast. Kept as a hook so
 * each bubble owns its own in-flight state — a slow 16 MB video shouldn't
 * put a spinner on every other attachment in the thread.
 */
function useMediaDownload(message: Message, t: Translator) {
  const [downloading, setDownloading] = useState(false);

  const download = useCallback(async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadMediaMessage(message);
    } catch {
      toast.error(t('downloadFailed'));
    } finally {
      setDownloading(false);
    }
  }, [downloading, message, t]);

  return { downloading, download };
}

function MediaActionButton({
  icon: Icon,
  label,
  onClick,
  busy = false,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={label}
      title={label}
      // Own surface rather than inheriting the bubble's, so the same button
      // reads on the muted inbound fill, the primary outbound fill, and on
      // top of an arbitrary photo.
      className="border-border/60 bg-background/85 text-foreground hover:bg-background flex h-7 w-7 items-center justify-center rounded-full border shadow-sm backdrop-blur-sm transition-colors disabled:opacity-60"
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <Icon className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

function MediaPlaceholder({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-muted flex h-40 w-60 items-center justify-center rounded-lg">
      {children}
    </div>
  );
}

export function MediaImageBubble({
  message,
  onOpen,
  t,
}: {
  message: Message;
  /** Opens the thread's lightbox on this message. Omitted ⇒ not clickable. */
  onOpen?: () => void;
  t: Translator;
}) {
  const { src, status } = useMediaBlobUrl(message.media_url);
  // The fetch can succeed and the bytes still not be a decodable image.
  const [broken, setBroken] = useState(false);
  const { downloading, download } = useMediaDownload(message, t);

  if (status === 'error' || broken) {
    return (
      <MediaPlaceholder>
        <ImageOff className="text-muted-foreground h-8 w-8" />
      </MediaPlaceholder>
    );
  }

  if (status !== 'ready' || !src) {
    return (
      <MediaPlaceholder>
        <div className="border-primary h-5 w-5 animate-spin rounded-full border-2 border-t-transparent" />
      </MediaPlaceholder>
    );
  }

  const image = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={t('imageAlt')}
      className={cn(
        MEDIA_BOX,
        'rounded-md object-contain',
        message.media_type === 'image/webp' &&
          !message.content_text &&
          'max-h-48 sm:max-w-48'
      )}
      onError={() => setBroken(true)}
    />
  );

  return (
    <div className="group/media relative w-fit max-w-full">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          aria-label={t('viewImage')}
          className="focus-visible:ring-ring block cursor-zoom-in rounded-lg ring-offset-2 ring-offset-transparent outline-none focus-visible:ring-2"
        >
          {image}
        </button>
      ) : (
        image
      )}
      {/* Hover-only: on touch there is no hover, but tapping the image opens
          the viewer, which carries a full-size Download button. */}
      <div className="absolute right-2 bottom-2 opacity-0 transition-opacity group-focus-within/media:opacity-100 group-hover/media:opacity-100">
        <MediaActionButton
          icon={Download}
          label={t('download')}
          onClick={download}
          busy={downloading}
        />
      </div>
    </div>
  );
}

export function MediaVideoBubble({
  message,
  onOpen,
  t,
}: {
  message: Message;
  onOpen?: () => void;
  t: Translator;
}) {
  const { downloading, download } = useMediaDownload(message, t);

  return (
    <div className="relative w-fit">
      {/* Plain URL, not a blob: the element should stream rather than wait
          for up to 16 MB to land. */}
      <video
        src={message.media_url}
        controls
        preload="metadata"
        className={cn(MEDIA_BOX, 'rounded-lg')}
      />
      {/* Top-right, clear of the native controls — and always visible, since
          expanding is the only way to watch a clip capped at 15rem wide and
          a touch device gets no hover. */}
      <div className="absolute top-2 right-2 flex gap-1">
        {onOpen && (
          <MediaActionButton
            icon={Maximize2}
            label={t('expandVideo')}
            onClick={onOpen}
          />
        )}
        <MediaActionButton
          icon={Download}
          label={t('download')}
          onClick={download}
          busy={downloading}
        />
      </div>
    </div>
  );
}

export function MediaAudioBubble({
  message,
  t,
}: {
  message: Message;
  t: Translator;
}) {
  const { downloading, download } = useMediaDownload(message, t);

  return (
    <div className="flex items-center gap-2">
      <audio src={message.media_url} controls className="max-w-60" />
      <MediaActionButton
        icon={Download}
        label={t('download')}
        onClick={download}
        busy={downloading}
      />
    </div>
  );
}

function PdfDocumentThumbnail({
  url,
  filename,
  t,
  onMetadata,
}: {
  url: string;
  filename: string;
  t: Translator;
  onMetadata: (metadata: { pages: number; bytes: number }) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!container.current) return;
    if (typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!visible && typeof IntersectionObserver !== 'undefined') return;
    let cancelled = false;
    let task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined;
    let render: import('pdfjs-dist').RenderTask | undefined;
    void Promise.all([loadMediaBlob(url), import('pdfjs-dist')])
      .then(async ([blob, pdfjs]) => {
        if (cancelled) return;
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        task = pdfjs.getDocument({
          data: new Uint8Array(await blob.arrayBuffer()),
        });
        const pdf = await task.promise;
        if (cancelled) return;
        onMetadata({ pages: pdf.numPages, bytes: blob.size });
        const page = await pdf.getPage(1);
        if (cancelled || !canvas.current) return;
        const width = Math.max(240, container.current?.clientWidth ?? 320);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const outputScale = Math.min(window.devicePixelRatio || 1, 2);
        const target = canvas.current;
        target.width = Math.ceil(viewport.width * outputScale);
        target.height = Math.ceil(Math.min(viewport.height, 160) * outputScale);
        target.style.width = '100%';
        target.style.height = Math.min(viewport.height, 160) + 'px';
        render = page.render({
          canvas: target,
          viewport,
          transform: [outputScale, 0, 0, outputScale, 0, 0],
        });
        await render.promise;
        if (!cancelled) setReady(true);
        await task.destroy();
        task = undefined;
        render = undefined;
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      render?.cancel();
      void task?.destroy();
    };
  }, [url, visible, onMetadata]);
  return (
    <div
      ref={container}
      className="relative h-28 w-full overflow-hidden bg-white"
      aria-label={filename}
    >
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={cn('pointer-events-none', !ready && 'invisible')}
      />
      {!ready && (
        <div className="text-muted-foreground absolute inset-0 flex h-full items-center justify-center p-3 text-center text-xs">
          {failed ? (
            t('pdfPreviewFailed')
          ) : (
            <FileText className="size-8 opacity-40" />
          )}
        </div>
      )}
    </div>
  );
}

export function MediaDocumentBubble({
  message,
  t,
}: {
  message: Message;
  t: Translator;
}) {
  const { downloading, download } = useMediaDownload(message, t);
  const filename = mediaFilename({
    ...message,
    content_text: message.content_text?.includes('\n')
      ? undefined
      : message.content_text,
  });
  const isPdf =
    message.media_type === 'application/pdf' || /\.pdf$/i.test(filename);

  const [metadata, setMetadata] = useState<{ pages: number; bytes: number }>();
  const isOutgoing =
    message.sender_type === 'agent' || message.sender_type === 'bot';
  const extension = isPdf ? 'PDF' : filename.split('.').pop()?.toUpperCase();
  const sizeLabel = metadata
    ? metadata.bytes >= 1024 * 1024
      ? (metadata.bytes / (1024 * 1024)).toFixed(1) + ' MB'
      : Math.max(1, Math.round(metadata.bytes / 1024)) + ' KB'
    : null;
  return (
    <div className="min-w-0 space-y-2">
      <div
        className={cn(
          'relative w-72 max-w-full overflow-hidden rounded-lg',
          isOutgoing ? 'bg-black/15' : 'bg-muted/60'
        )}
      >
        <a
          href={message.media_url}
          target="_blank"
          rel="noopener noreferrer"
          aria-busy={downloading || undefined}
          onClick={(event) => {
            if (!shouldDownloadDocumentClick(message.media_url, event)) return;
            event.preventDefault();
            void download();
          }}
          className="block transition-colors hover:bg-black/5"
        >
          {isPdf && message.media_url && (
            <PdfDocumentThumbnail
              url={message.media_url}
              filename={filename}
              t={t}
              onMetadata={setMetadata}
            />
          )}
          <div className="flex items-center gap-3 px-3 py-3 pr-10">
            <div
              className={cn(
                'relative flex h-9 w-7 shrink-0 items-center justify-center rounded-sm',
                isPdf
                  ? 'bg-rose-600 text-white'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {isPdf ? (
                <span className="text-[8px] font-bold">PDF</span>
              ) : (
                <FileText className="size-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-medium break-words">
                {filename || t('document')}
              </p>
              <p className="mt-1 text-xs opacity-65">
                {[
                  metadata ? t('pdfPages', { count: metadata.pages }) : null,
                  extension,
                  sizeLabel,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
        </a>
        <div className="absolute right-2 bottom-3">
          <MediaActionButton
            icon={Download}
            label={t('download')}
            onClick={download}
            busy={downloading}
          />
        </div>
      </div>
      {message.content_text && (
        <p className="text-sm break-words whitespace-pre-wrap">
          <WhatsAppFormattedText
            text={message.content_text}
            isAgent={
              message.sender_type === 'agent' || message.sender_type === 'bot'
            }
          />
        </p>
      )}
    </div>
  );
}
