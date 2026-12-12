-- ============================================================
-- SETUP HALAMAN CEK JANGKAUAN BERBASIS MAPS + CRM LEAD (v3.37)
-- File idempotent: aman dijalankan berulang kali di Supabase SQL Editor.
-- Validasi jangkauan langsung memakai area yang digambar pada menu Maps (public.maps_area):
--   - POLYGON : point-in-polygon (+ toleransi tepi 5 meter)
--   - CIRCLE  : jarak Haversine <= radius meter (default 300 m)
--   - POLYLINE: jarak ke jalur kabel <= radius meter (default 150 m)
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

-- 3. Perluas tabel public.maps_area dengan kolom paket_ids & keterangan (kosong = semua paket provider)
ALTER TABLE public.maps_area
    ADD COLUMN IF NOT EXISTS paket_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.maps_area
    ADD COLUMN IF NOT EXISTS keterangan text NOT NULL DEFAULT '';

-- 4. Tabel Database CRM Lead (+ kolom koordinat & nama area maps cocok)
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
    latitude double precision NULL,
    longitude double precision NULL,
    matched_area_names text DEFAULT '',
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

ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS latitude double precision NULL;
ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS longitude double precision NULL;
ALTER TABLE public.crm_leads ADD COLUMN IF NOT EXISTS matched_area_names text DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_crm_leads_admin_created
    ON public.crm_leads (admin_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_leads_wa_norm
    ON public.crm_leads (nomor_wa_norm);
CREATE INDEX IF NOT EXISTS idx_crm_leads_status
    ON public.crm_leads (status_lead);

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

-- 5. Helper Geometri Native PL/pgSQL (Tanpa PostGIS)
CREATE OR REPLACE FUNCTION public._agm_haversine_m(
    lat1 double precision,
    lng1 double precision,
    lat2 double precision,
    lng2 double precision
)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_r double precision := 6371000.0;
    v_dlat double precision;
    v_dlng double precision;
    v_a double precision;
BEGIN
    IF lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN
        RETURN 999999999.0;
    END IF;
    v_dlat := radians(lat2 - lat1);
    v_dlng := radians(lng2 - lng1);
    v_a := sin(v_dlat / 2.0) ^ 2
        + cos(radians(lat1)) * cos(radians(lat2)) * (sin(v_dlng / 2.0) ^ 2);
    v_a := LEAST(1.0, GREATEST(0.0, v_a));
    RETURN 2.0 * v_r * asin(sqrt(v_a));
END;
$$;

CREATE OR REPLACE FUNCTION public._agm_point_to_segment_m(
    p_lat double precision,
    p_lng double precision,
    a_lat double precision,
    a_lng double precision,
    b_lat double precision,
    b_lng double precision
)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_cos double precision;
    v_m_per_deg double precision := 111320.0;
    v_ax double precision;
    v_ay double precision;
    v_bx double precision;
    v_by double precision;
    v_dx double precision;
    v_dy double precision;
    v_len2 double precision;
    v_t double precision;
    v_px double precision;
    v_py double precision;
BEGIN
    v_cos := GREATEST(0.1, cos(radians(p_lat)));
    v_ax := (a_lng - p_lng) * v_m_per_deg * v_cos;
    v_ay := (a_lat - p_lat) * 110540.0;
    v_bx := (b_lng - p_lng) * v_m_per_deg * v_cos;
    v_by := (b_lat - p_lat) * 110540.0;

    v_dx := v_bx - v_ax;
    v_dy := v_by - v_ay;
    v_len2 := v_dx * v_dx + v_dy * v_dy;

    IF v_len2 <= 1e-9 THEN
        RETURN sqrt(v_ax * v_ax + v_ay * v_ay);
    END IF;

    v_t := LEAST(1.0, GREATEST(0.0, -((v_ax * v_dx + v_ay * v_dy) / v_len2)));
    v_px := v_ax + v_t * v_dx;
    v_py := v_ay + v_t * v_dy;
    RETURN sqrt(v_px * v_px + v_py * v_py);
END;
$$;

CREATE OR REPLACE FUNCTION public._agm_point_to_polyline_m(
    p_lat double precision,
    p_lng double precision,
    p_points jsonb,
    p_closed boolean DEFAULT false
)
RETURNS double precision
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_len integer;
    v_i integer;
    v_j integer;
    v_min double precision := 999999999.0;
    v_d double precision;
    v_el jsonb;
    v_lats double precision[] := ARRAY[]::double precision[];
    v_lngs double precision[] := ARRAY[]::double precision[];
    v_lat double precision;
    v_lng double precision;
    v_n integer;
BEGIN
    IF p_points IS NULL OR jsonb_typeof(p_points) <> 'array' THEN
        RETURN v_min;
    END IF;
    v_len := jsonb_array_length(p_points);
    IF v_len <= 0 THEN
        RETURN v_min;
    END IF;

    FOR v_i IN 0..(v_len - 1) LOOP
        v_el := p_points->v_i;
        v_lat := NULL;
        v_lng := NULL;
        IF jsonb_typeof(v_el) = 'array' AND jsonb_array_length(v_el) >= 2 THEN
            v_lat := (v_el->>0)::double precision;
            v_lng := (v_el->>1)::double precision;
        ELSIF jsonb_typeof(v_el) = 'object' THEN
            v_lat := COALESCE((v_el->>'lat')::double precision, (v_el->>'latitude')::double precision);
            v_lng := COALESCE((v_el->>'lng')::double precision, (v_el->>'lon')::double precision, (v_el->>'longitude')::double precision);
        END IF;
        IF v_lat IS NOT NULL AND v_lng IS NOT NULL THEN
            v_lats := array_append(v_lats, v_lat);
            v_lngs := array_append(v_lngs, v_lng);
        END IF;
    END LOOP;

    v_n := COALESCE(array_length(v_lats, 1), 0);
    IF v_n = 0 THEN
        RETURN v_min;
    END IF;
    IF v_n = 1 THEN
        RETURN public._agm_haversine_m(p_lat, p_lng, v_lats[1], v_lngs[1]);
    END IF;

    FOR v_i IN 1..(v_n - 1) LOOP
        v_d := public._agm_point_to_segment_m(p_lat, p_lng, v_lats[v_i], v_lngs[v_i], v_lats[v_i + 1], v_lngs[v_i + 1]);
        IF v_d < v_min THEN v_min := v_d; END IF;
    END LOOP;

    IF p_closed AND v_n >= 3 THEN
        v_d := public._agm_point_to_segment_m(p_lat, p_lng, v_lats[v_n], v_lngs[v_n], v_lats[1], v_lngs[1]);
        IF v_d < v_min THEN v_min := v_d; END IF;
    END IF;

    RETURN v_min;
EXCEPTION WHEN OTHERS THEN
    RETURN 999999999.0;
END;
$$;

CREATE OR REPLACE FUNCTION public._agm_point_in_polygon(
    p_lat double precision,
    p_lng double precision,
    p_points jsonb
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
    v_len integer;
    v_i integer;
    v_j integer;
    v_el jsonb;
    v_lats double precision[] := ARRAY[]::double precision[];
    v_lngs double precision[] := ARRAY[]::double precision[];
    v_lat double precision;
    v_lng double precision;
    v_n integer;
    v_inside boolean := false;
    v_yi double precision;
    v_xi double precision;
    v_yj double precision;
    v_xj double precision;
BEGIN
    IF p_points IS NULL OR jsonb_typeof(p_points) <> 'array' THEN
        RETURN false;
    END IF;
    v_len := jsonb_array_length(p_points);
    IF v_len < 3 THEN
        RETURN false;
    END IF;

    FOR v_i IN 0..(v_len - 1) LOOP
        v_el := p_points->v_i;
        v_lat := NULL;
        v_lng := NULL;
        IF jsonb_typeof(v_el) = 'array' AND jsonb_array_length(v_el) >= 2 THEN
            v_lat := (v_el->>0)::double precision;
            v_lng := (v_el->>1)::double precision;
        ELSIF jsonb_typeof(v_el) = 'object' THEN
            v_lat := COALESCE((v_el->>'lat')::double precision, (v_el->>'latitude')::double precision);
            v_lng := COALESCE((v_el->>'lng')::double precision, (v_el->>'lon')::double precision, (v_el->>'longitude')::double precision);
        END IF;
        IF v_lat IS NOT NULL AND v_lng IS NOT NULL THEN
            v_lats := array_append(v_lats, v_lat);
            v_lngs := array_append(v_lngs, v_lng);
        END IF;
    END LOOP;

    v_n := COALESCE(array_length(v_lats, 1), 0);
    IF v_n < 3 THEN
        RETURN false;
    END IF;

    v_j := v_n;
    FOR v_i IN 1..v_n LOOP
        v_yi := v_lats[v_i];
        v_xi := v_lngs[v_i];
        v_yj := v_lats[v_j];
        v_xj := v_lngs[v_j];

        IF ((v_yi > p_lat) <> (v_yj > p_lat))
           AND (p_lng < (v_xj - v_xi) * (p_lat - v_yi) / (v_yj - v_yi) + v_xi) THEN
            v_inside := NOT v_inside;
        END IF;
        v_j := v_i;
    END LOOP;

    IF v_inside THEN
        RETURN true;
    END IF;

    -- Toleransi tepi 5 meter agar titik persis di garis batas polygon tetap terhitung masuk
    RETURN public._agm_point_to_polyline_m(p_lat, p_lng, p_points, true) <= 5.0;
EXCEPTION WHEN OTHERS THEN
    RETURN false;
END;
$$;

-- Bersihkan signature RPC lama jika sebelumnya pernah terbuat
DROP FUNCTION IF EXISTS public.agm_public_submit_crm_lead(text, text, text, text, text, text, text, text);

-- 6. Public RPC: Init Halaman Cek Jangkauan (Tanpa bocorkan polygon/harga sebelum WA & titik lokasi dikirim)
CREATE OR REPLACE FUNCTION public.agm_public_get_cek_init(p_ref text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ref_clean text;
    v_admin_id text := NULL;
    v_admin_nama text := '';
    v_admin_user text := '';
    v_admin_wilayah text := '';
    v_admin_wa text := '';
    v_is_default boolean := false;
    v_wa_cfg jsonb := '{}'::jsonb;
    v_center_lat double precision := -7.82;
    v_center_lng double precision := 112.01;
    v_area_cnt integer := 0;
BEGIN
    v_ref_clean := NULLIF(trim(COALESCE(p_ref, '')), '');

    IF v_ref_clean IS NOT NULL THEN
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        WHERE lower(trim(username)) = lower(v_ref_clean)
           OR id = v_ref_clean
        ORDER BY CASE WHEN lower(trim(username)) = lower(v_ref_clean) THEN 0 ELSE 1 END
        LIMIT 1;
    END IF;

    IF v_admin_id IS NULL THEN
        v_is_default := true;
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        WHERE lower(role) = 'superadmin'
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF v_admin_id IS NULL THEN
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    SELECT COALESCE(nilai, '{}'::jsonb)
    INTO v_wa_cfg
    FROM public.pengaturan_aplikasi
    WHERE kunci = 'WA_INVOICE_CONFIG'
    LIMIT 1;

    -- Titik pusat peta wilayah secara umum (dibulatkan 2 desimal agar tidak membocorkan koordinat detail)
    SELECT
        COALESCE(round(avg(lat)::numeric, 2)::double precision, -7.82),
        COALESCE(round(avg(lng)::numeric, 2)::double precision, 112.01),
        count(*)::integer
    INTO v_center_lat, v_center_lng, v_area_cnt
    FROM public.maps_area
    WHERE lat IS NOT NULL
      AND lng IS NOT NULL
      AND lower(COALESCE(status, 'aktif')) !~ '(nonaktif|tutup|mati|arsip|off)';

    RETURN jsonb_build_object(
        'ok', true,
        'company', jsonb_build_object(
            'name', COALESCE(NULLIF(v_wa_cfg->>'invCompany', ''), 'ARTHA GLOBAL MANDIRI'),
            'tagline', COALESCE(NULLIF(v_wa_cfg->>'invTagline', ''), 'Layanan Internet WiFi Fiber Optik'),
            'address', COALESCE(NULLIF(v_wa_cfg->>'invAddress', ''), 'Kediri, Jawa Timur'),
            'footer', COALESCE(NULLIF(v_wa_cfg->>'invFooter', ''), '')
        ),
        'admin', jsonb_build_object(
            'id', COALESCE(v_admin_id, ''),
            'nama_lengkap', COALESCE(NULLIF(v_admin_nama, ''), 'Admin Pusat Artha Global Mandiri'),
            'username', COALESCE(v_admin_user, ''),
            'wilayah', COALESCE(NULLIF(v_admin_wilayah, ''), 'Kediri'),
            'nomor_wa', COALESCE(v_admin_wa, ''),
            'is_default_office', v_is_default
        ),
        'map_center', jsonb_build_object(
            'lat', v_center_lat,
            'lng', v_center_lng,
            'zoom', 12
        ),
        'active_area_count', v_area_cnt
    );
END;
$$;

-- 7. Public RPC: Submit Nama + WA + Koordinat Peta -> Validasi ke public.maps_area & Simpan ke crm_leads
CREATE OR REPLACE FUNCTION public.agm_public_submit_crm_lead(
    p_ref text DEFAULT NULL,
    p_nama text DEFAULT '',
    p_nomor_wa text DEFAULT '',
    p_lat double precision DEFAULT NULL,
    p_lng double precision DEFAULT NULL,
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
    v_alamat text;
    v_sharelok text;
    v_ref_clean text;

    v_admin_id text := NULL;
    v_admin_nama text := '';
    v_admin_user text := '';
    v_admin_wilayah text := '';
    v_admin_wa text := '';

    v_area record;
    v_gtype text;
    v_inside boolean;
    v_dist_m double precision;
    v_nearest_m double precision := 999999999.0;
    v_nearest_name text := '';

    v_matched_names text[] := ARRAY[]::text[];
    v_soon_names text[] := ARRAY[]::text[];
    v_matched_str text := '';
    v_first_area_id text := NULL;

    v_prov_map jsonb := '{}'::jsonb;
    v_existing_pm jsonb;
    v_area_all boolean;
    v_merged_ids jsonb;
    v_prov_key text;

    v_prov_rec record;
    v_entry jsonb;
    v_all_pkg boolean;
    v_pkg_ids text[];
    v_pkgs jsonb;
    v_providers jsonb := '[]'::jsonb;

    v_status_cover text := 'Belum Tercover';
    v_status_lead text := 'Waiting List';

    v_psb_id text := NULL;
    v_psb_mkt_id text := NULL;
    v_psb_adm_name text := '';
    v_claimed_id text := NULL;
    v_claimed_name text := '';
    v_prospek_id text := NULL;

    v_existing_lead_id text := NULL;
    v_lead_id text;
    v_waktu_wib text;
    v_wa_cfg jsonb := '{}'::jsonb;
BEGIN
    v_nama := upper(trim(COALESCE(p_nama, '')));
    v_wa_raw := trim(COALESCE(p_nomor_wa, ''));
    v_wa_norm := public._agm_normalize_wa(v_wa_raw);
    v_alamat := trim(COALESCE(p_alamat_detail, ''));
    v_sharelok := trim(COALESCE(p_sharelok, ''));
    v_ref_clean := trim(COALESCE(p_ref, ''));

    IF length(v_nama) < 2 THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Nama lengkap minimal 2 huruf.');
    END IF;
    IF length(v_wa_norm) < 9 OR length(v_wa_norm) > 15 THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Nomor WhatsApp tidak valid. Masukkan nomor WA aktif (contoh: 081234567890).');
    END IF;
    IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Silakan tandai titik lokasi rumah Anda di peta atau tekan tombol GPS terlebih dahulu.');
    END IF;

    IF v_sharelok = '' THEN
        v_sharelok := format('%s, %s', round(p_lat::numeric, 6), round(p_lng::numeric, 6));
    END IF;

    -- Resolve Admin pemilik link (fallback Superadmin)
    IF v_ref_clean <> '' THEN
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        WHERE lower(trim(username)) = lower(v_ref_clean)
           OR id = v_ref_clean
        ORDER BY CASE WHEN lower(trim(username)) = lower(v_ref_clean) THEN 0 ELSE 1 END
        LIMIT 1;
    END IF;

    IF v_admin_id IS NULL THEN
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        WHERE lower(role) = 'superadmin'
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF v_admin_id IS NULL THEN
        SELECT id, COALESCE(nama_lengkap, ''), COALESCE(username, ''), COALESCE(wilayah, ''), COALESCE(nomor_wa, '')
        INTO v_admin_id, v_admin_nama, v_admin_user, v_admin_wilayah, v_admin_wa
        FROM public.user_admin
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    -- Validasi titik koordinat terhadap seluruh area cover yang ditandai di menu Maps (public.maps_area)
    FOR v_area IN
        SELECT id, name, provider_id, geometry_type, points, lat, lng, radius, status, paket_ids
        FROM public.maps_area
    LOOP
        IF lower(COALESCE(v_area.status, 'aktif')) ~ '(nonaktif|tutup|mati|arsip|off)' THEN
            CONTINUE;
        END IF;

        v_gtype := upper(trim(COALESCE(v_area.geometry_type, '')));
        IF v_gtype = '' THEN
            IF v_area.points IS NOT NULL AND jsonb_typeof(v_area.points) = 'array' AND jsonb_array_length(v_area.points) >= 3 THEN
                v_gtype := 'POLYGON';
            ELSE
                v_gtype := 'CIRCLE';
            END IF;
        END IF;

        v_inside := false;
        v_dist_m := 999999999.0;

        IF v_gtype = 'POLYGON' AND v_area.points IS NOT NULL AND jsonb_typeof(v_area.points) = 'array' AND jsonb_array_length(v_area.points) >= 3 THEN
            v_inside := public._agm_point_in_polygon(p_lat, p_lng, v_area.points);
            v_dist_m := CASE
                WHEN v_inside THEN 0.0
                ELSE public._agm_point_to_polyline_m(p_lat, p_lng, v_area.points, true)
            END;
        ELSIF v_gtype = 'POLYLINE' AND v_area.points IS NOT NULL AND jsonb_typeof(v_area.points) = 'array' AND jsonb_array_length(v_area.points) >= 2 THEN
            v_dist_m := public._agm_point_to_polyline_m(p_lat, p_lng, v_area.points, false);
            v_inside := (v_dist_m <= GREATEST(COALESCE(NULLIF(v_area.radius, 0), 150)::double precision, 10.0));
        ELSIF v_area.lat IS NOT NULL AND v_area.lng IS NOT NULL THEN
            v_dist_m := public._agm_haversine_m(p_lat, p_lng, v_area.lat, v_area.lng);
            v_inside := (v_dist_m <= GREATEST(COALESCE(NULLIF(v_area.radius, 0), 300)::double precision, 10.0));
        END IF;

        IF v_dist_m < v_nearest_m THEN
            v_nearest_m := v_dist_m;
            v_nearest_name := COALESCE(v_area.name, '');
        END IF;

        IF v_inside THEN
            IF v_first_area_id IS NULL THEN
                v_first_area_id := v_area.id;
            END IF;

            IF lower(COALESCE(v_area.status, '')) ~ '(segera|rencana|coming|soon|progress|pembangunan)' THEN
                IF COALESCE(v_area.name, '') <> '' THEN
                    v_soon_names := array_append(v_soon_names, v_area.name);
                END IF;
            ELSE
                IF COALESCE(v_area.name, '') <> '' THEN
                    v_matched_names := array_append(v_matched_names, v_area.name);
                END IF;

                IF v_area.provider_id IS NOT NULL AND trim(v_area.provider_id) <> '' THEN
                    v_prov_key := v_area.provider_id;
                    v_area_all := (v_area.paket_ids IS NULL OR jsonb_typeof(v_area.paket_ids) <> 'array' OR jsonb_array_length(v_area.paket_ids) = 0);

                    IF v_prov_map ? v_prov_key THEN
                        v_existing_pm := v_prov_map->v_prov_key;
                        IF COALESCE((v_existing_pm->>'all')::boolean, false) OR v_area_all THEN
                            v_prov_map := jsonb_set(v_prov_map, ARRAY[v_prov_key], jsonb_build_object('all', true, 'paket_ids', '[]'::jsonb));
                        ELSE
                            SELECT COALESCE(jsonb_agg(DISTINCT val), '[]'::jsonb)
                            INTO v_merged_ids
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(v_existing_pm->'paket_ids', '[]'::jsonb)) AS val
                                UNION
                                SELECT jsonb_array_elements_text(COALESCE(v_area.paket_ids, '[]'::jsonb)) AS val
                            ) s;
                            v_prov_map := jsonb_set(v_prov_map, ARRAY[v_prov_key], jsonb_build_object('all', false, 'paket_ids', v_merged_ids));
                        END IF;
                    ELSE
                        v_prov_map := v_prov_map || jsonb_build_object(
                            v_prov_key,
                            jsonb_build_object('all', v_area_all, 'paket_ids', CASE WHEN v_area_all THEN '[]'::jsonb ELSE v_area.paket_ids END)
                        );
                    END IF;
                END IF;
            END IF;
        END IF;
    END LOOP;

    -- Susun daftar Provider & Paket yang tersedia pada titik lokasi tersebut
    FOR v_prov_rec IN
        SELECT id, nama_provider, COALESCE(keterangan, '') AS keterangan
        FROM public.provider
        WHERE v_prov_map ? id
        ORDER BY nama_provider ASC
    LOOP
        v_entry := v_prov_map->v_prov_rec.id;
        v_all_pkg := COALESCE((v_entry->>'all')::boolean, false);
        SELECT ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_entry->'paket_ids', '[]'::jsonb)))
        INTO v_pkg_ids;

        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id', pk.id,
            'nama_paket', pk.nama_paket,
            'kecepatan', COALESCE(pk.kecepatan, '-'),
            'harga', COALESCE(pk.harga, 0)
        ) ORDER BY COALESCE(pk.harga, 0) ASC, pk.nama_paket ASC), '[]'::jsonb)
        INTO v_pkgs
        FROM public.paket pk
        WHERE pk.provider_id = v_prov_rec.id
          AND (v_all_pkg = true OR pk.id = ANY(v_pkg_ids));

        IF jsonb_array_length(v_pkgs) > 0 THEN
            v_providers := v_providers || jsonb_build_object(
                'provider_id', v_prov_rec.id,
                'nama_provider', v_prov_rec.nama_provider,
                'keterangan', v_prov_rec.keterangan,
                'packages', v_pkgs
            );
        END IF;
    END LOOP;

    IF array_length(v_matched_names, 1) > 0 AND jsonb_array_length(v_providers) > 0 THEN
        v_status_cover := 'Tercover';
        v_status_lead := 'Lead Baru';
        v_matched_str := array_to_string(v_matched_names, ', ');
    ELSIF array_length(v_soon_names, 1) > 0 THEN
        v_status_cover := 'Segera Hadir';
        v_status_lead := 'Waiting List';
        v_matched_str := array_to_string(v_soon_names, ', ');
    ELSIF array_length(v_matched_names, 1) > 0 THEN
        v_status_cover := 'Segera Hadir';
        v_status_lead := 'Waiting List';
        v_matched_str := array_to_string(v_matched_names, ', ');
    ELSE
        v_status_cover := 'Belum Tercover';
        v_status_lead := 'Waiting List';
        v_matched_str := '';
    END IF;

    -- Cek apakah nomor WA sudah lebih dulu masuk prospek_psb aktif
    SELECT psb.id, psb.marketing_id, COALESCE(ua.nama_lengkap, 'Admin')
    INTO v_psb_id, v_psb_mkt_id, v_psb_adm_name
    FROM public.prospek_psb psb
    LEFT JOIN public.user_admin ua ON ua.id = psb.marketing_id
    WHERE public._agm_normalize_wa(psb.nomor_wa) = v_wa_norm
      AND psb.status_psb IN ('Prospek', 'Pending', 'Terpasang')
    ORDER BY psb.created_at ASC
    LIMIT 1;

    IF v_psb_id IS NOT NULL THEN
        v_prospek_id := v_psb_id;
        IF v_psb_mkt_id = v_admin_id THEN
            v_status_lead := 'Konversi PSB';
        ELSE
            v_status_lead := 'Sudah Diambil';
            v_claimed_id := v_psb_mkt_id;
            v_claimed_name := v_psb_adm_name;
        END IF;
    END IF;

    v_waktu_wib := to_char(now() AT TIME ZONE 'Asia/Jakarta', 'DD/MM/YYYY HH24:MI:SS') || ' WIB';

    -- Deduplikasi 30 menit untuk admin yang sama (admin berbeda tetap boleh memiliki lead masing-masing)
    SELECT id
    INTO v_existing_lead_id
    FROM public.crm_leads
    WHERE admin_id = COALESCE(v_admin_id, '')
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
            alamat_detail = CASE WHEN v_alamat <> '' THEN v_alamat ELSE alamat_detail END,
            sharelok = v_sharelok,
            latitude = p_lat,
            longitude = p_lng,
            matched_area_names = v_matched_str,
            cover_area_id = v_first_area_id,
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
            alamat_detail, sharelok, latitude, longitude, matched_area_names,
            cover_area_id, status_cover, provider_tersedia, status_lead,
            prospek_id, claimed_by_admin_id, claimed_by_admin_name, waktu_wib
        ) VALUES (
            v_lead_id, COALESCE(v_admin_id, ''), COALESCE(NULLIF(v_ref_clean, ''), COALESCE(v_admin_user, '')),
            v_nama, v_wa_raw, v_wa_norm,
            v_alamat, v_sharelok, p_lat, p_lng, v_matched_str,
            v_first_area_id, v_status_cover, v_providers, v_status_lead,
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
        'matched_areas', to_jsonb(v_matched_names),
        'soon_areas', to_jsonb(v_soon_names),
        'nearest_distance_m', CASE WHEN v_nearest_m < 99999999.0 THEN round(v_nearest_m)::integer ELSE NULL END,
        'nearest_area_name', NULLIF(v_nearest_name, ''),
        'lat', p_lat,
        'lng', p_lng,
        'sharelok', v_sharelok,
        'providers', v_providers,
        'admin', jsonb_build_object(
            'id', COALESCE(v_admin_id, ''),
            'nama_lengkap', COALESCE(NULLIF(v_admin_nama, ''), 'Admin Artha Global Mandiri'),
            'username', COALESCE(v_admin_user, ''),
            'wilayah', COALESCE(NULLIF(v_admin_wilayah, ''), 'Kediri'),
            'nomor_wa', COALESCE(v_admin_wa, '')
        ),
        'company', jsonb_build_object(
            'name', COALESCE(NULLIF(v_wa_cfg->>'invCompany', ''), 'ARTHA GLOBAL MANDIRI'),
            'tagline', COALESCE(NULLIF(v_wa_cfg->>'invTagline', ''), 'Layanan Internet WiFi Fiber Optik')
        )
    );
