-- ============================================================
-- TAMBAH KOLOM keterangan PADA TABEL provider (SUPABASE SQL EDITOR)
-- Jalankan skrip ini sekali di SQL Editor Supabase.
-- ============================================================

ALTER TABLE public.provider
ADD COLUMN IF NOT EXISTS keterangan text DEFAULT '';

-- Segarkan schema cache PostgREST agar kolom langsung terbaca oleh aplikasi
NOTIFY pgrst, 'reload schema';
