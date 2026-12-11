// ============================================================
// MESIN DATABASE SUPABASE, UTILITAS, BACKUP, PAGINATION & FOTO RUMAH (cores/supabase-db.js)
// ============================================================

const SESSION_KEY = 'AGM_SUPABASE_SESSION_V1';
const HOUSE_PHOTO_BUCKET = 'foto-rumah';
const TABLE_PAGE_SIZE = 100;

const dataScope = {
    loadAllHistory: false,
    cutoffDate: null
};

const state = {
    user: null,
    providers: [],
    packages: [],
    admins: [],
    customers: [],
    categories: [],
    transactions: [],
    payments: [],
    prospek: [],
    mapsArea: [],
    coverAreas: [],
    crmLeads: [],
    _crmTablesReady: true,
    settings: {},
    komisiConfig: {},
    undoStack: [],
    history: []
};

// Indeks Map untuk pencarian O(1) agar render tabel & rekonsiliasi tetap cepat di HP
const stateIndex = {
    providers: new Map(),
    packages: new Map(),
    admins: new Map(),
    customers: new Map(),
    transactions: new Map(),
    payments: new Map(),
    paymentsByCust: new Map(),
    prospek: new Map(),
    prospekByPelangganId: new Map(),
    prospekByFeeTrxId: new Map(),
    coverAreas: new Map(),
    crmLeads: new Map()
};

function rebuildStateIndexes() {
    stateIndex.providers = new Map(state.providers.map(p => [p.id, p]));
    stateIndex.packages = new Map(state.packages.map(p => [p.id, p]));
    stateIndex.admins = new Map(state.admins.map(a => [a.id, a]));
    stateIndex.customers = new Map(state.customers.map(c => [c.id, c]));
    stateIndex.transactions = new Map(state.transactions.map(t => [t.id, t]));

    const payById = new Map();
    const payMap = new Map();
    for (const p of state.payments) {
        if (p.id) payById.set(p.id, p);
        if (!p.pelanggan_id) continue;
        let arr = payMap.get(p.pelanggan_id);
        if (!arr) {
            arr = [];
            payMap.set(p.pelanggan_id, arr);
        }
        arr.push(p);
    }
    stateIndex.payments = payById;
    stateIndex.paymentsByCust = payMap;

    const prospById = new Map();
    const prospByCust = new Map();
    const prospByFeeTrx = new Map();
    for (const pr of (state.prospek || [])) {
        if (pr.id) prospById.set(pr.id, pr);
        if (pr.pelanggan_id && !prospByCust.has(pr.pelanggan_id)) {
            prospByCust.set(pr.pelanggan_id, pr);
        }
        if (pr.transaksi_fee_id) {
            let list = prospByFeeTrx.get(pr.transaksi_fee_id);
            if (!list) {
                list = [];
                prospByFeeTrx.set(pr.transaksi_fee_id, list);
            }
            list.push(pr);
        }
    }
    stateIndex.prospek = prospById;
    stateIndex.prospekByPelangganId = prospByCust;
    stateIndex.prospekByFeeTrxId = prospByFeeTrx;
    stateIndex.coverAreas = new Map((state.coverAreas || []).map(a => [a.id, a]));
    stateIndex.crmLeads = new Map((state.crmLeads || []).map(l => [l.id, l]));

    if (typeof clearBillingMemoCache === 'function') {
        clearBillingMemoCache();
    }
    if (typeof clearKomisiMemoCache === 'function') {
        clearKomisiMemoCache();
    }
    if (typeof clearLegacySetorMatchCache === 'function') {
        clearLegacySetorMatchCache();
    }
}

function getCustomerPayments(customerId) {
    return stateIndex.paymentsByCust.get(customerId) || [];
}

// ================= PAGINATION TABEL (100 BARIS PER HALAMAN) =================
const _tableLimits = {};
const _tableFilterSigs = {};

function getTableLimit(key, filterSig = '') {
    if (_tableFilterSigs[key] !== filterSig) {
        _tableFilterSigs[key] = filterSig;
        _tableLimits[key] = TABLE_PAGE_SIZE;
    }
    if (!_tableLimits[key] || _tableLimits[key] < TABLE_PAGE_SIZE) {
        _tableLimits[key] = TABLE_PAGE_SIZE;
    }
    return _tableLimits[key];
}

function resetTableLimit(key = null) {
    if (key) {
        _tableLimits[key] = TABLE_PAGE_SIZE;
        delete _tableFilterSigs[key];
    } else {
        Object.keys(_tableLimits).forEach(k => delete _tableLimits[k]);
        Object.keys(_tableFilterSigs).forEach(k => delete _tableFilterSigs[k]);
    }
}

function loadMoreTableRows(key, renderFnName) {
    _tableLimits[key] = (_tableLimits[key] || TABLE_PAGE_SIZE) + TABLE_PAGE_SIZE;
    if (typeof window[renderFnName] === 'function') {
        window[renderFnName]();
    }
}

function buildLoadMoreRowHTML(key, totalCount, shownCount, colSpan, renderFnName) {
    const remaining = totalCount - shownCount;
    if (remaining <= 0) return '';
    const nextBatch = Math.min(TABLE_PAGE_SIZE, remaining);
    return `
        <tr class="bg-slate-50 dark:bg-slate-900/60">
            <td colspan="${colSpan}" class="p-3 text-center">
                <div class="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs">
                    <span class="text-slate-500 dark:text-slate-400">
                        Menampilkan <b>${shownCount.toLocaleString('id-ID')}</b> dari <b>${totalCount.toLocaleString('id-ID')}</b> data
                    </span>
                    <button type="button" onclick="loadMoreTableRows('${key}', '${renderFnName}')" class="px-4 py-1.5 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                        <i class="fa-solid fa-angles-down mr-1"></i> Muat ${nextBatch} data berikutnya (Sisa ${remaining.toLocaleString('id-ID')})
                    </button>
                </div>
            </td>
        </tr>`;
}

function buildHistoryScopeRowHTML(colSpan) {
    if (dataScope.loadAllHistory || !dataScope.cutoffDate) return '';
    return `
        <tr class="bg-amber-500/5 border-t border-amber-500/20">
            <td colspan="${colSpan}" class="p-3 text-center">
                <div class="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs">
                    <span class="text-slate-500 dark:text-slate-400">
                        Menampilkan riwayat mulai <b>${formatDateID(dataScope.cutoffDate)}</b> agar muat awal tetap cepat.
                    </span>
                    <button type="button" onclick="loadFullHistoryData()" class="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-amber-500 hover:text-slate-950 font-bold text-xs transition">
                        <i class="fa-solid fa-clock-rotate-left mr-1"></i> Muat Semua Riwayat Lama
                    </button>
                </div>
            </td>
        </tr>`;
}

// Helper debounce 250ms untuk input pencarian
const _debounceTimers = {};
function debounceCall(key, fn, delay = 250) {
    clearTimeout(_debounceTimers[key]);
    _debounceTimers[key] = setTimeout(() => {
        if (typeof fn === 'function') fn();
    }, delay);
}

const DEFAULT_WA_CONFIG = {
    invCompany: 'ARTHA GLOBAL MANDIRI',
    invTagline: 'Building Trust - Creating Value',
    invPrefix: 'INV-AGM',
    invAddress: 'Kediri, Jawa Timur',
    invBank: 'Transfer Bank / Tunai via Admin Wilayah',
    invFooter: 'Terima kasih atas kepercayaan Anda menggunakan layanan kami.',
    invProviderLabel: 'Provider',
    tplNewCustChat: 'Permisi Bapak/Ibu *{nama}*,\nMenginformasikan WiFi Sudah Terpasang dan Sudah Bisa di Gunakan..\nMohon untuk melakukan Aktivasi / Pembayaran Bulan Pertama..\nPeriode: *{periode}*.\nSebesar *{nominal_awal}*\nSupaya Internet Tetap Bisa di Gunakan..\n\nDan Untuk Bulan Berikutnya / {bulan_depan}\nJatuh tempo pembayaran Bulanan setiap tanggal *{tgl_tagih}*\nSebesar *{nominal_bulanan}*\n\nLihat E-Invoice Tagihan Pertama:\n{link_invoice}\n\nPembayaran dapat dilakukan via Tunai ke:\nAdmin (*{admin}*)\nAtau Transfer ke:\n*{rekening}*\n\nTerima kasih.',
    tplBillChat: 'Permisi Bapak/Ibu *{nama}*,\nMenginformasikan tagihan WiFi *{perusahaan}*\n--------------------------------\nNo. Invoice : {no_invoice}\nProvider : {provider}\nPaket WiFi : *{paket}*\nPeriode : *{periode}*\nJatuh Tempo : Setiap Tgl *{tgl_tagih}*\nTotal Tagihan : *{nominal}*\n--------------------------------\nLihat E-Invoice Tagihan:\n{link_invoice}\n\nPembayaran dapat dilakukan via Tunai ke:\nAdmin (*{admin}*)\nAtau Transfer ke:\n*{rekening}*\n\n_{footer}_',
    tplPaidChat: '✅ *BUKTI PEMBAYARAN LUNAS* ✅\n*{perusahaan}*\n--------------------------------\nNo. Invoice : {no_invoice}\nPelanggan : *{nama}*\nAlamat : {alamat}\nProvider : {provider}\nPaket WiFi : *{paket}*\nPeriode : *{periode}*\nTotal Dibayar : *{nominal}*\nTgl Bayar : {tgl_bayar}\nAdmin : {admin}\nStatus : ✅ *LUNAS* ✅\n--------------------------------\nLihat Struk / E-Invoice:\n{link_invoice}\n\n_{footer}_'
};

const DEFAULT_KOMISI_CONFIG = {
    kaliTargetFreelance: 3,
    maxTargetPsbFreelance: 12,
    targetPsbFreelance: 12,
    persenBiayaPasangOverTarget: 100,
    batasBulanPutus: 6,
    persenBiayaPasang: 50,
    batasHargaTinggi: 125000,
    persenPaketTinggi: 80,
    batasHargaMenengah: 120000,
    nominalPaketMenengah: 50000,
    nominalPaketDasar: 50000,
    persenKomisiBulananPenuh: 5,
    persenKomisiBulananTurun: 3,
    persenKomisiBulananBeku: 1,
    kelipatanTargetPelanggan: 50,
    batasBulanBeku: 2,
    minKaliBayarKomisi: 2,
    minHargaPaketKomisi: 111000,
    syaratSemuaLunas: false
};

let _isSyncingBeforeWrite = false;
let _isWriteLocked = false;
let _confirmCb = null;
let _photoModalCtx = null;
let _lastSeenHistoryId = '';
let _lastFullSyncAt = 0;
let _silentSyncTimer = null;
let _isSilentChecking = false;
let _lastSilentCheckAt = 0;

// ================= LAZY LOADER LIBRARY BERAT (ON-DEMAND) =================
const _lazyLibPromises = {};

function _loadExternalScript(url) {
    if (_lazyLibPromises[url]) return _lazyLibPromises[url];
    _lazyLibPromises[url] = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = url;
        s.async = true;
        s.onload = () => resolve(true);
        s.onerror = () => { delete _lazyLibPromises[url]; reject(new Error('Gagal memuat ' + url)); };
        document.head.appendChild(s);
    });
    return _lazyLibPromises[url];
}

function _loadExternalStyle(url) {
    if (_lazyLibPromises[url]) return _lazyLibPromises[url];
    _lazyLibPromises[url] = new Promise((resolve) => {
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = url;
        l.onload = () => resolve(true);
        l.onerror = () => resolve(false);
        document.head.appendChild(l);
    });
    return _lazyLibPromises[url];
}

async function ensureChartJsLoaded() {
    if (typeof Chart !== 'undefined') return true;
    await _loadExternalScript('https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js');
    return typeof Chart !== 'undefined';
}

async function ensureXlsxLoaded() {
    if (typeof XLSX !== 'undefined') return true;
    await _loadExternalScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
    return typeof XLSX !== 'undefined';
}

async function ensureLeafletLoaded() {
    if (typeof L !== 'undefined') return true;
    await Promise.all([
        _loadExternalStyle('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'),
        _loadExternalScript('https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js')
    ]);
    return typeof L !== 'undefined';
}

