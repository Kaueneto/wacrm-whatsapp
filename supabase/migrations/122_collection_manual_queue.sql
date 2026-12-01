-- Manual imports are durable jobs. Legacy scheduled imports remain compatible.
ALTER TABLE public.collection_sync_runs DROP CONSTRAINT collection_sync_runs_state_check;
ALTER TABLE public.collection_sync_runs ADD CONSTRAINT collection_sync_runs_state_check
  CHECK (state IN ('queued','running','succeeded','failed'));
ALTER TABLE public.collection_sync_runs
  ADD COLUMN origin text NOT NULL DEFAULT 'unrecorded' CHECK (origin IN ('unrecorded','manual')),
  ADD COLUMN phase text,
  ADD COLUMN attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  ADD COLUMN available_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN processing_started_at timestamptz,
  ADD COLUMN heartbeat_at timestamptz,
  ADD COLUMN last_progress_at timestamptz,
  ADD COLUMN prepared_contracts integer NOT NULL DEFAULT 0 CHECK (prepared_contracts >= 0),
  ADD COLUMN attempt_log jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(attempt_log)='array'),
  ADD COLUMN metrics jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metrics)='object');
-- Preserve the observed count of older interrupted runs before a worker cleans staging.
UPDATE public.collection_sync_runs r SET prepared_contracts=(
  SELECT count(*) FROM public.collection_sync_records s WHERE s.run_id=r.id
) WHERE r.state='running';
DROP INDEX public.one_collection_sync_running;
CREATE UNIQUE INDEX one_collection_sync_running ON public.collection_sync_runs(account_id)
  WHERE state IN ('queued','running');
CREATE INDEX collection_manual_queue ON public.collection_sync_runs(available_at,started_at)
  WHERE origin='manual' AND state IN ('queued','running');

CREATE FUNCTION public.queue_collection_sync(p_account uuid,p_revision text,p_settings_updated_at timestamptz,p_user uuid)
RETURNS public.collection_sync_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE job collection_sync_runs;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account::text,108));
  PERFORM 1 FROM collection_portfolio_settings WHERE account_id=p_account AND updated_at=p_settings_updated_at FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Configuração alterada antes de enfileirar a importação.'; END IF;
  PERFORM 1 FROM uau_connections WHERE account_id=p_account AND revision::text=p_revision FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conexão alterada antes de enfileirar a importação.'; END IF;
  WITH expired AS (
    UPDATE collection_sync_runs SET state='failed',finished_at=now(),error='Execução anterior interrompida: prazo expirado.'
      WHERE account_id=p_account AND origin<>'manual' AND state='running' AND expires_at<=now() RETURNING id
  ) DELETE FROM collection_sync_records WHERE run_id IN (SELECT id FROM expired);
  SELECT * INTO job FROM collection_sync_runs WHERE account_id=p_account AND state IN ('queued','running') FOR UPDATE;
  IF FOUND THEN
    IF job.origin='manual' AND job.source_revision=p_revision AND job.settings_updated_at=p_settings_updated_at THEN RETURN job; END IF;
    RAISE EXCEPTION 'Uma sincronização já está em andamento.';
  END IF;
  INSERT INTO collection_sync_runs(account_id,source_revision,settings_updated_at,requested_by,state,origin,phase)
    VALUES(p_account,p_revision,p_settings_updated_at,p_user,'queued','manual','queued') RETURNING * INTO job;
  RETURN job;
END; $$;

-- Keep scheduled/older callers from replacing a queued or recovering manual job.
CREATE OR REPLACE FUNCTION public.start_collection_sync(p_account uuid,p_revision text,p_settings_updated_at timestamptz,p_user uuid)
RETURNS public.collection_sync_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE result collection_sync_runs;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_account::text,108));
  WITH expired AS (
    UPDATE collection_sync_runs SET state='failed',finished_at=now(),error='Execução interrompida: tempo de processamento excedido.'
      WHERE account_id=p_account AND origin<>'manual' AND state='running' AND expires_at<=now() RETURNING id
  ) DELETE FROM collection_sync_records WHERE run_id IN (SELECT id FROM expired);
  IF EXISTS(SELECT 1 FROM collection_sync_runs WHERE account_id=p_account AND state IN ('queued','running')) THEN
    RAISE EXCEPTION 'Uma sincronização já está em andamento.';
  END IF;
  INSERT INTO collection_sync_runs(account_id,source_revision,settings_updated_at,requested_by,phase,attempts,processing_started_at)
    VALUES(p_account,p_revision,p_settings_updated_at,p_user,'validating',1,now()) RETURNING * INTO result;
  RETURN result;
