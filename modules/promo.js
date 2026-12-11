// ============================================================
// MODUL STUDIO PROMOSI AI (FOTO GEMINI, ANIMASI VIDEO 10-15 DTK & CAPTION)
// File: modules/promo.js (Lazy-loaded saat sub-tab Studio Promosi dibuka)
// ============================================================

let _promoMountedUserId = '';
let _promoLogoImg = null;
let _promoVideoAbort = false;

const _promoState = {
    mode: 'photo',          // 'photo' | 'video'
    captionTab: 'fbGroup',  // 'fbGroup' | 'fbPageIg' | 'tiktok'
    photoRatio: '1:1',      // '1:1' | '4:5' | '9:16'
    photoStyle: 'modern',   // 'modern' | 'realistic' | '3d' | 'flash'
    photoOverlay: true,
    photoRawDataUrl: '',
    photoFinalDataUrl: '',
    photoHeadline: 'WiFi Cepat & Stabil untuk Rumah Anda',
    photoSubtext: 'Pasang cepat, koneksi lancar tanpa lemot. Hubungi sekarang!',
    videoDuration: 12,      // 10 | 12 | 15 (minimal 10 detik)
    videoRatio: '9:16',     // '9:16' | '1:1'
    videoStyle: 'cinematic',// 'cinematic' | 'slide' | 'pulse'
    videoAudio: 'none',     // 'none' | 'elegant' | 'upbeat'
    videoSlides: [
        { badge: 'PROMO WIFI', headline: 'Internet Lemot Bikin Emosi?', subtext: 'Saatnya pindah ke koneksi fiber stabil & ngebut!', imgDataUrl: '' },
        { badge: 'KEUNGGULAN', headline: 'Lancar Buat Kerja & Sekolah', subtext: 'Streaming HD, meeting online & game tetap mulus tanpa lag.', imgDataUrl: '' },
        { badge: 'TERJANGKAU', headline: 'Harga Hemat, Pasang Cepat', subtext: 'Cocok untuk rumah, kos & usaha di wilayah Anda.', imgDataUrl: '' },
        { badge: 'DAFTAR HARI INI', headline: 'Siap Pasang Sekarang!', subtext: 'Chat WhatsApp sekarang untuk cek lokasi & promo terbaru.', imgDataUrl: '' }
    ],
    videoBlob: null,
    videoBlobUrl: '',
    videoMime: 'video/webm',
    videoExt: 'webm',
    isRenderingVideo: false,
    captions: {
        fbGroup: '',
        fbPageIg: '',
        tiktok: ''
    },
    fbGroupsCollapsed: true,
    slidesEditorCollapsed: true
};

// ================= KONFIGURASI, KUOTA HARIAN & STORAGE PER USER =================
function _getPromoAiConfig() {
    const base = typeof DEFAULT_PROMO_AI_CONFIG !== 'undefined'
        ? DEFAULT_PROMO_AI_CONFIG
        : { geminiApiKey: '', textModel: 'gemini-2.5-flash', imageModel: 'gemini-2.5-flash-image', defaultBrandTag: 'ARTHA GLOBAL MANDIRI', dailyLimitPerUser: 15 };
    return { ...base, ...(state.promoAiConfig || {}) };
}

function _getPromoQuotaKey() {
    const uid = state.user?.id || 'guest';
    const today = typeof getWIBDateISO === 'function' ? getWIBDateISO() : new Date().toISOString().slice(0, 10);
    return `AGM_PROMO_QUOTA_V1_${uid}_${today}`;
}

function _getPromoQuotaUsed() {
    try { return Math.max(0, Number(localStorage.getItem(_getPromoQuotaKey()) || 0)); } catch (e) { return 0; }
}

function _incPromoQuotaUsed(step = 1) {
    try {
        const next = _getPromoQuotaUsed() + step;
        localStorage.setItem(_getPromoQuotaKey(), String(next));
        _updatePromoQuotaBadge();
    } catch (e) {}
}

function _checkPromoAiReadyAndQuota() {
    const cfg = _getPromoAiConfig();
    if (!String(cfg.geminiApiKey || '').trim()) {
        const hint = (typeof isRealSuper === 'function' && isRealSuper())
            ? 'Gemini API Key belum diatur! Buka menu Master → WA & Invoice → Gemini AI untuk memasukkan API Key.'
            : 'Gemini API Key belum diatur oleh Superadmin. Anda tetap bisa memakai Upload Foto / Render Tanpa AI.';
        showToast(hint, true);
        return null;
    }
    const isSuperUser = typeof isRealSuper === 'function' && isRealSuper();
    const limit = Math.max(1, Number(cfg.dailyLimitPerUser || 15));
    const used = _getPromoQuotaUsed();
    if (!isSuperUser && used >= limit) {
        showToast(`Batas pemakaian AI harian Anda (${limit}×/hari) sudah tercapai. Coba lagi besok atau gunakan mode Tanpa AI.`, true);
        return null;
    }
    return cfg;
}

function _updatePromoQuotaBadge() {
    const el = document.getElementById('promoQuotaBadge');
    if (!el) return;
    const cfg = _getPromoAiConfig();
    const hasKey = Boolean(String(cfg.geminiApiKey || '').trim());
    if (!hasKey) {
        el.className = 'px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10px] font-extrabold text-rose-500';
        el.textContent = 'API Key Belum Diatur';
        return;
    }
    if (typeof isRealSuper === 'function' && isRealSuper()) {
        el.className = 'px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-extrabold text-emerald-500';
        el.textContent = 'Gemini AI Aktif • Unlimited';
    } else {
        const used = _getPromoQuotaUsed();
        const limit = Math.max(1, Number(cfg.dailyLimitPerUser || 15));
        const rem = Math.max(0, limit - used);
        el.className = rem > 0
            ? 'px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-[10px] font-extrabold text-purple-400'
            : 'px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[10px] font-extrabold text-rose-500';
        el.textContent = `AI Hari Ini: ${used}/${limit}`;
    }
}

function _getPromoContactInfo() {
    const u = state.user || {};
    const nama = (document.getElementById('promoContactName')?.value || u.nama_lengkap || 'Admin AGM').trim();
    const waRaw = (document.getElementById('promoContactWa')?.value || u.nomor_wa || '').trim();
    const wilayah = (document.getElementById('promoTargetWilayah')?.value || u.wilayah || 'Kediri & Sekitarnya').trim();
    const pkgId = document.getElementById('promoPkgSelect')?.value || '';
    const pkg = pkgId ? (stateIndex.packages?.get(pkgId) || (state.packages || []).find(p => p.id === pkgId)) : null;
    const provName = pkg ? getProviderName(pkg.provider_id) : '';
    const waClean = typeof cleanPhone62 === 'function' && waRaw ? cleanPhone62(waRaw) : '';
    const waLink = waClean ? `https://wa.me/${waClean}` : '';
    return { nama, waRaw, waClean, waLink, wilayah, pkg, provName };
}

function _getBrandConfig() {
    const cfg = _getPromoAiConfig();
    const company = String(state.settings?.invCompany || 'ARTHA GLOBAL MANDIRI').trim();
    const tagline = String(cfg.defaultBrandTag || state.settings?.invTagline || 'WiFi Cepat & Stabil').trim();
    return { company, tagline };
}

function _ensurePromoLogoLoaded() {
    if (_promoLogoImg && _promoLogoImg.complete && _promoLogoImg.naturalWidth > 0) {
        return Promise.resolve(_promoLogoImg);
    }
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { _promoLogoImg = img; resolve(img); };
        img.onerror = () => resolve(null);
        img.src = 'assets/logo.png';
    });
}