// ================= PARSER KOORDINAT RINGAN (CORE — TERSEDIA SEBELUM MAPS.JS DIMUAT) =================
function parseCoordsFromText(raw) {
    if (!raw) return null;
    let s = String(raw).trim();
    try { s = decodeURIComponent(s); } catch (e) {}

    const validate = (latStr, lngStr) => {
        const lat = parseFloat(latStr);
        const lng = parseFloat(lngStr);
        if (isNaN(lat) || isNaN(lng)) return null;
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
        if (lat === -6.215 && lng === 106.82) return null;
        return { lat, lng };
    };

    // Prioritas 1: Koordinat pin asli (!3dLAT!4dLNG)
    let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
    if (m) return validate(m[1], m[2]);

    // Prioritas 2: Parameter q= / ll= / query= / center=
    m = s.match(/[?&](?:q|ll|query|center)=(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/i);
    if (m) return validate(m[1], m[2]);

    // Prioritas 3: Koordinat kamera (@LAT,LNG)
    m = s.match(/@(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (m) return validate(m[1], m[2]);

    // Prioritas 4: Format koordinat langsung (lat, lng)
    m = s.match(/(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
    if (m) return validate(m[1], m[2]);

    return null;
}

function isShortMapsUrl(str) {
    return /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/maps)\//i.test(String(str || '').trim());
}

function extractLatLng(cust) {
    if (!cust) return null;
    if (cust.latitude && cust.longitude && !(Number(cust.latitude) === -6.215 && Number(cust.longitude) === 106.82)) {
        return { lat: Number(cust.latitude), lng: Number(cust.longitude) };
    }
    return parseCoordsFromText(cust.sharelok);
}

async function resolveShortMapsUrl(url) {
    const cleanUrl = String(url || '').trim();
    const direct = parseCoordsFromText(cleanUrl);
    if (direct) return direct;

    if (!isShortMapsUrl(cleanUrl)) return null;

    try {
        const { data, error } = await supabaseClient.functions.invoke('super-handler', {
            body: { url: cleanUrl }
        });
        if (error) throw error;
        if (data && data.ok && typeof data.lat === 'number' && typeof data.lng === 'number') {
            return { lat: data.lat, lng: data.lng };
        }
    } catch (err) {
        console.error('resolveShortMapsUrl Edge Error:', err);
    }
    return null;
}

// ================= LAZY-LOAD MODUL APLIKASI BERAT (ON-DEMAND) =================
const APP_ASSET_VERSION = '3.36';
const _appModulePromises = {};
const _appModuleLoaded = {};

function ensureAppModuleLoaded(src) {
    if (_appModuleLoaded[src]) return Promise.resolve(true);
    if (_appModulePromises[src]) return _appModulePromises[src];
    const versionedSrc = src.includes('?') ? `${src}&v=${APP_ASSET_VERSION}` : `${src}?v=${APP_ASSET_VERSION}`;
    _appModulePromises[src] = new Promise((resolve, reject) => {
        const existing = document.querySelector(`script[src="${versionedSrc}"], script[src="${src}"]`);
        if (existing) {
            if (existing.dataset.loaded === '1') {
                _appModuleLoaded[src] = true;
                resolve(true);
                return;
            }
            existing.addEventListener('load', () => { _appModuleLoaded[src] = true; resolve(true); }, { once: true });
            existing.addEventListener('error', (err) => { delete _appModulePromises[src]; reject(err); }, { once: true });
            return;
        }
        const s = document.createElement('script');
        s.src = versionedSrc;
        s.async = false;
        s.onload = () => {
            s.dataset.loaded = '1';
            _appModuleLoaded[src] = true;
            resolve(true);
        };
        s.onerror = (err) => {
            delete _appModulePromises[src];
            reject(err);
        };
        document.body.appendChild(s);
    });
    return _appModulePromises[src];
}

function _registerLazyModuleStubs(src, fnNames) {
    fnNames.forEach((name) => {
        if (typeof window[name] === 'function') return;
        const stub = async function (...args) {
            try {
                await ensureAppModuleLoaded(src);
                if (typeof window[name] === 'function' && window[name] !== stub) {
                    return window[name].apply(this, args);
                }
            } catch (err) {
                console.error(`Gagal memuat modul ${src}:`, err);
                if (typeof showToast === 'function') {
                    showToast('Gagal memuat modul tambahan. Cek koneksi lalu coba lagi.', true);
                }
            }
        };
        window[name] = stub;
    });
}

_registerLazyModuleStubs('modules/master.js', [
    'renderMaster',
    'switchMasterSub',
    'openMasterAddModal',
    'openKomisiConfigModal',
    'openKomisiRulesModal',
    'openKomisiCalculatorModal'
]);
_registerLazyModuleStubs('modules/analytics.js', [
    'renderExecutiveAnalytics'
]);
_registerLazyModuleStubs('modules/export.js', [
    'exportFilteredExcel'
]);
_registerLazyModuleStubs('modules/crm.js', [
    'switchMktSub',
    'renderCrmLeads',
    'resetCrmFilters',
    'openPromoLinkModal',
    'copyAdminCekLink',
    'openProspekFromLead',
    'updateCrmLeadStatus',
    'openCrmLeadNoteModal',
    'deleteCrmLead',
    'openCrmLeadQuickSheet',
    'reassignCrmLeadAdmin'
]);
_registerLazyModuleStubs('modules/maps.js', [
    'initMapsArea',
    'focusCustomerOnMap',
    'openRouteToCustomer',
    'openRouteToProspek',
    'handleSharelokInput',
    'fillGpsToInput',
    'renderMapLayers',
    'populateMapFilters',
    'resetMapFilters',
    'switchMapTile',
    'locateMeOnMap',
    'toggleDrawAreaMode',
    'batchResolveShortLinks',
    'renderTempDraw',
    'undoDrawPt',
    'openSaveCoverageModal',
    'toggleMapQuickFilter',
    'onMapLayerFilterChange',
    'applyMapQuickStatus'
]);

function isAnyModalOpen() {
    const ids = ['customerModal', 'prospekModal', 'transaksiModal', 'masterModal', 'paymentModal', 'photoPreviewModal', 'mobileActionSheet', 'confirmDialog'];
    return ids.some(id => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden');
    });
}

function isUserTypingOrEditing() {
    if (isAnyModalOpen()) return true;
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function resolveTablesFromAuditEntry(entry) {
    const aksi = String(entry?.jenis_aksi || '').toUpperCase().trim();
    const tbl = String(entry?.tabel || '').toUpperCase().trim();

    if (aksi === 'PAYMENT' || aksi === 'REGISTRASI' || aksi === 'HAPUS_BAYAR') {
        return ['pelanggan', 'riwayat_bayar_pelanggan', 'transaksi', 'user_admin'];
    }
    if (aksi === 'NOTE_BAYAR') {
        return ['riwayat_bayar_pelanggan', 'pelanggan'];
    }
    if (aksi === 'SETOR_KANTOR') {
        return ['riwayat_bayar_pelanggan', 'transaksi', 'user_admin'];
    }
    if (aksi === 'TRANSAKSI' || aksi === 'KOMISI_BULANAN') {
        return ['transaksi', 'user_admin'];
    }
    if (aksi === 'PELANGGAN' || aksi === 'REAKTIVASI') {
        if (tbl.includes('TRANSAKSI') || tbl.includes('PSB')) {
            return ['pelanggan', 'prospek_psb', 'transaksi', 'riwayat_bayar_pelanggan', 'user_admin'];
        }
        return ['pelanggan', 'prospek_psb', 'transaksi'];
    }
    if (aksi === 'PSB' || aksi === 'PSB_CATATAN' || aksi === 'FOLLOW_UP') {
        return ['prospek_psb', 'pelanggan', 'transaksi'];
    }
    if (aksi === 'FEE_MARKETING' || aksi === 'KOMISI_PSB_PROVIDER') {
        return ['prospek_psb', 'transaksi'];
    }
    if (aksi === 'HAPUS_MARKETING') {
        return ['prospek_psb', 'pelanggan', 'transaksi', 'riwayat_bayar_pelanggan', 'user_admin'];
    }
    if (aksi === 'MAPS') {
        return ['maps_area'];
    }
    if (aksi === 'FOTO_RUMAH') {
        return ['pelanggan', 'prospek_psb'];
    }
    if (aksi === 'PROFIL') {
        return ['user_admin'];
    }
    if (aksi === 'MASTER') {
        if (tbl === 'USER_ADMIN') return ['user_admin'];
        if (tbl === 'PAKET') return ['paket'];
        if (tbl === 'PROVIDER') return ['provider'];
        if (tbl === 'KATEGORI_TRANSAKSI') return ['kategori_transaksi'];
    }
    // SETTINGS, BATALKAN_AKSI, RESTORE, atau tabel tak dikenal -> full reload aman
    return null;
}

async function checkSilentSyncFromCloud(force = false) {
    if (!state.user || _isWriteLocked || _isSyncingBeforeWrite || _isSilentChecking) return;
    if (document.visibilityState !== 'visible') return;
    if (isUserTypingOrEditing()) return;

    const now = Date.now();
    if (!force && (now - _lastSilentCheckAt) < 10000) return;
    _lastSilentCheckAt = now;
    _isSilentChecking = true;

    try {
        const { data, error } = await supabaseClient
            .from('riwayat')
            .select('id,jenis_aksi,tabel')
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(5);
        if (error) return;

        const rows = data || [];
        const latestId = rows[0]?.id || '';
        if (latestId !== _lastSeenHistoryId) {
            if (_isWriteLocked || _isSyncingBeforeWrite || isUserTypingOrEditing()) return;

            let ok = false;
            const seenIdx = _lastSeenHistoryId ? rows.findIndex(r => r.id === _lastSeenHistoryId) : -1;
            if (seenIdx > 0) {
                const newRows = rows.slice(0, seenIdx);
                const affected = new Set();
                let needFull = false;
                for (const nr of newRows) {
                    const mapped = resolveTablesFromAuditEntry(nr);
                    if (!mapped) {
                        needFull = true;
                        break;
                    }
                    mapped.forEach(t => affected.add(t));
                }
                if (!needFull) {
                    if (affected.has('maps_area') && !_mapsAreaLoaded && (typeof activeTab === 'undefined' || activeTab !== 'maps')) {
                        affected.delete('maps_area');
                    }
                    ok = affected.size > 0
                        ? await reloadSupabaseTables(Array.from(affected))
                        : true;
                    if (ok) {
                        _lastSeenHistoryId = latestId;
                        if (typeof activeTab !== 'undefined' && activeTab === 'master' && _historyLoaded) {
                            await ensureHistoryLoaded(true);
                        }
                    }
                } else {
                    ok = await loadAllSupabaseData(false);
                }
            } else {
                ok = await loadAllSupabaseData(false);
            }

            if (ok && typeof renderAll === 'function') {
                renderAll();
            }
        }
    } catch (e) {
        // Silent: abaikan error jaringan sementara
    } finally {
        _isSilentChecking = false;
    }
}

function startSmartSilentSync() {
    stopSmartSilentSync(false);
    _silentSyncTimer = setInterval(() => {
        checkSilentSyncFromCloud(false);
    }, 30000);
}

function stopSmartSilentSync(resetCursor = false) {
    if (_silentSyncTimer) {
        clearInterval(_silentSyncTimer);
        _silentSyncTimer = null;
    }
    if (resetCursor) {
        _lastSeenHistoryId = '';
        _lastSilentCheckAt = 0;
        _lastFullSyncAt = 0;
    }
}

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.user) {
        checkSilentSyncFromCloud(false);
    }
});

window.addEventListener('focus', () => {
    if (document.visibilityState === 'visible' && state.user) {
        checkSilentSyncFromCloud(false);
    }
});

function sanitizeSensitiveSettingsForRole() {
    if (state.user && state.user.role !== 'superadmin' && state.settings && state.settings.waToken) {
        state.settings.waToken = '';
    }
}

// ================= PRIVASI DATA KARTU STATISTIK PER USER (TOMBOL MATA GLOBAL & PER KARTU) =================
let _statsPrivacy = { globalHide: false, cards: {} };

function _getStatsPrivacyStorageKey() {
    const uid = state.user?.id || 'guest';
    return `AGM_STATS_PRIVACY_${uid}`;
}

function loadUserStatsPrivacy() {
    try {
        const raw = localStorage.getItem(_getStatsPrivacyStorageKey());
        if (raw) {
            const parsed = JSON.parse(raw);
            _statsPrivacy = {
                globalHide: Boolean(parsed?.globalHide),
                cards: (parsed?.cards && typeof parsed.cards === 'object') ? parsed.cards : {}
            };
        } else {
            const legacy = localStorage.getItem('AGM_HIDE_STATS') === '1';
            _statsPrivacy = { globalHide: legacy, cards: {} };
        }
    } catch (e) {
        _statsPrivacy = { globalHide: false, cards: {} };
    }
    updateStatsEyeIcon();
}

function saveUserStatsPrivacy() {
    try {
        localStorage.setItem(_getStatsPrivacyStorageKey(), JSON.stringify(_statsPrivacy));
    } catch (e) {
        console.warn('Gagal simpan preferensi privasi statistik:', e);
    }
}

function isStatCardHidden(cardId = null) {
    if (cardId && Object.prototype.hasOwnProperty.call(_statsPrivacy.cards, cardId)) {
        return Boolean(_statsPrivacy.cards[cardId]);
    }
    return Boolean(_statsPrivacy.globalHide);
}

function formatStatRupiah(num, cardId = null) {
    return isStatCardHidden(cardId) ? 'Rp ••••••' : formatRupiah(num);
}

function formatStatValue(val, cardId = null, mask = '••••') {
    return isStatCardHidden(cardId) ? mask : String(val ?? '-');
}

function formatStatTitle(title, cardId = null) {
    return isStatCardHidden(cardId) ? '••••••' : String(title ?? '');
}

function renderCardEyeBtn(cardId) {
    const hidden = isStatCardHidden(cardId);
    return `<button type="button" onclick="toggleSingleStatCard(event, '${cardId}')" class="p-1 -mr-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10 transition opacity-75 hover:opacity-100 shrink-0" title="${hidden ? 'Tampilkan data kartu ini' : 'Sembunyikan data kartu ini'}"><i class="fa-solid ${hidden ? 'fa-eye-slash text-rose-400' : 'fa-eye'} text-[10px]"></i></button>`;
}

function updateStatsEyeIcon() {
    const ico = document.getElementById('statsEyeIcon');
    if (!ico) return;
    const anyOverrideHidden = Object.values(_statsPrivacy.cards || {}).some(Boolean);
    const isHidden = Boolean(_statsPrivacy.globalHide);
    ico.className = isHidden
        ? 'fa-solid fa-eye-slash text-sm text-rose-300'
        : anyOverrideHidden
        ? 'fa-solid fa-eye-low-vision text-sm text-amber-300'
        : 'fa-solid fa-eye text-sm text-sky-300';
}

function toggleStatsPrivacy() {
    _statsPrivacy.globalHide = !_statsPrivacy.globalHide;
    _statsPrivacy.cards = {};
    saveUserStatsPrivacy();
    updateStatsEyeIcon();
    if (typeof renderAll === 'function') renderAll();
    showToast(_statsPrivacy.globalHide ? 'Seluruh data kartu statistik disembunyikan.' : 'Seluruh data kartu statistik ditampilkan.');
}

function toggleSingleStatCard(ev, cardId) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (!cardId) return;
    const nextHidden = !isStatCardHidden(cardId);
    _statsPrivacy.cards[cardId] = nextHidden;
    saveUserStatsPrivacy();
    updateStatsEyeIcon();
    if (typeof renderAll === 'function') renderAll();
}