END; $$;

CREATE FUNCTION public.claim_collection_sync()
RETURNS SETOF public.collection_sync_runs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE job collection_sync_runs;
BEGIN
  -- End exhausted/abandoned work instead of leaving a permanent "running" row.
  WITH expired AS (
    UPDATE collection_sync_runs SET state='failed',phase='failed',finished_at=now(),
      error='Importação interrompida: o processador não renovou o prazo. A carteira anterior foi preservada.'
    WHERE state='running' AND expires_at<=now() AND (origin<>'manual' OR attempts>=3)
    RETURNING id
  ) DELETE FROM collection_sync_records WHERE run_id IN (SELECT id FROM expired);
  SELECT * INTO job FROM collection_sync_runs
    WHERE origin='manual' AND attempts<3 AND
      ((state='queued' AND available_at<=now()) OR (state='running' AND expires_at<=now()))
    ORDER BY available_at,started_at FOR UPDATE SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  -- Restart a complete attempt, never combine financial dates across attempts.
  DELETE FROM collection_sync_records WHERE run_id=job.id;
  RETURN QUERY UPDATE collection_sync_runs SET state='running',phase='validating',
    attempts=attempts+1,lease_token=gen_random_uuid(),expires_at=now()+interval '2 minutes',
    heartbeat_at=now(),last_progress_at=now(),processing_started_at=now(),
    prepared_contracts=0,total_contracts=NULL,metrics='{}',finished_at=NULL,error=NULL
    WHERE id=job.id RETURNING *;
END; $$;

CREATE FUNCTION public.progress_collection_sync(p_run uuid,p_token uuid,p_phase text DEFAULT NULL,p_total integer DEFAULT NULL,p_metrics jsonb DEFAULT '{}')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF p_phase IS NOT NULL AND p_phase NOT IN ('validating','reading','discovering','reconciling','calculating','applying') THEN
    RAISE EXCEPTION 'Etapa de importação inválida.';
  END IF;
  IF p_total<0 OR jsonb_typeof(p_metrics) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Progresso inválido.'; END IF;
  UPDATE collection_sync_runs SET
    last_progress_at=CASE WHEN p_phase IS NOT NULL AND phase IS DISTINCT FROM p_phase OR p_total IS NOT NULL THEN now() ELSE last_progress_at END,
    phase=coalesce(p_phase,phase),total_contracts=coalesce(p_total,total_contracts),
    metrics=metrics||p_metrics,heartbeat_at=now(),
    expires_at=now()+CASE WHEN origin='manual' THEN interval '2 minutes' ELSE interval '20 minutes' END
    WHERE id=p_run AND lease_token=p_token AND state='running' AND expires_at>now();
  IF NOT FOUND THEN RAISE EXCEPTION 'A sincronização perdeu a validade.'; END IF;
  RETURN true;
END; $$;

CREATE FUNCTION public.stage_collection_sync(p_run uuid,p_token uuid,p_records jsonb,p_metrics jsonb DEFAULT '{}')
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE job collection_sync_runs; item jsonb; amount integer;
BEGIN
  SELECT * INTO job FROM collection_sync_runs WHERE id=p_run AND lease_token=p_token FOR UPDATE;
  IF NOT FOUND OR job.state<>'running' OR job.expires_at<=now() THEN RAISE EXCEPTION 'A sincronização perdeu a validade.'; END IF;
  IF jsonb_typeof(p_records) IS DISTINCT FROM 'array' OR jsonb_typeof(p_metrics) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Lote inválido.'; END IF;
  amount:=jsonb_array_length(p_records);
  IF amount<1 OR amount>25 THEN RAISE EXCEPTION 'Tamanho de lote inválido.'; END IF;
  IF job.total_contracts IS NULL OR job.prepared_contracts+amount>job.total_contracts THEN
    RAISE EXCEPTION 'O lote excede a quantidade de contratos prevista.';
  END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_records) LOOP
    IF jsonb_typeof(item->'data') IS DISTINCT FROM 'object' OR jsonb_typeof(item->'events') IS DISTINCT FROM 'array'
      OR coalesce(item->>'contract_key','')='' OR item->>'contract_key' IS DISTINCT FROM item->'data'->>'key' THEN
      RAISE EXCEPTION 'Registro de contrato inválido.';
    END IF;
    INSERT INTO collection_sync_records(account_id,run_id,contract_key,data,events)
      VALUES(job.account_id,job.id,item->>'contract_key',item->'data',item->'events');
  END LOOP;
  UPDATE collection_sync_runs SET prepared_contracts=prepared_contracts+amount,last_progress_at=now(),
    heartbeat_at=now(),metrics=metrics||p_metrics,
    expires_at=now()+CASE WHEN origin='manual' THEN interval '2 minutes' ELSE interval '20 minutes' END WHERE id=job.id;
  RETURN amount;