END;
$$;

-- 8. Public RPC: Catat paket pilihan pengunjung saat klik Chat WA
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
    v_pkg_id text := NULL;
    v_pkg_nama text := '';
    v_pkg_speed text := '';
    v_pkg_harga numeric := 0;
    v_label text := '';
BEGIN
    v_wa_norm := public._agm_normalize_wa(p_nomor_wa);
    IF NULLIF(trim(COALESCE(p_lead_id, '')), '') IS NULL OR v_wa_norm = '' THEN
        RETURN jsonb_build_object('ok', false);
    END IF;

    SELECT nama_provider INTO v_prov_name FROM public.provider WHERE id = p_provider_id LIMIT 1;
    SELECT id, nama_paket, COALESCE(kecepatan, ''), COALESCE(harga, 0)
    INTO v_pkg_id, v_pkg_nama, v_pkg_speed, v_pkg_harga
    FROM public.paket
    WHERE id = p_paket_id
    LIMIT 1;

    IF v_pkg_id IS NOT NULL THEN
        v_label := trim(concat_ws(' • ', NULLIF(v_prov_name, ''), v_pkg_nama, NULLIF(v_pkg_speed, ''), 'Rp ' || v_pkg_harga::text));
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

-- 9. Authenticated RPC: Klaim Lead menjadi Prospek PSB & Kunci Lead ganda admin lain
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
    v_psb_id text := NULL;
    v_owner_id text := NULL;
    v_psb_wa text := '';
    v_owner_name text := 'Admin';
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

    SELECT psb.id, psb.marketing_id, COALESCE(psb.nomor_wa, ''), COALESCE(ua.nama_lengkap, 'Admin')
    INTO v_psb_id, v_owner_id, v_psb_wa, v_owner_name
    FROM public.prospek_psb psb
    LEFT JOIN public.user_admin ua ON ua.id = psb.marketing_id
    WHERE psb.id = trim(p_prospek_id)
    LIMIT 1;

    IF v_psb_id IS NULL THEN
        RETURN jsonb_build_object('ok', false, 'message', 'Data prospek PSB tidak ditemukan.');
    END IF;

    v_wa_norm := public._agm_normalize_wa(COALESCE(NULLIF(trim(p_nomor_wa), ''), v_psb_wa));

    IF NULLIF(trim(COALESCE(p_lead_id, '')), '') IS NOT NULL THEN
        UPDATE public.crm_leads
        SET status_lead = 'Konversi PSB',
            prospek_id = v_psb_id,
            claimed_by_admin_id = v_owner_id,
            claimed_by_admin_name = v_owner_name,
            converted_at = COALESCE(converted_at, now()),
            updated_at = now()
        WHERE id = trim(p_lead_id);
    END IF;

    IF v_wa_norm <> '' THEN
        UPDATE public.crm_leads
        SET status_lead = 'Konversi PSB',
            prospek_id = v_psb_id,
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
                prospek_id = v_psb_id,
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
GRANT EXECUTE ON FUNCTION public.agm_public_submit_crm_lead(text, text, text, double precision, double precision, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_public_select_lead_paket(text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agm_claim_crm_lead_to_psb(text, text, text) TO anon, authenticated;