// Inisialisasi awal sebelum login
loadUserStatsPrivacy();

// ================= FORMATTER & WAKTU WIB =================
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const MONTHS_FULL = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function formatRupiah(num) {
    return 'Rp ' + Number(num || 0).toLocaleString('id-ID');
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toUpperText(str) {
    return String(str ?? '').toUpperCase();
}

function toTitleCaseText(str) {
    return String(str ?? '').replace(/(^|[\s,./(-])([^\s,./(-])/g, (_, sep, ch) => sep + ch.toUpperCase());
}

function toLowerText(str) {
    return String(str ?? '').toLowerCase();
}

function applyInputCase(el, mode) {
    if (!el) return;
    const oldVal = el.value;
    let nextVal = oldVal;
    if (mode === 'upper') nextVal = toUpperText(oldVal);
    else if (mode === 'title') nextVal = toTitleCaseText(oldVal);
    else if (mode === 'lower') nextVal = toLowerText(oldVal);
    if (nextVal !== oldVal) {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        el.value = nextVal;
        if (typeof start === 'number' && typeof end === 'number') {
            try { el.setSelectionRange(start, end); } catch (_) {}
        }
    }
}

function getWIBParts() {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false
    }).formatToParts(new Date());
    const m = {};
    parts.forEach(p => m[p.type] = p.value);
    return m;
}

function getWIBDateISO() {
    const p = getWIBParts();
    return `${p.year}-${p.month}-${p.day}`;
}

function getWIBTimestamp() {
    const p = getWIBParts();
    return `${p.day} ${MONTHS_SHORT[Number(p.month) - 1]} ${p.year} ${p.hour}:${p.minute}:${p.second} WIB`;
}

function getCurrentPeriodLabel() {
    const p = getWIBParts();
    return `${MONTHS_SHORT[Number(p.month) - 1]} ${p.year}`;
}

function formatDateID(isoStr) {
    if (!isoStr) return '-';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr;
    return `${String(d.getDate()).padStart(2, '0')} ${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
}

function cleanPhone62(wa) {
    let c = String(wa || '').replace(/[^0-9]/g, '');
    if (c.startsWith('0')) c = '62' + c.slice(1);
    else if (c.startsWith('8')) c = '62' + c;
    return c;
}

function genId(prefix) {
    return `${prefix}-${Date.now()}${Math.floor(Math.random() * 100)}`;
}

function getInitialDataCutoffISO() {
    // Sliding window 14 bulan ke belakang dari tanggal 1 bulan berjalan
    // (cukup penuh untuk grafik analitik 12 bulan + buffer penagihan 2 bulan)
    const p = getWIBParts();
    let y = Number(p.year) || new Date().getFullYear();
    let m = (Number(p.month) || (new Date().getMonth() + 1)) - 13;
    while (m <= 0) {
        m += 12;
        y -= 1;
    }
    return `${y}-${String(m).padStart(2, '0')}-01`;
}

async function loadFullHistoryData() {
    dataScope.loadAllHistory = true;
    const ok = await loadAllSupabaseData(true);
    if (ok) {
        if (typeof renderAll === 'function') renderAll();
        showToast('Seluruh riwayat transaksi & pembayaran berhasil dimuat.');
    }
}

// Penarik data otomatis bertahap (anti terpotong batas 1.000 baris default Supabase)
async function fetchAllRows(tableName, orderSpecs = [], filterFn = null) {
    const PAGE_SIZE = 1000;
    let allRows = [];
    let from = 0;

    while (true) {
        let query = supabaseClient.from(tableName).select('*');
        if (typeof filterFn === 'function') {
            query = filterFn(query) || query;
        }
        for (const ord of orderSpecs) {
            query = query.order(ord.col, { ascending: ord.asc !== false });
        }
        const { data, error } = await query.range(from, from + PAGE_SIZE - 1);
        if (error) return { data: null, error };

        const rows = data || [];
        allRows = allRows.concat(rows);
        if (rows.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
    }
    return { data: allRows, error: null };
}

// ================= LAZY-LOAD TABEL NON-KRITIS (MAPS AREA & RIWAYAT AUDIT) =================
let _mapsAreaLoaded = false;
let _historyLoaded = false;
let _mapsAreaLoadPromise = null;
let _historyLoadPromise = null;

function isMapsAreaLoaded() { return _mapsAreaLoaded; }
function isHistoryLoaded() { return _historyLoaded; }

function resetLazyLoadFlags() {
    _mapsAreaLoaded = false;
    _historyLoaded = false;
    _mapsAreaLoadPromise = null;
    _historyLoadPromise = null;
}

async function ensureMapsAreaLoaded(force = false) {
    if (!state.user) return false;
    if (_mapsAreaLoaded && !force) return true;
    if (_mapsAreaLoadPromise && !force) return _mapsAreaLoadPromise;

    _mapsAreaLoadPromise = (async () => {
        try {
            const { data, error } = await supabaseClient.from('maps_area').select('*').order('name');
            if (error) throw error;
            state.mapsArea = data || [];
            _mapsAreaLoaded = true;
            return true;
        } catch (err) {
            console.warn('ensureMapsAreaLoaded Error:', err);
            return false;
        } finally {
            _mapsAreaLoadPromise = null;
        }
    })();
    return _mapsAreaLoadPromise;
}

async function ensureHistoryLoaded(force = false) {
    if (!state.user) return false;
    if (state.user.role === 'admin') {
        _historyLoaded = true;
        return true;
    }
    if (_historyLoaded && !force) return true;
    if (_historyLoadPromise && !force) return _historyLoadPromise;

    _historyLoadPromise = (async () => {
        try {
            const [rHist, undoArr] = await Promise.all([
                supabaseClient
                    .from('riwayat')
                    .select('*')
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: false })
                    .limit(200),
                typeof fetchLatestUndoStackFromDB === 'function'
                    ? fetchLatestUndoStackFromDB()
                    : Promise.resolve(state.undoStack || [])
            ]);
            if (rHist.error) throw rHist.error;
            state.history = rHist.data || [];
            if (Array.isArray(undoArr)) state.undoStack = undoArr;
            if (state.history[0]?.id) _lastSeenHistoryId = state.history[0].id;
            _historyLoaded = true;
            return true;
        } catch (err) {
            console.warn('ensureHistoryLoaded Error:', err);
            return false;
        } finally {
            _historyLoadPromise = null;
        }
    })();
    return _historyLoadPromise;
}

// ================= OPERASI DATABASE SUPABASE =================
async function loadAllSupabaseData(showLoading = false) {
    const loader = document.getElementById('loadingOverlay');
    if (showLoading && loader) {
        loader.classList.remove('hidden');
        loader.classList.add('flex');
    }

    try {
        const cutoffISO = getInitialDataCutoffISO();
        dataScope.cutoffDate = dataScope.loadAllHistory ? null : cutoffISO;

        const trxFilter = dataScope.loadAllHistory
            ? null
            : (q) => q.gte('tanggal', cutoffISO);
        const payFilter = dataScope.loadAllHistory
            ? null
            : (q) => q.or(`tanggal_bayar.gte.${cutoffISO},status_setor.is.null,status_setor.ilike.%belum%,status_setor.ilike.%menunggu%,status_setor.ilike.%pending%`);

        const isAdminOnly = state.user && state.user.role === 'admin';
        const curTab = typeof activeTab !== 'undefined' ? activeTab : '';
        const needMapsNow = curTab === 'maps' || curTab === 'master';
        const needHistNow = !isAdminOnly && curTab === 'master';
        const isMissingCrmTblErr = (err) => {
            if (!err) return false;
            const code = String(err.code || '');
            const msg = String(err.message || err.details || '');
            return code === '42P01' || code === 'PGRST205' || /does not exist|could not find the table|relation .* does not exist/i.test(msg);
        };
        const safeFetchCoverAreas = async () => {
            try {
                const r = await supabaseClient.from('cover_area_wilayah').select('*').order('kecamatan').order('desa');
                if (r.error && isMissingCrmTblErr(r.error)) return { data: [], error: null, _missing: true };
                return r;
            } catch (e) {
                if (isMissingCrmTblErr(e)) return { data: [], error: null, _missing: true };
                return { data: [], error: e };
            }
        };
        const safeFetchCrmLeads = async () => {
            try {
                const r = await fetchAllRows('crm_leads', [{ col: 'updated_at', asc: false }, { col: 'id', asc: true }]);
                if (r.error && isMissingCrmTblErr(r.error)) return { data: [], error: null, _missing: true };
                return r;
            } catch (e) {
                if (isMissingCrmTblErr(e)) return { data: [], error: null, _missing: true };
                return { data: [], error: e };
            }
        };

        const settingsQuery = needHistNow
            ? supabaseClient.from('pengaturan_aplikasi').select('*')
            : supabaseClient.from('pengaturan_aplikasi').select('*').in('kunci', ['WA_INVOICE_CONFIG', 'KOMISI_CONFIG']);
        const mapQuery = needMapsNow
            ? supabaseClient.from('maps_area').select('*').order('name')
            : Promise.resolve({ data: null, error: null });
        const historyQuery = needHistNow
            ? supabaseClient.from('riwayat').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(200)
            : supabaseClient.from('riwayat').select('id').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1);

        const [
            rProv, rPkg, rAdm, rCust, rCat, rTrx, rPay, rProsp, rSet, rMap, rHist, rCover, rLeads
        ] = await Promise.all([
            supabaseClient.from('provider').select('*').order('nama_provider'),
            supabaseClient.from('paket').select('*').order('harga'),
            supabaseClient
                .from('user_admin')
                .select('id,role,wilayah,nama_lengkap,username,nomor_wa,saldo_belum_setor,saldo_sudah_setor')
                .order('nama_lengkap'),
            fetchAllRows('pelanggan', [{ col: 'nama_ktp', asc: true }, { col: 'id', asc: true }]),
            supabaseClient.from('kategori_transaksi').select('*').order('nama_kategori'),
            fetchAllRows('transaksi', [{ col: 'tanggal', asc: false }, { col: 'created_at', asc: false }, { col: 'id', asc: true }], trxFilter),
            fetchAllRows('riwayat_bayar_pelanggan', [{ col: 'tanggal_bayar', asc: false }, { col: 'created_at', asc: false }, { col: 'id', asc: true }], payFilter),
            fetchAllRows('prospek_psb', [{ col: 'created_at', asc: false }, { col: 'id', asc: true }]),
            settingsQuery,
            mapQuery,
            historyQuery,
            safeFetchCoverAreas(),
            safeFetchCrmLeads()
        ]);

        const firstErr = [rProv, rPkg, rAdm, rCust, rCat, rTrx, rPay, rProsp, rSet, rMap, rHist, rCover, rLeads].find(r => r.error);
        if (firstErr) throw firstErr.error;

        state.providers = rProv.data || [];
        state.packages = rPkg.data || [];
        state.admins = rAdm.data || [];
        state.customers = rCust.data || [];
        state.categories = rCat.data || [];
        state.transactions = rTrx.data || [];
        state.payments = rPay.data || [];
        state.prospek = rProsp.data || [];
        state.coverAreas = rCover.data || [];
        state.crmLeads = rLeads.data || [];
        state._crmTablesReady = !(rCover._missing || rLeads._missing);
        if (needMapsNow) {
            state.mapsArea = rMap.data || [];
            _mapsAreaLoaded = true;
        } else {
            _mapsAreaLoaded = false;
        }
        if (needHistNow) {
            state.history = rHist.data || [];
            _historyLoaded = true;
        } else {
            _historyLoaded = Boolean(isAdminOnly);
            if (!state.history.length && rHist.data?.length) state.history = rHist.data;
        }
        _lastSeenHistoryId = rHist.data?.[0]?.id || '';
        _lastFullSyncAt = Date.now();
        rebuildStateIndexes();

        const waRow = (rSet.data || []).find(s => s.kunci === 'WA_INVOICE_CONFIG');
        state.settings = waRow && waRow.nilai ? { ...DEFAULT_WA_CONFIG, ...waRow.nilai } : { ...DEFAULT_WA_CONFIG };

        const komisiRow = (rSet.data || []).find(s => s.kunci === 'KOMISI_CONFIG');
        state.komisiConfig = komisiRow && komisiRow.nilai ? { ...DEFAULT_KOMISI_CONFIG, ...komisiRow.nilai } : { ...DEFAULT_KOMISI_CONFIG };

        if (needHistNow) {
            const undoRow = (rSet.data || []).find(s => s.kunci === 'UNDO_HISTORY_STACK');
            let parsedUndo = undoRow?.nilai;
            if (typeof parsedUndo === 'string') {
                try { parsedUndo = JSON.parse(parsedUndo); } catch (e) { parsedUndo = []; }
            }
            state.undoStack = Array.isArray(parsedUndo) ? parsedUndo : [];
        }

        if (state.user) {
            const freshUser = stateIndex.admins.get(state.user.id);
            if (freshUser) state.user = freshUser;
        }
        sanitizeSensitiveSettingsForRole();
        return true;
    } catch (err) {
        console.error('Supabase Load Error:', err);
        showToast('Gagal memuat Database: ' + (err.message || err), true);
        return false;
    } finally {
        if (loader && !_isWriteLocked) {
            loader.classList.add('hidden');
            loader.classList.remove('flex');
        }
    }
}

// Tarik ulang tabel tertentu saja (hemat egress Supabase untuk aksi ringan)
async function reloadSupabaseTables(tableNames = []) {
    if (!Array.isArray(tableNames) || !tableNames.length) return loadAllSupabaseData(false);
    try {
        const cutoffISO = getInitialDataCutoffISO();
        const trxFilter = dataScope.loadAllHistory ? null : (q) => q.gte('tanggal', cutoffISO);
        const payFilter = dataScope.loadAllHistory
            ? null
            : (q) => q.or(`tanggal_bayar.gte.${cutoffISO},status_setor.is.null,status_setor.ilike.%belum%,status_setor.ilike.%menunggu%,status_setor.ilike.%pending%`);

        const unique = Array.from(new Set(tableNames));
        const tasks = unique.map(async (name) => {
            if (name === 'provider') {
                const r = await supabaseClient.from('provider').select('*').order('nama_provider');
                if (r.error) throw r.error;
                state.providers = r.data || [];
            } else if (name === 'paket') {
                const r = await supabaseClient.from('paket').select('*').order('harga');
                if (r.error) throw r.error;
                state.packages = r.data || [];
            } else if (name === 'user_admin') {
                const r = await supabaseClient.from('user_admin')
                    .select('id,role,wilayah,nama_lengkap,username,nomor_wa,saldo_belum_setor,saldo_sudah_setor')
                    .order('nama_lengkap');
                if (r.error) throw r.error;
                state.admins = r.data || [];
                if (state.user) {
                    const fresh = state.admins.find(a => a.id === state.user.id);
                    if (fresh) state.user = fresh;
                }
            } else if (name === 'pelanggan') {
                const r = await fetchAllRows('pelanggan', [{ col: 'nama_ktp', asc: true }, { col: 'id', asc: true }]);
                if (r.error) throw r.error;
                state.customers = r.data || [];
            } else if (name === 'kategori_transaksi') {
                const r = await supabaseClient.from('kategori_transaksi').select('*').order('nama_kategori');
                if (r.error) throw r.error;
                state.categories = r.data || [];
            } else if (name === 'transaksi') {
                const r = await fetchAllRows('transaksi', [{ col: 'tanggal', asc: false }, { col: 'created_at', asc: false }, { col: 'id', asc: true }], trxFilter);
                if (r.error) throw r.error;
                state.transactions = r.data || [];
            } else if (name === 'riwayat_bayar_pelanggan') {
                const r = await fetchAllRows('riwayat_bayar_pelanggan', [{ col: 'tanggal_bayar', asc: false }, { col: 'created_at', asc: false }, { col: 'id', asc: true }], payFilter);
                if (r.error) throw r.error;
                state.payments = r.data || [];
            } else if (name === 'prospek_psb') {
                const r = await fetchAllRows('prospek_psb', [{ col: 'created_at', asc: false }, { col: 'id', asc: true }]);
                if (r.error) throw r.error;
                state.prospek = r.data || [];
            } else if (name === 'maps_area') {
                const r = await supabaseClient.from('maps_area').select('*').order('name');
                if (r.error) throw r.error;
                state.mapsArea = r.data || [];
                _mapsAreaLoaded = true;
            } else if (name === 'cover_area_wilayah') {
                const r = await supabaseClient.from('cover_area_wilayah').select('*').order('kecamatan').order('desa');
                if (r.error) {
                    const msg = String(r.error.message || '');
                    if (r.error.code === '42P01' || r.error.code === 'PGRST205' || /does not exist|could not find the table/i.test(msg)) {
                        state.coverAreas = [];
                        state._crmTablesReady = false;
                        return;
                    }
                    throw r.error;
                }
                state.coverAreas = r.data || [];
                state._crmTablesReady = true;
            } else if (name === 'crm_leads') {
                const r = await fetchAllRows('crm_leads', [{ col: 'updated_at', asc: false }, { col: 'id', asc: true }]);
                if (r.error) {
                    const msg = String(r.error.message || '');
                    if (r.error.code === '42P01' || r.error.code === 'PGRST205' || /does not exist|could not find the table/i.test(msg)) {
                        state.crmLeads = [];
                        state._crmTablesReady = false;
                        return;
                    }
                    throw r.error;
                }
                state.crmLeads = r.data || [];
                state._crmTablesReady = true;
            }
        });
        await Promise.all(tasks);
        rebuildStateIndexes();
        _lastFullSyncAt = Date.now();
        return true;
    } catch (err) {
        console.warn('reloadSupabaseTables fallback ke full reload:', err);
        return loadAllSupabaseData(false);
    }
}

function isLikelyNetworkError(err) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
    const msg = String(err?.message || err || '');
    return /failed to fetch|networkerror|load failed|network request failed|timeout|err_internet_disconnected|abort/i.test(msg);
}

function notifyWriteError(err, fallbackMsg = 'Gagal memproses data.') {
    if (err && err._agmToastShown) return;
    if (err && typeof err === 'object') err._agmToastShown = true;
    showToast(
        isLikelyNetworkError(err)
            ? 'Koneksi internet terputus. Isian Anda tetap aman — tunggu sinyal Live lalu coba lagi.'
            : `${fallbackMsg} (${err?.message || err})`,
        true
    );
}

async function syncBeforeWrite(showLoading = false, forceFull = false) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        showToast('Koneksi internet terputus (Offline). Isian form tetap aman, coba simpan lagi saat sinyal kembali Live.', true);
        return false;
    }
    if (_isSyncingBeforeWrite) {
        showToast('Sek tak Proses...');
        return false;
    }
    _isSyncingBeforeWrite = true;
    try {
        // Optimasi hemat bandwidth: cek 1 baris terakhir riwayat (~0.2 KB) dulu.
        // Jika belum ada aksi baru dari HP lain, tidak perlu menarik ulang seluruh 11 tabel!
        if (!forceFull && _lastFullSyncAt > 0) {
            try {
                const { data, error } = await supabaseClient
                    .from('riwayat')
                    .select('id')
                    .order('created_at', { ascending: false })
                    .order('id', { ascending: false })
                    .limit(1);
                if (!error && (data?.[0]?.id || '') === _lastSeenHistoryId) {
                    return true;
                }
                if (error && isLikelyNetworkError(error)) {
                    showToast('Koneksi terputus saat memeriksa data terbaru. Isian form tetap aman, coba simpan lagi saat sinyal aktif.', true);
                    return false;
                }
            } catch (headErr) {
                if (isLikelyNetworkError(headErr)) {
                    showToast('Koneksi terputus saat memeriksa data terbaru. Isian form tetap aman, coba simpan lagi saat sinyal aktif.', true);
                    return false;
                }
            }
        }

        const ok = await loadAllSupabaseData(showLoading);
        if (!ok) {
            showToast('Gagal sinkronisasi data terbaru. Aksi dibatalkan demi keamanan data.', true);
            return false;
        }
        return true;
    } finally {
        _isSyncingBeforeWrite = false;
    }
}

async function dbInsert(table, payload) {
    try {
        const { data, error } = await supabaseClient.from(table).insert(payload).select();
        if (error) {
            error._agmToastShown = true;
            showToast(
                isLikelyNetworkError(error)
                    ? 'Koneksi terputus saat menyimpan ke server. Isian form tidak hilang — tunggu sinyal Live lalu klik Simpan lagi.'
                    : `Gagal simpan ke ${table}: ${error.message}`,
                true
            );
            throw error;
        }
        return data;
    } catch (err) {
        if (!err?._agmToastShown) {
            if (err && typeof err === 'object') err._agmToastShown = true;
            showToast(
                isLikelyNetworkError(err)
                    ? 'Koneksi terputus saat menyimpan ke server. Isian form tidak hilang — tunggu sinyal Live lalu klik Simpan lagi.'
                    : `Gagal memproses data di ${table}: ${err?.message || err}`,
                true
            );
        }
        throw err;
    }
}

async function dbUpdate(table, id, payload, pkCol = 'id') {
    try {
        const { data, error } = await supabaseClient.from(table).update(payload).eq(pkCol, id).select();
        if (error) {
            error._agmToastShown = true;
            showToast(
                isLikelyNetworkError(error)
                    ? 'Koneksi terputus saat memperbarui ke server. Isian form tidak hilang — tunggu sinyal Live lalu klik Simpan lagi.'
                    : `Gagal update ${table}: ${error.message}`,
                true
            );
            throw error;
        }
        return data;
    } catch (err) {
        if (!err?._agmToastShown) {
            if (err && typeof err === 'object') err._agmToastShown = true;
            showToast(
                isLikelyNetworkError(err)
                    ? 'Koneksi terputus saat memperbarui ke server. Isian form tidak hilang — tunggu sinyal Live lalu klik Simpan lagi.'
                    : `Gagal memproses data di ${table}: ${err?.message || err}`,
                true
            );
        }
        throw err;
    }
}

async function dbDelete(table, id, pkCol = 'id') {
    try {
        const { error } = await supabaseClient.from(table).delete().eq(pkCol, id);
        if (error) {
            error._agmToastShown = true;
            showToast(
                isLikelyNetworkError(error)
                    ? 'Koneksi internet terputus saat menghapus data. Tunggu sinyal Live lalu coba lagi.'
                    : `Gagal hapus dari ${table}: ${error.message}`,
                true
            );
            throw error;
        }
        return true;
    } catch (err) {
        if (!err?._agmToastShown) {
            if (err && typeof err === 'object') err._agmToastShown = true;
            showToast(
                isLikelyNetworkError(err)
                    ? 'Koneksi internet terputus saat menghapus data. Tunggu sinyal Live lalu coba lagi.'
                    : `Gagal memproses data di ${table}: ${err?.message || err}`,
                true
            );
        }
        throw err;
    }
}

const UNDO_STACK_LIMIT = 80;

async function fetchLatestUndoStackFromDB() {
    try {
        const { data: undoRow, error } = await supabaseClient
            .from('pengaturan_aplikasi')
            .select('nilai')
            .eq('kunci', 'UNDO_HISTORY_STACK')
            .maybeSingle();
        if (error) throw error;
        let parsed = undoRow?.nilai;
        if (typeof parsed === 'string') {
            try { parsed = JSON.parse(parsed); } catch (_) { parsed = []; }
        }
        if (Array.isArray(parsed)) {
            state.undoStack = parsed;
            return parsed;
        }
    } catch (e) {
        console.warn('Gagal fetch UNDO_HISTORY_STACK terbaru:', e);
    }
    return Array.isArray(state.undoStack) ? state.undoStack : [];
}

async function cleanupDeferredUndoPhotos(evictedEntries = [], remainingStack = []) {
    if (!Array.isArray(evictedEntries) || !evictedEntries.length || typeof deleteHousePhoto !== 'function') return;

    const urlsToCheck = new Set();
    evictedEntries.forEach(entry => {
        (entry?.deferredPhotoDeletes || []).forEach(u => {
            if (u) urlsToCheck.add(String(u));
        });
    });
    if (!urlsToCheck.size) return;

    // Jangan hapus jika URL foto masih dipakai oleh pelanggan, prospek, atau entry undo lain yang tersisa
    const stillUsed = new Set();
    (state.customers || []).forEach(c => { if (c.foto_rumah) stillUsed.add(String(c.foto_rumah)); });
    (state.prospek || []).forEach(p => { if (p.foto_rumah) stillUsed.add(String(p.foto_rumah)); });
    (remainingStack || []).forEach(entry => {
        (entry?.deferredPhotoDeletes || []).forEach(u => { if (u) stillUsed.add(String(u)); });
        (entry?.ops || []).forEach(op => {
            if (op?.row?.foto_rumah) stillUsed.add(String(op.row.foto_rumah));
        });
    });

    for (const url of urlsToCheck) {
        if (!stillUsed.has(url)) {
            try {
                await deleteHousePhoto(url);
            } catch (e) {
                console.warn('Cleanup foto undo tertunda dilewati:', e);
            }
        }
    }
}

async function saveUndoStackToDB(stack, evictedEntries = []) {
    const arr = Array.isArray(stack) ? stack : [];
    const cleanStack = arr.slice(0, UNDO_STACK_LIMIT);
    const trimmed = arr.length > UNDO_STACK_LIMIT ? arr.slice(UNDO_STACK_LIMIT) : [];
    const { error } = await supabaseClient
        .from('pengaturan_aplikasi')
        .upsert({ kunci: 'UNDO_HISTORY_STACK', nilai: cleanStack, updated_at: new Date().toISOString() }, { onConflict: 'kunci' });
    if (error) throw error;
    state.undoStack = cleanStack;

    const allEvicted = [...(Array.isArray(evictedEntries) ? evictedEntries : []), ...trimmed];
    if (allEvicted.length > 0) {
        await cleanupDeferredUndoPhotos(allEvicted, cleanStack);
    }
}

async function logAudit(jenisAksi, tabel, keterangan, undoSpec = null) {
    const hstId = genId('HST');
    const waktuWib = getWIBTimestamp();
    const namaAdmin = state.user?.nama_lengkap || 'System';

    const logRow = {
        id: hstId,
        waktu_wib: waktuWib,
        admin_id: state.user?.id || null,
        nama_admin: namaAdmin,
        jenis_aksi: jenisAksi,
        tabel: tabel,
        keterangan: keterangan
    };

    try {
        await supabaseClient.from('riwayat').insert(logRow);
        state.history.unshift(logRow);
        _lastSeenHistoryId = logRow.id;
        if (state.history.length > 200) state.history.pop();
    } catch (e) {
        console.warn('Log audit dilewati:', e);
    }

    if (undoSpec && Array.isArray(undoSpec.ops) && undoSpec.ops.length > 0) {
        try {
            const deferredPhotos = Array.isArray(undoSpec.deferredPhotoDeletes)
                ? Array.from(new Set(undoSpec.deferredPhotoDeletes.filter(Boolean)))
                : [];
            const entry = {
                id: hstId,
                waktu_wib: waktuWib,
                nama_admin: namaAdmin,
                jenis_aksi: jenisAksi,
                tabel: tabel,
                keterangan: keterangan,
                ops: undoSpec.ops,
                reconcileCustomers: undoSpec.reconcileCustomers || [],
                reconcileBalances: Boolean(undoSpec.reconcileBalances),
                ...(deferredPhotos.length ? { deferredPhotoDeletes: deferredPhotos } : {})
            };
            // Selalu ambil stack terbaru dari DB untuk semua role agar tidak saling menimpa saat multi-admin
            const latestStack = await fetchLatestUndoStackFromDB();
            const merged = [entry, ...latestStack.filter(x => x && x.id !== entry.id)];
            await saveUndoStackToDB(merged);
        } catch (e) {
            console.warn('Simpan undo snapshot dilewati:', e);
        }
    }
}

// ================= BACKUP (.JSON), EXPORT (.CSV) & RESTORE =================
const BACKUP_TABLES = [
    { name: 'provider', pk: 'id' },
    { name: 'paket', pk: 'id' },
    { name: 'user_admin', pk: 'id' },
    { name: 'kategori_transaksi', pk: 'id' },
    { name: 'pengaturan_aplikasi', pk: 'kunci' },
    { name: 'pelanggan', pk: 'id' },
    { name: 'transaksi', pk: 'id' },
    { name: 'riwayat_bayar_pelanggan', pk: 'id' },
    { name: 'prospek_psb', pk: 'id' },
    { name: 'maps_area', pk: 'id' },
    { name: 'cover_area_wilayah', pk: 'id' },
    { name: 'crm_leads', pk: 'id' },
    { name: 'riwayat', pk: 'id' }
];

function triggerFileDownload(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Tunda revoke agar Android WebView / browser mobile selesai membaca blob
    setTimeout(() => {
        try { URL.revokeObjectURL(url); } catch (e) {}
    }, 5000);
}

async function downloadFullBackupJSON() {
    if (typeof isRealSuper === 'function' ? !isRealSuper() : (typeof isSuper === 'function' && !isSuper())) {
        showToast('Fitur backup database hanya untuk Superadmin!', true);
        return false;
    }

    const loader = document.getElementById('loadingOverlay');
    if (loader) { loader.classList.remove('hidden'); loader.classList.add('flex'); }
    try {
        const results = await Promise.all(
            BACKUP_TABLES.map(async (t) => {
                // Wajib ORDER BY primary key agar pagination >1000 baris stabil (anti ganda/terlewat)
                const { data, error } = await fetchAllRows(t.name, [{ col: t.pk, asc: true }]);
                if (error) {
                    if ((t.name === 'cover_area_wilayah' || t.name === 'crm_leads') && (error.code === '42P01' || error.code === 'PGRST205' || /does not exist|could not find the table/i.test(String(error.message || '')))) {
                        return [t.name, []];
                    }
                    throw new Error(`Tabel ${t.name}: ${error.message}`);
                }
                return [t.name, data || []];
            })
        );

        const tablesObj = Object.fromEntries(results);
        const totalRows = Object.values(tablesObj).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
        const backupObj = {
            app: 'ARTHA GLOBAL MANDIRI',
            version: 3,
            exported_at: getWIBTimestamp(),
            total_rows: totalRows,
            note: 'Backup mencakup 100% seluruh 11 tabel database Supabase (tidak terpotong 14 bulan). File foto di bucket Supabase Storage (foto-rumah) tersimpan terpisah.',
            tables: tablesObj
        };

        const filename = `Backup-AGM-${getWIBDateISO()}.json`;
        triggerFileDownload(JSON.stringify(backupObj, null, 2), filename, 'application/json;charset=utf-8');
        showToast(`Backup lengkap (${totalRows} baris) diunduh: ${filename}`);
        return true;
    } catch (err) {
        showToast('Gagal membuat backup: ' + (err.message || err), true);
        return false;
    } finally {
        if (loader && !_isWriteLocked) {
            loader.classList.add('hidden');
            loader.classList.remove('flex');
        }
    }
}

function parseIndoDateToISO(val) {
    if (!val) return null;
    const s = String(val).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

    const monthMap = {
        jan: '01', januari: '01', feb: '02', februari: '02',
        mar: '03', maret: '03', apr: '04', april: '04',
        mei: '05', may: '05', jun: '06', juni: '06',
        jul: '07', juli: '07', agu: '08', agt: '08', agustus: '08', aug: '08',
        sep: '09', september: '09', okt: '10', oktober: '10', oct: '10',
        nov: '11', november: '11', des: '12', desember: '12', dec: '12'
    };
    const m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
    if (m) {
        const dd = m[1].padStart(2, '0');
        const mm = monthMap[m[2].toLowerCase()];
        if (mm) return `${m[3]}-${mm}-${dd}`;
    }
    return null;
}

function normalizeRestoreRow(tableName, r) {
    const pick = (...keys) => {
        for (const k of keys) {
            if (r[k] !== undefined && r[k] !== '') return r[k];
        }
        return null;
    };

    const withCreatedAt = (obj) => {
        const ca = pick('created_at', 'Created At');
        if (ca) obj.created_at = ca;
        return obj;
    };

    switch (tableName) {
        case 'provider': {
            const kbRaw = pick('komisi_bulanan', 'Komisi Bulanan');
            const kbVal = kbRaw === null || kbRaw === undefined
                ? true
                : !(kbRaw === false || String(kbRaw).toLowerCase() === 'false' || String(kbRaw).toLowerCase() === 'tidak' || kbRaw === 0 || kbRaw === '0');
            return {
                id: pick('id', 'ID'),
                nama_provider: pick('nama_provider', 'Nama Provider') || '',
                kontak_wa: pick('kontak_wa', 'Kontak WA', 'nomor_wa') || '',
                keterangan: pick('keterangan', 'Keterangan') || '',
                komisi_bulanan: kbVal
            };
        }
        case 'paket':
            return {
                id: pick('id', 'ID'),
                nama_paket: pick('nama_paket', 'Nama Paket') || '',
                provider_id: pick('provider_id', 'Provider ID'),
                kecepatan: pick('kecepatan', 'Kecepatan') || '-',
                harga: Number(pick('harga', 'Harga') || 0),
                komisi_psb_provider: Number(pick('komisi_psb_provider', 'Komisi PSB Provider') || 0)
            };
        case 'user_admin': {
            const obj = {
                id: pick('id', 'ID'),
                role: pick('role', 'Role') || 'admin',
                wilayah: pick('wilayah', 'Wilayah') || 'ALL-AREA',
                nama_lengkap: pick('nama_lengkap', 'Nama Lengkap') || '',
                username: pick('username', 'Username') || '',
                nomor_wa: pick('nomor_wa', 'Nomor WA') || '',
                saldo_belum_setor: Number(pick('saldo_belum_setor', 'Saldo Belum Setor') || 0),
                saldo_sudah_setor: Number(pick('saldo_sudah_setor', 'Saldo Sudah Setor') || 0)
            };
            const pinVal = pick('pin', 'PIN');
            if (pinVal !== null) obj.pin = String(pinVal);
            return obj;
        }
        case 'kategori_transaksi':
            return {
                id: pick('id', 'ID'),
                jenis: pick('jenis', 'Jenis') || 'Pengeluaran',
                nama_kategori: pick('nama_kategori', 'Nama Kategori') || ''
            };
        case 'pengaturan_aplikasi': {
            let nilai = pick('nilai', 'Nilai');
            if (typeof nilai === 'string') {
                try { nilai = JSON.parse(nilai); } catch (e) {}
            }
            return {
                kunci: pick('kunci', 'Kunci'),
                nilai: nilai
            };
        }
        case 'pelanggan':
            return withCreatedAt({
                id: pick('id', 'ID'),
                nama_ktp: pick('nama_ktp', 'Nama KTP') || '',
                nomor_wa: pick('nomor_wa', 'Nomor WA') || '',
                alamat: pick('alamat', 'Alamat') || '',
                sharelok: pick('sharelok', 'Sharelok') || '',
                foto_rumah: pick('foto_rumah', 'Foto Rumah') || '',
                tanggal_pasang: parseIndoDateToISO(pick('tanggal_pasang', 'Tanggal Pasang')),
                tanggal_penagihan: Number(pick('tanggal_penagihan', 'Tanggal Penagihan') || 1),
                tanggal_putus: parseIndoDateToISO(pick('tanggal_putus', 'Tanggal Putus')),
                provider_id: pick('provider_id', 'Provider ID'),
                paket_id: pick('paket_id', 'Paket ID'),
                admin_id: pick('admin_id', 'Admin ID'),
                catatan: pick('catatan', 'Catatan') || '',
                marketing_id: pick('marketing_id', 'Marketing ID'),
                status: pick('status', 'Status') || 'Pelanggan Baru',
                latitude: pick('latitude', 'Latitude') !== null ? Number(pick('latitude', 'Latitude')) : null,
                longitude: pick('longitude', 'Longitude') !== null ? Number(pick('longitude', 'Longitude')) : null,
                terakhir_bayar: parseIndoDateToISO(pick('terakhir_bayar', 'Terakhir Bayar')),
                admin_pembayar_terakhir: pick('admin_pembayar_terakhir', 'Admin Pembayar Terakhir') || '',
                total_kali_bayar: Number(pick('total_kali_bayar', 'Total Kali Bayar') || 0)
            });
        case 'transaksi':
            return withCreatedAt({
                id: pick('id', 'ID'),
                tanggal: parseIndoDateToISO(pick('tanggal', 'Tanggal')) || getWIBDateISO(),
                jenis: pick('jenis', 'Jenis') || 'Pemasukan',
                kategori: pick('kategori', 'Kategori') || '',
                nominal: Number(pick('nominal', 'Nominal') || 0),
                keterangan: pick('keterangan', 'Keterangan') || '',
                admin_id: pick('admin_id', 'Admin ID')
            });
        case 'riwayat_bayar_pelanggan':
            return withCreatedAt({
                id: pick('id', 'ID'),
                pelanggan_id: pick('pelanggan_id', 'ID Pelanggan'),
                nama_pelanggan: pick('nama_pelanggan', 'Nama Pelanggan') || '',
                tanggal_bayar: parseIndoDateToISO(pick('tanggal_bayar', 'Tanggal Bayar')),
                periode_bulan: pick('periode_bulan', 'Periode Bulan') || '',
                nominal: Number(pick('nominal', 'Nominal') || 0),
                paket: pick('paket', 'Paket') || '',
                admin_id: pick('admin_id', 'Admin ID'),
                nama_admin_klik_bayar: pick('nama_admin_klik_bayar', 'Nama Admin Klik Bayar') || '',
                status_setor: pick('status_setor', 'Status Setor') || 'Belum Setor Kantor',
                waktu_wib: pick('waktu_wib', 'Waktu WIB') || '',
                transaksi_id: pick('transaksi_id', 'ID Transaksi'),
                nominal_plus_minus: Number(pick('nominal_plus_minus', 'Nominal Plus/Minus') || 0),
                catatan_plus_minus: pick('catatan_plus_minus', 'Catatan Plus/Minus') || ''
            });
        case 'prospek_psb':
            return withCreatedAt({
                id: pick('id', 'ID'),
                marketing_id: pick('marketing_id', 'Marketing ID'),
                nama_calon: pick('nama_calon', 'Nama Calon') || '',
                nomor_wa: pick('nomor_wa', 'Nomor WA') || '',
                alamat: pick('alamat', 'Alamat') || '',
                sharelok: pick('sharelok', 'Sharelok') || '',
                foto_rumah: pick('foto_rumah', 'Foto Rumah') || '',
                provider_id: pick('provider_id', 'Provider ID'),
                paket_id: pick('paket_id', 'Paket ID'),
                biaya_pasang: Number(pick('biaya_pasang', 'Biaya Pasang') || 0),
                status_psb: pick('status_psb', 'Status PSB') || 'Pending',
                fee_marketing: Number(pick('fee_marketing', 'Fee Marketing', 'Fee Mitra / Agen (Rp)') || 0),
                status_fee: pick('status_fee', 'Status Fee') || 'Belum Cair',
                pelanggan_id: pick('pelanggan_id', 'Pelanggan ID'),
                transaksi_fee_id: pick('transaksi_fee_id', 'Transaksi Fee ID'),
                komisi_provider: Number(pick('komisi_provider', 'Komisi Provider') || 0),
                status_komisi_provider: pick('status_komisi_provider', 'Status Komisi Provider') || 'Tanpa Komisi',
                transaksi_komisi_provider_id: pick('transaksi_komisi_provider_id', 'Transaksi Komisi Provider ID'),
                catatan: pick('catatan', 'Catatan') || ''
            });
        case 'maps_area': {
            let pts = pick('points', 'Points');
            if (typeof pts === 'string') {
                try { pts = JSON.parse(pts); } catch (e) { pts = []; }
            }
            return {
                id: pick('id', 'ID'),
                name: pick('name', 'Nama Area') || '',
                provider_id: pick('provider_id', 'Provider ID'),
                admin_id: pick('admin_id', 'Admin ID'),
                geometry_type: pick('geometry_type', 'Geometry Type') || 'CIRCLE',
                color: pick('color', 'Color') || '#d4af37',
                points: Array.isArray(pts) ? pts : [],
                lat: pick('lat', 'Latitude') !== null ? Number(pick('lat', 'Latitude')) : null,
                lng: pick('lng', 'Longitude') !== null ? Number(pick('lng', 'Longitude')) : null,
                radius: Number(pick('radius', 'Radius') || 300),
                status: pick('status', 'Status') || 'Aktif Ready Port'
            };
        }
        case 'cover_area_wilayah': {
            let pmap = pick('provider_paket_map', 'Provider Paket Map');
            if (typeof pmap === 'string') {
                try { pmap = JSON.parse(pmap); } catch (e) { pmap = []; }
            }
            return withCreatedAt({
                id: pick('id', 'ID'),
                kabupaten: pick('kabupaten', 'Kabupaten') || 'Kediri',
                kecamatan: pick('kecamatan', 'Kecamatan') || '',
                desa: pick('desa', 'Desa') || '',
                status: pick('status', 'Status') || 'Aktif',
                provider_paket_map: Array.isArray(pmap) ? pmap : [],
                catatan: pick('catatan', 'Catatan') || ''
            });
        }
        case 'crm_leads': {
            let pt = pick('provider_tersedia', 'Provider Tersedia');
            if (typeof pt === 'string') {
                try { pt = JSON.parse(pt); } catch (e) { pt = []; }
            }
            return withCreatedAt({
                id: pick('id', 'ID'),
                admin_id: pick('admin_id', 'Admin ID'),
                ref_code: pick('ref_code', 'Ref Code') || '',
                nama_calon: pick('nama_calon', 'Nama Calon') || '',
                nomor_wa: pick('nomor_wa', 'Nomor WA') || '',
                nomor_wa_norm: pick('nomor_wa_norm', 'Nomor WA Norm') || cleanPhone62(pick('nomor_wa', 'Nomor WA') || ''),
                kabupaten: pick('kabupaten', 'Kabupaten') || 'Kediri',
                kecamatan: pick('kecamatan', 'Kecamatan') || '',
                desa: pick('desa', 'Desa') || '',
                alamat_detail: pick('alamat_detail', 'Alamat Detail') || '',
                sharelok: pick('sharelok', 'Sharelok') || '',
                cover_area_id: pick('cover_area_id', 'Cover Area ID'),
                status_cover: pick('status_cover', 'Status Cover') || 'Belum Tercover',
                provider_tersedia: Array.isArray(pt) ? pt : [],
                provider_minat_id: pick('provider_minat_id', 'Provider Minat ID'),
                paket_minat_id: pick('paket_minat_id', 'Paket Minat ID'),
                paket_minat_label: pick('paket_minat_label', 'Paket Minat Label') || '',
                status_lead: pick('status_lead', 'Status Lead') || 'Lead Baru',
                prospek_id: pick('prospek_id', 'Prospek ID'),
                claimed_by_admin_id: pick('claimed_by_admin_id', 'Claimed By Admin ID'),
                claimed_by_admin_name: pick('claimed_by_admin_name', 'Claimed By Admin Name') || '',
                catatan: pick('catatan', 'Catatan') || '',
                waktu_wib: pick('waktu_wib', 'Waktu WIB') || ''
            });
        }
        case 'riwayat':
            return withCreatedAt({
                id: pick('id', 'ID'),
                waktu_wib: pick('waktu_wib', 'Waktu WIB') || '',
                admin_id: pick('admin_id', 'Admin ID'),
                nama_admin: pick('nama_admin', 'Nama Admin') || 'System',
                jenis_aksi: pick('jenis_aksi', 'Jenis Aksi') || '',
                tabel: pick('tabel', 'Tabel') || '',
                keterangan: pick('keterangan', 'Keterangan') || ''
            });
        default:
            return r;
    }
}

// ================= HELPER LOOKUP (MAP O(1)) =================
function getProviderName(id) {
    return stateIndex.providers.get(id)?.nama_provider || '-';
}
function isProviderKomisiBulananActive(providerId) {
    if (!providerId) return true;
    const prov = stateIndex.providers.get(providerId) || (state.providers || []).find(p => p.id === providerId);
    if (!prov || prov.komisi_bulanan === undefined || prov.komisi_bulanan === null) return true;
    if (prov.komisi_bulanan === false) return false;
    const s = String(prov.komisi_bulanan).trim().toLowerCase();
    return !(s === 'false' || s === 'tidak' || s === '0');
}
function getPackageObj(id) {
    return stateIndex.packages.get(id) || null;
}
function getPackageLabel(id) {
    const p = getPackageObj(id);
    return p ? `${p.nama_paket} (${p.kecepatan})` : '-';
}
function getPackagePrice(id) {
    return Number(getPackageObj(id)?.harga || 0);
}
function getPackageKomisiPsb(id) {
    return Number(getPackageObj(id)?.komisi_psb_provider || 0);
}
function getAdminName(id) {
    return stateIndex.admins.get(id)?.nama_lengkap || '-';
}

// ================= HELPER UI GLOBAL & ANTI DOUBLE-CLICK =================
async function withWriteLock(asyncTask) {
    if (_isWriteLocked) {
        showToast('Sek tak Proses...', true);
        return;
    }
    _isWriteLocked = true;
    const loader = document.getElementById('loadingOverlay');
    if (loader) {
        loader.classList.remove('hidden');
        loader.classList.add('flex');
    }
    try {
        await asyncTask();
    } catch (err) {
        console.error('WriteLock Error:', err);
        if (!err?._agmToastShown) {
            showToast(
                isLikelyNetworkError(err)
                    ? 'Koneksi internet terputus saat memproses aksi. Tunggu sinyal Live lalu coba lagi.'
                    : 'Gagal memproses aksi: ' + (err?.message || err),
                true
            );
        }
    } finally {
        _isWriteLocked = false;
        if (loader) {
            loader.classList.add('hidden');
            loader.classList.remove('flex');
        }
    }
}

function showToast(msg, isError = false) {
    const box = document.getElementById('toastBox');
    const txt = document.getElementById('toastText');
    const ico = document.getElementById('toastIcon');
    if (!box || !txt) return;
    txt.textContent = msg;
    ico.className = isError ? 'fa-solid fa-triangle-exclamation text-rose-400 text-xs shrink-0' : 'fa-solid fa-circle-check text-amber-400 text-xs shrink-0';
    box.classList.remove('hidden');
    box.classList.add('flex');
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => {
        box.classList.add('hidden');
        box.classList.remove('flex');
    }, isError ? 3500 : 2300);
}

const _MANAGED_MODAL_IDS = [
    'confirmDialog',
    'mobileActionSheet',
    'photoPreviewModal',
    'masterModal',
    'transaksiModal',
    'prospekModal',
    'paymentModal',
    'customerModal'
];

// ================= VIEWPORT MOBILE CARD HELPER & SHARED BOTTOM SHEET =================
function isMobileCardViewport() {
    return typeof window !== 'undefined' && window.innerWidth < 640;
}

let _lastMobileCardMode = isMobileCardViewport();
let _sheetActionCallbacks = [];

function openRowActionSheet(title, subtitle, items = []) {
    const titleEl = document.getElementById('mobileSheetTitle');
    const subEl = document.getElementById('mobileSheetSub');
    const listEl = document.getElementById('mobileSheetList');
    if (!listEl) return;
    if (titleEl) titleEl.textContent = title || 'Aksi Cepat';
    if (subEl) subEl.textContent = subtitle || '';
    _sheetActionCallbacks = [];

    const validItems = (items || []).filter(Boolean);
    listEl.innerHTML = validItems.map((item) => {
        const idx = _sheetActionCallbacks.length;
        _sheetActionCallbacks.push(item.onClick);
        const icoBg = item.icoBg || 'bg-slate-500/15 text-slate-400';
        const txtCls = item.danger ? 'text-rose-500' : 'text-slate-800 dark:text-slate-100';
        return `
            <button type="button" onclick="execRowActionSheet(${idx})" class="sheet-item ${txtCls}">
                <span class="sheet-item-ico ${icoBg}"><i class="${item.icon || 'fa-solid fa-circle-dot'}"></i></span>
                <span class="flex-1 min-w-0 truncate">${escapeHtml(item.label || '')}</span>
                ${item.badge ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500 dark:text-slate-300 shrink-0">${escapeHtml(item.badge)}</span>` : ''}
            </button>
        `;
    }).join('');
    openModal('mobileActionSheet');
}

function execRowActionSheet(idx) {
    const fn = _sheetActionCallbacks[idx];
    closeModal('mobileActionSheet');
    if (typeof fn === 'function') fn();
}

function buildLoadMoreCardHTML(key, totalCount, shownCount, renderFnName) {
    const remaining = totalCount - shownCount;
    if (remaining <= 0) return '';
    const nextBatch = Math.min(TABLE_PAGE_SIZE, remaining);
    return `
        <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-center space-y-2">
            <div class="text-xs text-slate-500 dark:text-slate-400">
                Menampilkan <b>${shownCount.toLocaleString('id-ID')}</b> dari <b>${totalCount.toLocaleString('id-ID')}</b> data
            </div>
            <button type="button" onclick="loadMoreTableRows('${key}', '${renderFnName}')" class="w-full py-2 px-4 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                <i class="fa-solid fa-angles-down mr-1"></i> Muat ${nextBatch} data berikutnya (Sisa ${remaining.toLocaleString('id-ID')})
            </button>
        </div>`;
}

if (typeof window !== 'undefined' && !window._agmViewportResizeBound) {
    window._agmViewportResizeBound = true;
    let _resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(_resizeTimer);
        _resizeTimer = setTimeout(() => {
            const nowMobile = isMobileCardViewport();
            if (nowMobile !== _lastMobileCardMode) {
                _lastMobileCardMode = nowMobile;
                if (state.user && typeof activeTab !== 'undefined') {
                    if (activeTab === 'dashboard' && typeof renderDashboard === 'function') renderDashboard();
                    else if (activeTab === 'pelanggan' && typeof renderCustomers === 'function') renderCustomers();
                    else if (activeTab === 'marketing' && typeof renderMarketing === 'function') renderMarketing();
                }
            }
        }, 180);
    });
}

function _syncBodyModalScrollLock() {
    const anyOpen = _MANAGED_MODAL_IDS.some(mid => {
        const el = document.getElementById(mid);
        return el && !el.classList.contains('hidden');
    });
    document.body.style.overflow = anyOpen ? 'hidden' : '';
}

const _DIRTY_TRACKED_MODALS = new Set([
    'customerModal',
    'prospekModal',
    'transaksiModal',
    'masterModal'
]);

const _DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const _draftSaveTimers = {};
const _DRAFT_MODAL_CONFIG = {
    customerModal: {
        idField: 'cId',
        fields: ['cNama', 'cWa', 'cAlamat', 'cSharelok', 'cLat', 'cLng', 'cTglPasang', 'cTglTagih', 'cProvider', 'cPaket', 'cAdmin', 'cStatus', 'cBiayaPasang', 'cTglPutus', 'cCatatan'],
        meaningfulFields: ['cNama', 'cWa', 'cAlamat', 'cSharelok', 'cCatatan']
    },
    prospekModal: {
        idField: 'pId',
        fields: ['pMarketingId', 'pNama', 'pWa', 'pAlamat', 'pSharelok', 'pProvider', 'pPaket', 'pBiayaPasang', 'pCatatan'],
        meaningfulFields: ['pNama', 'pWa', 'pAlamat', 'pSharelok', 'pCatatan']
    },
    transaksiModal: {
        idField: 'tId',
        fields: ['tTanggal', 'tJenis', 'tKategori', 'tNominal', 'tKeterangan'],
        meaningfulFields: ['tNominal', 'tKeterangan']
    }
};

function _getFormDraftStorageKey(modalId) {
    const uid = state.user?.id || 'guest';
    return `AGM_FORM_DRAFT_V1_${uid}_${modalId}`;
}

function _hideModalDraftBar(modalId) {
    const bar = document.getElementById(`${modalId}DraftBar`);
    if (bar) {
        bar.classList.add('hidden');
        bar.innerHTML = '';
    }
}

function clearModalFormDraft(modalId) {
    clearTimeout(_draftSaveTimers[modalId]);
    try { localStorage.removeItem(_getFormDraftStorageKey(modalId)); } catch (e) {}
    _hideModalDraftBar(modalId);
}

function saveModalFormDraftNow(modalId) {
    const cfg = _DRAFT_MODAL_CONFIG[modalId];
    if (!cfg) return;
    const modalEl = document.getElementById(modalId);
    if (!modalEl || modalEl.classList.contains('hidden')) return;

    const recordId = (document.getElementById(cfg.idField)?.value || '').trim();
    const mode = recordId ? 'EDIT' : 'NEW';
    const fields = {};
    cfg.fields.forEach(fid => {
        const el = document.getElementById(fid);
        if (el) fields[fid] = el.value ?? '';
    });

    if (mode === 'NEW') {
        const hasMeaningfulText = cfg.meaningfulFields.some(fid => String(fields[fid] || '').trim().length > 0);
        const bpVal = Number(fields.cBiayaPasang || fields.pBiayaPasang || 0);
        if (!hasMeaningfulText && bpVal <= 0) {
            try { localStorage.removeItem(_getFormDraftStorageKey(modalId)); } catch (e) {}
            return;
        }
    }

    try {
        localStorage.setItem(_getFormDraftStorageKey(modalId), JSON.stringify({
            savedAt: Date.now(),
            savedLabel: getWIBTimestamp(),
            mode,
            recordId,
            fields
        }));
    } catch (e) {}
}

function scheduleSaveModalFormDraft(modalId) {
    if (!_DRAFT_MODAL_CONFIG[modalId]) return;
    clearTimeout(_draftSaveTimers[modalId]);
    _draftSaveTimers[modalId] = setTimeout(() => {
        saveModalFormDraftNow(modalId);
    }, 300);
}

function restoreModalFormDraftIfMatches(modalId) {
    const cfg = _DRAFT_MODAL_CONFIG[modalId];
    if (!cfg) return;
    _hideModalDraftBar(modalId);

    let draft = null;
    try {
        const raw = localStorage.getItem(_getFormDraftStorageKey(modalId));
        if (!raw) return;
        draft = JSON.parse(raw);
    } catch (e) {
        clearModalFormDraft(modalId);
        return;
    }

    if (!draft || !draft.fields || !draft.savedAt || (Date.now() - Number(draft.savedAt)) > _DRAFT_TTL_MS) {
        clearModalFormDraft(modalId);
        return;
    }

    const currentRecordId = (document.getElementById(cfg.idField)?.value || '').trim();
    const currentMode = currentRecordId ? 'EDIT' : 'NEW';
    if (draft.mode !== currentMode || String(draft.recordId || '') !== currentRecordId) {
        return;
    }

    const df = draft.fields;
    const hasDiff = cfg.fields.some(fid => {
        if (!Object.prototype.hasOwnProperty.call(df, fid)) return false;
        const el = document.getElementById(fid);
        if (!el || el.readOnly || el.disabled) return false;
        return String(el.value ?? '') !== String(df[fid] ?? '');
    });
    if (!hasDiff) return;

    const setValIfEditable = (fid, val) => {
        const el = document.getElementById(fid);
        if (!el || el.readOnly || el.disabled) return;
        if (el.tagName === 'SELECT') {
            if ([...el.options].some(o => o.value === String(val ?? ''))) {
                el.value = String(val ?? '');
            }
        } else {
            el.value = val ?? '';
        }
    };

    if (modalId === 'customerModal') {
        if (df.cProvider !== undefined) {
            setValIfEditable('cProvider', df.cProvider);
            if (typeof syncPaketDropdown === 'function') syncPaketDropdown('cProvider', 'cPaket', df.cPaket || '');
        }
        cfg.fields.forEach(fid => {
            if (fid === 'cProvider' || fid === 'cPaket') return;
            if (df[fid] !== undefined) setValIfEditable(fid, df[fid]);
        });
        if (typeof toggleTanggalPutusField === 'function') toggleTanggalPutusField();
        const coordStEl = document.getElementById('cCoordStatus');
        const latNum = parseFloat(df.cLat);
        const lngNum = parseFloat(df.cLng);
        if (coordStEl && !isNaN(latNum) && !isNaN(lngNum)) {
            coordStEl.innerHTML = `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-circle-check mr-1"></i>Koordinat draf: ${latNum.toFixed(6)}, ${lngNum.toFixed(6)}</span>`;
        }
    } else if (modalId === 'prospekModal') {
        if (df.pProvider !== undefined) {
            setValIfEditable('pProvider', df.pProvider);
            if (typeof syncPaketDropdown === 'function') syncPaketDropdown('pProvider', 'pPaket', df.pPaket || '');
        }
        cfg.fields.forEach(fid => {
            if (fid === 'pProvider' || fid === 'pPaket') return;
            if (fid === 'pMarketingId' && (typeof isSuper !== 'function' || !isSuper())) return;
            if (df[fid] !== undefined) setValIfEditable(fid, df[fid]);
        });
        if (typeof calcAutoFeeMarketing === 'function') calcAutoFeeMarketing();
        const pCoordStEl = document.getElementById('pCoordStatus');
        if (pCoordStEl && df.pSharelok && typeof parseCoordsFromText === 'function') {
            const coord = parseCoordsFromText(df.pSharelok);
            if (coord) {
                pCoordStEl.innerHTML = `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-circle-check mr-1"></i>Koordinat draf: ${coord.lat.toFixed(6)}, ${coord.lng.toFixed(6)}</span>`;
            }
        }
    } else if (modalId === 'transaksiModal') {
        if (df.tJenis !== undefined) {
            setValIfEditable('tJenis', df.tJenis);
            if (typeof syncTrxCategoryDropdown === 'function') syncTrxCategoryDropdown(df.tKategori || '');
        }
        cfg.fields.forEach(fid => {
            if (fid === 'tJenis') return;
            if (df[fid] !== undefined) setValIfEditable(fid, df[fid]);
        });
    }

    const modalEl = document.getElementById(modalId);
    if (modalEl) modalEl.dataset.dirty = '1';

    const bar = document.getElementById(`${modalId}DraftBar`);
    if (bar) {
        bar.innerHTML = `
            <span class="min-w-0 truncate"><i class="fa-solid fa-floppy-disk mr-1"></i>Draf belum tersimpan dipulihkan (${escapeHtml(draft.savedLabel || 'baru saja')})</span>
            <button type="button" onclick="discardModalFormDraft('${modalId}')" class="px-2 py-1 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500 font-bold text-[10px] shrink-0">Reset Draf</button>
        `;
        bar.classList.remove('hidden');
    }
}

