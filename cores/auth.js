// ============================================================
// CORE: AUTH, PROFIL, HAK AKSES, NAVIGASI & FILTER (cores/auth.js)
// ============================================================

let activeTab = 'dashboard';
let activeMasterSub = 'admins';
let lastMasterFilterSub = '';

const filteredExportData = {
    dashboard: [],
    customers: [],
    marketing: [],
    transactions: [],
    gaji: [],
    setor: [],
    riwayat_bayar: [],
    master: [],
    maps: []
};

function syncLoginBossWaLink() {
    const superAdm = (state.admins || []).find(a => a.role === 'superadmin' && String(a.nomor_wa || '').trim());
    let wa = superAdm ? String(superAdm.nomor_wa).trim() : (localStorage.getItem('AGM_SUPERADMIN_WA') || '085850100294');
    if (superAdm) {
        try { localStorage.setItem('AGM_SUPERADMIN_WA', wa); } catch (e) {}
    }
    const linkEl = document.getElementById('loginBossWaLink');
    const txtEl = document.getElementById('loginBossWaText');
    if (txtEl) txtEl.textContent = wa;
    if (linkEl && typeof cleanPhone62 === 'function') {
        linkEl.href = `https://wa.me/${cleanPhone62(wa)}`;
    }
}

const SAVED_LOGIN_KEY = 'AGM_SAVED_LOGIN_V1';

function readSavedLoginCredentials() {
    try {
        const raw = localStorage.getItem(SAVED_LOGIN_KEY);
        if (!raw) return null;
        const decoded = JSON.parse(decodeURIComponent(escape(atob(raw))));
        if (decoded && typeof decoded.u === 'string' && typeof decoded.p === 'string') {
            return decoded;
        }
    } catch (e) {}
    return null;
}

function saveOrClearLoginCredentials(u, p, remember) {
    try {
        if (remember && u && p) {
            const encoded = btoa(unescape(encodeURIComponent(JSON.stringify({ u, p }))));
            localStorage.setItem(SAVED_LOGIN_KEY, encoded);
        } else {
            localStorage.removeItem(SAVED_LOGIN_KEY);
        }
    } catch (e) {}
}

function loadSavedLoginCredentials() {
    const saved = readSavedLoginCredentials();
    const uEl = document.getElementById('loginUsername');
    const pEl = document.getElementById('loginPin');
    const chkEl = document.getElementById('loginRemember');
    if (saved) {
        if (uEl) uEl.value = saved.u;
        if (pEl) pEl.value = saved.p;
        if (chkEl) chkEl.checked = true;
    } else {
        if (uEl) uEl.value = '';
        if (pEl) pEl.value = '';
        if (chkEl) chkEl.checked = false;
    }
}

function onToggleRememberLogin(checked) {
    if (!checked) {
        try { localStorage.removeItem(SAVED_LOGIN_KEY); } catch (e) {}
    }
}

function toggleLoginPinVisibility() {
    const pEl = document.getElementById('loginPin');
    const ico = document.getElementById('loginPinEyeIcon');
    const txt = document.getElementById('loginPinEyeText');
    if (!pEl) return;
    const isHidden = pEl.type === 'password';
    pEl.type = isHidden ? 'text' : 'password';
    if (ico) ico.className = isHidden ? 'fa-solid fa-eye-slash mr-1' : 'fa-solid fa-eye mr-1';
    if (txt) txt.textContent = isHidden ? 'Tutup' : 'Lihat';
}

