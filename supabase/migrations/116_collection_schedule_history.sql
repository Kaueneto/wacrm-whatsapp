-- Persist every scheduled attempt atomically with its claim, including preflight failures.
CREATE TABLE public.collection_schedule_executions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  scheduled_for timestamptz NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz NOT NULL,
  finished_at timestamptz,
  state text NOT NULL DEFAULT 'running' CHECK (state IN ('running','succeeded','failed','skipped')),
  sync_run_id uuid REFERENCES public.collection_sync_runs(id) ON DELETE SET NULL,
  total_contracts integer,
  error text
);
CREATE INDEX collection_schedule_history ON public.collection_schedule_executions(account_id,started_at DESC,id DESC);
CREATE UNIQUE INDEX collection_schedule_run ON public.collection_schedule_executions(sync_run_id) WHERE sync_run_id IS NOT NULL;
ALTER TABLE public.collection_schedule_executions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.collection_schedule_executions TO authenticated;
GRANT ALL ON public.collection_schedule_executions TO service_role;
CREATE POLICY collection_schedule_history_admin ON public.collection_schedule_executions
  FOR SELECT TO authenticated USING (is_account_member(account_id,'admin'));

CREATE OR REPLACE FUNCTION public.claim_collection_schedule()
RETURNS SETOF public.collection_portfolio_settings
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target uuid; claimed public.collection_portfolio_settings;
BEGIN
  SELECT s.account_id INTO target FROM collection_portfolio_settings s
  WHERE s.setup->'schedule'->>'enabled' = 'true'
    AND s.schedule_next_at <= now()
    AND (s.schedule_lease_until IS NULL OR s.schedule_lease_until <= now())
    AND NOT EXISTS (SELECT 1 FROM collection_sync_runs r
      WHERE r.account_id=s.account_id AND r.state='running' AND r.expires_at>now())
  ORDER BY s.schedule_next_at FOR UPDATE OF s SKIP LOCKED LIMIT 1;
  IF target IS NULL THEN RETURN; END IF;
  UPDATE collection_portfolio_settings SET schedule_lease=gen_random_uuid(),
    schedule_lease_until=now()+interval '30 minutes'
    WHERE account_id=target RETURNING * INTO claimed;
  INSERT INTO collection_schedule_executions(id,account_id,scheduled_for,lease_until)
    VALUES(claimed.schedule_lease,claimed.account_id,claimed.schedule_next_at,claimed.schedule_lease_until);
  RETURN NEXT claimed;
END; $$;
REVOKE ALL ON FUNCTION public.claim_collection_schedule() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_collection_schedule() TO service_role;

-- Read with the caller's RLS, never with the view owner's permissions.
-- Earlier imports have no trustworthy origin marker, so keep that explicit.
CREATE VIEW public.collection_sync_execution_history WITH (security_invoker=true) AS
SELECT e.id,e.account_id,'scheduled'::text AS origin,e.scheduled_for,e.started_at,
  coalesce(r.finished_at,e.finished_at) AS finished_at,
  CASE WHEN r.state IN ('succeeded','failed') THEN r.state
    WHEN e.state='running' AND e.lease_until<=now() AND (r.id IS NULL OR r.expires_at<=now()) THEN 'interrupted'
    ELSE e.state END AS state,
  coalesce(r.total_contracts,e.total_contracts) AS total_contracts,
  CASE WHEN r.state='succeeded' THEN NULL
    WHEN e.state='running' AND e.lease_until<=now() AND (r.id IS NULL OR r.expires_at<=now())
      THEN 'Execução interrompida: o processador não confirmou a conclusão no prazo.'
    ELSE coalesce(r.error,e.error) END AS error,
  e.sync_run_id
FROM public.collection_schedule_executions e
LEFT JOIN public.collection_sync_runs r ON r.id=e.sync_run_id AND r.account_id=e.account_id
UNION ALL
SELECT r.id,r.account_id,'unrecorded'::text,NULL::timestamptz,r.started_at,r.finished_at,
  CASE WHEN r.state='running' AND r.expires_at<=now() THEN 'interrupted' ELSE r.state END,
  r.total_contracts,
  CASE WHEN r.state='running' AND r.expires_at<=now()
    THEN 'Execução interrompida: o processador não confirmou a conclusão no prazo.' ELSE r.error END,
  r.id
FROM public.collection_sync_runs r
WHERE NOT EXISTS (SELECT 1 FROM public.collection_schedule_executions e WHERE e.sync_run_id=r.id AND e.account_id=r.account_id);
GRANT SELECT ON public.collection_sync_execution_history TO authenticated,service_role;