function _loadImageFromUrl(src) {
    if (!src) return Promise.resolve(null);
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

// ================= GEMINI REST API ENGINE =================
async function _callGeminiTextJSON(promptText, cfgOverride = null) {
    const cfg = cfgOverride || _getPromoAiConfig();
    const apiKey = String(cfg.geminiApiKey || '').trim();
    if (!apiKey) throw new Error('Gemini API Key kosong.');

    const models = Array.from(new Set([
        cfg.textModel || 'gemini-2.5-flash',
        'gemini-2.5-flash',
        'gemini-2.0-flash'
    ].filter(Boolean)));

    let lastErr = null;
    for (const model of models) {
        try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: promptText }] }],
                    generationConfig: {
                        temperature: 0.85,
                        responseMimeType: 'application/json'
                    }
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const msg = data?.error?.message || `HTTP ${res.status}`;
                if (res.status === 404 || /not found|not supported/i.test(msg)) {
                    lastErr = new Error(msg);
                    continue;
                }
                throw new Error(msg);
            }
            const rawText = (data?.candidates?.[0]?.content?.parts || [])
                .map(p => p.text || '')
                .join('\n')
                .trim();
            if (!rawText) throw new Error('Respons Gemini kosong.');
            const cleaned = rawText
                .replace(/^```json\s*/i, '')
                .replace(/^```\s*/i, '')
                .replace(/```$/i, '')
                .trim();
            return JSON.parse(cleaned);
        } catch (err) {
            lastErr = err;
            if (/API key|quota|billing|permission|blocked/i.test(err.message || '')) break;
        }
    }
    throw lastErr || new Error('Gagal menghubungi Gemini Text API.');
}

async function _callGeminiImage(visualPrompt, aspectRatio = '1:1', cfgOverride = null) {
    const cfg = cfgOverride || _getPromoAiConfig();
    const apiKey = String(cfg.geminiApiKey || '').trim();
    if (!apiKey) throw new Error('Gemini API Key kosong.');

    const models = Array.from(new Set([
        cfg.imageModel || 'gemini-2.5-flash-image',
        'gemini-2.5-flash-image',
        'gemini-2.0-flash-preview-image-generation',
        'gemini-2.0-flash-exp-image-generation'
    ].filter(Boolean)));

    const tryRequest = async (model, useImageConfig) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const genCfg = { responseModalities: ['IMAGE', 'TEXT'] };
        if (useImageConfig) {
            genCfg.imageConfig = { aspectRatio: aspectRatio === '4:5' ? '3:4' : aspectRatio };
        }
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{ parts: [{ text: visualPrompt }] }],
                generationConfig: genCfg
            })
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
    };

    let lastErr = null;
    for (const model of models) {
        const supportsRatio = /2\.5|imagen|3\./i.test(model);
        let resp = await tryRequest(model, supportsRatio);
        if (!resp.ok && supportsRatio && resp.status === 400 && /imageConfig|aspectRatio|unknown name/i.test(resp.data?.error?.message || '')) {
            resp = await tryRequest(model, false);
        }
        if (!resp.ok) {
            const msg = resp.data?.error?.message || `HTTP ${resp.status}`;
            lastErr = new Error(`[${model}] ${msg}`);
            if (resp.status === 404 || /not found|not supported|modality/i.test(msg)) continue;
            if (/API key|quota|billing|permission/i.test(msg)) break;
            continue;
        }
        const parts = resp.data?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find(p => (p.inlineData && p.inlineData.data) || (p.inline_data && p.inline_data.data));
        if (imgPart) {
            const blobObj = imgPart.inlineData || imgPart.inline_data;
            const mime = blobObj.mimeType || blobObj.mime_type || 'image/png';
            return `data:${mime};base64,${blobObj.data}`;
        }
        lastErr = new Error(`[${model}] Tidak mengembalikan gambar. Coba ubah prompt agar lebih deskriptif.`);
    }
    throw lastErr || new Error('Gagal generate gambar via Gemini AI.');
}

async function testGeminiConnectionFromSettings() {
    const keyInput = document.getElementById('setGeminiApiKey')?.value.trim() || _getPromoAiConfig().geminiApiKey;
    const textModel = document.getElementById('setGeminiTextModel')?.value.trim() || _getPromoAiConfig().textModel || 'gemini-2.5-flash';
    if (!keyInput) {
        showToast('Masukkan Gemini API Key terlebih dahulu!', true);
        return;
    }
    showToast('Menguji koneksi Gemini API...');
    try {
        const res = await _callGeminiTextJSON('Balas dalam JSON persis: {"ok":true,"status":"siap"}', {
            geminiApiKey: keyInput,
            textModel
        });
        if (res && res.ok) {
            showToast(`Koneksi Gemini AI berhasil! (${textModel} aktif)`);
        } else {
            showToast('Gemini AI merespons, silakan klik Simpan Pengaturan.');
        }
    } catch (err) {
        console.error('testGeminiConnection Error:', err);
        showToast('Tes Gemini gagal: ' + (err.message || err), true);
    }
}

// ================= RENDER UI STUDIO PROMOSI =================
function renderPromoStudio() {
    const panel = document.getElementById('mktPanel-promo');
    if (!panel || !state.user) return;

    const uid = state.user.id || 'guest';
    if (_promoMountedUserId !== uid || !panel.innerHTML.trim()) {
        _promoMountedUserId = uid;
        _promoState.fbGroupsCollapsed = typeof getUserTogglePref === 'function'
            ? getUserTogglePref('panel_promoFbGroups', true)
            : true;
        _mountPromoStudioShell(panel);
    } else {
        _populatePromoPackageDropdown();
        _updatePromoQuotaBadge();
    }
}

function _populatePromoPackageDropdown() {
    const sel = document.getElementById('promoPkgSelect');
    if (!sel) return;
    const prev = sel.value;
    sel.innerHTML = '<option value="">Tanpa Paket Spesifik (Bebas)</option>' +
        (state.packages || []).map(p => {
            const prov = typeof getProviderName === 'function' ? getProviderName(p.provider_id) : '';
            return `<option value="${p.id}">${escapeHtml(prov)} • ${escapeHtml(p.nama_paket)} (${escapeHtml(p.kecepatan || '-')}) - ${formatRupiah(p.harga)}</option>`;
        }).join('');
    if (prev && [...sel.options].some(o => o.value === prev)) sel.value = prev;
}

function _mountPromoStudioShell(panel) {
    const u = state.user || {};
    const defaultWa = u.nomor_wa || '';
    const defaultWil = u.wilayah || 'Kediri & Sekitarnya';
    const isPhoto = _promoState.mode === 'photo';

    panel.innerHTML = `
        <!-- HEADER STUDIO PROMOSI -->
        <div class="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h2 class="text-sm sm:text-base font-bold flex items-center gap-1.5">
                        <i class="fa-solid fa-wand-magic-sparkles text-purple-400"></i>
                        <span>Studio Promosi AI</span>
                    </h2>
                    <p class="text-[11px] text-slate-500 dark:text-slate-400">Generate Foto AI, Animasi Video (10–15 dtk) &amp; Caption 3 Platform untuk FB Grup, FB Page/Profil, IG &amp; TikTok</p>
                </div>
                <span id="promoQuotaBadge" class="px-2 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-[10px] font-extrabold text-purple-400">Siap</span>
            </div>

            <!-- IDENTITAS KONTAK PROMOSI (OTOMATIS DARI AKUN ADMIN LOGIN) -->
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs">
                <div>
                    <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Nama Kontak (Di Poster/Caption)</label>
                    <input id="promoContactName" oninput="redrawPromoPhotoCanvas()" value="${escapeHtml(u.nama_lengkap || '')}" placeholder="Nama Anda..." class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-semibold">
                </div>
                <div>
                    <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Nomor WA Kontak</label>
                    <input id="promoContactWa" oninput="redrawPromoPhotoCanvas()" value="${escapeHtml(defaultWa)}" placeholder="08..." class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-mono">
                </div>
                <div>
                    <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Target Wilayah</label>
                    <input id="promoTargetWilayah" oninput="redrawPromoPhotoCanvas()" value="${escapeHtml(defaultWil)}" placeholder="Mis: Pare, Gurah, Kediri..." class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600">
                </div>
                <div>
                    <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sorot Paket WiFi (Opsional)</label>
                    <select id="promoPkgSelect" onchange="redrawPromoPhotoCanvas()" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-medium"></select>
                </div>
            </div>

            <!-- PILIH MODE KONTEN: FOTO AI / VIDEO ANIMASI -->
            <div class="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs font-bold">
                <button id="promoModeBtn-photo" type="button" onclick="switchPromoMode('photo')" class="py-2 px-3 rounded-lg ${isPhoto ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500'}">
                    <i class="fa-solid fa-image mr-1"></i>Foto / Poster AI
                </button>
                <button id="promoModeBtn-video" type="button" onclick="switchPromoMode('video')" class="py-2 px-3 rounded-lg ${!isPhoto ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500'}">
                    <i class="fa-solid fa-clapperboard mr-1"></i>Animasi Video (10–15 dtk)
                </button>
            </div>
        </div>

        <!-- AREA KREATOR (PROMPT + PREVIEW) -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <!-- KOLOM KIRI: INPUT IDE & PENGATURAN -->
            <div class="space-y-3">
                <div class="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                    <div class="flex items-center justify-between gap-2">
                        <label class="font-bold text-slate-700 dark:text-slate-200"><i class="fa-solid fa-lightbulb text-amber-500 mr-1"></i>Ide / Prompt Promosi Anda</label>
                        <select id="promoToneSelect" class="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-[11px] font-bold">
                            <option value="santai">Gaya: Santai &amp; Lokal Kediri</option>
                            <option value="profesional">Gaya: Profesional &amp; Elegan</option>
                            <option value="promo">Gaya: Promo Kilat / Diskon</option>
                            <option value="soft">Gaya: Soft-Selling / Cerita</option>
                        </select>
                    </div>
                    <textarea id="promoIdeaInput" rows="3" placeholder="Tulis ide bebas Anda... Misal: Promo pasang WiFi murah khusus warga Pare &amp; sekitarnya, cocok untuk kerja WFH, anak sekolah &amp; nonton YouTube tanpa buffering, pemasangan cepat hari ini!" class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs sm:text-sm leading-relaxed"></textarea>
                    <div class="flex flex-wrap gap-1.5">
                        <button type="button" onclick="applyPromoIdeaPreset('baru')" class="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-600 dark:text-amber-300 text-[10px] font-bold">+ Promo Pasang Baru</button>
                        <button type="button" onclick="applyPromoIdeaPreset('keluarga')" class="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-500 text-[10px] font-bold">+ WiFi Keluarga &amp; Sekolah</button>
                        <button type="button" onclick="applyPromoIdeaPreset('ganti')" class="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500 text-[10px] font-bold">+ Pindah dari WiFi Lemot</button>
                        <button type="button" onclick="applyPromoIdeaPreset('usaha')" class="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-500 text-[10px] font-bold">+ WiFi Warung / Usaha</button>
                    </div>

                    <!-- KONTROL KHUSUS MODE FOTO -->
                    <div id="promoPhotoControls" class="${isPhoto ? 'space-y-2.5' : 'hidden space-y-2.5'} pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Rasio Gambar</label>
                                <select id="promoPhotoRatio" onchange="onPromoPhotoRatioChange(this.value)" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="1:1" selected>1:1 • Feed FB &amp; IG</option>
                                    <option value="4:5">4:5 • Portrait FB &amp; IG</option>
                                    <option value="9:16">9:16 • Story / Reels / TikTok</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Gaya Visual AI</label>
                                <select id="promoPhotoStyle" onchange="_promoState.photoStyle = this.value" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="modern" selected>Modern Elegan (Navy &amp; Gold)</option>
                                    <option value="realistic">Foto Realistis Keluarga / Rumah</option>
                                    <option value="3d">Ilustrasi 3D Cerah &amp; Bersih</option>
                                    <option value="flash">Desain Promo Kilat Kontras</option>
                                </select>
                            </div>
                        </div>

                        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Judul Poster (Bisa Edit Langsung)</label>
                                <input id="promoPhotoHeadline" oninput="_promoState.photoHeadline = this.value; redrawPromoPhotoCanvas()" value="${escapeHtml(_promoState.photoHeadline)}" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Sub-Teks Poster</label>
                                <input id="promoPhotoSubtext" oninput="_promoState.photoSubtext = this.value; redrawPromoPhotoCanvas()" value="${escapeHtml(_promoState.photoSubtext)}" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600">
                            </div>
                        </div>

                        <label class="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                            <input id="promoPhotoOverlayChk" type="checkbox" checked onchange="_promoState.photoOverlay = this.checked; redrawPromoPhotoCanvas()" class="w-4 h-4 rounded">
                            <span>Tempel Logo AGM, Judul &amp; Nomor WA Otomatis di Poster</span>
                        </label>

                        <div class="flex flex-wrap gap-2 pt-1">
                            <button id="btnGenPromoPhoto" type="button" onclick="generatePromoAiPhoto()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow flex items-center justify-center gap-1.5">
                                <i class="fa-solid fa-wand-magic-sparkles"></i><span>Generate Foto AI + Caption</span>
                            </button>
                            <label class="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow cursor-pointer inline-flex items-center gap-1.5">
                                <i class="fa-solid fa-upload"></i><span>Upload Foto</span>
                                <input type="file" accept="image/*" onchange="onPromoPhotoUpload(this)" class="hidden">
                            </label>
                            <button type="button" onclick="renderPosterTemplateNoAi()" class="py-2.5 px-3 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold text-xs">
                                <i class="fa-solid fa-palette mr-1"></i>Tanpa AI
                            </button>
                        </div>
                    </div>

                    <!-- KONTROL KHUSUS MODE ANIMASI VIDEO (10-15 DETIK) -->
                    <div id="promoVideoControls" class="${!isPhoto ? 'space-y-2.5' : 'hidden space-y-2.5'} pt-2 border-t border-slate-200 dark:border-slate-700">
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Durasi Video</label>
                                <select id="promoVideoDuration" onchange="_promoState.videoDuration = Number(this.value) || 12" class="w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="10">10 Detik</option>
                                    <option value="12" selected>12 Detik</option>
                                    <option value="15">15 Detik</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Rasio Video</label>
                                <select id="promoVideoRatio" onchange="_promoState.videoRatio = this.value" class="w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="9:16" selected>9:16 (Reels/TikTok)</option>
                                    <option value="1:1">1:1 (Feed FB/IG)</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Gaya Animasi</label>
                                <select id="promoVideoStyle" onchange="_promoState.videoStyle = this.value" class="w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="cinematic" selected>Cinematic Zoom</option>
                                    <option value="slide">Dynamic Slide</option>
                                    <option value="pulse">Promo Pulse</option>
                                </select>
                            </div>
                            <div>
                                <label class="block text-[10px] font-bold uppercase text-slate-400 mb-1">Audio Video</label>
                                <select id="promoVideoAudio" onchange="_promoState.videoAudio = this.value" class="w-full px-2 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 font-bold">
                                    <option value="none" selected>Tanpa Audio</option>
                                    <option value="elegant">Musik Elegan</option>
                                    <option value="upbeat">Musik Ceria</option>
                                </select>
                            </div>
                        </div>

                        <div class="flex flex-wrap gap-2">
                            <button id="btnGenVideoPlan" type="button" onclick="generatePromoVideoScriptAndVisuals()" class="flex-1 py-2.5 px-3 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold text-xs shadow flex items-center justify-center gap-1.5">
                                <i class="fa-solid fa-sparkles"></i><span>1. Buat Skrip &amp; Visual AI</span>
                            </button>
                            <button id="btnRenderMotionVideo" type="button" onclick="renderPromoMotionVideo()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow flex items-center justify-center gap-1.5">
                                <i class="fa-solid fa-film"></i><span>2. Render Video Animasi</span>
                            </button>
                        </div>

                        <!-- PROGRESS RENDER VIDEO -->
                        <div id="promoVideoProgressWrap" class="hidden p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                            <div class="flex items-center justify-between text-[11px] font-bold text-amber-500">
                                <span id="promoVideoProgressText"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Merender animasi video...</span>
                                <button type="button" onclick="cancelPromoVideoRender()" class="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px]">Batal</button>
                            </div>
                            <div class="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-900 overflow-hidden">
                                <div id="promoVideoProgressBar" class="h-full gold-gradient transition-all" style="width:0%"></div>
                            </div>
                        </div>

                        <!-- EDITOR 4 SLIDE STORYBOARD (DEFAULT TUTUP) -->
                        <div class="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                            <div onclick="togglePromoSlidesEditor()" class="px-3 py-2 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2 cursor-pointer select-none">
                                <span class="text-[11px] font-bold text-slate-600 dark:text-slate-300"><i class="fa-solid fa-layer-group text-amber-500 mr-1"></i>Edit 4 Adegan Video &amp; Foto Slide</span>
                                <button id="btnTogglePromoSlides" type="button" onclick="event.stopPropagation(); togglePromoSlidesEditor()" class="px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-[10px] font-bold inline-flex items-center gap-1">
                                    <i class="fa-solid fa-chevron-down"></i><span>Buka</span>
                                </button>
                            </div>
                            <div id="promoSlidesEditorBody" class="hidden p-2.5 space-y-2 bg-white dark:bg-slate-800"></div>
                        </div>
                    </div>
                </div>

                <!-- CAPTION 3 PLATFORM (FB GRUP / FB PAGE & IG / TIKTOK) -->
                <div class="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="font-bold text-slate-700 dark:text-slate-200"><i class="fa-solid fa-pen-nib text-amber-500 mr-1"></i>Caption Siap Posting (3 Platform)</span>
                        <button id="btnGenPromoCaptions" type="button" onclick="generatePromoCaptions()" class="px-2.5 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-[11px] shadow">
                            <i class="fa-solid fa-wand-sparkles mr-1"></i>Buat / Acak Caption AI
                        </button>
                    </div>
                    <div class="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                        <button id="promoCapTab-fbGroup" type="button" onclick="switchPromoCaptionTab('fbGroup')" class="py-1.5 px-2 rounded-lg gold-gradient text-slate-950 font-extrabold">FB Grup</button>
                        <button id="promoCapTab-fbPageIg" type="button" onclick="switchPromoCaptionTab('fbPageIg')" class="py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500">FB Page / IG</button>
                        <button id="promoCapTab-tiktok" type="button" onclick="switchPromoCaptionTab('tiktok')" class="py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500">TikTok</button>
                    </div>
                    <textarea id="promoCaptionTextarea" rows="5" oninput="onPromoCaptionEdit(this.value)" placeholder="Caption otomatis akan muncul di sini setelah Generate AI (atau ketik manual)..." class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs leading-relaxed"></textarea>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="text-[10px] text-slate-400">Otomatis menyertakan link WA &amp; variasi kalimat anti-spam.</span>
                        <button type="button" onclick="copyPromoCaption()" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shadow">
                            <i class="fa-solid fa-copy mr-1"></i>Salin Caption
                        </button>
                    </div>
                </div>
            </div>

            <!-- KOLOM KANAN: PREVIEW HASIL & AKSI BAGIKAN -->
            <div class="space-y-3">
                <div class="bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2.5 text-xs">
                    <div class="flex items-center justify-between gap-2">
                        <span class="font-bold text-slate-700 dark:text-slate-200"><i class="fa-solid fa-eye text-amber-500 mr-1"></i>Preview Hasil Konten</span>
                        <span id="promoPreviewMeta" class="text-[10px] font-bold text-slate-400">1080×1080 • PNG</span>
                    </div>

                    <!-- PREVIEW FOTO -->
                    <div id="promoPhotoPreviewWrap" class="${isPhoto ? '' : 'hidden'} flex justify-center items-center bg-slate-100 dark:bg-slate-950 rounded-xl p-2 border border-slate-200 dark:border-slate-700 min-h-[260px]">
                        <canvas id="promoPhotoCanvas" class="max-w-full max-h-[440px] rounded-lg shadow-lg" style="width:auto;height:auto;"></canvas>
                    </div>

                    <!-- PREVIEW VIDEO -->
                    <div id="promoVideoPreviewWrap" class="${!isPhoto ? '' : 'hidden'} flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-950 rounded-xl p-2 border border-slate-200 dark:border-slate-700 min-h-[260px] gap-2">
                        <canvas id="promoVideoLiveCanvas" class="hidden max-w-full max-h-[420px] rounded-lg shadow-lg"></canvas>
                        <video id="promoVideoPlayer" controls playsinline loop class="hidden max-w-full max-h-[440px] rounded-lg shadow-lg bg-black"></video>
                        <div id="promoVideoPlaceholder" class="p-6 text-center space-y-2 text-slate-400">
                            <i class="fa-solid fa-clapperboard text-3xl text-amber-500 opacity-75"></i>
                            <div class="font-bold text-slate-600 dark:text-slate-300">Video Animasi Siap Dirender (10–15 Detik)</div>
                            <p class="text-[11px] max-w-xs mx-auto">Ketik ide Anda di sebelah kiri, klik <b>1. Buat Skrip &amp; Visual AI</b> lalu klik <b>2. Render Video Animasi</b>.</p>
                        </div>
                    </div>

                    <!-- TOMBOL UNDUH & BAGIKAN MULTI-PLATFORM -->
                    <div class="grid grid-cols-2 gap-2 pt-1">
                        <button type="button" onclick="downloadPromoAsset()" class="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs shadow flex items-center justify-center gap-1.5">
                            <i class="fa-solid fa-download"></i><span id="promoDownloadLabel">Unduh Poster (.PNG)</span>
                        </button>
                        <button type="button" onclick="sharePromoAsset()" class="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow flex items-center justify-center gap-1.5">
                            <i class="fa-solid fa-share-nodes"></i><span>Bagikan ke Sosmed</span>
                        </button>
                    </div>

                    <!-- SHORTCUT BUKA PLATFORM -->
                    <div class="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                        <div class="text-[10px] font-bold uppercase text-slate-400">Buka Cepat Aplikasi / Tujuan Posting (Otomatis Salin Caption):</div>
                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-bold">
                            <button type="button" onclick="openPromoPlatformShortcut('fb_profile')" class="py-1.5 px-2 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 border border-blue-500/30 text-blue-500"><i class="fa-brands fa-facebook mr-1"></i>FB Profil</button>
                            <button type="button" onclick="openPromoPlatformShortcut('fb_page')" class="py-1.5 px-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-500"><i class="fa-solid fa-flag mr-1"></i>FB Page</button>
                            <button type="button" onclick="openPromoPlatformShortcut('ig')" class="py-1.5 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500"><i class="fa-brands fa-instagram mr-1"></i>Instagram</button>
                            <button type="button" onclick="openPromoPlatformShortcut('tiktok')" class="py-1.5 px-2 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-400"><i class="fa-brands fa-tiktok mr-1"></i>TikTok</button>
                        </div>
                    </div>
                </div>

                <!-- DAFTAR GRUP FACEBOOK TARGET PER ADMIN (ANTI-SPAM TRACKER, DEFAULT TUTUP) -->
                <div class="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden text-xs">
                    <div onclick="togglePromoFbGroupsCollapse()" class="p-3 flex items-center justify-between gap-2 cursor-pointer select-none">
                        <div class="flex items-center gap-1.5 min-w-0">
                            <span class="font-bold text-slate-700 dark:text-slate-200 truncate"><i class="fa-solid fa-users-rectangle text-blue-500 mr-1.5"></i>Daftar Grup FB Target Saya</span>
                            <span id="promoFbGroupCountBadge" class="px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-[10px] font-extrabold text-blue-500 shrink-0">0 Grup</span>
                        </div>
                        <button id="btnTogglePromoFbGroups" type="button" onclick="event.stopPropagation(); togglePromoFbGroupsCollapse()" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0">
                            <i class="fa-solid ${_promoState.fbGroupsCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i><span>${_promoState.fbGroupsCollapsed ? 'Buka' : 'Tutup'}</span>
                        </button>
                    </div>
                    <div id="promoFbGroupsBody" class="${_promoState.fbGroupsCollapsed ? 'hidden ' : ''}p-3 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                        <div class="flex flex-col sm:flex-row gap-1.5">
                            <input id="promoNewFbName" type="text" placeholder="Nama Grup (mis: Info Pare Kediri)" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600">
                            <input id="promoNewFbUrl" type="url" placeholder="Link Grup FB (https://facebook.com/groups/...)" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600">
                            <button type="button" onclick="addPromoFbGroup()" class="py-1.5 px-3 rounded-lg gold-gradient text-slate-950 font-extrabold shrink-0">+ Simpan</button>
                        </div>
                        <div id="promoFbGroupsList" class="space-y-1.5"></div>
                        <div class="text-[10px] text-slate-400">
                            <i class="fa-solid fa-shield-halved text-emerald-500 mr-1"></i>Aman dari blokir Meta: klik <b>Salin &amp; Buka</b> untuk menyalin caption FB Grup + mencatat jadwal terakhir post (peringatan otomatis jika &lt;24 jam).
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;

    _populatePromoPackageDropdown();
    _updatePromoQuotaBadge();
    _renderPromoSlidesEditor();
    _renderPromoFbGroupsList();
    _syncDefaultCaptionsIfEmpty();
    redrawPromoPhotoCanvas();
}

