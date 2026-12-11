-- =====================================================================
-- OPTIMASI INDEX PERFORMA DATABASE AGM KEDIRI (SUPABASE POSTGRESQL)
-- Aman dijalankan berulang kali (IF NOT EXISTS) tanpa mengubah data.
-- Jalankan 1x di Supabase Dashboard -> SQL Editor.
-- =====================================================================

-- 1. Tabel riwayat: dipakai silent sync 30 detik & syncBeforeWrite (ORDER BY created_at DESC, id DESC LIMIT 1..5)
CREATE INDEX IF NOT EXISTS idx_riwayat_created_id_desc
    ON public.riwayat (created_at DESC, id DESC);

-- 2. Tabel transaksi: filter cutoff 14 bulan (tanggal >= ...) & sorting daftar pembukuan
CREATE INDEX IF NOT EXISTS idx_transaksi_tanggal_created_desc
    ON public.transaksi (tanggal DESC, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_transaksi_admin_id
    ON public.transaksi (admin_id);

-- 3. Tabel riwayat_bayar_pelanggan: filter cutoff + status belum setor & validasi RPC bayar per pelanggan
CREATE INDEX IF NOT EXISTS idx_riwayat_bayar_tgl_created_desc
    ON public.riwayat_bayar_pelanggan (tanggal_bayar DESC, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_riwayat_bayar_pelanggan_id
    ON public.riwayat_bayar_pelanggan (pelanggan_id);

CREATE INDEX IF NOT EXISTS idx_riwayat_bayar_status_setor
    ON public.riwayat_bayar_pelanggan (status_setor);

-- 4. Tabel pelanggan: sorting default nama_ktp & filter admin/status
CREATE INDEX IF NOT EXISTS idx_pelanggan_nama_ktp_id
    ON public.pelanggan (nama_ktp ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_pelanggan_admin_status
    ON public.pelanggan (admin_id, status);

-- 5. Tabel prospek_psb: sorting created_at, relasi pelanggan_id, & filter mitra/status
CREATE INDEX IF NOT EXISTS idx_prospek_psb_created_desc
    ON public.prospek_psb (created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_prospek_psb_pelanggan_id
    ON public.prospek_psb (pelanggan_id);

CREATE INDEX IF NOT EXISTS idx_prospek_psb_marketing_status
    ON public.prospek_psb (marketing_id, status_psb);

-- Segarkan statistik query planner PostgreSQL agar index langsung dipakai
ANALYZE public.riwayat;
ANALYZE public.transaksi;
ANALYZE public.riwayat_bayar_pelanggan;
ANALYZE public.pelanggan;
ANALYZE public.prospek_psb;
