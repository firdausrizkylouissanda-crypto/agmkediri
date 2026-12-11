-- ============================================================
-- ATOMIC RPC UNTUK UNDO RIWAYAT (SUPABASE SQL EDITOR)
-- Jalankan skrip ini sekali di SQL Editor Supabase agar operasi
-- Undo (delete & upsert lintas tabel) berjalan 100% atomik di server
-- dan memverifikasi token sesi x-agm-token + role Superadmin/Admin Kantor.
-- Jika salah satu operasi gagal, seluruh perubahan otomatis di-rollback.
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

            -- Penanganan khusus user_admin agar kolom pin yang kosong tidak menimpa PIN lama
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

            -- Filter hanya kolom yang benar-benar ada di tabel target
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
    -- Error otomatis me-rollback seluruh transaksi dalam fungsi ini
    RETURN jsonb_build_object('ok', false, 'message', SQLERRM);
END;
$$;

GRANT EXECUTE ON FUNCTION public.agm_execute_undo_ops(jsonb) TO anon, authenticated;