function switchPromoMode(mode) {
    _promoState.mode = mode === 'video' ? 'video' : 'photo';
    const isPhoto = _promoState.mode === 'photo';

    const bPhoto = document.getElementById('promoModeBtn-photo');
    const bVideo = document.getElementById('promoModeBtn-video');
    if (bPhoto) bPhoto.className = `py-2 px-3 rounded-lg ${isPhoto ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500'}`;
    if (bVideo) bVideo.className = `py-2 px-3 rounded-lg ${!isPhoto ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500'}`;

    document.getElementById('promoPhotoControls')?.classList.toggle('hidden', !isPhoto);
    document.getElementById('promoVideoControls')?.classList.toggle('hidden', isPhoto);
    document.getElementById('promoPhotoPreviewWrap')?.classList.toggle('hidden', !isPhoto);
    document.getElementById('promoVideoPreviewWrap')?.classList.toggle('hidden', isPhoto);

    const dlLbl = document.getElementById('promoDownloadLabel');
    if (dlLbl) dlLbl.textContent = isPhoto ? 'Unduh Poster (.PNG)' : `Unduh Video (.${(_promoState.videoExt || 'mp4').toUpperCase()})`;

    const metaEl = document.getElementById('promoPreviewMeta');
    if (metaEl) {
        if (isPhoto) {
            const dim = _getPhotoCanvasDims(_promoState.photoRatio);
            metaEl.textContent = `${dim.w}×${dim.h} • PNG`;
        } else {
            metaEl.textContent = _promoState.videoBlob
                ? `${_promoState.videoDuration} dtk • ${(_promoState.videoBlob.size / (1024 * 1024)).toFixed(2)} MB • ${_promoState.videoExt.toUpperCase()}`
                : `${_promoState.videoDuration} dtk • ${_promoState.videoRatio} • Siap Render`;
        }
    }
    if (isPhoto) redrawPromoPhotoCanvas();
}

