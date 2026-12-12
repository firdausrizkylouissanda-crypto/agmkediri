-- =============================================================================
-- NOTIFIKASI TELEGRAM PER-ADMIN & ADMIN UTAMA (PSB + CRM LEAD + FOLLOW-UP 1 JAM)
-- =============================================================================

-- 1. Tambah kolom telegram_chat_id pada public.user_admin
ALTER TABLE public.user_admin
    ADD COLUMN IF NOT EXISTS telegram_chat_id text NOT NULL DEFAULT '';

-- Index parsial agar lookup penerima notif per role sangat cepat
CREATE INDEX IF NOT EXISTS idx_user_admin_telegram_role
    ON public.user_admin (role)
    WHERE telegram_chat_id <> '';

-- 2. Trigger Database Webhook untuk notif PSB baru ke Admin Utama (`public.prospek_psb`)
DROP TRIGGER IF EXISTS notify_psb_telegram ON public.prospek_psb;
CREATE TRIGGER notify_psb_telegram
AFTER INSERT ON public.prospek_psb
FOR EACH ROW
EXECUTE FUNCTION supabase_functions.http_request(
    'https://evmxrqkbcrxbhvthkgdd.supabase.co/functions/v1/notify-psb',
    'POST',
    '{"Content-type":"application/json"}',
    '{}',
    '2000'
);
