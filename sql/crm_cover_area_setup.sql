-- ============================================================
-- SETUP HALAMAN CEK JANGKAUAN + MASTER COVER AREA + CRM LEAD
-- File idempotent: aman dijalankan berulang kali di Supabase SQL Editor.
-- Mencakup:
--   1. Helper _agm_normalize_wa, _agm_session_user, _agm_require_session
--   2. Tabel public.cover_area_wilayah + Index + RLS
--   3. Tabel public.crm_leads + Index + RLS
--   4. Public & Authenticated RPC:
--      - agm_public_get_cek_init(p_ref)
--      - agm_public_submit_crm_lead(...)
--      - agm_public_select_lead_paket(...)
--      - agm_claim_crm_lead_to_psb(...)
-- ============================================================

-- 1. Helper Normalisasi Nomor WA ke format 628...
CREATE OR REPLACE FUNCTION public._agm_normalize_wa(p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_digits text;
BEGIN
    v_digits := regexp_replace(COALESCE(p_raw, ''), '\D', '', 'g');
    IF v_digits = '' THEN
        RETURN '';
    END IF;
    IF left(v_digits, 1) = '0' THEN
        RETURN '62' || substr(v_digits, 2);
    END IF;
    IF left(v_digits, 1) = '8' THEN
        RETURN '62' || v_digits;
    END IF;
    RETURN v_digits;
END;
$$;

-- 2. Helper Session User dari header x-agm-token (untuk RLS & RPC)
CREATE OR REPLACE FUNCTION public._agm_session_user()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_headers jsonb;
    v_token text;
    v_check jsonb;
BEGIN
    v_headers := COALESCE(NULLIF(current_setting('request.headers', true), ''), '{}')::jsonb;
    v_token := NULLIF(trim(COALESCE(v_headers->>'x-agm-token', '')), '');
    IF v_token IS NULL THEN
        RETURN NULL;
    END IF;

    v_check := public.agm_verify_session(v_token);
    IF COALESCE((v_check->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN NULL;
    END IF;

    RETURN v_check->'user';
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

GRANT EXECUTE ON FUNCTION public._agm_session_user() TO anon, authenticated;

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

-- 3. Tabel Cover Area Wilayah per Provider & Paket
CREATE TABLE IF NOT EXISTS public.cover_area_wilayah (
    id text PRIMARY KEY,
    kabupaten text NOT NULL DEFAULT 'Kediri',
    kecamatan text NOT NULL,
    desa text NOT NULL,
    status text NOT NULL DEFAULT 'Aktif',
    provider_paket_map jsonb NOT NULL DEFAULT '[]'::jsonb,
    catatan text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cover_area_kec_desa
    ON public.cover_area_wilayah (lower(kecamatan), lower(desa));
CREATE INDEX IF NOT EXISTS idx_cover_area_status
    ON public.cover_area_wilayah (status);

ALTER TABLE public.cover_area_wilayah ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS cover_area_select_auth ON public.cover_area_wilayah;
CREATE POLICY cover_area_select_auth ON public.cover_area_wilayah
    FOR SELECT TO anon, authenticated
    USING (public._agm_session_user() IS NOT NULL);

DROP POLICY IF EXISTS cover_area_write_exec ON public.cover_area_wilayah;
CREATE POLICY cover_area_write_exec ON public.cover_area_wilayah
    FOR ALL TO anon, authenticated
    USING (lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor'))
    WITH CHECK (lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor'));

-- 4. Tabel Database CRM Lead
CREATE TABLE IF NOT EXISTS public.crm_leads (
    id text PRIMARY KEY,
    admin_id text NOT NULL,
    ref_code text DEFAULT '',
    nama_calon text NOT NULL,
    nomor_wa text NOT NULL,
    nomor_wa_norm text NOT NULL,
    kabupaten text DEFAULT 'Kediri',
    kecamatan text DEFAULT '',
    desa text DEFAULT '',
    alamat_detail text DEFAULT '',
    sharelok text DEFAULT '',
    cover_area_id text NULL,
    status_cover text NOT NULL DEFAULT 'Belum Tercover',
    provider_tersedia jsonb NOT NULL DEFAULT '[]'::jsonb,
    provider_minat_id text NULL,
    paket_minat_id text NULL,
    paket_minat_label text DEFAULT '',
    status_lead text NOT NULL DEFAULT 'Lead Baru',
    prospek_id text NULL,
    claimed_by_admin_id text NULL,
    claimed_by_admin_name text DEFAULT '',
    catatan text DEFAULT '',
    waktu_wib text DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    converted_at timestamptz NULL
);

CREATE INDEX IF NOT EXISTS idx_crm_leads_admin_created
    ON public.crm_leads (admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_leads_wa_norm
    ON public.crm_leads (nomor_wa_norm);
CREATE INDEX IF NOT EXISTS idx_crm_leads_status
    ON public.crm_leads (status_lead);
CREATE INDEX IF NOT EXISTS idx_crm_leads_area
    ON public.crm_leads (lower(kecamatan), lower(desa));

ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_leads_select_scoped ON public.crm_leads;
CREATE POLICY crm_leads_select_scoped ON public.crm_leads
    FOR SELECT TO anon, authenticated
    USING (
        public._agm_session_user() IS NOT NULL
        AND (
            lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor', 'admin_utama')
            OR admin_id = (public._agm_session_user()->>'id')
        )
    );

DROP POLICY IF EXISTS crm_leads_update_scoped ON public.crm_leads;
CREATE POLICY crm_leads_update_scoped ON public.crm_leads
    FOR UPDATE TO anon, authenticated
    USING (
        public._agm_session_user() IS NOT NULL
        AND (
            lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor')
            OR admin_id = (public._agm_session_user()->>'id')
        )
    )
    WITH CHECK (
        public._agm_session_user() IS NOT NULL
        AND (
            lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor')
            OR admin_id = (public._agm_session_user()->>'id')
        )
    );

DROP POLICY IF EXISTS crm_leads_insert_exec ON public.crm_leads;
CREATE POLICY crm_leads_insert_exec ON public.crm_leads
    FOR INSERT TO anon, authenticated
    WITH CHECK (lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor'));

DROP POLICY IF EXISTS crm_leads_delete_exec ON public.crm_leads;
CREATE POLICY crm_leads_delete_exec ON public.crm_leads
    FOR DELETE TO anon, authenticated
    USING (lower(COALESCE(public._agm_session_user()->>'role', '')) IN ('superadmin', 'admin_kantor'));

-- 5. Public RPC: Init data halaman Cek Jangkauan (Tanpa bocorkan harga/provider sebelum WA diinput)
CREATE OR REPLACE FUNCTION public.agm_public_get_cek_init(p_ref text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ref_clean text;
    v_admin record;
    v_is_default boolean := false;
    v_wa_cfg jsonb := '{}'::jsonb;
    v_areas jsonb := '[]'::jsonb;
BEGIN
    v_ref_clean := NULLIF(trim(COALESCE(p_ref, '')), '');

    IF v_ref_clean IS NOT NULL THEN
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        WHERE lower(trim(username)) = lower(v_ref_clean)
           OR id = v_ref_clean
        ORDER BY CASE WHEN lower(trim(username)) = lower(v_ref_clean) THEN 0 ELSE 1 END
        LIMIT 1;
    END IF;

    IF v_admin.id IS NULL THEN
        v_is_default := true;
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        WHERE lower(role) = 'superadmin'
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF v_admin.id IS NULL THEN
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    SELECT COALESCE(nilai, '{}'::jsonb)
    INTO v_wa_cfg
    FROM public.pengaturan_aplikasi
    WHERE kunci = 'WA_INVOICE_CONFIG'
    LIMIT 1;

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'kabupaten', a.kabupaten,
        'kecamatan', a.kecamatan,
        'desa', a.desa,
        'status', a.status
    ) ORDER BY lower(a.kabupaten), lower(a.kecamatan), lower(a.desa)), '[]'::jsonb)
    INTO v_areas
    FROM public.cover_area_wilayah a
    WHERE a.status IN ('Aktif', 'Segera Hadir');

    RETURN jsonb_build_object(
        'ok', true,
        'company', jsonb_build_object(
            'name', COALESCE(NULLIF(v_wa_cfg->>'invCompany', ''), 'ARTHA GLOBAL MANDIRI'),
            'tagline', COALESCE(NULLIF(v_wa_cfg->>'invTagline', ''), 'Layanan Internet WiFi Fiber Optik'),
            'address', COALESCE(NULLIF(v_wa_cfg->>'invAddress', ''), 'Kediri, Jawa Timur'),
            'footer', COALESCE(NULLIF(v_wa_cfg->>'invFooter', ''), '')
        ),
        'admin', jsonb_build_object(
            'id', COALESCE(v_admin.id, ''),
            'nama_lengkap', COALESCE(v_admin.nama_lengkap, 'Admin Pusat AGM Kediri'),
            'username', COALESCE(v_admin.username, ''),
            'wilayah', COALESCE(v_admin.wilayah, 'Kediri'),
            'nomor_wa', COALESCE(v_admin.nomor_wa, ''),
            'is_default_office', v_is_default
        ),
        'areas', v_areas
    );
END;
$$;

-- 6. Public RPC: Submit Nama + WA + Lokasi -> Simpan ke crm_leads & Kembalikan Provider + Paket
CREATE OR REPLACE FUNCTION public.agm_public_submit_crm_lead(
    p_ref text DEFAULT NULL,
    p_nama text DEFAULT '',
    p_nomor_wa text DEFAULT '',
    p_cover_area_id text DEFAULT NULL,
    p_kecamatan text DEFAULT '',
    p_desa text DEFAULT '',
    p_alamat_detail text DEFAULT '',
    p_sharelok text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_nama text;
    v_wa_raw text;
    v_wa_norm text;
    v_kec text;
    v_desa text;
    v_kab text := 'Kediri';
    v_alamat text;
    v_sharelok text;
    v_ref_clean text;
    v_admin record;
    v_area record;
    v_providers jsonb := '[]'::jsonb;
    v_map_item jsonb;
    v_prov record;
    v_pkgs jsonb;
    v_all_pkg boolean;
    v_pkg_ids text[];
    v_status_cover text := 'Belum Tercover';
    v_status_lead text := 'Waiting List';
    v_area_label text := '';
    v_area_note text := '';
    v_cover_area_id text := NULL;
    v_existing_lead_id text := NULL;
    v_existing_psb record;
    v_claimed_id text := NULL;
    v_claimed_name text := '';
    v_prospek_id text := NULL;
    v_lead_id text;
    v_waktu_wib text;
    v_wa_cfg jsonb := '{}'::jsonb;
BEGIN
    v_nama := upper(trim(COALESCE(p_nama, '')));
    v_wa_raw := trim(COALESCE(p_nomor_wa, ''));
    v_wa_norm := public._agm_normalize_wa(v_wa_raw);
    v_kec := initcap(trim(COALESCE(p_kecamatan, '')));
    v_desa := initcap(trim(COALESCE(p_desa, '')));
    v_alamat := trim(COALESCE(p_alamat_detail, ''));
    v_sharelok := trim(COALESCE(p_sharelok, ''));
    v_ref_clean := trim(COALESCE(p_ref, ''));

    IF length(v_nama) < 2 THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Nama lengkap minimal 2 huruf.');
    END IF;
    IF length(v_wa_norm) < 9 OR length(v_wa_norm) > 15 THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Nomor WhatsApp tidak valid. Masukkan nomor WA aktif (contoh: 081234567890).');
    END IF;

    -- Resolve Admin pemilik link (fallback Superadmin)
    IF v_ref_clean <> '' THEN
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        WHERE lower(trim(username)) = lower(v_ref_clean)
           OR id = v_ref_clean
        ORDER BY CASE WHEN lower(trim(username)) = lower(v_ref_clean) THEN 0 ELSE 1 END
        LIMIT 1;
    END IF;

    IF v_admin.id IS NULL THEN
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        WHERE lower(role) = 'superadmin'
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF v_admin.id IS NULL THEN
        SELECT id, nama_lengkap, username, role, wilayah, nomor_wa
        INTO v_admin
        FROM public.user_admin
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    -- Resolve Cover Area
    IF NULLIF(trim(COALESCE(p_cover_area_id, '')), '') IS NOT NULL THEN
        SELECT *
        INTO v_area
        FROM public.cover_area_wilayah
        WHERE id = trim(p_cover_area_id)
          AND status <> 'Nonaktif'
        LIMIT 1;
    END IF;

    IF v_area.id IS NULL AND v_kec <> '' AND v_desa <> '' THEN
        SELECT *
        INTO v_area
        FROM public.cover_area_wilayah
        WHERE lower(trim(kecamatan)) = lower(v_kec)
          AND lower(trim(desa)) = lower(v_desa)
          AND status <> 'Nonaktif'
        LIMIT 1;
    END IF;

    IF v_area.id IS NOT NULL THEN
        v_cover_area_id := v_area.id;
        v_kab := COALESCE(NULLIF(v_area.kabupaten, ''), 'Kediri');
        v_kec := v_area.kecamatan;
        v_desa := v_area.desa;
        v_area_note := COALESCE(v_area.catatan, '');

        IF v_area.status = 'Aktif' THEN
            FOR v_map_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_area.provider_paket_map, '[]'::jsonb))
            LOOP
                SELECT id, nama_provider, keterangan
                INTO v_prov
                FROM public.provider
                WHERE id = v_map_item->>'provider_id'
                LIMIT 1;

                IF v_prov.id IS NOT NULL THEN
                    v_all_pkg := COALESCE((v_map_item->>'all_packages')::boolean, true);
                    SELECT ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_map_item->'paket_ids', '[]'::jsonb)))
                    INTO v_pkg_ids;

                    SELECT COALESCE(jsonb_agg(jsonb_build_object(
                        'id', pk.id,
                        'nama_paket', pk.nama_paket,
                        'kecepatan', COALESCE(pk.kecepatan, '-'),
                        'harga', COALESCE(pk.harga, 0)
                    ) ORDER BY COALESCE(pk.harga, 0) ASC, pk.nama_paket ASC), '[]'::jsonb)
                    INTO v_pkgs
                    FROM public.paket pk
                    WHERE pk.provider_id = v_prov.id
                      AND (
                          v_all_pkg = true
                          OR pk.id = ANY(v_pkg_ids)
                      );

                    IF jsonb_array_length(v_pkgs) > 0 THEN
                        v_providers := v_providers || jsonb_build_object(
                            'provider_id', v_prov.id,
                            'nama_provider', v_prov.nama_provider,
                            'keterangan', COALESCE(v_prov.keterangan, ''),
                            'packages', v_pkgs
                        );
                    END IF;
                END IF;
            END LOOP;

            IF jsonb_array_length(v_providers) > 0 THEN
                v_status_cover := 'Tercover';
                v_status_lead := 'Lead Baru';
            ELSE
                v_status_cover := 'Segera Hadir';
                v_status_lead := 'Waiting List';
            END IF;
        ELSIF v_area.status = 'Segera Hadir' THEN
            v_status_cover := 'Segera Hadir';
            v_status_lead := 'Waiting List';
        END IF;
    ELSE
        IF v_kec = '' OR v_desa = '' THEN
            RETURN jsonb_build_object('ok', false, 'message', 'Kecamatan dan Desa wajib diisi untuk cek jangkauan.');
        END IF;
        v_status_cover := 'Belum Tercover';
        v_status_lead := 'Waiting List';
    END IF;

    v_area_label := concat_ws(', ', NULLIF(v_desa, ''), CASE WHEN v_kec <> '' THEN 'Kec. ' || v_kec ELSE NULL END, NULLIF(v_kab, ''));

    -- Cek apakah nomor WA sudah lebih dulu masuk prospek_psb aktif
    SELECT psb.id, psb.marketing_id, COALESCE(ua.nama_lengkap, 'Admin') AS adm_name
    INTO v_existing_psb
    FROM public.prospek_psb psb
    LEFT JOIN public.user_admin ua ON ua.id = psb.marketing_id
    WHERE public._agm_normalize_wa(psb.nomor_wa) = v_wa_norm
      AND psb.status_psb IN ('Prospek', 'Pending', 'Terpasang')
    ORDER BY psb.created_at ASC
    LIMIT 1;

    IF v_existing_psb.id IS NOT NULL THEN
        v_prospek_id := v_existing_psb.id;
        IF v_existing_psb.marketing_id = v_admin.id THEN
            v_status_lead := 'Konversi PSB';
        ELSE
            v_status_lead := 'Sudah Diambil';
            v_claimed_id := v_existing_psb.marketing_id;
            v_claimed_name := v_existing_psb.adm_name;
        END IF;
    END IF;

    v_waktu_wib := to_char(now() AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI:SS') || ' WIB';

    -- Deduplikasi 30 menit hanya untuk admin yang sama (admin berbeda tetap boleh punya lead masing-masing)
    SELECT id
    INTO v_existing_lead_id
    FROM public.crm_leads
    WHERE admin_id = v_admin.id
      AND nomor_wa_norm = v_wa_norm
      AND updated_at >= now() - interval '30 minutes'
      AND status_lead NOT IN ('Konversi PSB', 'Sudah Diambil', 'Batal')
    ORDER BY updated_at DESC
    LIMIT 1;

    IF v_existing_lead_id IS NOT NULL THEN
        v_lead_id := v_existing_lead_id;
        UPDATE public.crm_leads
        SET nama_calon = v_nama,
            nomor_wa = v_wa_raw,
            kabupaten = v_kab,
            kecamatan = v_kec,
            desa = v_desa,
            alamat_detail = CASE WHEN v_alamat <> '' THEN v_alamat ELSE alamat_detail END,
            sharelok = CASE WHEN v_sharelok <> '' THEN v_sharelok ELSE sharelok END,
            cover_area_id = v_cover_area_id,
            status_cover = v_status_cover,
            provider_tersedia = v_providers,
            status_lead = v_status_lead,
            prospek_id = COALESCE(v_prospek_id, prospek_id),
            claimed_by_admin_id = COALESCE(v_claimed_id, claimed_by_admin_id),
            claimed_by_admin_name = CASE WHEN v_claimed_name <> '' THEN v_claimed_name ELSE claimed_by_admin_name END,
            waktu_wib = v_waktu_wib,
            updated_at = now()
        WHERE id = v_lead_id;
    ELSE
        v_lead_id := 'LEAD-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDDHH24MISS') || '-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 5));
        INSERT INTO public.crm_leads (
            id, admin_id, ref_code, nama_calon, nomor_wa, nomor_wa_norm,
            kabupaten, kecamatan, desa, alamat_detail, sharelok,
            cover_area_id, status_cover, provider_tersedia, status_lead,
            prospek_id, claimed_by_admin_id, claimed_by_admin_name, waktu_wib
        ) VALUES (
            v_lead_id, v_admin.id, COALESCE(NULLIF(v_ref_clean, ''), COALESCE(v_admin.username, '')), v_nama, v_wa_raw, v_wa_norm,
            v_kab, v_kec, v_desa, v_alamat, v_sharelok,
            v_cover_area_id, v_status_cover, v_providers, v_status_lead,
            v_prospek_id, v_claimed_id, v_claimed_name, v_waktu_wib
        );
    END IF;

    SELECT COALESCE(nilai, '{}'::jsonb)
    INTO v_wa_cfg
    FROM public.pengaturan_aplikasi
    WHERE kunci = 'WA_INVOICE_CONFIG'
    LIMIT 1;

    RETURN jsonb_build_object(
        'ok', true,
        'lead_id', v_lead_id,
        'status_cover', v_status_cover,
        'area_label', v_area_label,
        'area_note', v_area_note,
        'providers', v_providers,
        'admin', jsonb_build_object(
            'id', COALESCE(v_admin.id, ''),
            'nama_lengkap', COALESCE(v_admin.nama_lengkap, 'Admin AGM Kediri'),
            'username', COALESCE(v_admin.username, ''),
            'wilayah', COALESCE(v_admin.wilayah, 'Kediri'),
            'nomor_wa', COALESCE(v_admin.nomor_wa, '')
        ),
        'company', jsonb_build_object(
            'name', COALESCE(NULLIF(v_wa_cfg->>'invCompany', ''), 'ARTHA GLOBAL MANDIRI'),
            'tagline', COALESCE(NULLIF(v_wa_cfg->>'invTagline', ''), 'Layanan Internet WiFi Fiber Optik')
        )
    );
END;
$$;

-- 7. Public RPC: Catat paket pilihan pengunjung saat klik Chat WA
CREATE OR REPLACE FUNCTION public.agm_public_select_lead_paket(
    p_lead_id text,
    p_nomor_wa text,
    p_provider_id text,
    p_paket_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_wa_norm text;
    v_prov_name text := '';
    v_pkg record;
    v_label text := '';
BEGIN
    v_wa_norm := public._agm_normalize_wa(p_nomor_wa);
    IF NULLIF(trim(COALESCE(p_lead_id, '')), '') IS NULL OR v_wa_norm = '' THEN
        RETURN jsonb_build_object('ok', false);
    END IF;

    SELECT nama_provider INTO v_prov_name FROM public.provider WHERE id = p_provider_id LIMIT 1;
    SELECT id, nama_paket, kecepatan, harga INTO v_pkg FROM public.paket WHERE id = p_paket_id LIMIT 1;

    IF v_pkg.id IS NOT NULL THEN
        v_label := trim(concat_ws(' • ', NULLIF(v_prov_name, ''), v_pkg.nama_paket, NULLIF(v_pkg.kecepatan, ''), 'Rp ' || COALESCE(v_pkg.harga, 0)::text));
    END IF;

    UPDATE public.crm_leads
    SET provider_minat_id = NULLIF(trim(COALESCE(p_provider_id, '')), ''),
        paket_minat_id = NULLIF(trim(COALESCE(p_paket_id, '')), ''),
        paket_minat_label = CASE WHEN v_label <> '' THEN v_label ELSE paket_minat_label END,
        updated_at = now()
    WHERE id = trim(p_lead_id)
      AND nomor_wa_norm = v_wa_norm;

    RETURN jsonb_build_object('ok', true, 'paket_minat_label', v_label);
END;
$$;

-- 8. Authenticated RPC: Klaim Lead menjadi Prospek PSB & Kunci Lead ganda admin lain
CREATE OR REPLACE FUNCTION public.agm_claim_crm_lead_to_psb(
    p_lead_id text DEFAULT NULL,
    p_prospek_id text DEFAULT NULL,
    p_nomor_wa text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_auth jsonb;
    v_psb record;
    v_owner_id text;
    v_owner_name text;
    v_wa_norm text;
    v_locked_count integer := 0;
BEGIN
    v_auth := public._agm_require_session(ARRAY['superadmin', 'admin_kantor', 'admin', 'marketing']);
    IF COALESCE((v_auth->>'ok')::boolean, false) IS NOT TRUE THEN
        RETURN v_auth;
    END IF;

    IF NULLIF(trim(COALESCE(p_prospek_id, '')), '') IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'message', 'ID prospek PSB wajib diisi.');
    END IF;

    SELECT psb.id, psb.marketing_id, psb.nomor_wa, COALESCE(ua.nama_lengkap, 'Admin') AS adm_name
    INTO v_psb
    FROM public.prospek_psb psb
    LEFT JOIN public.user_admin ua ON ua.id = psb.marketing_id
    WHERE psb.id = trim(p_prospek_id)
    LIMIT 1;

    IF v_psb.id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Data prospek PSB tidak ditemukan.');
    END IF;

    v_owner_id := v_psb.marketing_id;
    v_owner_name := v_psb.adm_name;
    v_wa_norm := public._agm_normalize_wa(COALESCE(NULLIF(trim(p_nomor_wa), ''), v_psb.nomor_wa));

    IF NULLIF(trim(COALESCE(p_lead_id, '')), '') IS NOT NULL THEN
        UPDATE public.crm_leads
        SET status_lead = 'Konversi PSB',
            prospek_id = v_psb.id,
            claimed_by_admin_id = v_owner_id,
            claimed_by_admin_name = v_owner_name,
            converted_at = COALESCE(converted_at, now()),
            updated_at = now()
        WHERE id = trim(p_lead_id);
    END IF;

    IF v_wa_norm <> '' THEN
        UPDATE public.crm_leads
        SET status_lead = 'Konversi PSB',
            prospek_id = v_psb.id,
            claimed_by_admin_id = v_owner_id,
            claimed_by_admin_name = v_owner_name,
            converted_at = COALESCE(converted_at, now()),
            updated_at = now()
        WHERE nomor_wa_norm = v_wa_norm
          AND admin_id = v_owner_id
          AND status_lead NOT IN ('Konversi PSB', 'Sudah Diambil', 'Batal');

        WITH locked AS (
            UPDATE public.crm_leads
            SET status_lead = 'Sudah Diambil',
                prospek_id = v_psb.id,
                claimed_by_admin_id = v_owner_id,
                claimed_by_admin_name = v_owner_name,
                updated_at = now()
            WHERE nomor_wa_norm = v_wa_norm
              AND admin_id <> v_owner_id
              AND status_lead NOT IN ('Konversi PSB', 'Sudah Diambil', 'Batal')
            RETURNING id
        )
        SELECT count(*) INTO v_locked_count FROM locked;
    END IF;

    RETURN jsonb_build_object('ok', true, 'locked_others', v_locked_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.agm_public_get_cek_init(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_public_submit_crm_lead(text, text, text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_public_select_lead_paket(text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_claim_crm_lead_to_psb(text, text, text) TO anon, authenticated;