// ================= INISIALISASI APLIKASI (VERIFIKASI SESI DULU) =================
document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    syncLoginBossWaLink();
    loadSavedLoginCredentials();
    initNetworkStatusMonitor();
    if (typeof updateStatsEyeIcon === 'function') updateStatsEyeIcon();
    startClockWIB();

    try {
        const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        if (!saved || !saved.token) return;

        if (saved.expiresAt && Date.now() > saved.expiresAt) {
            localStorage.removeItem(SESSION_KEY);
            showToast('Sesi login 1 tahun telah berakhir, silakan login ulang.', true);
            return;
        }

        const { data, error } = await supabaseClient.rpc('agm_verify_session', {
            p_token: saved.token
        });

        if (error || !data || !data.ok || !data.user) {
            localStorage.removeItem(SESSION_KEY);
            return;
        }

        setSupabaseSessionToken(saved.token);
        state.user = data.user;
        const ok = await loadAllSupabaseData(true);
        if (!ok) {
            state.user = null;
            return;
        }

        const freshUser = stateIndex.admins.get(data.user.id) || data.user;
        loginSuccess(freshUser, false);
    } catch (e) {
        console.error('Session Restore Error:', e);
    }
});

function updateNetworkStatusBadge() {
    const el = document.getElementById('networkStatusBadge');
    if (!el) return;
    const isOnline = navigator.onLine !== false;
    if (isOnline) {
        el.textContent = 'Live';
        el.title = 'Koneksi internet aktif';
        el.className = 'px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold';
    } else {
        el.textContent = 'Offline';
        el.title = 'Koneksi internet terputus';
        el.className = 'px-1.5 py-0.2 rounded bg-rose-500/25 text-rose-300 text-[11px] font-semibold animate-pulse';
    }
}

function initNetworkStatusMonitor() {
    updateNetworkStatusBadge();
    window.addEventListener('online', () => {
        updateNetworkStatusBadge();
        showToast('Koneksi internet kembali aktif.');
        if (state.user && typeof checkSilentSyncFromCloud === 'function') {
            checkSilentSyncFromCloud(true);
        }
    });
    window.addEventListener('offline', () => {
        updateNetworkStatusBadge();
        showToast('Koneksi internet terputus (Offline).', true);
    });
}

function startClockWIB() {
    const tick = () => {
        if (document.visibilityState === 'hidden') return;
        const el = document.getElementById('wibClock');
        if (el) el.textContent = getWIBTimestamp();
    };
    tick();
    setInterval(tick, 1000);
}

function initTheme() {
    const saved = localStorage.getItem('AGM_THEME') || 'dark';
    document.documentElement.classList.toggle('dark', saved === 'dark');
    updateThemeIcon();
}

function toggleTheme() {
    const isDark = document.documentElement.classList.toggle('dark');
    localStorage.setItem('AGM_THEME', isDark ? 'dark' : 'light');
    updateThemeIcon();
    if (activeTab === 'transaksi' && typeof renderExecutiveAnalytics === 'function') {
        renderExecutiveAnalytics();
    }
}

const _FILTER_PANEL_IDS = [
    'dashFilterExtra',
    'custFilterExtra',
    'mktFilterExtra',
    'trxFilterExtra',
    'setorFilterExtra',
    'rbFilterExtra',
    'mapFilterExtra'
];

const _STAT_PANEL_IDS = [
    'dashboardCards',
    'customerSummaryCards',
    'marketingSummaryCards',
    'trxKasCards',
    'gajiSummaryCards',
    'trxSetorCards',
    'trxRbCards'
];

function _getUserToggleStorageKey() {
    const uid = state.user?.id || 'guest';
    return `AGM_UI_TOGGLES_V2_${uid}`;
}

function getUserTogglePref(key, defaultVal = false) {
    try {
        const raw = localStorage.getItem(_getUserToggleStorageKey());
        if (!raw) return defaultVal;
        const obj = JSON.parse(raw);
        if (obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key)) {
            return Boolean(obj[key]);
        }
    } catch (e) {}
    return defaultVal;
}

function setUserTogglePref(key, val) {
    try {
        const k = _getUserToggleStorageKey();
        const raw = localStorage.getItem(k);
        const obj = raw ? JSON.parse(raw) : {};
        const next = (obj && typeof obj === 'object') ? obj : {};
        next[key] = Boolean(val);
        localStorage.setItem(k, JSON.stringify(next));
    } catch (e) {}
}