function discardModalFormDraft(modalId) {
    const cfg = _DRAFT_MODAL_CONFIG[modalId];
    if (!cfg) return;
    const recId = (document.getElementById(cfg.idField)?.value || '').trim();
    clearModalFormDraft(modalId);
    const modalEl = document.getElementById(modalId);
    if (modalEl) modalEl.dataset.dirty = '0';

    if (modalId === 'customerModal' && typeof openCustomerModal === 'function') {
        openCustomerModal(recId || null, true);
    } else if (modalId === 'prospekModal' && typeof openProspekModal === 'function') {
        openProspekModal(recId || null, true);
    } else if (modalId === 'transaksiModal' && typeof openTransaksiModal === 'function') {
        openTransaksiModal(recId || null, true);
    }
    showToast('Draf direset.');
}

function _isModalEditableForm(el) {
    if (!el || !_DIRTY_TRACKED_MODALS.has(el.id)) return false;
    if (el.id !== 'masterModal') return true;
    // masterModal juga dipakai untuk baca peraturan / kalkulator / daftar titik; cek apakah ada tombol simpan
    if (el.querySelector('#calcPsbCount')) return false;
    return Boolean(el.querySelector('button[onclick*="save"], button[onclick*="Save"], button[onclick*="simpan"], button[onclick*="Simpan"]'));
}

