'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';

export function BrevoSettings() {
  const [form, setForm] = useState({
    senderEmail: '',
    senderName: '',
    apiKey: '',
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [feedback, setFeedback] = useState<{
    error?: string;
    message?: string;
  }>({});
  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/integrations/brevo', {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        return data;
      })
      .then((data) => {
        if (!controller.signal.aborted && data.connection) {
          setConfigured(true);
          setForm({ ...data.connection, apiKey: '' });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setFeedback({
            error: 'Não foi possível carregar a integração de e-mail.',
          });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFeedback({});
    try {
      const response = await fetch('/api/integrations/brevo', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || 'Não foi possível salvar.');
      setConfigured(true);
      setForm((current) => ({ ...current, apiKey: '' }));
      setFeedback({
        message:
          'Remetente verificado e integração salva. Nenhum e-mail de teste foi enviado.',
      });
    } catch (error) {
      setFeedback({
        error:
          error instanceof Error ? error.message : 'Não foi possível salvar.',
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="max-w-3xl">
      <CardContent>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold">E-mail · Brevo</h3>
          <span className="text-muted-foreground text-xs">
            {loading
              ? 'Carregando…'
              : configured
                ? 'Conexão cadastrada'
                : 'Aguardando configuração'}
          </span>
        </div>
        <p className="text-muted-foreground mb-4 text-sm">
          Envie e-mails pelos fluxos, incluindo documentos recebidos no
          WhatsApp. Use um remetente verificado no Brevo. Para testes, pode ser
          um Gmail verificado; para produção, use um domínio próprio
          autenticado.
        </p>
        {feedback.error && (
          <p
            role="alert"
            className="text-destructive border-destructive/30 mb-4 rounded-md border p-3 text-sm"
          >
            {feedback.error}
          </p>
        )}
        <form className="space-y-4" onSubmit={save}>
          <fieldset
            disabled={loading || busy}
            className="space-y-4 disabled:opacity-60"
          >
            <label className="block space-y-1.5">
              <span>Chave de API do Brevo</span>
              <Input
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                required={!configured}
                placeholder={
                  configured
                    ? 'Deixe vazio para manter a chave atual'
                    : 'Chave criada em SMTP e API → Chaves de API'
                }
                onChange={(event) =>
                  setForm({ ...form, apiKey: event.target.value })
                }
              />
            </label>
            <label className="block space-y-1.5">
              <span>Nome do remetente</span>
              <Input
                required
                maxLength={100}
                value={form.senderName}
                onChange={(event) =>
                  setForm({ ...form, senderName: event.target.value })
                }
              />
            </label>
            <label className="block space-y-1.5">
              <span>E-mail do remetente</span>
              <Input
                required
                type="email"
                value={form.senderEmail}
                onChange={(event) =>
                  setForm({ ...form, senderEmail: event.target.value })
                }
              />
            </label>
            <Button type="submit">
              {busy ? 'Verificando…' : 'Verificar remetente e salvar'}
            </Button>
          </fieldset>
          {feedback.message && (
            <p role="status" className="text-sm">
              {feedback.message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