END; $$;

CREATE FUNCTION public.fail_collection_sync(p_run uuid,p_token uuid,p_error text,p_retryable boolean DEFAULT false,p_metrics jsonb DEFAULT '{}')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE job collection_sync_runs; result text;
BEGIN
  SELECT * INTO job FROM collection_sync_runs WHERE id=p_run AND lease_token=p_token AND state='running' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  result:=CASE WHEN job.origin='manual' AND p_retryable AND job.attempts<3 THEN 'queued' ELSE 'failed' END;
  UPDATE collection_sync_runs SET state=result,phase=CASE WHEN result='queued' THEN 'retrying' ELSE 'failed' END,
    error=left(p_error,2000),finished_at=CASE WHEN result='failed' THEN now() ELSE NULL END,
    available_at=now()+make_interval(secs=>30*greatest(job.attempts,1)),metrics=metrics||p_metrics WHERE id=job.id;
  DELETE FROM collection_sync_records WHERE run_id=job.id;
  RETURN result;
END; $$;

CREATE FUNCTION public.collection_sync_terminal_progress() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
  IF NEW.state='succeeded' AND OLD.state IS DISTINCT FROM NEW.state AND
    ((OLD.origin='manual' AND OLD.total_contracts IS NULL) OR
     (OLD.total_contracts IS NOT NULL AND NEW.total_contracts IS DISTINCT FROM OLD.total_contracts)) THEN
    RAISE EXCEPTION 'Retorno incompleto: a carteira anterior foi preservada.';
  END IF;
  IF OLD.state='running' AND OLD.attempts>0 AND
    (NEW.state IN ('queued','succeeded','failed') OR NEW.attempts>OLD.attempts) THEN
    NEW.attempt_log:=OLD.attempt_log||jsonb_build_array(jsonb_build_object(
      'attempt',OLD.attempts,'startedAt',OLD.processing_started_at,'finishedAt',now(),
      'state',CASE WHEN NEW.attempts>OLD.attempts OR (NEW.state='failed' AND OLD.expires_at<=now()) THEN 'interrupted'
        WHEN NEW.state='succeeded' THEN 'succeeded' ELSE 'failed' END,
      'phase',OLD.phase,'prepared',OLD.prepared_contracts,'metrics',CASE WHEN NEW.attempts>OLD.attempts THEN OLD.metrics ELSE NEW.metrics END,
      'error',CASE WHEN NEW.state='succeeded' THEN NULL WHEN NEW.attempts>OLD.attempts THEN
        'O processador deixou de renovar a reserva; uma nova tentativa foi iniciada.' ELSE NEW.error END));
  END IF;
  IF NEW.state IN ('succeeded','failed') AND OLD.state IS DISTINCT FROM NEW.state THEN
    NEW.phase:=CASE WHEN NEW.state='succeeded' THEN 'completed' ELSE 'failed' END;
    IF NEW.state='succeeded' THEN NEW.prepared_contracts:=coalesce(NEW.total_contracts,0); END IF;
    NEW.last_progress_at:=now();
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER collection_sync_terminal_progress BEFORE UPDATE ON public.collection_sync_runs
  FOR EACH ROW EXECUTE FUNCTION public.collection_sync_terminal_progress();