function _applyFilterPanelUI(panelId, isOpen, btn = null) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.classList.toggle('hidden', !isOpen);
    if (panelId !== 'custFilterExtra') {
        panel.classList.toggle('grid', isOpen);
    }
    const targetBtn = btn || document.querySelector(`button[onclick*="toggleMobileFilter('${panelId}'"]`);
    if (targetBtn) {
        targetBtn.innerHTML = isOpen
            ? '<i class="fa-solid fa-chevron-up"></i><span>Tutup Filter</span>'
            : '<i class="fa-solid fa-sliders"></i><span>Filter Lengkap</span>';
    }
}

function toggleMobileFilter(panelId, btn) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    const isOpening = panel.classList.contains('hidden');
    _applyFilterPanelUI(panelId, isOpening, btn);
    setUserTogglePref(`filter_${panelId}`, isOpening);
}

function _applyStatPanelUI(panelId, isOpen, btn = null) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.classList.toggle('hidden', !isOpen);
    const targetBtn = btn || document.getElementById(`btnToggle-${panelId}`) || document.querySelector(`button[onclick*="toggleStatCardsPanel('${panelId}'"]`);
    if (targetBtn) {
        targetBtn.innerHTML = isOpen
            ? '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>'
            : '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>';
    }
}

function toggleStatCardsPanel(panelId, btn = null) {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    const isOpening = panel.classList.contains('hidden');
    _applyStatPanelUI(panelId, isOpening, btn);
    setUserTogglePref(`stat_${panelId}`, isOpening);
}

function applyUserToggleStates() {
    _FILTER_PANEL_IDS.forEach(panelId => {
        const isOpen = getUserTogglePref(`filter_${panelId}`, false);
        _applyFilterPanelUI(panelId, isOpen);
    });
    _STAT_PANEL_IDS.forEach(panelId => {
        const isOpen = getUserTogglePref(`stat_${panelId}`, false);
        _applyStatPanelUI(panelId, isOpen);
    });
    if (typeof syncDashPsbCollapseFromUser === 'function') syncDashPsbCollapseFromUser();
    if (typeof syncKomisiFeeHistoryCollapseFromUser === 'function') syncKomisiFeeHistoryCollapseFromUser();
    if (typeof syncMapQuickCollapseFromUser === 'function') syncMapQuickCollapseFromUser();
}

function updateThemeIcon() {
    const ico = document.getElementById('themeIcon');
    if (!ico) return;
    ico.className = document.documentElement.classList.contains('dark')
        ? 'fa-solid fa-sun text-sm text-amber-300'
        : 'fa-solid fa-moon text-sm text-white';
}

async function refreshFromCloud() {
    const ok = await loadAllSupabaseData(true);
    if (ok) {
        renderAll();
        showToast('Data berhasil disinkronkan!');
    }
}

// ================= HAK AKSES, LOGIN, PROFIL & LOGOUT VIA SERVER RPC =================
function isRealSuper() { return state.user?.role === 'superadmin'; }
function isAdminKantor() { return state.user?.role === 'admin_kantor'; }
function isSuper() { return state.user?.role === 'superadmin' || state.user?.role === 'admin_kantor'; }
function isAdminUtama() { return state.user?.role === 'admin_utama'; }
function isCollector() { return state.user?.role === 'admin'; }
function isMarketing() { return false; }
function canViewAllExecutive() { return isSuper() || isAdminUtama(); }
function canManagePsbFlow() { return isSuper() || isAdminUtama(); }

function isSuperRole(adminId) {
    if (!adminId) return false;
    const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
    return adm?.role === 'superadmin' || adm?.role === 'admin_kantor';
}

const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

