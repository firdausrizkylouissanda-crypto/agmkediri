-- ============================================================
-- TAMBAH KOLOM komisi_bulanan PADA TABEL provider (SUPABASE SQL EDITOR)
-- Jalankan skrip ini sekali di SQL Editor Supabase.
-- ============================================================

ALTER TABLE public.provider
ADD COLUMN IF NOT EXISTS komisi_bulanan boolean DEFAULT true;

-- Segarkan schema cache PostgREST agar kolom langsung terbaca oleh aplikasi
NOTIFY pgrst, 'reload schema';