const _openModalStack = [];
let _modalHistoryGuardPushed = false;
let _modalHistoryPopExpected = 0;
let _modalHistoryPopTimer = null;
let _modalGuardSeq = 0;

function _pushModalHistoryGuard() {
    if (typeof window === 'undefined' || !window.history || typeof window.history.pushState !== 'function') return;
    if (_modalHistoryGuardPushed) return;
    try {
        window.history.pushState({ agmModalGuard: ++_modalGuardSeq }, '');
        _modalHistoryGuardPushed = true;
    } catch (e) {}
}

function _pruneOpenModalStack() {
    for (let i = _openModalStack.length - 1; i >= 0; i--) {
        const el = document.getElementById(_openModalStack[i]);
        if (!el || el.classList.contains('hidden')) {
            _openModalStack.splice(i, 1);
        }
    }
}

function _getTopVisibleModalId() {
    _pruneOpenModalStack();
    if (_openModalStack.length > 0) {
        return _openModalStack[_openModalStack.length - 1];
    }
    for (const mid of _MANAGED_MODAL_IDS) {
        const el = document.getElementById(mid);
        if (el && !el.classList.contains('hidden')) return mid;
    }
    return null;
}

function _scheduleModalHistoryCleanup() {
    clearTimeout(_modalHistoryPopTimer);
    if (!_modalHistoryGuardPushed) return;
    _modalHistoryPopTimer = setTimeout(() => {
        _pruneOpenModalStack();
        if (_openModalStack.length === 0 && _modalHistoryGuardPushed) {
            _modalHistoryGuardPushed = false;
            _modalHistoryPopExpected++;
            try {
                window.history.back();
            } catch (e) {
                _modalHistoryPopExpected = Math.max(0, _modalHistoryPopExpected - 1);
            }
        }
    }, 60);
}