async function handleLogin() {
    const u = (document.getElementById('loginUsername')?.value || '').trim().toLowerCase();
    const p = (document.getElementById('loginPin')?.value || '').trim();
    const errEl = document.getElementById('loginError');

    if (!u || !p) {
        if (errEl) errEl.classList.remove('hidden');
        return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showToast('Koneksi internet terputus (Offline). Periksa jaringan lalu coba login lagi.', true);
        return;
    }

    await withWriteLock(async () => {
        const { data, error } = await supabaseClient.rpc('agm_login', {
            p_username: u,
            p_pin: p
        });

        if (error && typeof isLikelyNetworkError === 'function' && isLikelyNetworkError(error)) {
            showToast('Koneksi internet terputus saat login. Periksa jaringan lalu coba lagi.', true);
            return;
        }
        if (error || !data || !data.ok || !data.token) {
            if (errEl) errEl.classList.remove('hidden');
            return;
        }
        if (errEl) errEl.classList.add('hidden');

        const rememberMe = Boolean(document.getElementById('loginRemember')?.checked);
        saveOrClearLoginCredentials(u, p, rememberMe);

        localStorage.setItem(SESSION_KEY, JSON.stringify({
            id: data.user.id,
            token: data.token,
            expiresAt: data.expiresAt || (Date.now() + ONE_YEAR_MS)
        }));

        setSupabaseSessionToken(data.token);
        state.user = data.user;
        const ok = await loadAllSupabaseData(false);
        if (!ok) {
            state.user = null;
            return;
        }

        const freshUser = stateIndex.admins.get(data.user.id) || data.user;
        loginSuccess(freshUser, true);
    });
}

function loginSuccess(user, showWelcome = true) {
    state.user = user;
    if (typeof loadUserStatsPrivacy === 'function') {
        loadUserStatsPrivacy();
    }
    if (typeof sanitizeSensitiveSettingsForRole === 'function') {
        sanitizeSensitiveSettingsForRole();
    }

    const uEl = document.getElementById('loginUsername');
    if (uEl) uEl.value = '';
    const pinEl = document.getElementById('loginPin');
    if (pinEl) pinEl.value = '';
    const loginEl = document.getElementById('loginScreen');
    if (loginEl) loginEl.classList.add('hidden');

    applyRoleUI();
    applyUserToggleStates();
    populateFilters();
    updateNavBadges();
    syncLoginBossWaLink();

    if (isMarketing()) switchTab('marketing');
    else switchTab('dashboard');

    if (showWelcome) showToast(`Selamat datang, ${user.nama_lengkap}!`);
    autoSyncMonthlyCustomerStatuses();
    if (typeof startSmartSilentSync === 'function') startSmartSilentSync();
}

async function handleLogout() {
    if (typeof stopSmartSilentSync === 'function') stopSmartSilentSync(true);
    try {
        const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        if (saved && saved.token) {
            await supabaseClient.rpc('agm_logout', { p_token: saved.token });
        }
    } catch (e) {
        console.warn('Logout RPC warning:', e);
    }

    localStorage.removeItem(SESSION_KEY);
    setSupabaseSessionToken(null);

    state.user = null;
    state.providers = [];
    state.packages = [];
    state.admins = [];
    state.customers = [];
    state.categories = [];
    state.transactions = [];
    state.payments = [];
    state.prospek = [];
    state.mapsArea = [];
    state.settings = {};
    state.komisiConfig = {};
    state.history = [];
    state.undoStack = [];
    if (typeof resetLazyLoadFlags === 'function') resetLazyLoadFlags();
    rebuildStateIndexes();
    if (typeof resetTableLimit === 'function') resetTableLimit();
    if (typeof destroyAnalyticsCharts === 'function') destroyAnalyticsCharts();

    document.getElementById('loginScreen')?.classList.remove('hidden');
    const pinEl = document.getElementById('loginPin');
    if (pinEl) {
        pinEl.type = 'password';
        pinEl.value = '';
    }
    const ico = document.getElementById('loginPinEyeIcon');
    const txt = document.getElementById('loginPinEyeText');
    if (ico) ico.className = 'fa-solid fa-eye mr-1';
    if (txt) txt.textContent = 'Lihat';
    loadSavedLoginCredentials();
    showToast('Anda telah keluar.');
}

function confirmLogout() {
    askConfirm(
        'Konfirmasi Keluar',
        `Apakah Anda yakin ingin keluar dari akun "${state.user?.nama_lengkap || 'Anda'}"?`,
        async () => {
            await handleLogout();
        }
    );
}

