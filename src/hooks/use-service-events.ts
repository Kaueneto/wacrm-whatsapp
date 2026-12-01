'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import {
  mergeServiceEvents,
  type ServiceEvent,
} from '@/lib/inbox/service-events';

const PAGE = 200;
const EMPTY: ServiceEvent[] = [];
// No customer data or WhatsApp traffic: this reads the internal audit table.
export function useServiceEvents(
  conversationId: string | undefined,
  resyncToken: number
) {
  const [loaded, setLoaded] = useState<{
    conversationId: string;
    events: ServiceEvent[];
    hasOlder: boolean;
  } | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const active = useRef(conversationId);
  const cursor = useRef<{ conversationId: string; latest: number } | null>(
    null
  );
  useEffect(() => {
    active.current = conversationId;
  }, [conversationId]);
  useEffect(() => {
    if (!conversationId) return;
    const db = createClient(),
      controller = new AbortController();
    let busy = false;
    const refresh = async () => {
      if (busy || controller.signal.aborted) return;
      busy = true;
      try {
        const initial = cursor.current?.conversationId !== conversationId;
        let more = true;
        while (more && !controller.signal.aborted) {
          const after =
            cursor.current?.conversationId === conversationId
              ? cursor.current.latest
              : null;
          let query = db
            .from('conversation_service_events')
            .select('*')
            .eq('conversation_id', conversationId)
            .order('sequence', { ascending: after !== null })
            .limit(PAGE);
          if (after !== null) query = query.gt('sequence', after);
          const { data, error } = await query.abortSignal(controller.signal);
          if (controller.signal.aborted) return;
          if (error) throw error;
          const rows = (data ?? []) as ServiceEvent[];
          cursor.current = {
            conversationId,
            latest: Math.max(after ?? 0, ...rows.map((row) => row.sequence)),
          };
          setLoaded((previous) => ({
            conversationId,
            events: mergeServiceEvents(
              previous?.conversationId === conversationId
                ? previous.events
                : [],
              rows
            ),
            hasOlder:
              previous?.conversationId === conversationId
                ? previous.hasOlder
                : initial && rows.length === PAGE,
          }));
          // Drain updates by key rather than a moving offset: a reconnect may
          // contain more than one page, and immutable events must not be lost.
          more = after !== null && rows.length === PAGE;
        }
        setFailedFor(null);
      } catch {
        if (!controller.signal.aborted) setFailedFor(conversationId);
      } finally {
        busy = false;
      }
    };
    void refresh();
    const channel = db
      .channel(`service-events:${conversationId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_service_events',
          filter: `conversation_id=eq.${conversationId}`,
        },
        () => {
          void refresh();
        }
      )
      .subscribe();
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 10_000);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.clearInterval(poll);
      window.removeEventListener('focus', refresh);
      void db.removeChannel(channel);
    };
  }, [conversationId, resyncToken]);
  const events =
    loaded && loaded.conversationId === conversationId ? loaded.events : EMPTY;
  const oldest = events[0]?.sequence;
  const loadOlder = useCallback(
    async (beforeMerge?: () => void) => {
      if (!conversationId || oldest === undefined || loadingOlder) return;
      const requestedId = conversationId;
      setLoadingOlder(true);
      try {
        const { data, error } = await createClient()
          .from('conversation_service_events')
          .select('*')
          .eq('conversation_id', requestedId)
          .lt('sequence', oldest)
          .order('sequence', { ascending: false })
          .limit(PAGE);
        if (active.current !== requestedId) return;
        if (error) throw error;
        const rows = (data ?? []) as ServiceEvent[];
        if (rows.length) beforeMerge?.();
        setLoaded((previous) =>
          previous?.conversationId === requestedId
            ? {
                ...previous,
                events: mergeServiceEvents(previous.events, rows),
                hasOlder: rows.length === PAGE,
              }
            : previous
        );
        setFailedFor(null);
      } catch {
        if (active.current === requestedId) setFailedFor(requestedId);
      } finally {
        setLoadingOlder(false);
      }
    },
    [conversationId, oldest, loadingOlder]
  );
  return {
    events,
    failed: failedFor === conversationId,
    hasOlder:
      !!loaded && loaded.conversationId === conversationId && loaded.hasOlder,
    loadOlder,
    loadingOlder,
  };
}
