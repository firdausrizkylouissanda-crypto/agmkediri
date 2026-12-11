-- ============================================================
-- NORMALISASI FORMAT HURUF DATA LAMA (SEKALI JALAN)
-- Jalankan skrip ini sekali di SQL Editor Supabase untuk merapikan:
--   1. Nama (Pelanggan, Prospek PSB, Admin, Riwayat Bayar) -> HURUF KAPITAL
--   2. Alamat / Wilayah -> Huruf Awal Kapital Tiap Kata (RT/RW tetap kapital)
--   3. Username Login Admin -> huruf kecil
-- ============================================================

BEGIN;

-- 1. Tabel pelanggan
UPDATE public.pelanggan
SET
    nama_ktp = upper(trim(nama_ktp)),
    alamat = CASE
        WHEN COALESCE(trim(alamat), '') = '' THEN alamat
        ELSE regexp_replace(
            regexp_replace(initcap(trim(alamat)), '\yRt\y', 'RT', 'g'),
            '\yRw\y', 'RW', 'g'
        )
    END
WHERE COALESCE(trim(nama_ktp), '') <> ''
   OR COALESCE(trim(alamat), '') <> '';

-- 2. Tabel prospek_psb
UPDATE public.prospek_psb
SET
    nama_calon = upper(trim(nama_calon)),
    alamat = CASE
        WHEN COALESCE(trim(alamat), '') = '' THEN alamat
        ELSE regexp_replace(
            regexp_replace(initcap(trim(alamat)), '\yRt\y', 'RT', 'g'),
            '\yRw\y', 'RW', 'g'
        )
    END
WHERE COALESCE(trim(nama_calon), '') <> ''
   OR COALESCE(trim(alamat), '') <> '';

-- 3. Tabel user_admin
UPDATE public.user_admin
SET
    nama_lengkap = upper(trim(nama_lengkap)),
    username = lower(trim(username)),
    wilayah = CASE
        WHEN COALESCE(trim(wilayah), '') = '' THEN wilayah
        ELSE regexp_replace(
            regexp_replace(initcap(trim(wilayah)), '\yRt\y', 'RT', 'g'),
            '\yRw\y', 'RW', 'g'
        )
    END
WHERE COALESCE(trim(nama_lengkap), '') <> ''
   OR COALESCE(trim(username), '') <> ''
   OR COALESCE(trim(wilayah), '') <> '';

-- 4. Tabel riwayat_bayar_pelanggan (sinkron nama pelanggan & admin pembayar)
UPDATE public.riwayat_bayar_pelanggan
SET
    nama_pelanggan = CASE
        WHEN COALESCE(trim(nama_pelanggan), '') = '' THEN nama_pelanggan
        ELSE upper(trim(nama_pelanggan))
    END,
    nama_admin_klik_bayar = CASE
        WHEN COALESCE(trim(nama_admin_klik_bayar), '') = '' THEN nama_admin_klik_bayar
        ELSE upper(trim(nama_admin_klik_bayar))
    END
WHERE COALESCE(trim(nama_pelanggan), '') <> ''
   OR COALESCE(trim(nama_admin_klik_bayar), '') <> '';

COMMIT;