function openProfileModal() {
    if (!state.user) return;
    const u = stateIndex.admins.get(state.user.id) || state.user;

    document.getElementById('masterModalTitle').textContent = 'Profil Saya';
    document.getElementById('masterModalBody').innerHTML = `
        <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5 text-xs">
            <div class="flex items-center gap-2.5">
                <div class="w-10 h-10 rounded-full gold-gradient text-slate-950 flex items-center justify-center font-black text-base shrink-0">
                    <i class="fa-solid fa-user"></i>
                </div>
                <div class="min-w-0">
                    <div class="font-extrabold text-sm truncate">${escapeHtml(u.nama_lengkap || '-')}</div>
                    <div class="text-[11px] font-bold uppercase text-amber-600 dark:text-amber-400">
                        ${escapeHtml(String(u.role || '').replace('_', ' '))} &bull; ${escapeHtml(u.wilayah || 'ALL')}
                    </div>
                </div>
            </div>
            <div class="pt-1.5 border-t border-amber-500/20 grid grid-cols-2 gap-1 text-[11px]">
                <div><span class="text-slate-400">Username:</span> <b>${escapeHtml(u.username || '-')}</b></div>
                <div><span class="text-slate-400">Nomor WA:</span> <b>${escapeHtml(u.nomor_wa || '-')}</b></div>
            </div>
        </div>

        <div class="space-y-2.5 pt-1">
            <div class="font-bold text-[11px] uppercase text-amber-500">Ubah Username &amp; PIN Login</div>
            <div>
                <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1">Username Baru</label>
                <input id="profUsername" type="text" oninput="applyInputCase(this, 'lower')" autocapitalize="none" autocorrect="off" spellcheck="false" value="${escapeHtml(u.username || '')}" placeholder="Username login (tanpa spasi)" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-bold text-sm">
            </div>
            <div>
                <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1">PIN Lama (Wajib untuk verifikasi)</label>
                <input id="profOldPin" type="password" inputmode="numeric" placeholder="Masukkan PIN saat ini" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm">
            </div>
            <div class="grid grid-cols-2 gap-2">
                <div>
                    <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1">PIN Baru (Opsional)</label>
                    <input id="profNewPin" type="password" inputmode="numeric" placeholder="Kosongkan jika tetap" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm">
                </div>
                <div>
                    <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1">Ulangi PIN Baru</label>
                    <input id="profConfirmPin" type="password" inputmode="numeric" placeholder="Ulangi PIN baru" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-sm">
                </div>
            </div>
            <label class="inline-flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-300 cursor-pointer select-none">
                <input id="profShowPin" type="checkbox" onchange="toggleProfilePinVisibility(this.checked)" class="rounded">
                <span>Tampilkan PIN</span>
            </label>
        </div>

        <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 font-bold">Batal</button>
            <button onclick="saveProfileCredentials()" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan Perubahan</button>
        </div>
    `;
    openModal('masterModal');
}

function toggleProfilePinVisibility(show) {
    const type = show ? 'text' : 'password';
    ['profOldPin', 'profNewPin', 'profConfirmPin'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.type = type;
    });
}

