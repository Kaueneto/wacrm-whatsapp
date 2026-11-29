"use client";

import { cn } from "@/lib/utils";
import type {
  Message,
  MessageReaction,
  TemplateButton,
} from "@/types";
import {
  Clock,
  Check,
  CheckCheck,
  XCircle,
  MapPin,
  LayoutTemplate,
  CornerDownLeft,
  Sparkles,
  Reply,
  ExternalLink,
  Phone,
  Copy,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import { ReplyQuote } from "./reply-quote";
import { MessageReactions } from "./message-reactions";
import { LinkifyText } from "@/lib/inbox/linkify-text";
import { WhatsAppFormattedText } from "@/lib/whatsapp/formatted-text";
import {
  MediaAudioBubble,
  MediaDocumentBubble,
  MediaImageBubble,
  MediaUnavailable,
  MediaVideoBubble,
} from "./message-media";
import { InteractivePreview } from "@/components/interactive/interactive-preview";
import {
  templateMessageView,
  type TemplateMessageContent,
  type TemplateMessageHeader,
} from "@/lib/whatsapp/template-message-view";
import { useTranslations } from "next-intl";

interface MessageBubbleProps {
  message: Message;
  template?: TemplateMessageContent | null;
  templatePreview?: boolean;
  /** Pre-computed quote info for messages that reply to another. */
  reply?: { authorLabel: string; preview: string } | null;
  reactions?: MessageReaction[];
  onToggleReaction?: (emoji: string) => void;
  /**
   * Opens the thread's media viewer on this message. Only images and videos
   * call it; omitted when the parent renders no viewer, in which case media
   * stays inline and non-clickable.
   */
  onOpenMedia?: (messageId: string) => void;
}

/**
 * "[title] — [details]" for a failed message, or null when the row
 * predates migration 042 / Meta sent no reason. Shared by the status
 * icon's tooltip and the line under the bubble.
 */
/** InteractivePreview with the empty-state labels in the UI language. */
function LocalizedInteractivePreview({
  payload,
}: {
  payload: NonNullable<Message["interactive_payload"]>;
}) {
  const t = useTranslations("Interactive");
  return (
    <InteractivePreview
      payload={payload}
      className="max-w-none rounded-none bg-transparent shadow-none ring-0"
      labels={{
        body: t("previewBody"),
        button: t("previewButton"),
        menu: t("previewMenu"),
      }}
    />
  );
}

const TEMPLATE_BUTTON_ICONS: Record<TemplateButton["type"], LucideIcon> = {
  QUICK_REPLY: Reply,
  URL: ExternalLink,
  PHONE_NUMBER: Phone,
  COPY_CODE: Copy,
};

function TemplateHeader({
  header,
  message,
  t,
}: {
  header: TemplateMessageHeader;
  message: Message;
  t: ReturnType<typeof useTranslations>;
}) {
  if (header.type === "text") {
    return (
      <p className="mt-1 break-words text-sm font-semibold">{header.text}</p>
    );
  }
  if (!header.url) {
    const label =
      header.type === "image"
        ? t("photo")
        : header.type === "video"
          ? t("video")
          : t("document");
    return (
      <div className="mt-1">
        <MediaUnavailable label={label} t={t} />
      </div>
    );
  }
  const media = { ...message, media_url: header.url };
  return (
    <div className="mt-1">
      {header.type === "image" ? (
        <MediaImageBubble message={media} t={t} />
      ) : header.type === "video" ? (
        <MediaVideoBubble message={media} t={t} />
      ) : (
        <MediaDocumentBubble message={media} t={t} />
      )}
    </div>
  );
}

function failureReason(message: Message): string | null {
  if (message.status !== "failed" || !message.error_title) return null;
  return message.error_details
    ? `${message.error_title} — ${message.error_details}`
    : message.error_title;
}

function StatusIcon({
  status,
  title,
}: {
  status: Message["status"];
  /** Tooltip for the failed state — Meta's reason, when we have one. */
  title?: string | null;
}) {
  switch (status) {
    case "sending":
      return <span title="Enviando — aguardando confirmação do envio" aria-label="Enviando"><Clock className="h-3.5 w-3.5 text-[var(--chat-outgoing-meta)]" /></span>;
    case "sent":
      return <Check className="h-3.5 w-3.5 text-[var(--chat-outgoing-meta)]" />;
    case "delivered":
      return <CheckCheck className="h-3.5 w-3.5 text-[var(--chat-outgoing-meta)]" />;
    case "read":
      return <CheckCheck strokeWidth={2.5} className="h-3.5 w-3.5 text-[var(--chat-outgoing-read)]" />;
    case "failed":
      return (
        <span className="inline-flex" title={title ?? undefined}>
          <XCircle className="h-3.5 w-3.5 text-[var(--chat-outgoing-failed)]" />
        </span>
      );
    default:
      return null;
  }
}

function MessageContent({
  message,
  template,
  templatePreview,
  t,
  isAgent,
  onOpenMedia,
  compactTime,
}: {
  message: Message;
  template: TemplateMessageContent | null;
  templatePreview: boolean;
  t: ReturnType<typeof useTranslations>;
  /** Outbound bubbles sit on the primary fill — badges must invert. */
  isAgent: boolean;
  onOpenMedia?: (messageId: string) => void;
  compactTime: boolean;
}) {
  // Passed to the media bubbles as a no-arg callback; `undefined` when the
  // parent wired up no viewer, which is what makes them non-clickable.
  const openMedia = onOpenMedia ? () => onOpenMedia(message.id) : undefined;

  switch (message.content_type) {
    case "text":
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <WhatsAppFormattedText text={message.content_text ?? ""} isAgent={isAgent} />
          {compactTime && <span aria-hidden="true" className="inline-block w-16" />}
        </p>
      );

    case "image":
      return (
        <div>
          {message.media_url ? (
            <MediaImageBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("photo")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <WhatsAppFormattedText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "video":
      return (
        <div>
          {message.media_url ? (
            <MediaVideoBubble message={message} onOpen={openMedia} t={t} />
          ) : (
            <MediaUnavailable label={t("video")} t={t} />
          )}
          {message.content_text && (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              <WhatsAppFormattedText text={message.content_text} isAgent={isAgent} />
            </p>
          )}
        </div>
      );

    case "audio":
      return (
        <div>
          {message.media_url ? (
            <MediaAudioBubble message={message} t={t} />
          ) : (
            <MediaUnavailable label={t("audio")} t={t} />
          )}
        </div>
      );

    case "document":
      if (!message.media_url) {
        return <MediaUnavailable label={message.content_text || t("document")} t={t} />;
      }
      return <MediaDocumentBubble message={message} t={t} />;

    case "template": {
      // Templates are almost always outbound, where the bubble fill IS
      // `primary` — so the old `bg-primary/20 text-primary` chip was
      // primary-on-primary and invisible. Paired with a null
      // content_text (issue #483) that rendered a bubble with nothing
      // in it at all. Invert on the primary fill, and fall back to the
      // template's name when we have no stored body (legacy rows sent
      // before the fix).
      const view = templateMessageView(message, template);
      return (
        <div>
          {!templatePreview && <span
            className={cn(
              "mb-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium",
              isAgent
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-primary/20 text-primary",
            )}
          >
            <LayoutTemplate className="h-3 w-3" />
            {t("template")}
          </span>}
          {view.header && (
            <TemplateHeader header={view.header} message={message} t={t} />
          )}
          {message.content_text ? (
            <p className="mt-1 whitespace-pre-wrap break-words text-sm">
              {templatePreview ? <WhatsAppFormattedText text={message.content_text} /> : <WhatsAppFormattedText text={message.content_text} isAgent={isAgent} />}
            </p>
          ) : (
            message.template_name && (
              <p className="mt-1 break-words text-sm italic opacity-80">
                {message.template_name}
              </p>
            )
          )}
          {view.footer && (
            <p
              className={cn(
                "mt-1 break-words text-[11px]",
                isAgent ? "text-primary-foreground/70" : "text-muted-foreground",
              )}
            >
              {view.footer}
            </p>
          )}
          {view.buttons.length > 0 && (
            <div
              className={cn(
                "mt-2 flex flex-col border-t",
                isAgent ? "border-primary-foreground/20" : "border-border",
              )}
            >
              {view.buttons.map((button, i) => {
                const Icon = TEMPLATE_BUTTON_ICONS[button.type];
                return (
                  <span
                    key={i}
                    className={cn(
                      "flex items-center justify-center gap-1.5 border-t py-1.5 text-sm font-medium first:border-t-0",
                      isAgent
                        ? "border-primary-foreground/20 text-primary-foreground"
                        : "border-border text-primary",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{button.text}</span>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    case "location":
      return (
        <div className="flex items-center gap-2 text-sm">
          <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span>{message.content_text || t("locationShared")}</span>
        </div>
      );

    case "interactive": {
      // Three cases share content_type='interactive':
      //  - OUTBOUND with payload (composer / automation / Flow send after
      //    migration 035): render the buttons/list as they appear on the phone.
      //  - INBOUND tap (customer chose an option, sender_type='customer'):
      //    no payload; show the tapped option's title with a reply affordance
      //    so agents can tell it's a tap, not the customer typing.
      //  - OUTBOUND with NO payload (legacy bot/Flow sends from before
      //    migration 035 backfilled the column): show the body text plainly —
      //    it is our own message, NOT a customer tap.
      if (message.interactive_payload) {
        return <LocalizedInteractivePreview payload={message.interactive_payload} />;
      }
      if (message.sender_type === "customer") {
        return (
          <div className="flex flex-col gap-0.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              <CornerDownLeft className="h-3 w-3" />
              {t("buttonReply")}
            </span>
            <p className="whitespace-pre-wrap break-words text-sm">
              <LinkifyText
                text={message.content_text || t("interactiveReply")}
                isAgent={isAgent}
              />
            </p>
          </div>
        );
      }
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifyText
            text={message.content_text || t("interactiveReply")}
            isAgent={isAgent}
          />
        </p>
      );
    }

    default:
      return (
        <p className="whitespace-pre-wrap break-words text-sm">
          <LinkifyText
            text={message.content_text || t("unsupported")}
            isAgent={isAgent}
          />
        </p>
      );
  }
}

export function MessageBubble({
  message,
  template = null,
  templatePreview = false,
  reply,
  reactions,
  onToggleReaction,
  onOpenMedia,
}: MessageBubbleProps) {
  const t = useTranslations("Inbox.bubble");

  const isAgent = message.sender_type === "agent" || message.sender_type === "bot";
  const time = format(new Date(message.created_at), "HH:mm");
  const failure = isAgent ? failureReason(message) : null;
  // Meta stores stickers as images with a WebP MIME type.
  const isSticker = message.content_type === "image" &&
    message.media_type === "image/webp" && !message.content_text;
  const isInteractiveCard = message.content_type === "interactive" && !!message.interactive_payload;
  const isVisualMedia = message.content_type === "image" || message.content_type === "video";
  const compactTime = message.content_type === "text" && !message.ai_generated && !templatePreview;

  // Row alignment + width cap are owned by <MessageActions> so its hover
  // group matches the bubble's content area, not the full row.
  return (
    <div
      className={cn(
        "flex flex-col",
        isAgent ? "items-end" : "items-start",
      )}
    >
      <div
        className={cn(
          "relative min-w-0 max-w-full px-2.5 py-1.5 [overflow-wrap:anywhere]",
          templatePreview
            ? "w-fit max-w-[min(100%,18rem)] rounded-xl rounded-bl-sm bg-white text-[#17212a] shadow-[0_1px_2px_#12213026] before:pointer-events-none before:absolute before:-left-2 before:bottom-0 before:size-3 before:bg-white before:[clip-path:polygon(100%_0,100%_100%,0_100%)] [--primary-foreground:#17212a] [--chat-outgoing-meta:#475569] [--chat-outgoing-read:#0369a1] [--chat-outgoing-failed:#b91c1c]"
            : cn("rounded-lg shadow-[0_1px_1px_#00000018]", isAgent
                ? "rounded-tr-sm bg-[var(--chat-outgoing)] text-[var(--chat-outgoing-foreground)] [--primary-foreground:var(--chat-outgoing-foreground)]"
                : "rounded-tl-sm bg-muted text-foreground",
              isVisualMedia && "p-1 [&>div>p]:px-1.5 [&>div>p]:pt-1",
              isInteractiveCard && "w-72 max-w-full bg-card p-0 text-foreground [--primary-foreground:var(--foreground)] [--chat-outgoing-meta:var(--muted-foreground)] [&>div:last-child]:px-2.5 [&>div:last-child]:pb-1.5",
              isSticker && "bg-transparent p-0 shadow-none [--chat-outgoing-meta:var(--muted-foreground)]"),
        )}
      >
        {reply && (
          <ReplyQuote
            authorLabel={reply.authorLabel}
            preview={reply.preview}
            onPrimary={isAgent && !isInteractiveCard && !isSticker}
          />
        )}
        <MessageContent
          message={message}
          template={template}
          templatePreview={templatePreview}
          t={t}
          isAgent={isAgent}
          onOpenMedia={onOpenMedia}
          compactTime={compactTime}
        />
        <div
          className={cn(
            "mt-0.5 flex items-center justify-end gap-1",
            compactTime && "absolute bottom-1 right-2.5",
            isSticker && "ml-auto w-fit rounded-full bg-background/80 px-2 py-0.5",
          )}
        >
          {/* AI badge — only on replies the auto-reply bot generated
              (always outbound, so it sits on the primary fill). Lets
              agents tell an AI reply from their own / a Flow's at a
              glance. */}
          {message.ai_generated && (
            <span
              className="inline-flex items-center gap-0.5 rounded-full bg-primary-foreground/20 px-1.5 py-px text-[9px] font-semibold uppercase leading-none tracking-wide text-primary-foreground"
              title={t("aiBadgeTitle")}
            >
              <Sparkles className="h-2.5 w-2.5" />
              {t("aiBadge")}
            </span>
          )}
          <span
            className={cn(
              "text-[11px]",
              // Chat metadata has its own opaque color for each mode;
              // do not dilute small timestamps with text opacity.
              isAgent && !templatePreview ? "text-[var(--chat-outgoing-meta)]" : "text-muted-foreground",
            )}
          >
            {time}
          </span>
          {isAgent && <StatusIcon status={message.status} title={failure} />}
        </div>
      </div>
      {failure && (
        <p
          className="mt-0.5 px-1 text-[10px] leading-tight text-muted-foreground"
          title={failure}
        >
          {t("notDelivered")}: {failure}
        </p>
      )}
      {reactions && reactions.length > 0 && onToggleReaction && (
        <MessageReactions
          reactions={reactions}
          onToggle={onToggleReaction}
        />
      )}
    </div>
  );
}
