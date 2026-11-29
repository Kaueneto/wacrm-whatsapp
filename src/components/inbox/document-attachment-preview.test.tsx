import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import messages from '../../../messages/pt.json';
import { DocumentAttachmentPreview } from './document-attachment-preview';
import { MediaDocumentBubble } from './message-media';
import type { Message } from '@/types';

function render(children: React.ReactNode) {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale="pt"
      messages={messages}
      timeZone="America/Sao_Paulo"
    >
      {children}
    </NextIntlClientProvider>
  );
}
describe('document attachments', () => {
  it('shows a document queue, individual caption, cancellation and add-more controls', () => {
    const html = render(
      <DocumentAttachmentPreview
        items={[
          {
            id: 'one',
            file: new File(['one'], 'primeiro.txt', { type: 'text/plain' }),
            caption: 'Legenda do primeiro',
          },
          {
            id: 'two',
            file: new File(['two'], 'segundo.txt', { type: 'text/plain' }),
            caption: 'Legenda do segundo',
          },
        ]}
        busy={false}
        disabled={false}
        onAdd={() => {}}
        onCancel={() => {}}
        onRemove={() => {}}
        onCaption={() => {}}
        onSend={() => {}}
      />
    );
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Adicionar documentos');
    expect(html).toContain('Enviar 2 documentos');
    expect(html).toContain('Legenda do primeiro');
    expect(html).not.toContain('Legenda do segundo');
    expect(html).toContain('segundo.txt');
  });
  it('formats the agent signature under a separate PDF file card', () => {
    function Bubble() {
      const t = useTranslations('Inbox.bubble');
      return (
        <MediaDocumentBubble
          message={
            {
              id: 'one',
              conversation_id: 'conv',
              sender_type: 'agent',
              content_type: 'document',
              content_text: '*Kauê Cardoso*\n\nSegue seu documento',
              media_url: 'https://example.test/1700000000000-arquivo.pdf',
              created_at: '2026-11-28T12:00:00Z',
              status: 'sent',
            } as Message
          }
          t={t}
        />
      );
    }
    const html = render(<Bubble />);
    expect(html).toMatch(
      /<strong>(?:<span>)?Kauê Cardoso(?:<\/span>)?<\/strong>/
    );
    expect(html).not.toContain('*Kauê Cardoso*');
    expect(html).toContain('arquivo.pdf');
    expect(html).toContain('Segue seu documento');
    expect(html).toContain('h-28');
  });
});