async function saveProfileCredentials() {
    if (!state.user) return;

    const newUsername = (document.getElementById('profUsername')?.value || '').trim().toLowerCase();
    const oldPin = (document.getElementById('profOldPin')?.value || '').trim();
    const newPin = (document.getElementById('profNewPin')?.value || '').trim();
    const confirmPin = (document.getElementById('profConfirmPin')?.value || '').trim();

    if (!newUsername) {
        showToast('Username tidak boleh kosong!', true);
        return;
    }
    if (/\s/.test(newUsername)) {
        showToast('Username tidak boleh mengandung spasi!', true);
        return;
    }
    if (!oldPin) {
        showToast('Masukkan PIN lama terlebih dahulu untuk verifikasi!', true);
        return;
    }
    if (newPin) {
        if (newPin.length < 4) {
            showToast('PIN baru minimal 4 karakter/angka!', true);
            return;
        }
        if (newPin !== confirmPin) {
            showToast('Konfirmasi PIN baru tidak cocok!', true);
            return;
        }
    }

    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!saved || !saved.token) {
        showToast('Sesi login tidak valid. Silakan login ulang.', true);
        return;
    }

    const currentUsername = String(state.user.username || '').trim().toLowerCase();
    if (newUsername === currentUsername && !newPin) {
        showToast('Tidak ada perubahan pada username maupun PIN.');
        return;
    }

    await withWriteLock(async () => {
        try {
            const { data, error } = await supabaseClient.rpc('agm_update_profile', {
                p_token: saved.token,
                p_new_username: newUsername,
                p_old_pin: oldPin,
                p_new_pin: newPin || null
            });

            if (error || !data || !data.ok) {
                showToast(data?.message || error?.message || 'Gagal memperbarui profil.', true);
                return;
            }

            // Sinkronkan juga kredensial tersimpan jika user ini mengaktifkan Simpan Username & PIN
            const savedCred = readSavedLoginCredentials();
            if (savedCred && savedCred.u === currentUsername) {
                saveOrClearLoginCredentials(newUsername, newPin || savedCred.p, true);
            }

            await logAudit(
                'PROFIL',
                'USER_ADMIN',
                `${state.user.nama_lengkap} memperbarui ${newUsername !== currentUsername ? 'username' : ''}${newUsername !== currentUsername && newPin ? ' & ' : ''}${newPin ? 'PIN' : ''} akunnya`
            );
            await reloadSupabaseTables(['user_admin']);
            applyRoleUI();
            closeModal('masterModal', true);
            showToast('Username / PIN berhasil diperbarui!');
        } catch (e) {
            console.error('saveProfileCredentials Error:', e);
            showToast('Terjadi kesalahan saat memperbarui profil.', true);
        }
    });
}

function applyRoleUI() {
    if (!state.user) return;
    const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    const setDisp = (id, val) => { const el = document.getElementById(id); if (el) el.style.display = val; };

    setTxt('headerUserName', state.user.nama_lengkap);
    setTxt('roleBadge', `${state.user.role.replace('_', ' ')} • ${state.user.wilayah || 'ALL'}`);



    const navs = {
        dashboard: !isMarketing(),
        pelanggan: !isMarketing(),
        maps: true,
        marketing: true,
        transaksi: !isMarketing(),
        master: canViewAllExecutive()
    };

    let visibleCount = 0;
    Object.keys(navs).forEach(key => {
        const el = document.getElementById(`nav-${key}`);
        if (!el) return;
        if (navs[key]) { el.classList.remove('hidden'); visibleCount++; }
        else el.classList.add('hidden');
    });

    const grid = document.getElementById('bottomNavGrid');
    if (grid) {
        grid.className = 'max-w-7xl mx-auto px-1 grid';
        grid.style.gridTemplateColumns = `repeat(${Math.max(1, visibleCount)}, minmax(0, 1fr))`;
    }

    setDisp('btnAddCustomer', isSuper() ? 'inline-flex' : 'none');
    setDisp('btnAddTrx', isSuper() ? 'inline-flex' : 'none');
    setDisp('btnAddMasterItem', isSuper() ? 'inline-flex' : 'none');
    setDisp('dashAdminFilter', isCollector() ? 'none' : 'inline-block');
    setDisp('custAdminFilter', isCollector() ? 'none' : 'inline-block');
    setDisp('mktAdminFilter', (isMarketing() || isCollector()) ? 'none' : 'inline-block');
    setDisp('crmAdminFilter', (isMarketing() || isCollector()) ? 'none' : 'inline-block');
    setDisp('trxAdminFilter', isCollector() ? 'none' : 'inline-block');
    setDisp('setorAdminFilter', isCollector() ? 'none' : 'inline-block');
    setDisp('rbAdminFilter', isCollector() ? 'none' : 'inline-block');

    const gajiBtnLbl = document.getElementById('trxSubGajiLabel');
    if (gajiBtnLbl) {
        gajiBtnLbl.textContent = canViewAllExecutive() ? 'Komisi & Fee' : 'Jerih Payah';
    }

    ['btnExportDash', 'btnExportCust', 'btnExportMkt', 'btnExportCrm', 'btnExportTrx', 'btnExportGaji', 'btnExportSetor', 'btnExportRb', 'btnExportMaster', 'btnExportMaps'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (isSuper()) el.classList.remove('hidden');
        else el.classList.add('hidden');
    });
}

