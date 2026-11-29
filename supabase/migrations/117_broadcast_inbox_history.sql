-- A delivery receipt belongs both to the campaign report and to the inbox.
-- Keep this in the same transaction as queue finalization/status replay.
CREATE OR REPLACE FUNCTION public.sync_broadcast_inbox_message(p_recipient uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r record;
  v_conversation uuid;
  v_message uuid;
  v_text text;
  v_at timestamptz;
  v_status text;
  v_key text;
  v_keys text[];
  v_index integer := 0;
BEGIN
  SELECT br.*, b.account_id, b.user_id, j.template_snapshot, j.header_media_url
  INTO r FROM public.broadcast_recipients br
  JOIN public.broadcasts b ON b.id = br.broadcast_id
  JOIN public.broadcast_jobs j ON j.broadcast_id = b.id AND j.account_id = b.account_id
  JOIN public.contacts c ON c.id = br.contact_id AND c.account_id = b.account_id
  WHERE br.id = p_recipient;
  IF NOT FOUND OR r.whatsapp_message_id IS NULL OR
    NOT (r.dispatch_state = 'accepted' OR r.accepted_at IS NOT NULL OR
         r.status IN ('sent', 'delivered', 'read', 'replied')) THEN RETURN NULL; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(r.account_id::text || r.contact_id::text, 117));
  INSERT INTO public.conversations(account_id, user_id, contact_id)
  VALUES(r.account_id, r.user_id, r.contact_id)
  ON CONFLICT (account_id, contact_id) DO NOTHING;
  SELECT id INTO v_conversation FROM public.conversations
  WHERE account_id = r.account_id AND contact_id = r.contact_id FOR UPDATE;

  v_text := coalesce(nullif(r.template_snapshot->>'body_text', ''),
                     '[Template: ' || coalesce(r.template_snapshot->>'name', '') || ']');
  SELECT array_agg(key ORDER BY CASE WHEN key ~ '^[0-9]+$' THEN key::numeric END, key)
  INTO v_keys FROM (
    SELECT DISTINCT match[1] AS key FROM regexp_matches(v_text, '\{\{([A-Za-z_][A-Za-z0-9_]*|[0-9]+)\}\}', 'g') AS match
  ) keys;
  FOREACH v_key IN ARRAY coalesce(v_keys, ARRAY[]::text[]) LOOP
    v_text := replace(v_text, '{{' || v_key || '}}', coalesce(r.template_params->>v_index, ''));
    v_index := v_index + 1;
  END LOOP;
  v_at := coalesce(r.accepted_at, r.sent_at, now());
  v_status := CASE WHEN r.status = 'read' OR r.read_at IS NOT NULL THEN 'read'
    WHEN r.status IN ('delivered', 'replied') THEN 'delivered'
    WHEN r.status = 'failed' THEN 'failed' ELSE 'sent' END;

  -- No template_cost_context: these deliveries are already counted as broadcasts.
  INSERT INTO public.messages(conversation_id, sender_type, sender_id, content_type,
    content_text, media_url, template_name, message_id, status, created_at)
  VALUES(v_conversation, 'agent', r.user_id, 'template', v_text, nullif(r.header_media_url, ''),
    r.template_snapshot->>'name', r.whatsapp_message_id, v_status, v_at)
  ON CONFLICT (conversation_id, message_id) DO UPDATE SET status =
    CASE WHEN public.messages.status = 'read' THEN 'read'
      WHEN public.messages.status = 'delivered' AND excluded.status IN ('sent','failed') THEN 'delivered'
      WHEN public.messages.status = 'failed' AND excluded.status = 'sent' THEN 'failed'
      ELSE excluded.status END
  RETURNING id INTO v_message;

  UPDATE public.conversations SET
    last_message_text = CASE WHEN last_message_at IS NULL OR v_at >= last_message_at THEN v_text ELSE last_message_text END,
    last_message_at = greatest(last_message_at, v_at)
  WHERE id = v_conversation;
  -- Do not reopen closed support, assign agents, increment unread or open the 24h window.
  RETURN v_message;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_broadcast_inbox_message(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_broadcast_inbox_message(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.on_broadcast_inbox_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.sync_broadcast_inbox_message(NEW.id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.on_broadcast_inbox_message() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS broadcast_inbox_history ON public.broadcast_recipients;
CREATE TRIGGER broadcast_inbox_history AFTER INSERT OR UPDATE OF dispatch_state,
  whatsapp_message_id, status, accepted_at, sent_at, read_at ON public.broadcast_recipients
FOR EACH ROW EXECUTE FUNCTION public.on_broadcast_inbox_message();
