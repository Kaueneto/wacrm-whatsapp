CREATE OR REPLACE FUNCTION public.is_team_assignee(target_team uuid, target_account uuid, target_user uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_account_member(target_account) AND current_setting('role', true) = 'authenticated' THEN RETURN false; END IF;
  PERFORM 1 FROM profiles p JOIN teams t ON t.account_id = p.account_id
    WHERE p.account_id = target_account AND p.user_id = target_user
      AND p.account_role IN ('owner','admin') AND t.id = target_team FOR SHARE OF p, t;
  IF FOUND THEN RETURN true; END IF;
  PERFORM 1 FROM team_members tm JOIN profiles p ON p.user_id = tm.user_id AND p.account_id = tm.account_id
    WHERE tm.team_id = target_team AND tm.account_id = target_account AND tm.user_id = target_user
      AND p.account_role IN ('owner','admin','supervisor','agent') FOR SHARE OF tm, p;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.protect_support_routing() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_teams uuid[];
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.account_id IS DISTINCT FROM OLD.account_id OR NEW.contact_id IS DISTINCT FROM OLD.contact_id) THEN
    IF current_user = 'authenticated' THEN
      RAISE EXCEPTION 'Não é permitido alterar a identidade do atendimento.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.team_id IS DISTINCT FROM OLD.team_id OR NEW.assigned_agent_id IS DISTINCT FROM OLD.assigned_agent_id THEN
    IF NEW.team_id IS NULL AND NEW.assigned_agent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM profiles WHERE account_id = NEW.account_id AND user_id = NEW.assigned_agent_id
        AND account_role IN ('owner','admin')
    ) THEN
      SELECT array_agg(team_id) INTO v_teams
      FROM team_members
      WHERE account_id = NEW.account_id AND user_id = NEW.assigned_agent_id;

      IF cardinality(v_teams) = 1 THEN
        NEW.team_id := v_teams[1];
      ELSIF cardinality(v_teams) > 1 AND current_user = 'authenticated' THEN
        RAISE EXCEPTION 'O responsável faz parte de várias equipes. Selecione a equipe de destino.' USING ERRCODE = '23514';
      END IF;
    END IF;

    IF current_user = 'authenticated' AND NOT is_account_member(NEW.account_id, 'admin') THEN
      IF TG_OP = 'INSERT' OR NOT can_supervise_team(OLD.account_id, OLD.team_id) OR NOT can_supervise_team(NEW.account_id, NEW.team_id) THEN
        RAISE EXCEPTION 'Somente um supervisor responsável ou administrador pode distribuir atendimentos.' USING ERRCODE = '42501';
      END IF;
    END IF;
    IF NEW.assigned_agent_id IS NOT NULL AND NEW.team_id IS NOT NULL THEN
      IF NOT is_team_assignee(NEW.team_id, NEW.account_id, NEW.assigned_agent_id) THEN RAISE EXCEPTION 'O responsável precisa fazer parte da equipe de destino.' USING ERRCODE = '23514'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_team_conversation(p_conversation_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_conversation conversations%ROWTYPE; v_user uuid := auth.uid();
BEGIN
  SELECT * INTO v_conversation FROM conversations WHERE id = p_conversation_id FOR UPDATE;
  IF NOT FOUND OR NOT v_conversation.team_queue_enabled OR NOT (is_account_member(v_conversation.account_id, 'admin') OR EXISTS (
    SELECT 1 FROM profiles p JOIN team_members tm ON tm.user_id = p.user_id AND tm.account_id = p.account_id
    WHERE p.user_id = v_user AND p.account_id = v_conversation.account_id AND p.account_role = 'agent'
      AND tm.team_id = v_conversation.team_id
  )) THEN
    RAISE EXCEPTION 'Atendimento não disponível na sua fila.' USING ERRCODE = '42501';
  END IF;
  IF v_conversation.assigned_agent_id IS NOT NULL OR v_conversation.status = 'closed' THEN
    RAISE EXCEPTION 'Este atendimento já foi assumido ou encerrado.' USING ERRCODE = 'P0001';
  END IF;
  UPDATE conversations SET assigned_agent_id = v_user, status = 'open', ai_autoreply_disabled = true
    WHERE id = p_conversation_id;
  RETURN v_user;
END;
$$;

ALTER TABLE public.notifications ADD COLUMN oversight_assignee_name text;

CREATE OR REPLACE FUNCTION public.notify_conversation_assigned()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_name text;
  v_actor_id uuid := coalesce(auth.uid(), nullif(current_setting('app.inbox_reply_actor', true), '')::uuid);
  v_actor_name text;
  v_origin text;
  v_assignee text;
BEGIN
  IF NEW.assigned_agent_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.assigned_agent_id IS NOT DISTINCT FROM OLD.assigned_agent_id THEN
      RETURN NEW;
    END IF;
  END IF;

  SELECT COALESCE(NULLIF(btrim(full_name), ''), NULLIF(btrim(email), ''), user_id::text)
  INTO v_assignee FROM profiles
  WHERE user_id = NEW.assigned_agent_id AND account_id = NEW.account_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(NULLIF(btrim(name), ''), NULLIF(btrim(phone), ''))
  INTO v_contact_name
  FROM contacts
  WHERE id = NEW.contact_id AND account_id = NEW.account_id;

  IF v_actor_id IS NOT NULL THEN
    v_origin := 'manual';
    SELECT NULLIF(btrim(full_name), '') INTO v_actor_name
    FROM profiles WHERE user_id = v_actor_id AND account_id = NEW.account_id;
  ELSIF current_setting('app.ai_assignment_conversation_id', true) = NEW.id::text THEN
    v_origin := 'ai';
  END IF;

  INSERT INTO notifications (
    account_id, user_id, type, conversation_id, contact_id, actor_user_id,
    assignment_origin, contact_name, actor_name, oversight_assignee_name, title, body
  )
  SELECT NEW.account_id, p.user_id, 'conversation_assigned', NEW.id, NEW.contact_id,
    v_actor_id, v_origin, v_contact_name, v_actor_name,
    CASE WHEN p.account_role IN ('owner','admin') THEN v_assignee END,
    'Conversation assigned', concat_ws(' → ', v_contact_name, v_assignee)
  FROM profiles p
  WHERE p.account_id = NEW.account_id AND (
    p.account_role IN ('owner','admin') OR
    (p.user_id = NEW.assigned_agent_id AND p.user_id IS DISTINCT FROM v_actor_id)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Failed to create assignment notification for conversation %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

-- Match the observed closure so delayed sends cannot claim a later attendance.
ALTER TABLE public.messages ADD COLUMN reopen_closed_at timestamptz;
CREATE FUNCTION public.reopen_on_inbox_reply() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  previous_actor text := coalesce(current_setting('app.inbox_reply_actor', true), '');
BEGIN
  IF current_user = 'authenticated' AND NEW.sender_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Remetente inválido.' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.inbox_reply_actor', NEW.sender_id::text, true);
  UPDATE conversations c SET status = 'open', assigned_agent_id = NEW.sender_id,
    ai_autoreply_disabled = true, ai_flow_context = null, ai_handoff_summary = null,
    ai_reply_count = 0
  WHERE c.id = NEW.conversation_id AND c.status = 'closed' AND c.closed_at = NEW.reopen_closed_at
    AND EXISTS (SELECT 1 FROM profiles p WHERE p.account_id = c.account_id
      AND p.user_id = NEW.sender_id AND p.account_role IN ('owner','admin','supervisor','agent'));
  PERFORM set_config('app.inbox_reply_actor', previous_actor, true);
  RETURN NEW;
END;
$$;
CREATE TRIGGER reopen_on_inbox_reply AFTER INSERT ON public.messages
FOR EACH ROW WHEN (NEW.reopen_closed_at IS NOT NULL AND NEW.sender_type = 'agent'
  AND NEW.sender_id IS NOT NULL AND NEW.status = 'sent')
EXECUTE FUNCTION public.reopen_on_inbox_reply();