function switchTab(tab) {
    if (tab === 'master' && !canViewAllExecutive()) {
        showToast('Menu Master hanya dapat diakses oleh Superadmin & Admin Utama!', true);
        return;
    }

    const isSameTab = activeTab === tab;
    activeTab = tab;
    if (typeof resetTableLimit === 'function') resetTableLimit();

    document.querySelectorAll('.tab-section').forEach(s => s.classList.add('hidden'));
    const target = document.getElementById(`tab-${tab}`);
    if (target) {
        target.classList.remove('hidden');
        if (!isSameTab) {
            target.querySelectorAll('.overflow-x-auto').forEach(el => { el.scrollTop = 0; });
        }
    }

    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('tab-active'));
    const activeBtn = document.getElementById(`nav-${tab}`);
    if (activeBtn) activeBtn.classList.add('tab-active');

    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: isSameTab ? 'smooth' : 'auto' });
    }

    if (tab === 'dashboard') renderDashboard();
    else if (tab === 'pelanggan') renderCustomers();
    else if (tab === 'maps' && typeof initMapsArea === 'function') initMapsArea();
    else if (tab === 'marketing') {
        if (typeof activeMktSub !== 'undefined' && activeMktSub === 'crm' && typeof renderCrmLeads === 'function') renderCrmLeads();
        else renderMarketing();
    }
    else if (tab === 'transaksi') renderTransaksi();
    else if (tab === 'master') renderMaster();
}

function updateNavBadges() {
    if (!state.user) return;
    const setBadge = (id, count) => {
        const el = document.getElementById(id);
        if (!el) return;
        const n = Number(count || 0);
        if (n > 0) {
            el.textContent = n > 99 ? '99+' : String(n);
            el.classList.remove('hidden');
        } else {
            el.classList.add('hidden');
        }
    };

    const uid = state.user.id;
    const unpaidCount = (state.customers || []).filter(c => {
        if (c.status === 'Lunas' || c.status === 'Putus') return false;
        if (isCollector() && c.admin_id !== uid) return false;
        return true;
    }).length;
    setBadge('badge-nav-dashboard', unpaidCount);

    const psbQueueCount = (state.prospek || []).filter(p => {
        if (isCollector() && p.marketing_id !== uid) return false;
        if (p.status_psb === 'Prospek' || p.status_psb === 'Pending') return true;
        if (typeof isProspekWaitingRegPay === 'function'
            ? isProspekWaitingRegPay(p)
            : (p.status_psb === 'Terpasang' && typeof hasProspekCustomerPaidOrRegistered === 'function' && !hasProspekCustomerPaidOrRegistered(p))) {
            return true;
        }
        return false;
    }).length;
    const newLeadCount = (state.crmLeads || []).filter(l => {
        if (isCollector() && l.admin_id !== uid) return false;
        return l.status_lead === 'Lead Baru';
    }).length;
    setBadge('badgeMktSubCrm', newLeadCount);
    setBadge('badge-nav-marketing', psbQueueCount + newLeadCount);
}

function renderAll() {
    populateFilters();
    updateNavBadges();
    if (activeTab === 'dashboard') renderDashboard();
    else if (activeTab === 'pelanggan') renderCustomers();
    else if (activeTab === 'maps' && typeof renderMapLayers === 'function') {
        if (typeof populateMapFilters === 'function') populateMapFilters();
        renderMapLayers();
    }
    else if (activeTab === 'marketing') {
        if (typeof activeMktSub !== 'undefined' && activeMktSub === 'crm' && typeof renderCrmLeads === 'function') renderCrmLeads();
        else renderMarketing();
    }
    else if (activeTab === 'transaksi') renderTransaksi();
    else if (activeTab === 'master') renderMaster();
}