function openModal(id) {
    const el = document.getElementById(id);
    if (el) {
        clearTimeout(_modalHistoryPopTimer);
        el.dataset.dirty = '0';
        el.classList.remove('hidden');
        el.classList.add('flex');
        const idx = _openModalStack.indexOf(id);
        if (idx >= 0) _openModalStack.splice(idx, 1);
        _openModalStack.push(id);
        _pushModalHistoryGuard();
        _syncBodyModalScrollLock();
        if (_DRAFT_MODAL_CONFIG[id]) restoreModalFormDraftIfMatches(id);
    }
}

function closeModal(id, force = false, fromPopstate = false) {
    const el = document.getElementById(id);
    if (!el) return;
    const isVisible = !el.classList.contains('hidden');
    if (!force && isVisible && el.dataset.dirty === '1' && _isModalEditableForm(el)) {
        if (fromPopstate) _pushModalHistoryGuard();
        askConfirm(
            'Perubahan Belum Disimpan',
            'Perubahan belum disimpan. Yakin ingin keluar?',
            () => closeModal(id, true)
        );
        return;
    }
    if (force && _DRAFT_MODAL_CONFIG[id]) {
        clearModalFormDraft(id);
    } else if (_DRAFT_MODAL_CONFIG[id]) {
        clearTimeout(_draftSaveTimers[id]);
    }
    el.dataset.dirty = '0';
    el.classList.add('hidden');
    el.classList.remove('flex');
    if (id === 'confirmDialog') _confirmCb = null;

    const idx = _openModalStack.indexOf(id);
    if (idx >= 0) _openModalStack.splice(idx, 1);
    _pruneOpenModalStack();
    _syncBodyModalScrollLock();

    if (_openModalStack.length > 0) {
        if (fromPopstate) _pushModalHistoryGuard();
    } else if (!fromPopstate && _modalHistoryGuardPushed) {
        _scheduleModalHistoryCleanup();
    }
}