function applyPromoIdeaPreset(type) {
    const c = _getPromoContactInfo();
    const pkgText = c.pkg ? `paket ${c.pkg.nama_paket} (${c.pkg.kecepatan}) hanya ${formatRupiah(c.pkg.harga)}/bulan` : 'paket WiFi rumahan harga terjangkau';
    const presets = {
        baru: `Promo pasang WiFi baru khusus wilayah ${c.wilayah}! Tersedia ${pkgText}. Koneksi fiber kencang, stabil untuk streaming, kerja & sekolah, pemasangan cepat dan dibantu sampai aktif.`,
        keluarga: `Bingung kuota HP keluarga cepat habis? Pasang WiFi rumah ${pkgText} di area ${c.wilayah}. Satu rumah puas internetan bareng, lancar buat YouTube, anak sekolah, dan kerja WFH!`,
        ganti: `Capek sama WiFi lama yang sering lemot dan putus-putus? Yuk pindah ke WiFi fiber stabil khusus area ${c.wilayah}, ${pkgText}. Teknisi lokal responsif siap bantu pemasangan cepat!`,
        usaha: `Bikin pelanggan makin betah nongkrong di warung, kafe, kos, atau tempat usaha Anda di ${c.wilayah}! Pasang WiFi ${pkgText}, stabil dipakai ramai-ramai tanpa lemot.`
    };
    const inp = document.getElementById('promoIdeaInput');
    if (inp) inp.value = presets[type] || presets.baru;
    showToast('Contoh ide promosi diisi — silakan ubah sesuai kreativitas Anda.');
}

// ================= MODE 1: FOTO AI GEMINI & BRANDED POSTER CANVAS =================
function _getPhotoCanvasDims(ratio) {
    if (ratio === '9:16') return { w: 1080, h: 1920 };
    if (ratio === '4:5') return { w: 1080, h: 1350 };
    return { w: 1080, h: 1080 };
}

function onPromoPhotoRatioChange(ratio) {
    _promoState.photoRatio = ratio || '1:1';
    const metaEl = document.getElementById('promoPreviewMeta');
    const dim = _getPhotoCanvasDims(_promoState.photoRatio);
    if (metaEl && _promoState.mode === 'photo') metaEl.textContent = `${dim.w}×${dim.h} • PNG`;
    redrawPromoPhotoCanvas();
}

function onPromoPhotoUpload(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        _promoState.photoRawDataUrl = String(reader.result || '');
        redrawPromoPhotoCanvas();
        showToast('Foto berhasil dimuat ke preview poster!');
    };
    reader.readAsDataURL(file);
    inputEl.value = '';
}

function renderPosterTemplateNoAi() {
    const idea = (document.getElementById('promoIdeaInput')?.value || '').trim();
    const c = _getPromoContactInfo();
    _promoState.photoRawDataUrl = '';
    if (idea) {
        const words = idea.replace(/\s+/g, ' ').split(' ');
        _promoState.photoHeadline = words.slice(0, 7).join(' ');
        _promoState.photoSubtext = words.slice(7, 20).join(' ') || (c.pkg ? `${c.pkg.nama_paket} ${c.pkg.kecepatan} • ${formatRupiah(c.pkg.harga)}/bln` : 'Koneksi WiFi cepat, stabil & pemasangan cepat!');
    } else if (c.pkg) {
        _promoState.photoHeadline = `WiFi ${c.pkg.kecepatan} Cuma ${formatRupiah(c.pkg.harga)}`;
        _promoState.photoSubtext = `${c.pkg.nama_paket} • Pasang cepat area ${c.wilayah}`;
    }
    const hlEl = document.getElementById('promoPhotoHeadline');
    const subEl = document.getElementById('promoPhotoSubtext');
    if (hlEl) hlEl.value = _promoState.photoHeadline;
    if (subEl) subEl.value = _promoState.photoSubtext;
    _promoState.photoOverlay = true;
    const chk = document.getElementById('promoPhotoOverlayChk');
    if (chk) chk.checked = true;
    _syncDefaultCaptionsIfEmpty(true);
    redrawPromoPhotoCanvas();
    showToast('Poster template AGM berhasil dirender tanpa kuota AI!');
}

async function generatePromoAiPhoto() {
    const cfg = _checkPromoAiReadyAndQuota();
    if (!cfg) return;
    const idea = (document.getElementById('promoIdeaInput')?.value || '').trim();
    if (!idea) {
        showToast('Tulis dulu ide / prompt promosi Anda!', true);
        return;
    }

    const btn = document.getElementById('btnGenPromoPhoto');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Gemini sedang membuat foto...</span>';
    }

    try {
        const c = _getPromoContactInfo();
        const brand = _getBrandConfig();
        const tone = document.getElementById('promoToneSelect')?.value || 'santai';
        const styleDescMap = {
            modern: 'sleek modern dark navy blue and warm champagne gold tech aesthetic, subtle fiber-optic light waves, clean composition, studio lighting',
            realistic: 'warm authentic Indonesian family happily using laptop and smartphones at a clean modern home living room, bright natural daylight, candid commercial photography',
            '3d': 'vibrant clean 3D isometric illustration of a glowing high-speed WiFi router and happy modern home connectivity, soft studio lighting, smooth gradients',
            flash: 'bold high-contrast energetic promotional background with dynamic light rays, deep royal blue and vibrant gold/amber accents, clean space for overlay text'
        };
        const styleDesc = styleDescMap[_promoState.photoStyle] || styleDescMap.modern;
        const pkgLine = c.pkg ? `Paket disorot: ${c.provName} ${c.pkg.nama_paket} (${c.pkg.kecepatan}) harga ${formatRupiah(c.pkg.harga)}/bulan.` : '';

        // 1. Minta Gemini Text meracik headline poster + prompt visual Inggris bersih (tanpa teks di gambar AI) + 3 caption
        const planPrompt = `Kamu adalah ahli copywriting & creative director ISP WiFi lokal di Indonesia (${brand.company}).
Ide admin: "${idea}"
Wilayah target: ${c.wilayah}
Kontak admin: ${c.nama} (WA: ${c.waRaw || '-'} ${c.waLink ? '/ ' + c.waLink : ''})
${pkgLine}
Gaya bahasa: ${tone}

Buat output JSON PERSIS dengan struktur berikut (tanpa teks lain):
{
  "headline": "Judul singkat maksimal 6 kata bahasa Indonesia yang kuat untuk poster",
  "subtext": "Sub-judul singkat maksimal 12 kata bahasa Indonesia",
  "imagePromptEn": "Detailed English visual prompt for a clean promotional background image matching the admin idea, style: ${styleDesc}. IMPORTANT: leave clean breathing space near the bottom for contact info, strictly NO text, NO letters, NO numbers, NO watermarks inside the generated image.",
  "fbGroup": "Caption promosi gaya ramah warga lokal untuk Facebook Grup (maks 500 karakter, sertakan WA admin, tanpa spam hashtag berlebihan)",
  "fbPageIg": "Caption rapi untuk Facebook Page / Profil & Instagram (pakai bullet singkat, CTA ke WA admin, 5-7 hashtag lokal Kediri/WiFi)",
  "tiktok": "Caption singkat punchy untuk TikTok (hook awal kuat, CTA WA/bio, 4-6 hashtag)"
}`;

        const plan = await _callGeminiTextJSON(planPrompt, cfg);
        if (plan.headline) {
            _promoState.photoHeadline = String(plan.headline).trim();
            const hlEl = document.getElementById('promoPhotoHeadline');
            if (hlEl) hlEl.value = _promoState.photoHeadline;
        }
        if (plan.subtext) {
            _promoState.photoSubtext = String(plan.subtext).trim();
            const subEl = document.getElementById('promoPhotoSubtext');
            if (subEl) subEl.value = _promoState.photoSubtext;
        }
        if (plan.fbGroup || plan.fbPageIg || plan.tiktok) {
            _promoState.captions.fbGroup = String(plan.fbGroup || '').trim();
            _promoState.captions.fbPageIg = String(plan.fbPageIg || '').trim();
            _promoState.captions.tiktok = String(plan.tiktok || '').trim();
            _refreshPromoCaptionTextarea();
        }

        // 2. Generate foto via Gemini Image API
        const finalImgPrompt = `${plan.imagePromptEn || idea}. Visual style: ${styleDesc}. Strictly NO text, NO words, NO letters, NO logos, NO watermark in the image. High quality commercial visual.`;
        const dataUrl = await _callGeminiImage(finalImgPrompt, _promoState.photoRatio, cfg);
        _promoState.photoRawDataUrl = dataUrl;

        _incPromoQuotaUsed(1);
        await redrawPromoPhotoCanvas();
        showToast('Foto AI & Caption 3 Platform berhasil dibuat!');
    } catch (err) {
        console.error('generatePromoAiPhoto Error:', err);
        showToast('Gagal generate foto AI: ' + (err.message || err), true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

function _drawCoverImage(ctx, img, w, h, zoom = 1, panX = 0, panY = 0) {
    const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
    const boxRatio = w / Math.max(1, h);
    let drawW = w;
    let drawH = h;
    if (imgRatio > boxRatio) {
        drawH = h * zoom;
        drawW = drawH * imgRatio;
    } else {
        drawW = w * zoom;
        drawH = drawW / imgRatio;
    }
    const dx = (w - drawW) / 2 + panX;
    const dy = (h - drawH) / 2 + panY;
    ctx.drawImage(img, dx, dy, drawW, drawH);
}

function _drawRoundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
}

function _wrapCanvasLines(ctx, text, maxWidth, maxLines = 3) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let current = words[0];
    for (let i = 1; i < words.length; i++) {
        const test = current + ' ' + words[i];
        if (ctx.measureText(test).width <= maxWidth) {
            current = test;
        } else {
            lines.push(current);
            current = words[i];
            if (lines.length >= maxLines - 1) {
                const rest = words.slice(i).join(' ');
                let trimmed = rest;
                while (trimmed.length > 3 && ctx.measureText(trimmed + '…').width > maxWidth) {
                    trimmed = trimmed.slice(0, -1);
                }
                lines.push(trimmed === rest ? rest : trimmed + '…');
                return lines;
            }
        }
    }
    lines.push(current);
    return lines.slice(0, maxLines);
}