// ================= POPULATE FILTER DROPDOWNS =================
function populateFilters() {
    const admOpts = '<option value="ALL">Semua Admin</option>' +
        state.admins.filter(a => a.role !== 'marketing')
            .map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)}</option>`).join('');

    const allUserOpts = '<option value="ALL">Semua Admin</option>' +
        state.admins.map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)} (${a.role})</option>`).join('');

    const provOpts = '<option value="ALL">Semua Provider</option>' +
        state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');

    const pkgOpts = '<option value="ALL">Semua Paket</option>' +
        state.packages.map(p => `<option value="${p.id}">${escapeHtml(p.nama_paket)} (${formatRupiah(p.harga)})</option>`).join('');

    setSelectOptions('dashAdminFilter', admOpts);
    setSelectOptions('dashProvFilter', provOpts);
    setSelectOptions('custAdminFilter', admOpts);
    setSelectOptions('custProvFilter', provOpts);
    setSelectOptions('custPkgFilter', pkgOpts);
    setSelectOptions('mktProvFilter', provOpts);
    setSelectOptions('mktAdminFilter', allUserOpts);
    setSelectOptions('crmAdminFilter', allUserOpts);
    setSelectOptions('trxAdminFilter', allUserOpts);
    setSelectOptions('setorAdminFilter', admOpts);
    setSelectOptions('rbAdminFilter', admOpts);
    syncTrxFilterCategories();
}

function syncTrxFilterCategories() {
    const typeF = document.getElementById('trxTypeFilter')?.value || 'ALL';
    const baseCats = [...state.categories];
    const ensureCat = (jenis, nama) => {
        if (!baseCats.some(c => String(c.nama_kategori || '').toLowerCase() === nama.toLowerCase() && c.jenis === jenis)) {
            baseCats.push({ jenis, nama_kategori: nama });
        }
    };
    ensureCat('Pemasukan', 'Komisi PSB');
    ensureCat('Pengeluaran', 'Setor Kantor');
    ensureCat('Pengeluaran', 'Fee PSB Mitra');
    ensureCat('Pengeluaran', 'Komisi Bulanan Mitra');
    ensureCat('Pengeluaran', 'Gaji Internal');
    ['Fee PSB Marketing', 'Komisi Bulanan Marketing'].forEach(oldName => {
        if ((state.transactions || []).some(t => String(t.kategori || '').toLowerCase().trim() === oldName.toLowerCase())) {
            ensureCat('Pengeluaran', oldName);
        }
    });

    const cats = baseCats.filter(c => typeF === 'ALL' || c.jenis === typeF);
    const html = '<option value="ALL">Semua Kategori</option>' +
        cats.map(c => `<option value="${escapeHtml(c.nama_kategori)}">${escapeHtml(c.nama_kategori)} (${c.jenis})</option>`).join('');
    setSelectOptions('trxCatFilter', html);
}

function setSelectOptions(id, html) {
    const el = document.getElementById(id);
    if (!el) return;
    if (el._lastOptsHtml === html) return;
    const prev = el.value;
    el.innerHTML = html;
    el._lastOptsHtml = html;
    if (prev && [...el.options].some(o => o.value === prev)) el.value = prev;
}

function syncPaketDropdown(provSelectId, pkgSelectId, selectedPkgId = '') {
    const provId = document.getElementById(provSelectId)?.value;
    const pkgSel = document.getElementById(pkgSelectId);
    if (!pkgSel) return;
    const filtered = state.packages.filter(p => !provId || p.provider_id === provId);
    pkgSel.innerHTML = filtered.map(p =>
        `<option value="${p.id}">${escapeHtml(p.nama_paket)} (${escapeHtml(p.kecepatan)}) - ${formatRupiah(p.harga)}</option>`
    ).join('');
    if (selectedPkgId) pkgSel.value = selectedPkgId;
}