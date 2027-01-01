-- Reports are written only by the CloudBase function's service role.
CREATE TABLE public.folia_car_media_diagnostics (
    id uuid PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    report jsonb NOT NULL,
    CONSTRAINT report_object CHECK (jsonb_typeof(report) = 'object'),
    CONSTRAINT report_size CHECK (octet_length(report::text) <= 131072)
);

ALTER TABLE public.folia_car_media_diagnostics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.folia_car_media_diagnostics FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.folia_car_media_diagnostics TO service_role;
CREATE INDEX folia_car_media_diagnostics_created_at_idx
    ON public.folia_car_media_diagnostics (created_at DESC);

-- A trigger bounds writes without exposing a privileged RPC to clients.
CREATE FUNCTION public.limit_folia_car_media_diagnostics()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
    IF NOT pg_try_advisory_xact_lock(hashtextextended('folia_car_media_diagnostics', 0)) THEN
        RAISE EXCEPTION 'Diagnostic rate limit' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM public.folia_car_media_diagnostics
        WHERE created_at > now() - interval '1 minute') >= 60
        OR (SELECT count(*) FROM public.folia_car_media_diagnostics
            WHERE created_at > now() - interval '1 day') >= 1000 THEN
        RAISE EXCEPTION 'Diagnostic rate limit' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.limit_folia_car_media_diagnostics()
    FROM PUBLIC, anon, authenticated;
CREATE TRIGGER limit_folia_car_media_diagnostics
    BEFORE INSERT ON public.folia_car_media_diagnostics
    FOR EACH ROW EXECUTE FUNCTION public.limit_folia_car_media_diagnostics();