function _drawDefaultPosterBg(ctx, w, h, variant = 0) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    if (variant % 3 === 1) {
        grad.addColorStop(0, '#0b1829');
        grad.addColorStop(0.55, '#132a46');
        grad.addColorStop(1, '#09111d');
    } else if (variant % 3 === 2) {
        grad.addColorStop(0, '#101d30');
        grad.addColorStop(0.5, '#1b2c44');
        grad.addColorStop(1, '#0f172a');
    } else {
        grad.addColorStop(0, '#0b1524');
        grad.addColorStop(0.5, '#152842');
        grad.addColorStop(1, '#0c1322');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Dekorasi glow lingkaran emas & biru lembut
    const g1 = ctx.createRadialGradient(w * 0.82, h * 0.2, 20, w * 0.82, h * 0.2, w * 0.55);
    g1.addColorStop(0, 'rgba(212, 175, 55, 0.24)');
    g1.addColorStop(1, 'rgba(212, 175, 55, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, w, h);

    const g2 = ctx.createRadialGradient(w * 0.15, h * 0.72, 20, w * 0.15, h * 0.72, w * 0.5);
    g2.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    g2.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, w, h);

    // Garis grid tipis modern
    ctx.strokeStyle = 'rgba(255,255,255,0.04)';
    ctx.lineWidth = 1;
    const step = Math.round(w / 10);
    for (let x = step; x < w; x += step) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }
}

async function redrawPromoPhotoCanvas() {
    const canvas = document.getElementById('promoPhotoCanvas');
    if (!canvas) return;
    const { w, h } = _getPhotoCanvasDims(_promoState.photoRatio);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bgImg = _promoState.photoRawDataUrl ? await _loadImageFromUrl(_promoState.photoRawDataUrl) : null;
    if (bgImg) {
        _drawCoverImage(ctx, bgImg, w, h, 1, 0, 0);
    } else {
        _drawDefaultPosterBg(ctx, w, h, 0);
    }

    if (_promoState.photoOverlay) {
        const c = _getPromoContactInfo();
        const brand = _getBrandConfig();
        const logo = await _ensurePromoLogoLoaded();
        const pad = Math.round(w * 0.055);

        // Vignette atas & bawah agar teks 100% terbaca tajam
        const topGrad = ctx.createLinearGradient(0, 0, 0, h * 0.25);
        topGrad.addColorStop(0, 'rgba(8, 15, 28, 0.78)');
        topGrad.addColorStop(1, 'rgba(8, 15, 28, 0)');
        ctx.fillStyle = topGrad;
        ctx.fillRect(0, 0, w, h * 0.25);

        const botGrad = ctx.createLinearGradient(0, h * 0.42, 0, h);
        botGrad.addColorStop(0, 'rgba(8, 15, 28, 0)');
        botGrad.addColorStop(0.55, 'rgba(8, 15, 28, 0.84)');
        botGrad.addColorStop(1, 'rgba(8, 15, 28, 0.96)');
        ctx.fillStyle = botGrad;
        ctx.fillRect(0, h * 0.42, w, h * 0.58);

        // Bingkai garis tipis emas elegan
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
        ctx.lineWidth = 4;
        _drawRoundRect(ctx, 20, 20, w - 40, h - 40, 32);
        ctx.stroke();

        // Top-left Brand Pill + Logo
        const pillH = 74;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        _drawRoundRect(ctx, pad, pad, Math.min(w * 0.62, 540), pillH, 18);
        ctx.fill();
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();

        let textStartX = pad + 20;
        if (logo) {
            ctx.fillStyle = '#ffffff';
            _drawRoundRect(ctx, pad + 12, pad + 11, 52, 52, 12);
            ctx.fill();
            ctx.drawImage(logo, pad + 16, pad + 15, 44, 44);
            textStartX = pad + 78;
        }
        ctx.fillStyle = '#ffffff';
        ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(brand.company.slice(0, 24), textStartX, pad + 29);
        ctx.fillStyle = '#f5cb69';
        ctx.font = '700 16px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(c.wilayah.slice(0, 30), textStartX, pad + 54);

        // Top-right Badge Paket (jika dipilih)
        if (c.pkg) {
            const badgeW = 290;
            const bx = w - pad - badgeW;
            const bgGold = ctx.createLinearGradient(bx, pad, bx + badgeW, pad + 92);
            bgGold.addColorStop(0, '#f0d58c');
            bgGold.addColorStop(1, '#b59247');
            ctx.fillStyle = bgGold;
            _drawRoundRect(ctx, bx, pad, badgeW, 92, 20);
            ctx.fill();
            ctx.fillStyle = '#0f172a';
            ctx.textAlign = 'center';
            ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
            ctx.fillText(`${c.pkg.nama_paket} • ${c.pkg.kecepatan || ''}`.slice(0, 22), bx + badgeW / 2, pad + 30);
            ctx.font = '900 32px "Plus Jakarta Sans", sans-serif';
            ctx.fillText(formatRupiah(c.pkg.harga), bx + badgeW / 2, pad + 64);
            ctx.textAlign = 'left';
        }

        // Bottom CTA Box (Kontak WA Admin)
        const ctaH = 92;
        const ctaY = h - pad - ctaH;
        const ctaGrad = ctx.createLinearGradient(pad, ctaY, w - pad, ctaY + ctaH);
        ctaGrad.addColorStop(0, '#10b981');
        ctaGrad.addColorStop(1, '#059669');
        ctx.fillStyle = ctaGrad;
        _drawRoundRect(ctx, pad, ctaY, w - pad * 2, ctaH, 22);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '800 20px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`HUBUNGI / DAFTAR VIA WHATSAPP • ${c.nama.toUpperCase()}`.slice(0, 44), w / 2, ctaY + 31);
        ctx.font = '900 34px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(c.waRaw ? `WA: ${c.waRaw}` : 'Chat Admin Sekarang', w / 2, ctaY + 67);
        ctx.textAlign = 'left';

        // Subtext & Headline di atas CTA
        const maxTxtW = w - pad * 2;
        ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
        const subLines = _wrapCanvasLines(ctx, _promoState.photoSubtext || '', maxTxtW, 2);
        const subLineH = 38;
        let curY = ctaY - 30 - (subLines.length * subLineH);

        ctx.fillStyle = '#e2e8f0';
        subLines.forEach((ln, idx) => {
            ctx.fillText(ln, pad, curY + idx * subLineH + 18);
        });

        const hlSize = w >= 1080 ? 60 : 46;
        ctx.font = `900 ${hlSize}px "Plus Jakarta Sans", sans-serif`;
        const hlLines = _wrapCanvasLines(ctx, _promoState.photoHeadline || 'WiFi Cepat & Stabil', maxTxtW, 3);
        const hlLineH = Math.round(hlSize * 1.15);
        const hlStartY = curY - 18 - (hlLines.length * hlLineH);

        // Garis aksen emas kecil di atas headline
        ctx.fillStyle = '#e5c470';
        _drawRoundRect(ctx, pad, hlStartY - 22, 92, 8, 4);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 12;
        hlLines.forEach((ln, idx) => {
            ctx.fillText(ln, pad, hlStartY + idx * hlLineH + hlSize * 0.5);
        });
        ctx.shadowBlur = 0;
    }

    try {
        _promoState.photoFinalDataUrl = canvas.toDataURL('image/png');
    } catch (e) {}
}

// ================= MODE 2: ANIMASI VIDEO MOTION (10-15 DETIK) =================
function togglePromoSlidesEditor() {
    _promoState.slidesEditorCollapsed = !_promoState.slidesEditorCollapsed;
    const body = document.getElementById('promoSlidesEditorBody');
    const btn = document.getElementById('btnTogglePromoSlides');
    if (body) body.classList.toggle('hidden', _promoState.slidesEditorCollapsed);
    if (btn) {
        btn.innerHTML = _promoState.slidesEditorCollapsed
            ? '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>'
            : '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>';
    }
}

function _renderPromoSlidesEditor() {
    const body = document.getElementById('promoSlidesEditorBody');
    if (!body) return;
    body.innerHTML = _promoState.videoSlides.map((sl, idx) => `
        <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div class="flex items-center justify-between gap-2">
                <span class="text-[10px] font-extrabold uppercase text-amber-500">Adegan ${idx + 1}</span>
                <div class="flex items-center gap-1.5">
                    ${sl.imgDataUrl ? `<span class="text-[10px] font-bold text-emerald-500"><i class="fa-solid fa-image mr-0.5"></i>Ada Visual</span>` : `<span class="text-[10px] text-slate-400">Bg Gradien AGM</span>`}
                    <label class="px-2 py-0.5 rounded bg-blue-500/15 text-blue-400 text-[10px] font-bold cursor-pointer">
                        + Foto
                        <input type="file" accept="image/*" onchange="onPromoVideoSlideUpload(${idx}, this)" class="hidden">
                    </label>
                </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <input value="${escapeHtml(sl.badge || '')}" oninput="_promoState.videoSlides[${idx}].badge = this.value" placeholder="Badge atas..." class="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-bold">
                <input value="${escapeHtml(sl.headline || '')}" oninput="_promoState.videoSlides[${idx}].headline = this.value" placeholder="Judul adegan..." class="sm:col-span-2 px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px] font-bold">
            </div>
            <input value="${escapeHtml(sl.subtext || '')}" oninput="_promoState.videoSlides[${idx}].subtext = this.value" placeholder="Teks penjelasan singkat..." class="w-full px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-[11px]">
        </div>
    `).join('');
}

function onPromoVideoSlideUpload(idx, inputEl) {
    const file = inputEl?.files?.[0];
    if (!file || !_promoState.videoSlides[idx]) return;
    const reader = new FileReader();
    reader.onload = () => {
        _promoState.videoSlides[idx].imgDataUrl = String(reader.result || '');
        _renderPromoSlidesEditor();
        showToast(`Foto Adegan ${idx + 1} diperbarui!`);
    };
    reader.readAsDataURL(file);
    inputEl.value = '';
}

