-- ============================================================
-- HARDENING KEAMANAN RPC SERVER & CEK STATUS RLS (SUPABASE SQL EDITOR)
-- File gabungan siap pakai: cukup copy-paste dan jalankan 1x di SQL Editor Supabase.
-- Mencakup:
--   1. Helper internal public._agm_require_session(p_allowed_roles)
--      -> Verifikasi header x-agm-token + agm_verify_session + role user
--   2. public.agm_proses_bayar_akumulasi (Superadmin, Admin Kantor, Admin Wilayah)
--   3. public.agm_proses_setor_kantor    (Superadmin, Admin Kantor)
--   4. public.agm_execute_undo_ops       (Superadmin, Admin Kantor)
-- ============================================================

CREATE OR REPLACE FUNCTION public._agm_require_session(
    p_allowed_roles text[] DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_headers jsonb;
    v_token text;
    v_check jsonb;
    v_role text;
BEGIN
    v_headers := COALESCE(NULLIF(current_setting('request.headers', true), ''), '{}')::jsonb;
    v_token := NULLIF(trim(COALESCE(v_headers->>'x-agm-token', '')), '');

    IF v_token IS NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'message', 'Akses ditolak: sesi login tidak ditemukan. Silakan login ulang.'
        );
    END IF;

    v_check := public.agm_verify_session(v_token);
    IF COALESCE((v_check->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN jsonb_build_object(
            'ok', false,
            'message', 'Akses ditolak: sesi login tidak valid atau telah berakhir.'
        );
    END IF;

    v_role := lower(COALESCE(v_check->'user'->>'role', ''));
    IF p_allowed_roles IS NOT NULL AND NOT (v_role = ANY(p_allowed_roles)) THEN
        RETURN jsonb_build_object(
            'ok', false,
            'message', 'Akses ditolak: role Anda tidak memiliki izin untuk aksi ini.'
        );
    END IF;

    RETURN v_check;
END;
$$;

REVOKE ALL ON FUNCTION public._agm_require_session(text[]) FROM PUBLIC, anon, authenticated;

-- 2. RPC Bayar Tagihan Akumulasi (Wajib Sesi Login: Superadmin, Admin Kantor, Admin Wilayah)
CREATE OR REPLACE FUNCTION public.agm_proses_bayar_akumulasi(
    p_customer_id text,
    p_pay_rows jsonb,
    p_trx_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_auth jsonb;
    v_cust_exists boolean;
    v_dup_period text;
BEGIN
    v_auth := public._agm_require_session(ARRAY['superadmin', 'admin_kantor', 'admin']);
    IF COALESCE((v_auth->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN v_auth;
    END IF;

    SELECT EXISTS(
        SELECT 1 FROM public.pelanggan WHERE id = p_customer_id FOR UPDATE
    ) INTO v_cust_exists;

    IF NOT v_cust_exists THEN
        RETURN jsonb_build_object(
            'ok', false,
            'message', 'Data pelanggan tidak ditemukan atau sudah dihapus.'
        );
    END IF;

    SELECT r.periode_bulan
    INTO v_dup_period
    FROM public.riwayat_bayar_pelanggan r
    WHERE r.pelanggan_id = p_customer_id
      AND lower(trim(r.periode_bulan)) IN (
          SELECT lower(trim(item->>'periode_bulan'))
          FROM jsonb_array_elements(COALESCE(p_pay_rows, '[]'::jsonb)) AS item
      )
    LIMIT 1;

    IF v_dup_period IS NOT NULL THEN
        RETURN jsonb_build_object(
            'ok', false,
            'message', format('Periode %s baru saja dibayar oleh admin lain.', v_dup_period)
        );
    END IF;

    IF jsonb_array_length(COALESCE(p_trx_rows, '[]'::jsonb)) > 0 THEN
        INSERT INTO public.transaksi (id, tanggal, jenis, kategori, nominal, keterangan, admin_id)
        SELECT
            x.id,
            x.tanggal::date,
            x.jenis,
            x.kategori,
            x.nominal,
            x.keterangan,
            x.admin_id
        FROM jsonb_to_recordset(p_trx_rows) AS x(
            id text,
            tanggal text,
            jenis text,
            kategori text,
            nominal numeric,
            keterangan text,
            admin_id text
        );
    END IF;

    IF jsonb_array_length(COALESCE(p_pay_rows, '[]'::jsonb)) > 0 THEN
        INSERT INTO public.riwayat_bayar_pelanggan (
            id, pelanggan_id, nama_pelanggan, tanggal_bayar, periode_bulan,
            nominal, paket, admin_id, nama_admin_klik_bayar, status_setor,
            waktu_wib, transaksi_id, nominal_plus_minus, catatan_plus_minus
        )
        SELECT
            x.id,
            x.pelanggan_id,
            x.nama_pelanggan,
            x.tanggal_bayar::date,
            x.periode_bulan,
            x.nominal,
            x.paket,
            x.admin_id,
            x.nama_admin_klik_bayar,
            x.status_setor,
            x.waktu_wib,
            x.transaksi_id,
            x.nominal_plus_minus,
            x.catatan_plus_minus
        FROM jsonb_to_recordset(p_pay_rows) AS x(
            id text,
            pelanggan_id text,
            nama_pelanggan text,
            tanggal_bayar text,
            periode_bulan text,
            nominal numeric,
            paket text,
            admin_id text,
            nama_admin_klik_bayar text,
            status_setor text,
            waktu_wib text,
            transaksi_id text,
            nominal_plus_minus numeric,
            catatan_plus_minus text
        );
    END IF;

    RETURN jsonb_build_object('ok', true);
END;
$$;

-- 3. RPC Setor Kantor (Wajib Sesi Login: Superadmin, Admin Kantor)
CREATE OR REPLACE FUNCTION public.agm_proses_setor_kantor(
    p_pay_ids text[],
    p_trx_rows jsonb DEFAULT '[]'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_auth jsonb;
    v_locked_count integer := 0;
    v_already_settled integer := 0;
BEGIN
    v_auth := public._agm_require_session(ARRAY['superadmin', 'admin_kantor']);
    IF COALESCE((v_auth->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN v_auth;
    END IF;

    IF COALESCE(array_length(p_pay_ids, 1), 0) > 0 THEN
        SELECT
            count(*),
            count(*) FILTER (
                WHERE COALESCE(trim(status_setor), '') <> ''
                  AND lower(status_setor) !~ '(belum|menunggu|pending)'
                  AND lower(status_setor) ~ '(sudah|langsung|setor\s*kantor|settled)'
            )
        INTO v_locked_count, v_already_settled
        FROM (
            SELECT status_setor
            FROM public.riwayat_bayar_pelanggan
            WHERE id = ANY(p_pay_ids)
            FOR UPDATE
        ) locked_rows;

        IF v_locked_count <> array_length(p_pay_ids, 1) OR v_already_settled > 0 THEN
            RETURN jsonb_build_object(
                'ok', false,
                'message', 'Sebagian atau seluruh tagihan baru saja disetor oleh admin lain. Silakan muat ulang.'
            );
        END IF;

        UPDATE public.riwayat_bayar_pelanggan
        SET status_setor = 'Sudah Setor Kantor'
        WHERE id = ANY(p_pay_ids);
    END IF;

    IF jsonb_array_length(COALESCE(p_trx_rows, '[]'::jsonb)) > 0 THEN
        INSERT INTO public.transaksi (id, tanggal, jenis, kategori, nominal, keterangan, admin_id)
        SELECT
            x.id,
            x.tanggal::date,
            x.jenis,
            x.kategori,
            x.nominal,
            x.keterangan,
            x.admin_id
        FROM jsonb_to_recordset(p_trx_rows) AS x(
            id text,
            tanggal text,
            jenis text,
            kategori text,
            nominal numeric,
            keterangan text,
            admin_id text
        );
    END IF;

    RETURN jsonb_build_object('ok', true);
END;
$$;

-- 4. RPC Undo Atomik (Wajib Sesi Login: Superadmin, Admin Kantor)
CREATE OR REPLACE FUNCTION public.agm_execute_undo_ops(
    p_ops jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_auth jsonb;
    v_op jsonb;
    v_action text;
    v_table text;
    v_pk text;
    v_id text;
    v_row jsonb;
    v_cols text;
    v_set_clause text;
    v_exists boolean;
    v_allowed_tables text[] := ARRAY[
        'provider',
        'paket',
        'user_admin',
        'kategori_transaksi',
        'pengaturan_aplikasi',
        'pelanggan',
        'transaksi',
        'riwayat_bayar_pelanggan',
        'prospek_psb',
        'maps_area',
        'riwayat'
    ];
BEGIN
    v_auth := public._agm_require_session(ARRAY['superadmin', 'admin_kantor']);
    IF COALESCE((v_auth->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN v_auth;
    END IF;

    IF p_ops IS NULL OR jsonb_typeof(p_ops) <> 'array' THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Payload operasi Undo tidak valid.');
    END IF;

    FOR v_op IN SELECT value FROM jsonb_array_elements(p_ops)
    LOOP
        v_action := COALESCE(v_op->>'action', '');
        v_table  := COALESCE(v_op->>'table', '');
        v_pk     := COALESCE(NULLIF(v_op->>'pk', ''), 'id');

        IF NOT (v_table = ANY(v_allowed_tables)) THEN
            RAISE EXCEPTION 'Tabel tidak diizinkan untuk Undo: %', v_table;
        END IF;

        IF v_pk NOT IN ('id', 'kunci') THEN
            RAISE EXCEPTION 'Primary key tidak valid: %', v_pk;
        END IF;

        IF v_action = 'delete' THEN
            v_id := v_op->>'id';
            IF v_id IS NULL OR v_id = '' THEN
                RAISE EXCEPTION 'ID hapus kosong pada tabel %', v_table;
            END IF;

            EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_table, v_pk)
            USING v_id;

        ELSIF v_action = 'upsert' THEN
            v_row := v_op->'row';
            IF v_row IS NULL OR jsonb_typeof(v_row) <> 'object' THEN
                RAISE EXCEPTION 'Row upsert tidak valid pada tabel %', v_table;
            END IF;

            IF v_table = 'user_admin' THEN
                v_id := v_row->>'id';
                SELECT EXISTS(SELECT 1 FROM public.user_admin WHERE id = v_id) INTO v_exists;
                IF v_exists THEN
                    IF COALESCE(v_row->>'pin', '') = '' THEN
                        v_row := v_row - 'pin';
                    END IF;
                ELSE
                    IF COALESCE(v_row->>'pin', '') = '' THEN
                        v_row := v_row || jsonb_build_object('pin', '1234');
                    END IF;
                END IF;
            END IF;

            SELECT
                string_agg(format('%I', c.column_name), ', '),
                string_agg(format('%I = EXCLUDED.%I', c.column_name, c.column_name), ', ')
            INTO v_cols, v_set_clause
            FROM information_schema.columns c
            WHERE c.table_schema = 'public'
              AND c.table_name = v_table
              AND v_row ? c.column_name;

            IF v_cols IS NULL OR v_cols = '' THEN
                RAISE EXCEPTION 'Tidak ada kolom valid untuk upsert pada tabel %', v_table;
            END IF;

            EXECUTE format(
                'INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT (%I) DO UPDATE SET %s',
                v_table, v_cols, v_cols, v_table, v_pk, v_set_clause
            ) USING v_row;
        ELSE
            RAISE EXCEPTION 'Aksi Undo tidak dikenal: %', v_action;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('ok', true);
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.agm_proses_bayar_akumulasi(text, jsonb, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_proses_setor_kantor(text[], jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_execute_undo_ops(jsonb) TO anon, authenticated;

-- ============================================================
-- PANDUAN CEK STATUS RLS TABEL (OPSIONAL — JALANKAN TERPISAH UNTUK AUDIT)
-- Pastikan semua tabel utama memiliki rowsecurity = true:
--
-- SELECT tablename, rowsecurity
-- FROM pg_tables
-- WHERE schemaname = 'public'
-- ORDER BY tablename;
-- ============================================================