if (typeof window !== 'undefined' && !window._agmModalUxBound) {
    window._agmModalUxBound = true;
    const markDirtyFromEvent = (e) => {
        if (!e.isTrusted) return;
        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        const modal = target.closest('#customerModal, #prospekModal, #transaksiModal, #masterModal');
        if (modal && !modal.classList.contains('hidden') && _isModalEditableForm(modal)) {
            modal.dataset.dirty = '1';
            if (_DRAFT_MODAL_CONFIG[modal.id]) {
                scheduleSaveModalFormDraft(modal.id);
            }
        }
    };
    document.addEventListener('input', markDirtyFromEvent, true);
    document.addEventListener('change', markDirtyFromEvent, true);

    document.addEventListener('click', (e) => {
        const t = e.target;
        if (!t || !t.id || !_MANAGED_MODAL_IDS.includes(t.id)) return;
        if (!t.classList.contains('hidden')) {
            closeModal(t.id);
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const topId = _getTopVisibleModalId();
        if (topId) closeModal(topId);
    });
    window.addEventListener('popstate', () => {
        if (_modalHistoryPopExpected > 0) {
            _modalHistoryPopExpected--;
            _pruneOpenModalStack();
            if (_openModalStack.length > 0) _pushModalHistoryGuard();
            return;
        }
        _modalHistoryGuardPushed = false;
        const topId = _getTopVisibleModalId();
        if (topId) {
            closeModal(topId, false, true);
        }
    });
}

function askConfirm(title, message, onYes) {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmMessage').textContent = message;
    _confirmCb = onYes;
    openModal('confirmDialog');
}

async function executeConfirmYes() {
    const cb = _confirmCb;
    _confirmCb = null;
    closeModal('confirmDialog');
    if (typeof cb === 'function') {
        await withWriteLock(cb);
    }
}

// ================= CEK DUPLIKAT NAMA / NOMOR WA (PELANGGAN & PSB) =================
function findDuplicateCustomerOrProspek({ nama = '', wa = '', excludeCustId = null, excludeProspekId = null }) {
    const normName = String(nama || '').trim().toLowerCase();
    const normWa = cleanPhone62(wa);
    const warnings = [];

    if (normName) {
        const dupCustName = state.customers.find(c =>
            c.id !== excludeCustId &&
            String(c.nama_ktp || '').trim().toLowerCase() === normName
        );
        if (dupCustName) {
            warnings.push(`Nama "${nama.trim()}" sudah terdaftar di Pelanggan (${dupCustName.alamat || '-'} • ${dupCustName.status})`);
        }

        const dupProspName = state.prospek.find(p =>
            p.id !== excludeProspekId &&
            (!excludeCustId || p.pelanggan_id !== excludeCustId) &&
            String(p.nama_calon || '').trim().toLowerCase() === normName
        );
        if (dupProspName && (!dupCustName || dupProspName.pelanggan_id !== dupCustName.id)) {
            warnings.push(`Nama "${nama.trim()}" sudah terdaftar di Prospek PSB (${dupProspName.status_psb})`);
        }
    }

    if (normWa && normWa.length >= 6) {
        const dupCustWa = state.customers.find(c =>
            c.id !== excludeCustId &&
            cleanPhone62(c.nomor_wa) === normWa
        );
        if (dupCustWa) {
            warnings.push(`Nomor WA "${wa.trim()}" sudah dipakai oleh Pelanggan "${dupCustWa.nama_ktp}"`);
        }

        const dupProspWa = state.prospek.find(p =>
            p.id !== excludeProspekId &&
            (!excludeCustId || p.pelanggan_id !== excludeCustId) &&
            cleanPhone62(p.nomor_wa) === normWa
        );
        if (dupProspWa && (!dupCustWa || dupProspWa.pelanggan_id !== dupCustWa.id)) {
            warnings.push(`Nomor WA "${wa.trim()}" sudah dipakai di Prospek PSB "${dupProspWa.nama_calon}" (${dupProspWa.status_psb})`);
        }
    }

    return warnings;
}

// ================= MESIN FOTO RUMAH (KOMPRESI, SUPABASE STORAGE & PREVIEW) =================
function compressImageFile(file, maxWidth = 1024, quality = 0.75) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) {
            reject(new Error('File yang dipilih bukan gambar.'));
            return;
        }
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
        reader.onload = (ev) => {
            const img = new Image();
            img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
            img.onload = () => {
                let w = img.width;
                let h = img.height;
                if (w > maxWidth) {
                    h = Math.round((h * maxWidth) / w);
                    w = maxWidth;
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h);
                // Prioritaskan format WebP (50-65% lebih ringan dari JPEG) dengan fallback otomatis ke JPEG
                const tryWebp = canvas.toDataURL('image/webp').startsWith('data:image/webp');
                const mime = tryWebp ? 'image/webp' : 'image/jpeg';
                canvas.toBlob(
                    (blob) => {
                        if (!blob) reject(new Error('Gagal mengompres gambar.'));
                        else resolve({ blob, mime, ext: tryWebp ? 'webp' : 'jpg' });
                    },
                    mime,
                    quality
                );
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });
}