async function generatePromoVideoScriptAndVisuals() {
    const cfg = _checkPromoAiReadyAndQuota();
    if (!cfg) return;
    const idea = (document.getElementById('promoIdeaInput')?.value || '').trim();
    if (!idea) {
        showToast('Tulis dulu ide / prompt video promosi Anda!', true);
        return;
    }

    const btn = document.getElementById('btnGenVideoPlan');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Gemini meracik 4 adegan &amp; visual...</span>';
    }

    try {
        const c = _getPromoContactInfo();
        const brand = _getBrandConfig();
        const tone = document.getElementById('promoToneSelect')?.value || 'santai';
        const pkgLine = c.pkg ? `Paket: ${c.provName} ${c.pkg.nama_paket} (${c.pkg.kecepatan}) ${formatRupiah(c.pkg.harga)}/bulan.` : '';

        const scriptPrompt = `Kamu adalah sutradara video pendek (Reels/TikTok 10-15 detik) & copywriter ISP WiFi ${brand.company}.
Ide video dari admin: "${idea}"
Wilayah: ${c.wilayah}
Kontak admin: ${c.nama} (WA: ${c.waRaw || '-'} ${c.waLink ? '/ ' + c.waLink : ''})
${pkgLine}
Gaya bahasa: ${tone}

Buat output JSON PERSIS:
{
  "slides": [
    { "badge": "HOOK", "headline": "Hook pembuka maksimal 5 kata", "subtext": "Penjelasan singkat maksimal 10 kata" },
    { "badge": "MASALAH / KEUNGGULAN", "headline": "Poin utama maksimal 5 kata", "subtext": "Penjelasan singkat maksimal 10 kata" },
    { "badge": "PENAWARAN", "headline": "Keunggulan / harga maksimal 5 kata", "subtext": "Penjelasan singkat maksimal 10 kata" },
    { "badge": "HUBUNGI SEKARANG", "headline": "Ajakan daftar maksimal 5 kata", "subtext": "CTA singkat ke WA admin" }
  ],
  "visualPrompt1En": "Detailed English visual prompt for scene 1-2 background matching the admin video idea, modern cinematic lighting, strictly NO text, NO letters, NO numbers, NO watermarks.",
  "visualPrompt2En": "Detailed English visual prompt for scene 3-4 background showing happy fast WiFi home/business connectivity, warm golden lighting, strictly NO text, NO letters, NO numbers, NO watermarks.",
  "fbGroup": "Caption promosi ramah warga lokal untuk FB Grup (sertakan WA admin)",
  "fbPageIg": "Caption rapi untuk FB Page / IG Reels (hashtag lokal Kediri)",
  "tiktok": "Caption punchy untuk TikTok (hook + CTA WA + hashtag)"
}`;

        const plan = await _callGeminiTextJSON(scriptPrompt, cfg);
        if (Array.isArray(plan.slides) && plan.slides.length >= 4) {
            _promoState.videoSlides = plan.slides.slice(0, 4).map((s, i) => ({
                badge: String(s.badge || `ADEGAN ${i + 1}`).toUpperCase().slice(0, 24),
                headline: String(s.headline || '').trim(),
                subtext: String(s.subtext || '').trim(),
                imgDataUrl: _promoState.videoSlides[i]?.imgDataUrl || ''
            }));
        }
        if (plan.fbGroup || plan.fbPageIg || plan.tiktok) {
            _promoState.captions.fbGroup = String(plan.fbGroup || '').trim();
            _promoState.captions.fbPageIg = String(plan.fbPageIg || '').trim();
            _promoState.captions.tiktok = String(plan.tiktok || '').trim();
            _refreshPromoCaptionTextarea();
        }

        // Generate 2 visual AI (Scene 1-2 & Scene 3-4) secara paralel agar cepat & hemat kuota
        const vRatio = _promoState.videoRatio || '9:16';
        const p1 = `${plan.visualPrompt1En || idea}. Cinematic vertical commercial photography, rich contrast, strictly NO text, NO letters, NO watermarks.`;
        const p2 = `${plan.visualPrompt2En || idea}. Happy modern Indonesian home fast WiFi vibe, warm champagne gold & navy ambient lighting, strictly NO text, NO letters, NO watermarks.`;

        const [img1, img2] = await Promise.all([
            _callGeminiImage(p1, vRatio, cfg).catch(() => ''),
            _callGeminiImage(p2, vRatio, cfg).catch(() => '')
        ]);
        if (img1) {
            _promoState.videoSlides[0].imgDataUrl = img1;
            _promoState.videoSlides[1].imgDataUrl = img1;
        }
        if (img2) {
            _promoState.videoSlides[2].imgDataUrl = img2;
            _promoState.videoSlides[3].imgDataUrl = img2;
        } else if (img1) {
            _promoState.videoSlides[2].imgDataUrl = img1;
            _promoState.videoSlides[3].imgDataUrl = img1;
        }

        _incPromoQuotaUsed(1);
        _renderPromoSlidesEditor();
        showToast('Skrip 4 Adegan, Visual AI & Caption siap! Klik "2. Render Video Animasi" untuk membuat file video.');
    } catch (err) {
        console.error('generatePromoVideoScriptAndVisuals Error:', err);
        showToast('Gagal membuat skrip/visual video AI: ' + (err.message || err), true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = origHtml;
        }
    }
}

function _createSynthBacksoundStream(style, durationSec) {
    if (style === 'none') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
        const ctx = new AudioCtx();
        const dest = ctx.createMediaStreamDestination();
        const master = ctx.createGain();
        master.gain.value = 0.14;
        master.connect(dest);

        const chords = style === 'upbeat'
            ? [[261.63, 329.63, 392.0], [293.66, 369.99, 440.0], [329.63, 392.0, 493.88], [261.63, 329.63, 392.0]]
            : [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [196.0, 246.94, 293.66], [220.0, 261.63, 329.63]];
        const beatStep = style === 'upbeat' ? 0.5 : 0.75;
        const now = ctx.currentTime + 0.05;
        const totalBeats = Math.ceil(durationSec / beatStep);

        for (let b = 0; b < totalBeats; b++) {
            const t = now + b * beatStep;
            if (t > now + durationSec) break;
            const chord = chords[Math.floor(b / 4) % chords.length];
            const freq = chord[b % chord.length];

            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = style === 'upbeat' ? 'triangle' : 'sine';
            osc.frequency.setValueAtTime(freq, t);

            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.35, t + 0.04);
            g.gain.exponentialRampToValueAtTime(0.0001, t + beatStep * 0.92);

            osc.connect(g);
            g.connect(master);
            osc.start(t);
            osc.stop(t + beatStep);

            // Pad lembut tiap awal bar
            if (b % 4 === 0) {
                chord.forEach(cf => {
                    const pad = ctx.createOscillator();
                    const pg = ctx.createGain();
                    pad.type = 'sine';
                    pad.frequency.setValueAtTime(cf / 2, t);
                    pg.gain.setValueAtTime(0.0001, t);
                    pg.gain.linearRampToValueAtTime(0.12, t + 0.25);
                    pg.gain.linearRampToValueAtTime(0.0001, Math.min(now + durationSec, t + beatStep * 4));
                    pad.connect(pg);
                    pg.connect(master);
                    pad.start(t);
                    pad.stop(Math.min(now + durationSec + 0.05, t + beatStep * 4));
                });
            }
        }
        return { ctx, stream: dest.stream };
    } catch (e) {
        return null;
    }
}

function cancelPromoVideoRender() {
    _promoVideoAbort = true;
}