CREATE OR REPLACE FUNCTION public.claim_collection_schedule()
RETURNS SETOF public.collection_portfolio_settings LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target uuid; claimed collection_portfolio_settings;
BEGIN
  SELECT s.account_id INTO target FROM collection_portfolio_settings s
  WHERE s.setup->'schedule'->>'enabled'='true' AND s.schedule_next_at<=now()
    AND (s.schedule_lease_until IS NULL OR s.schedule_lease_until<=now())
    AND NOT EXISTS(SELECT 1 FROM collection_sync_runs r WHERE r.account_id=s.account_id AND
      (r.state='queued' OR r.state='running' AND (r.expires_at>now() OR r.origin='manual')))
  ORDER BY s.schedule_next_at FOR UPDATE OF s SKIP LOCKED LIMIT 1;
  IF target IS NULL THEN RETURN; END IF;
  UPDATE collection_portfolio_settings SET schedule_lease=gen_random_uuid(),schedule_lease_until=now()+interval '30 minutes'
    WHERE account_id=target RETURNING * INTO claimed;
  INSERT INTO collection_schedule_executions(id,account_id,scheduled_for,lease_until)
    VALUES(claimed.schedule_lease,claimed.account_id,claimed.schedule_next_at,claimed.schedule_lease_until);
  RETURN NEXT claimed;
END; $$;

CREATE OR REPLACE VIEW public.collection_sync_execution_history WITH (security_invoker=true) AS
SELECT e.id,e.account_id,'scheduled'::text AS origin,e.scheduled_for,e.started_at,
  coalesce(r.finished_at,e.finished_at) AS finished_at,
  CASE WHEN r.state IN ('succeeded','failed') THEN r.state
    WHEN e.state='running' AND e.lease_until<=now() AND (r.id IS NULL OR r.expires_at<=now()) THEN 'interrupted'
    ELSE e.state END AS state,
  coalesce(r.total_contracts,e.total_contracts) AS total_contracts,
  CASE WHEN r.state='succeeded' THEN NULL
    WHEN e.state='running' AND e.lease_until<=now() AND (r.id IS NULL OR r.expires_at<=now())
      THEN 'Execução interrompida: o processador não confirmou a conclusão no prazo.'
    ELSE coalesce(r.error,e.error) END AS error,e.sync_run_id,
  r.phase,coalesce(r.attempts,0) AS attempts,coalesce(r.attempt_log,'[]'::jsonb) AS attempt_log,
  coalesce(r.metrics,'{}'::jsonb) AS metrics,r.heartbeat_at,r.last_progress_at,coalesce(r.prepared_contracts,0) AS prepared_contracts
FROM public.collection_schedule_executions e LEFT JOIN public.collection_sync_runs r ON r.id=e.sync_run_id AND r.account_id=e.account_id
UNION ALL
SELECT r.id,r.account_id,r.origin,NULL::timestamptz,r.started_at,r.finished_at,
  CASE WHEN r.state='running' AND r.expires_at<=now() THEN 'interrupted' ELSE r.state END,r.total_contracts,
  CASE WHEN r.state='running' AND r.expires_at<=now() THEN 'Execução interrompida: o processador não confirmou a conclusão no prazo.' ELSE r.error END,r.id,
  r.phase,r.attempts,r.attempt_log,r.metrics,r.heartbeat_at,r.last_progress_at,r.prepared_contracts
FROM public.collection_sync_runs r
WHERE NOT EXISTS(SELECT 1 FROM public.collection_schedule_executions e WHERE e.sync_run_id=r.id AND e.account_id=r.account_id);

REVOKE ALL ON FUNCTION public.queue_collection_sync(uuid,text,timestamptz,uuid),public.claim_collection_sync(),
  public.progress_collection_sync(uuid,uuid,text,integer,jsonb),public.stage_collection_sync(uuid,uuid,jsonb,jsonb),
  public.fail_collection_sync(uuid,uuid,text,boolean,jsonb),public.collection_sync_terminal_progress() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_collection_sync(uuid,text,timestamptz,uuid),public.claim_collection_sync(),
  public.progress_collection_sync(uuid,uuid,text,integer,jsonb),public.stage_collection_sync(uuid,uuid,jsonb,jsonb),
  public.fail_collection_sync(uuid,uuid,text,boolean,jsonb) TO service_role;