function extractHousePhotoPath(publicUrl) {
    if (!publicUrl) return null;
    const marker = `/storage/v1/object/public/${HOUSE_PHOTO_BUCKET}/`;
    const idx = String(publicUrl).indexOf(marker);
    if (idx < 0) return null;
    return decodeURIComponent(String(publicUrl).slice(idx + marker.length).split('?')[0]);
}

async function uploadHousePhoto(file, prefix = 'rumah') {
    const compressed = await compressImageFile(file, 800, 0.68);
    const blob = compressed?.blob || compressed;
    const contentType = compressed?.mime || 'image/jpeg';
    const ext = compressed?.ext || 'jpg';
    const safePrefix = String(prefix || 'rumah').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'rumah';
    const filePath = `${safePrefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}.${ext}`;

    const { error } = await supabaseClient.storage
        .from(HOUSE_PHOTO_BUCKET)
        .upload(filePath, blob, {
            contentType,
            cacheControl: '31536000',
            upsert: false
        });

    if (error) {
        showToast('Gagal upload foto rumah: ' + error.message, true);
        throw error;
    }

    const { data } = supabaseClient.storage.from(HOUSE_PHOTO_BUCKET).getPublicUrl(filePath);
    return data?.publicUrl || '';
}

async function deleteHousePhoto(publicUrl) {
    const path = extractHousePhotoPath(publicUrl);
    if (!path) return;
    try {
        await supabaseClient.storage.from(HOUSE_PHOTO_BUCKET).remove([path]);
    } catch (e) {
        console.warn('Hapus file foto lama dilewati:', e);
    }
}

function setFormPhotoPreview(prefix, url) {
    const imgEl = document.getElementById(`${prefix}FotoPreview`);
    const wrapEl = document.getElementById(`${prefix}FotoPreviewWrap`);
    const urlEl = document.getElementById(`${prefix}FotoUrl`);
    const fileEl = document.getElementById(`${prefix}FotoFile`);
    const statusEl = document.getElementById(`${prefix}FotoStatus`);

    if (urlEl) urlEl.value = url || '';
    if (fileEl) fileEl.value = '';
    if (imgEl) imgEl.src = url || '';
    if (wrapEl) wrapEl.classList.toggle('hidden', !url);
    if (statusEl) {
        statusEl.textContent = url ? 'Foto rumah tersimpan.' : 'Belum ada foto rumah.';
    }
}

function handleFormPhotoFileSelect(prefix, inputEl) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    const imgEl = document.getElementById(`${prefix}FotoPreview`);
    const wrapEl = document.getElementById(`${prefix}FotoPreviewWrap`);
    const statusEl = document.getElementById(`${prefix}FotoStatus`);

    const reader = new FileReader();
    reader.onload = (e) => {
        if (imgEl) imgEl.src = e.target.result;
        if (wrapEl) wrapEl.classList.remove('hidden');
        if (statusEl) {
            const kb = Math.round(file.size / 1024);
            statusEl.textContent = `Foto baru dipilih (${kb} KB, akan dikompres otomatis saat simpan).`;
        }
    };
    reader.readAsDataURL(file);
}

function clearFormPhoto(prefix) {
    setFormPhotoPreview(prefix, '');
}

function openHousePhotoModal({ url = '', title = 'Foto Rumah', subtitle = '', targetType = null, targetId = null, canUpload = true }) {
    _photoModalCtx = { url, title, subtitle, targetType, targetId, canUpload };

    const titleEl = document.getElementById('photoModalTitle');
    const subEl = document.getElementById('photoModalSub');
    const imgEl = document.getElementById('photoModalImg');
    const emptyEl = document.getElementById('photoModalEmpty');
    const openLink = document.getElementById('photoModalOpenLink');
    const uploadWrap = document.getElementById('photoModalUploadWrap');
    const delBtn = document.getElementById('photoModalDeleteBtn');
    const fileInput = document.getElementById('photoModalFileInput');

    if (titleEl) titleEl.textContent = title || 'Foto Rumah';
    if (subEl) subEl.textContent = subtitle || '-';
    if (fileInput) fileInput.value = '';

    if (url) {
        if (imgEl) { imgEl.src = url; imgEl.classList.remove('hidden'); }
        if (emptyEl) emptyEl.classList.add('hidden');
        if (openLink) { openLink.href = url; openLink.classList.remove('hidden'); }
    } else {
        if (imgEl) { imgEl.src = ''; imgEl.classList.add('hidden'); }
        if (emptyEl) emptyEl.classList.remove('hidden');
        if (openLink) openLink.classList.add('hidden');
    }

    if (uploadWrap) uploadWrap.classList.toggle('hidden', !(canUpload && targetType && targetId));
    if (delBtn) delBtn.classList.toggle('hidden', !(canUpload && targetType && targetId && url));

    openModal('photoPreviewModal');
}

function openCustomerPhotoModal(customerId) {
    const cust = stateIndex.customers.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) return;
    const allowed = typeof isSuper === 'function' && (
        isSuper() ||
        (typeof isAdminUtama === 'function' && isAdminUtama()) ||
        (typeof isCollector === 'function' && isCollector() && cust.admin_id === state.user?.id)
    );
    openHousePhotoModal({
        url: cust.foto_rumah || '',
        title: `Foto Rumah: ${cust.nama_ktp}`,
        subtitle: `${cust.alamat || '-'} • ${getAdminName(cust.admin_id)}`,
        targetType: 'pelanggan',
        targetId: cust.id,
        canUpload: Boolean(allowed)
    });
}

function openProspekPhotoModal(prospekId) {
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) return;
    const allowed = Boolean(state.user);
    openHousePhotoModal({
        url: p.foto_rumah || '',
        title: `Foto Lokasi PSB: ${p.nama_calon}`,
        subtitle: `${p.alamat || '-'} • ${p.status_psb}`,
        targetType: 'prospek_psb',
        targetId: p.id,
        canUpload: allowed
    });
}

async function handleQuickPhotoUpload(inputEl) {
    const file = inputEl?.files?.[0];
    if (!file || !_photoModalCtx || !_photoModalCtx.targetType || !_photoModalCtx.targetId) return;

    const { targetType, targetId, title, subtitle } = _photoModalCtx;

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        let oldUrl = '';
        let linkedCustId = null;
        let linkedProspekIds = [];
        let recordName = title;

        if (targetType === 'pelanggan') {
            const c = stateIndex.customers.get(targetId);
            if (!c) { closeModal('photoPreviewModal'); showToast('Data pelanggan tidak ditemukan.', true); return; }
            oldUrl = c.foto_rumah || '';
            recordName = c.nama_ktp;
            linkedProspekIds = state.prospek.filter(p => p.pelanggan_id === c.id).map(p => p.id);
        } else if (targetType === 'prospek_psb') {
            const p = state.prospek.find(x => x.id === targetId);
            if (!p) { closeModal('photoPreviewModal'); showToast('Data prospek tidak ditemukan.', true); return; }
            oldUrl = p.foto_rumah || '';
            recordName = p.nama_calon;
            linkedCustId = p.pelanggan_id || null;
        }

        try {
            const newUrl = await uploadHousePhoto(file, targetId);
            await dbUpdate(targetType, targetId, { foto_rumah: newUrl });

            // Sinkronisasi sekunder dibungkus try/catch agar aman dari batasan RLS antar-role
            if (linkedCustId) {
                try {
                    await supabaseClient.from('pelanggan').update({ foto_rumah: newUrl }).eq('id', linkedCustId);
                } catch (e) { console.warn('Sync foto ke pelanggan dilewati:', e); }
            }
            for (const pid of linkedProspekIds) {
                try {
                    await supabaseClient.from('prospek_psb').update({ foto_rumah: newUrl }).eq('id', pid);
                } catch (e) { console.warn('Sync foto ke prospek dilewati:', e); }
            }

            if (oldUrl && oldUrl !== newUrl) {
                await deleteHousePhoto(oldUrl);
            }

            await logAudit('FOTO_RUMAH', targetType.toUpperCase(), `Update foto rumah ${recordName}`);
            await reloadSupabaseTables(['pelanggan', 'prospek_psb']);
            if (typeof renderAll === 'function') renderAll();

            openHousePhotoModal({
                url: newUrl,
                title,
                subtitle,
                targetType,
                targetId,
                canUpload: true
            });
            showToast('Foto rumah berhasil diunggah!');
        } catch (e) {
            console.error('handleQuickPhotoUpload Error:', e);
            notifyWriteError(e, 'Gagal mengunggah foto rumah.');
        } finally {
            if (inputEl) inputEl.value = '';
        }
    });
}

function confirmQuickPhotoDelete() {
    if (!_photoModalCtx || !_photoModalCtx.targetType || !_photoModalCtx.targetId || !_photoModalCtx.url) return;
    const { targetType, targetId, url, title, subtitle } = _photoModalCtx;

    askConfirm('Hapus Foto Rumah', 'Yakin ingin menghapus foto rumah ini?', async () => {
        if (!(await syncBeforeWrite())) return;

        let linkedCustId = null;
        let linkedProspekIds = [];
        if (targetType === 'pelanggan') {
            linkedProspekIds = state.prospek.filter(p => p.pelanggan_id === targetId).map(p => p.id);
        } else if (targetType === 'prospek_psb') {
            const p = state.prospek.find(x => x.id === targetId);
            linkedCustId = p?.pelanggan_id || null;
        }

        try {
            await dbUpdate(targetType, targetId, { foto_rumah: '' });
            if (linkedCustId) {
                try {
                    await supabaseClient.from('pelanggan').update({ foto_rumah: '' }).eq('id', linkedCustId);
                } catch (e) { console.warn('Sync hapus foto pelanggan dilewati:', e); }
            }
            for (const pid of linkedProspekIds) {
                try {
                    await supabaseClient.from('prospek_psb').update({ foto_rumah: '' }).eq('id', pid);
                } catch (e) { console.warn('Sync hapus foto prospek dilewati:', e); }
            }
            await deleteHousePhoto(url);
            await logAudit('FOTO_RUMAH', targetType.toUpperCase(), `Hapus foto rumah (${title})`);
            await reloadSupabaseTables(['pelanggan', 'prospek_psb']);
            if (typeof renderAll === 'function') renderAll();

            openHousePhotoModal({
                url: '',
                title,
                subtitle,
                targetType,
                targetId,
                canUpload: true
            });
            showToast('Foto rumah berhasil dihapus.');
        } catch (e) {
            console.error('confirmQuickPhotoDelete Error:', e);
            notifyWriteError(e, 'Gagal menghapus foto rumah.');
        }
    });
}
// === END OF supabase-db.js ===