function _drawVideoSlideFrame(ctx, w, h, slide, slideImg, logo, c, brand, slideIdx, slideCount, localT, style, totalProgress) {
    // 1. Background dengan animasi gerak (Ken Burns / Dynamic Slide / Pulse)
    const ease = localT < 0.5 ? 2 * localT * localT : 1 - Math.pow(-2 * localT + 2, 2) / 2;
    if (slideImg) {
        const dir = slideIdx % 2 === 0 ? 1 : -1;
        let zoom = 1.06 + ease * 0.1;
        let panX = dir * (ease - 0.5) * w * 0.06;
        let panY = (0.5 - ease) * h * 0.03;
        if (style === 'slide') {
            zoom = 1.12;
            panX = dir * (1 - ease) * w * 0.09;
            panY = 0;
        } else if (style === 'pulse') {
            zoom = 1.05 + Math.sin(localT * Math.PI) * 0.09;
            panX = 0;
            panY = 0;
        }
        _drawCoverImage(ctx, slideImg, w, h, zoom, panX, panY);
    } else {
        _drawDefaultPosterBg(ctx, w, h, slideIdx);
    }

    // 2. Vignette & partikel cahaya bergerak
    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(8, 15, 28, 0.72)');
    vig.addColorStop(0.35, 'rgba(8, 15, 28, 0.28)');
    vig.addColorStop(0.62, 'rgba(8, 15, 28, 0.78)');
    vig.addColorStop(1, 'rgba(8, 15, 28, 0.96)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // Partikel emas halus melayang
    for (let i = 0; i < 10; i++) {
        const px = ((i * 97 + totalProgress * 180 * ((i % 3) + 1)) % (w + 40)) - 20;
        const py = ((i * 151 - totalProgress * 220) % (h + 40) + h + 40) % (h + 40) - 20;
        ctx.fillStyle = `rgba(229, 196, 112, ${0.14 + (i % 3) * 0.07})`;
        ctx.beginPath();
        ctx.arc(px, py, 2.5 + (i % 4), 0, Math.PI * 2);
        ctx.fill();
    }

    const pad = Math.round(w * 0.06);

    // 3. Progress Bar Segmen Atas (seperti IG Reels / Story)
    const segGap = 8;
    const segW = (w - pad * 2 - segGap * (slideCount - 1)) / slideCount;
    for (let i = 0; i < slideCount; i++) {
        const sx = pad + i * (segW + segGap);
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        _drawRoundRect(ctx, sx, 22, segW, 5, 3);
        ctx.fill();
        const fillRatio = i < slideIdx ? 1 : (i === slideIdx ? localT : 0);
        if (fillRatio > 0) {
            ctx.fillStyle = '#f5cb69';
            _drawRoundRect(ctx, sx, 22, segW * fillRatio, 5, 3);
            ctx.fill();
        }
    }

    // 4. Header Logo AGM & Wilayah
    const hdrY = 44;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    _drawRoundRect(ctx, pad, hdrY, Math.min(w - pad * 2, 390), 54, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    let tx = pad + 14;
    if (logo) {
        ctx.fillStyle = '#ffffff';
        _drawRoundRect(ctx, pad + 8, hdrY + 8, 38, 38, 9);
        ctx.fill();
        ctx.drawImage(logo, pad + 11, hdrY + 11, 32, 32);
        tx = pad + 56;
    }
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.font = '800 17px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(brand.company.slice(0, 24), tx, hdrY + 20);
    ctx.fillStyle = '#f5cb69';
    ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(c.wilayah.slice(0, 28), tx, hdrY + 39);

    // 5. Kinetic Text Animation (masuk halus di 25% awal slide)
    const enterP = Math.min(1, localT / 0.24);
    const enterEase = 1 - Math.pow(1 - enterP, 3);
    const slideOffset = (1 - enterEase) * 42;
    const isLastSlide = slideIdx === slideCount - 1;

    ctx.save();
    ctx.globalAlpha = Math.max(0.05, enterEase);

    // Badge Kategori Slide
    const badgeTxt = (slide.badge || `SLIDE ${slideIdx + 1}`).toUpperCase();
    ctx.font = '800 16px "Plus Jakarta Sans", sans-serif';
    const bw = Math.min(w - pad * 2, ctx.measureText(badgeTxt).width + 32);
    const baseTextY = h * (isLastSlide ? 0.54 : 0.60) + slideOffset;

    ctx.fillStyle = 'rgba(212, 175, 55, 0.22)';
    _drawRoundRect(ctx, pad, baseTextY - 48, bw, 34, 17);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 203, 105, 0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#f5cb69';
    ctx.fillText(badgeTxt, pad + 16, baseTextY - 31);

    // Headline besar & tajam
    const maxTxtW = w - pad * 2;
    const hlSize = w >= 700 ? 44 : 34;
    ctx.font = `900 ${hlSize}px "Plus Jakarta Sans", sans-serif`;
    const hlLines = _wrapCanvasLines(ctx, slide.headline || '', maxTxtW, 3);
    const hlH = Math.round(hlSize * 1.18);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 10;
    hlLines.forEach((ln, i) => {
        ctx.fillText(ln, pad, baseTextY + i * hlH + hlSize * 0.45);
    });
    ctx.shadowBlur = 0;

    // Subtext
    const subY = baseTextY + hlLines.length * hlH + 14;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#e2e8f0';
    const subLines = _wrapCanvasLines(ctx, slide.subtext || '', maxTxtW, 3);
    subLines.forEach((ln, i) => {
        ctx.fillText(ln, pad, subY + i * 30 + 12);
    });

    // Jika paket dipilih, tampilkan pill harga di slide ke-3 & ke-4
    if (c.pkg && slideIdx >= 2) {
        const pkgY = subY + subLines.length * 30 + 22;
        const pkgGrad = ctx.createLinearGradient(pad, pkgY, w - pad, pkgY + 56);
        pkgGrad.addColorStop(0, '#f0d58c');
        pkgGrad.addColorStop(1, '#b59247');
        ctx.fillStyle = pkgGrad;
        _drawRoundRect(ctx, pad, pkgY, Math.min(maxTxtW, 460), 54, 14);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.font = '900 22px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(`${c.pkg.nama_paket} ${c.pkg.kecepatan || ''} • ${formatRupiah(c.pkg.harga)}`.slice(0, 34), pad + 18, pkgY + 28);
    }
    ctx.restore();

    // 6. Footer CTA WA Admin (selalu tampil rapi, berdenyut lembut di slide terakhir)
    const pulseScale = isLastSlide ? (1 + Math.sin(localT * Math.PI * 4) * 0.025) : 1;
    const ctaW = (w - pad * 2) * pulseScale;
    const ctaH = 68;
    const ctaX = (w - ctaW) / 2;
    const ctaY = h - pad - ctaH;

    const ctaGrad = ctx.createLinearGradient(ctaX, ctaY, ctaX + ctaW, ctaY + ctaH);
    ctaGrad.addColorStop(0, '#10b981');
    ctaGrad.addColorStop(1, '#059669');
    ctx.fillStyle = ctaGrad;
    _drawRoundRect(ctx, ctaX, ctaY, ctaW, ctaH, 18);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(`CHAT WHATSAPP • ${c.nama.toUpperCase()}`.slice(0, 36), w / 2, ctaY + 23);
    ctx.font = '900 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(c.waRaw ? `WA: ${c.waRaw}` : 'Hubungi Admin Sekarang', w / 2, ctaY + 49);
    ctx.textAlign = 'left';
}

async function renderPromoMotionVideo() {
    if (_promoState.isRenderingVideo) return;
    if (typeof MediaRecorder === 'undefined') {
        showToast('Browser/WebView ini belum mendukung rekaman video MediaRecorder. Gunakan Chrome terbaru atau mode Foto AI.', true);
        return;
    }

    const canvas = document.getElementById('promoVideoLiveCanvas');
    const player = document.getElementById('promoVideoPlayer');
    const placeholder = document.getElementById('promoVideoPlaceholder');
    const progWrap = document.getElementById('promoVideoProgressWrap');
    const progText = document.getElementById('promoVideoProgressText');
    const progBar = document.getElementById('promoVideoProgressBar');
    const btn = document.getElementById('btnRenderMotionVideo');
    if (!canvas) return;

    const durationSec = Math.max(10, Number(document.getElementById('promoVideoDuration')?.value || _promoState.videoDuration || 12));
    _promoState.videoDuration = durationSec;
    const ratio = document.getElementById('promoVideoRatio')?.value || _promoState.videoRatio || '9:16';
    _promoState.videoRatio = ratio;
    const style = document.getElementById('promoVideoStyle')?.value || _promoState.videoStyle || 'cinematic';
    const audioMode = document.getElementById('promoVideoAudio')?.value || _promoState.videoAudio || 'none';

    const w = 720;
    const h = ratio === '1:1' ? 720 : 1280;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Pilih format video terbaik (MP4 native di Chrome/Android modern, fallback WebM)
    const mimeCandidates = [
        { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
        { mime: 'video/mp4', ext: 'mp4' },
        { mime: 'video/webm;codecs=vp9,opus', ext: 'webm' },
        { mime: 'video/webm;codecs=vp8,opus', ext: 'webm' },
        { mime: 'video/webm', ext: 'webm' }
    ];
    const picked = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m.mime)) || { mime: '', ext: 'webm' };

    _promoState.isRenderingVideo = true;
    _promoVideoAbort = false;
    if (btn) btn.disabled = true;
    if (placeholder) placeholder.classList.add('hidden');
    if (player) { player.classList.add('hidden'); player.pause(); }
    canvas.classList.remove('hidden');
    if (progWrap) progWrap.classList.remove('hidden');

    const slides = _promoState.videoSlides;
    const slideImgs = await Promise.all(slides.map(s => _loadImageFromUrl(s.imgDataUrl || _promoState.photoRawDataUrl || '')));
    const logo = await _ensurePromoLogoLoaded();
    const c = _getPromoContactInfo();
    const brand = _getBrandConfig();
    _syncDefaultCaptionsIfEmpty();

    let audioBundle = null;
    try {
        const videoStream = canvas.captureStream(30);
        audioBundle = _createSynthBacksoundStream(audioMode, durationSec);
        const tracks = [...videoStream.getVideoTracks()];
        if (audioBundle?.stream) {
            audioBundle.stream.getAudioTracks().forEach(t => tracks.push(t));
        }
        const combinedStream = new MediaStream(tracks);
        const recOpts = picked.mime ? { mimeType: picked.mime, videoBitsPerSecond: 3200000 } : { videoBitsPerSecond: 3200000 };
        const recorder = new MediaRecorder(combinedStream, recOpts);
        const chunks = [];

        recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        const stoppedPromise = new Promise((resolve) => {
            recorder.onstop = () => resolve();
        });

        recorder.start(250);
        const totalMs = durationSec * 1000;
        const slideMs = totalMs / slides.length;
        const startTime = performance.now();

        await new Promise((resolve) => {
            const step = (now) => {
                if (_promoVideoAbort) {
                    resolve();
                    return;
                }
                const elapsed = Math.min(totalMs, now - startTime);
                const totalProgress = elapsed / totalMs;
                const slideIdx = Math.min(slides.length - 1, Math.floor(elapsed / slideMs));
                const localT = Math.min(1, (elapsed - slideIdx * slideMs) / slideMs);

                ctx.clearRect(0, 0, w, h);
                _drawVideoSlideFrame(ctx, w, h, slides[slideIdx], slideImgs[slideIdx], logo, c, brand, slideIdx, slides.length, localT, style, totalProgress);

                // Crossfade lembut di 15% awal slide 2-4
                if (slideIdx > 0 && localT < 0.14) {
                    const fadeOut = 1 - (localT / 0.14);
                    ctx.save();
                    ctx.globalAlpha = fadeOut;
                    _drawVideoSlideFrame(ctx, w, h, slides[slideIdx - 1], slideImgs[slideIdx - 1], logo, c, brand, slideIdx - 1, slides.length, 1, style, totalProgress);
                    ctx.restore();
                }

                const pct = Math.round(totalProgress * 100);
                if (progBar) progBar.style.width = `${pct}%`;
                if (progText) progText.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1"></i>Merender Video: ${pct}% • ${(elapsed / 1000).toFixed(1)} / ${durationSec} dtk`;

                if (elapsed < totalMs) {
                    requestAnimationFrame(step);
                } else {
                    resolve();
                }
            };
            requestAnimationFrame(step);
        });

        if (recorder.state !== 'inactive') recorder.stop();
        await stoppedPromise;
        if (audioBundle?.ctx) { try { audioBundle.ctx.close(); } catch (e) {} }

        if (_promoVideoAbort) {
            showToast('Render video dibatalkan.');
            if (placeholder && !_promoState.videoBlobUrl) placeholder.classList.remove('hidden');
            if (player && _promoState.videoBlobUrl) player.classList.remove('hidden');
            return;
        }

        const finalMime = picked.mime || (chunks[0]?.type || 'video/webm');
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const blob = new Blob(chunks, { type: finalMime });
        if (_promoState.videoBlobUrl) {
            try { URL.revokeObjectURL(_promoState.videoBlobUrl); } catch (e) {}
        }
        _promoState.videoBlob = blob;
        _promoState.videoBlobUrl = URL.createObjectURL(blob);
        _promoState.videoMime = finalMime;
        _promoState.videoExt = ext;

        if (player) {
            player.src = _promoState.videoBlobUrl;
            player.classList.remove('hidden');
            player.play().catch(() => {});
        }
        const dlLbl = document.getElementById('promoDownloadLabel');
        if (dlLbl && _promoState.mode === 'video') dlLbl.textContent = `Unduh Video (.${ext.toUpperCase()})`;
        const metaEl = document.getElementById('promoPreviewMeta');
        if (metaEl && _promoState.mode === 'video') {
            metaEl.textContent = `${durationSec} dtk • ${(blob.size / (1024 * 1024)).toFixed(2)} MB • ${ext.toUpperCase()}`;
        }
        showToast(`Video animasi ${durationSec} detik (${ext.toUpperCase()}) selesai dirender!`);
    } catch (err) {
        console.error('renderPromoMotionVideo Error:', err);
        if (audioBundle?.ctx) { try { audioBundle.ctx.close(); } catch (e) {} }
        showToast('Gagal merender video: ' + (err.message || err), true);
        if (placeholder && !_promoState.videoBlobUrl) placeholder.classList.remove('hidden');
    } finally {
        _promoState.isRenderingVideo = false;
        canvas.classList.add('hidden');
        if (progWrap) progWrap.classList.add('hidden');
        if (btn) btn.disabled = false;
    }
}

// ================= CAPTION 3 PLATFORM =================
function _syncDefaultCaptionsIfEmpty(forceOverwrite = false) {
    const c = _getPromoContactInfo();
    const brand = _getBrandConfig();
    const pkgTxt = c.pkg ? `${c.pkg.nama_paket} (${c.pkg.kecepatan}) mulai ${formatRupiah(c.pkg.harga)}/bln` : 'paket WiFi rumahan hemat & cepat';
    const waInfo = c.waLink ? `${c.waRaw} (${c.waLink})` : (c.waRaw || 'Hubungi Admin');

    if (forceOverwrite || !_promoState.captions.fbGroup) {
        _promoState.captions.fbGroup = `Halo warga ${c.wilayah} 👋\n\nYang cari WiFi rumah cepat, stabil, nggak gampang lemot buat kerja, sekolah & hiburan keluarga, yuk pasang bersama ${brand.company}!\nTersedia ${pkgTxt}, pemasangan cepat & teknisi lokal siap bantu.\n\nInfo cek lokasi & jadwal pasang, langsung WA ${c.nama}:\n📲 ${waInfo}`;
    }
    if (forceOverwrite || !_promoState.captions.fbPageIg) {
        _promoState.captions.fbPageIg = `✨ ${_promoState.photoHeadline || 'WiFi Fiber Cepat & Stabil'} ✨\n\nNikmati koneksi internet lancar untuk seluruh keluarga & usaha di area ${c.wilayah}:\n✅ ${pkgTxt}\n✅ Stabil untuk streaming, WFH & belajar online\n✅ Pemasangan cepat & support ramah\n\nDaftar sekarang bersama ${c.nama}:\n📲 WhatsApp: ${waInfo}\n\n#WiFiKediri #InternetCepat #WiFiRumah #AGMKediri #PasangWiFi`;
    }
    if (forceOverwrite || !_promoState.captions.tiktok) {
        _promoState.captions.tiktok = `Masih betah sama WiFi lemot? 😭 Saatnya pindah ke koneksi stabil area ${c.wilayah}! ${pkgTxt} ⚡ Langsung klik/chat WA ${c.nama}: ${c.waRaw || 'cek bio'} #WiFiKediri #AGMKediri #WiFiCepat #FYP`;
    }
    _refreshPromoCaptionTextarea();
}

function _refreshPromoCaptionTextarea() {
    const ta = document.getElementById('promoCaptionTextarea');
    if (ta) ta.value = _promoState.captions[_promoState.captionTab] || '';
}

function switchPromoCaptionTab(tab) {
    _promoState.captionTab = tab;
    ['fbGroup', 'fbPageIg', 'tiktok'].forEach(k => {
        const b = document.getElementById(`promoCapTab-${k}`);
        if (!b) return;
        b.className = k === tab
            ? 'py-1.5 px-2 rounded-lg gold-gradient text-slate-950 font-extrabold'
            : 'py-1.5 px-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500';
    });
    _refreshPromoCaptionTextarea();
}

function onPromoCaptionEdit(val) {
    _promoState.captions[_promoState.captionTab] = val;
}

async function generatePromoCaptions() {
    const cfg = _checkPromoAiReadyAndQuota();
    if (!cfg) return;
    const idea = (document.getElementById('promoIdeaInput')?.value || '').trim() || _promoState.photoHeadline;
    const c = _getPromoContactInfo();
    const brand = _getBrandConfig();
    const tone = document.getElementById('promoToneSelect')?.value || 'santai';
    const pkgLine = c.pkg ? `Paket: ${c.provName} ${c.pkg.nama_paket} (${c.pkg.kecepatan}) ${formatRupiah(c.pkg.harga)}/bulan.` : '';

    const btn = document.getElementById('btnGenPromoCaptions');
    const orig = btn ? btn.innerHTML : '';
    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1"></i>Meracik...';
    }
    try {
        const prompt = `Buat 3 variasi caption promosi WiFi ${brand.company} yang UNIK dan segar (variasi acak #${Math.floor(Math.random() * 999)}).
Ide: "${idea}"
Wilayah: ${c.wilayah}
Kontak: ${c.nama} • WA: ${c.waRaw || '-'} ${c.waLink ? '(' + c.waLink + ')' : ''}
${pkgLine}
Gaya bahasa: ${tone}

Output JSON PERSIS:
{
  "fbGroup": "Caption ramah lokal untuk Facebook Grup (tanpa spam hashtag, sertakan WA admin)",
  "fbPageIg": "Caption rapi untuk Facebook Page / Profil & Instagram (bullet poin + 5-7 hashtag lokal)",
  "tiktok": "Caption pendek punchy untuk TikTok (hook 1 kalimat + CTA WA + 4-6 hashtag)"
}`;
        const res = await _callGeminiTextJSON(prompt, cfg);
        _promoState.captions.fbGroup = String(res.fbGroup || _promoState.captions.fbGroup).trim();
        _promoState.captions.fbPageIg = String(res.fbPageIg || _promoState.captions.fbPageIg).trim();
        _promoState.captions.tiktok = String(res.tiktok || _promoState.captions.tiktok).trim();
        _incPromoQuotaUsed(1);
        _refreshPromoCaptionTextarea();
        showToast('Caption 3 platform baru berhasil diracik oleh Gemini AI!');
    } catch (err) {
        console.error('generatePromoCaptions Error:', err);
        showToast('Gagal membuat caption AI: ' + (err.message || err), true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = orig;
        }
    }
}

