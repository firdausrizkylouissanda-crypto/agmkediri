-- =============================================================================
-- OTOMASI OPERASIONAL ARTHA GLOBAL MANDIRI (SUPABASE POSTGRES + PG_CRON)
-- Mencakup:
--   1. Hapus cron sisa `ai-agency-daily-morning-draft`
--   2. Trigger Database Webhook Telegram real-time untuk `public.crm_leads`
--   3. Pengingat otomatis CRM Lead & Prospek PSB mengendap >= 1 jam (tiap 15 menit)
--   4. Laporan Harian (20:00 WIB) & Bulanan (Tgl 1, 08:00 WIB) ke Telegram Owner
--   5. Auto-Housekeeping Database Mingguan (Minggu 02:30 WIB)
-- =============================================================================

-- 1. Bersihkan cron sisa AI agent promosi yang dibatalkan
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ai-agency-daily-morning-draft') THEN
        PERFORM cron.unschedule('ai-agency-daily-morning-draft');
    END IF;
END $$;

-- 2. Kolom penanda pengingat anti-spam (>= 1 jam) pada crm_leads & prospek_psb
ALTER TABLE public.crm_leads
    ADD COLUMN IF NOT EXISTS reminded_stale_at timestamptz DEFAULT NULL;

ALTER TABLE public.prospek_psb
    ADD COLUMN IF NOT EXISTS reminded_stale_at timestamptz DEFAULT NULL;

-- Tandai data historis (> 24 jam sebelum otomasi aktif) agar tidak memicu spam masal
UPDATE public.crm_leads
SET reminded_stale_at = now()
WHERE reminded_stale_at IS NULL
  AND created_at < now() - interval '24 hours';

UPDATE public.prospek_psb
SET reminded_stale_at = now()
WHERE reminded_stale_at IS NULL
  AND created_at < now() - interval '24 hours';

-- Partial indexes untuk query stale check & housekeeping agar sangat cepat
CREATE INDEX IF NOT EXISTS idx_crm_leads_stale_pending
    ON public.crm_leads (created_at)
    WHERE reminded_stale_at IS NULL AND status_lead IN ('Lead Baru', 'Waiting List');

CREATE INDEX IF NOT EXISTS idx_prospek_psb_stale_pending
    ON public.prospek_psb (created_at)
    WHERE reminded_stale_at IS NULL AND status_psb = 'Prospek';

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
    ON public.user_sessions (expires_at);

CREATE INDEX IF NOT EXISTS idx_riwayat_created_at
    ON public.riwayat (created_at);

-- 3. Schema privat untuk secret & helper cron (tidak terekspos ke PostgREST / anon)
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.automation_secrets (
    key text PRIMARY KEY,
    value text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE private.automation_secrets FROM PUBLIC, anon, authenticated;

INSERT INTO private.automation_secrets (key, value)
VALUES ('cron_secret', encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (key) DO NOTHING;

-- RPC verifikasi secret khusus service_role (dipanggil Edge Function agm-automation)
CREATE OR REPLACE FUNCTION public._agm_verify_automation_secret(p_secret text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, pg_catalog
AS $$
DECLARE
    v_expected text;
BEGIN
    SELECT value INTO v_expected
    FROM private.automation_secrets
    WHERE key = 'cron_secret';

    RETURN v_expected IS NOT NULL
       AND p_secret IS NOT NULL
       AND length(p_secret) >= 32
       AND v_expected = p_secret;
END;
$$;

REVOKE ALL ON FUNCTION public._agm_verify_automation_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._agm_verify_automation_secret(text) TO service_role;

-- Wrapper trigger HTTP dari pg_cron ke Edge Function agm-automation
CREATE OR REPLACE FUNCTION private.trigger_agm_automation(p_action text)
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = private, net, pg_catalog
AS $$
DECLARE
    v_secret text;
    v_req_id bigint;
BEGIN
    SELECT value INTO v_secret
    FROM private.automation_secrets
    WHERE key = 'cron_secret';

    SELECT net.http_post(
        url := 'https://evmxrqkbcrxbhvthkgdd.supabase.co/functions/v1/agm-automation',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-agm-cron-secret', COALESCE(v_secret, '')
        ),
        body := jsonb_build_object('action', p_action)
    ) INTO v_req_id;

    RETURN v_req_id;
END;
$$;
REVOKE ALL ON FUNCTION private.trigger_agm_automation(text) FROM PUBLIC, anon, authenticated;

-- 4. Fungsi Auto-Housekeeping Database Mingguan
CREATE OR REPLACE FUNCTION private.run_weekly_housekeeping()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_catalog
AS $$
DECLARE
    v_del_sessions int := 0;
    v_del_riwayat int := 0;
BEGIN
    DELETE FROM public.user_sessions
    WHERE expires_at < now() - interval '1 day';
    GET DIAGNOSTICS v_del_sessions = ROW_COUNT;

    DELETE FROM public.riwayat
    WHERE created_at < now() - interval '365 days';
    GET DIAGNOSTICS v_del_riwayat = ROW_COUNT;

    RETURN jsonb_build_object(
        'ok', true,
        'deleted_sessions', v_del_sessions,
        'deleted_riwayat', v_del_riwayat,
        'ran_at', now()
    );
END;
$$;
REVOKE ALL ON FUNCTION private.run_weekly_housekeeping() FROM PUBLIC, anon, authenticated;

-- 5. Database Webhook Trigger Telegram untuk CRM Lead Baru (`public.crm_leads`)
DROP TRIGGER IF EXISTS notify_crm_lead_telegram ON public.crm_leads;
CREATE TRIGGER notify_crm_lead_telegram
AFTER INSERT ON public.crm_leads
FOR EACH ROW
EXECUTE FUNCTION supabase_functions.http_request(
    'https://evmxrqkbcrxbhvthkgdd.supabase.co/functions/v1/notify-crm-lead',
    'POST',
    '{"Content-type":"application/json"}',
    '{}',
    '2000'
);

-- 6. Jadwalkan 4 pg_cron job secara idempoten
DO $$
DECLARE
    v_name text;
BEGIN
    FOREACH v_name IN ARRAY ARRAY[
        'agm-stale-followup-check',
        'agm-daily-telegram-digest',
        'agm-monthly-telegram-digest',
        'agm-weekly-housekeeping'
    ]
    LOOP
        IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = v_name) THEN
            PERFORM cron.unschedule(v_name);
        END IF;
    END LOOP;
END $$;

-- Tiap 15 menit: cek CRM Lead & Prospek PSB mengendap >= 1 jam
SELECT cron.schedule(
    'agm-stale-followup-check',
    '*/15 * * * *',
    $$SELECT private.trigger_agm_automation('stale_check');$$
);

-- Tiap hari 20:00 WIB (13:00 UTC): Laporan Harian Owner ke Telegram
SELECT cron.schedule(
    'agm-daily-telegram-digest',
    '0 13 * * *',
    $$SELECT private.trigger_agm_automation('daily_digest');$$
);

-- Tiap tanggal 1 pukul 08:00 WIB (01:00 UTC): Laporan Bulanan Owner ke Telegram
SELECT cron.schedule(
    'agm-monthly-telegram-digest',
    '0 1 1 * *',
    $$SELECT private.trigger_agm_automation('monthly_digest');$$
);

-- Tiap Minggu pukul 02:30 WIB (Sabtu 19:30 UTC): Bersihkan sesi kedaluwarsa & log > 1 tahun
SELECT cron.schedule(
    'agm-weekly-housekeeping',
    '30 19 * * 6',
    $$SELECT private.run_weekly_housekeeping();$$
);