async function copyPromoCaption(tabOverride = null) {
    const key = tabOverride || _promoState.captionTab;
    const text = String(_promoState.captions[key] || '').trim();
    if (!text) { showToast('Caption masih kosong!', true); return false; }
    try {
        await navigator.clipboard.writeText(text);
        showToast('Caption berhasil disalin — tinggal tempel di sosmed!');
        return true;
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast('Caption berhasil disalin!');
        return true;
    }
}

// ================= UNDUH, BAGIKAN (WEB SHARE API) & SHORTCUT PLATFORM =================
async function _getActivePromoFileBlob() {
    const dateTag = typeof getWIBDateISO === 'function' ? getWIBDateISO() : 'promo';
    if (_promoState.mode === 'video') {
        if (!_promoState.videoBlob) {
            showToast('Klik "2. Render Video Animasi" terlebih dahulu!', true);
            return null;
        }
        return {
            blob: _promoState.videoBlob,
            filename: `Promo-AGM-${dateTag}.${_promoState.videoExt || 'mp4'}`,
            mime: _promoState.videoMime || 'video/mp4'
        };
    }
    await redrawPromoPhotoCanvas();
    const canvas = document.getElementById('promoPhotoCanvas');
    if (!canvas) return null;
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return null;
    return {
        blob,
        filename: `Poster-AGM-${dateTag}.png`,
        mime: 'image/png'
    };
}

async function downloadPromoAsset() {
    const asset = await _getActivePromoFileBlob();
    if (!asset) return;
    const url = URL.createObjectURL(asset.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = asset.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) {} }, 5000);
    showToast(`File disimpan: ${asset.filename}`);
}

async function sharePromoAsset() {
    const asset = await _getActivePromoFileBlob();
    if (!asset) return;
    const caption = String(_promoState.captions[_promoState.captionTab] || '').trim();
    try { if (caption) await navigator.clipboard.writeText(caption); } catch (e) {}

    if (navigator.share) {
        try {
            const file = new File([asset.blob], asset.filename, { type: asset.mime });
            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                await navigator.share({ files: [file], title: 'Promosi AGM Kediri', text: caption });
                return;
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }
    }
    await downloadPromoAsset();
    showToast('File diunduh & caption disalin! Silakan upload langsung di aplikasi FB / IG / TikTok.');
}

async function openPromoPlatformShortcut(target) {
    const capMap = {
        fb_profile: 'fbPageIg',
        fb_page: 'fbPageIg',
        ig: 'fbPageIg',
        tiktok: 'tiktok'
    };
    const urlMap = {
        fb_profile: 'https://www.facebook.com/',
        fb_page: 'https://business.facebook.com/latest/composer',
        ig: 'https://www.instagram.com/',
        tiktok: 'https://www.tiktok.com/upload'
    };
    await copyPromoCaption(capMap[target] || 'fbPageIg');
    window.open(urlMap[target] || 'https://www.facebook.com/', '_blank', 'noopener');
}

// ================= DAFTAR GRUP FACEBOOK TARGET PER ADMIN (ANTI-SPAM) =================
function _getFbGroupsStorageKey() {
    const uid = state.user?.id || 'guest';
    return `AGM_PROMO_FB_GROUPS_V1_${uid}`;
}

function _loadPromoFbGroups() {
    try {
        const raw = localStorage.getItem(_getFbGroupsStorageKey());
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
}

function _savePromoFbGroups(list) {
    try { localStorage.setItem(_getFbGroupsStorageKey(), JSON.stringify(list)); } catch (e) {}
}

function togglePromoFbGroupsCollapse() {
    _promoState.fbGroupsCollapsed = !_promoState.fbGroupsCollapsed;
    if (typeof setUserTogglePref === 'function') {
        setUserTogglePref('panel_promoFbGroups', _promoState.fbGroupsCollapsed);
    }
    const body = document.getElementById('promoFbGroupsBody');
    const btn = document.getElementById('btnTogglePromoFbGroups');
    if (body) body.classList.toggle('hidden', _promoState.fbGroupsCollapsed);
    if (btn) {
        btn.innerHTML = _promoState.fbGroupsCollapsed
            ? '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>'
            : '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>';
    }
}

function addPromoFbGroup() {
    const nameEl = document.getElementById('promoNewFbName');
    const urlEl = document.getElementById('promoNewFbUrl');
    const name = (nameEl?.value || '').trim();
    let url = (urlEl?.value || '').trim();
    if (!name || !url) {
        showToast('Isi nama grup dan link URL Grup Facebook!', true);
        return;
    }
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const list = _loadPromoFbGroups();
    list.unshift({ id: `FBG-${Date.now()}`, name, url, lastPostedAt: null });
    _savePromoFbGroups(list);
    if (nameEl) nameEl.value = '';
    if (urlEl) urlEl.value = '';
    _renderPromoFbGroupsList();
    showToast(`Grup "${name}" ditambahkan!`);
}

function deletePromoFbGroup(id) {
    const list = _loadPromoFbGroups().filter(g => g.id !== id);
    _savePromoFbGroups(list);
    _renderPromoFbGroupsList();
    showToast('Grup dihapus dari daftar.');
}

async function openPromoFbGroupAndCopy(id) {
    const list = _loadPromoFbGroups();
    const grp = list.find(g => g.id === id);
    if (!grp) return;
    await copyPromoCaption('fbGroup');
    grp.lastPostedAt = Date.now();
    _savePromoFbGroups(list);
    _renderPromoFbGroupsList();
    window.open(grp.url, '_blank', 'noopener');
}

function _formatTimeAgoShort(ts) {
    if (!ts) return 'Belum pernah post';
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (diffMin < 60) return `${diffMin} mnt lalu`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} jam lalu`;
    return `${Math.floor(diffHr / 24)} hari lalu`;
}

function _renderPromoFbGroupsList() {
    const box = document.getElementById('promoFbGroupsList');
    const badge = document.getElementById('promoFbGroupCountBadge');
    const list = _loadPromoFbGroups();
    if (badge) badge.textContent = `${list.length} Grup`;
    if (!box) return;
    if (!list.length) {
        box.innerHTML = '<div class="p-3 text-center text-[11px] text-slate-400 rounded-lg bg-slate-50 dark:bg-slate-900/60">Belum ada grup FB tersimpan. Tambahkan grup jual-beli / info wilayah Anda di atas.</div>';
        return;
    }
    box.innerHTML = list.map(g => {
        const recentWarn = g.lastPostedAt && (Date.now() - g.lastPostedAt) < 24 * 3600 * 1000;
        return `
        <div class="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
            <div class="min-w-0">
                <div class="font-bold text-slate-800 dark:text-slate-100 truncate">${escapeHtml(g.name)}</div>
                <div class="text-[10px] ${recentWarn ? 'text-amber-500 font-bold' : 'text-slate-400'}">
                    ${recentWarn ? '<i class="fa-solid fa-triangle-exclamation mr-0.5"></i>' : ''}${_formatTimeAgoShort(g.lastPostedAt)}${recentWarn ? ' (tunggu 24 jam agar aman)' : ''}
                </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="openPromoFbGroupAndCopy('${g.id}')" class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px]">
                    <i class="fa-solid fa-arrow-up-right-from-square mr-1"></i>Salin &amp; Buka
                </button>
                <button type="button" onclick="deletePromoFbGroup('${g.id}')" class="w-8 h-8 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 flex items-center justify-center" title="Hapus grup">
                    <i class="fa-solid fa-trash text-[10px]"></i>
                </button>
            </div>
        </div>`;
    }).join('');
}
