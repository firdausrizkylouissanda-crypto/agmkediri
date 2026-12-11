// ============================================================
// MODUL MASTER DATA, PENGATURAN WA/KOMISI, SELECTIVE UNDO & CRUD (modules/master.js)
// ============================================================

const SYSTEM_CATEGORY_NAMES = new Set([
    'pembayaran tagihan wifi',
    'komisi psb',
    'setor kantor',
    'fee psb mitra',
    'komisi bulanan mitra',
    'fee psb marketing',
    'komisi bulanan marketing'
]);

function isSystemCategoryName(name) {
    return SYSTEM_CATEGORY_NAMES.has(String(name || '').trim().toLowerCase());
}

async function copyWaVarChip(token) {
    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(token);
        } else {
            const ta = document.createElement('textarea');
            ta.value = token;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        showToast(`Variabel ${token} disalin! Tinggal tempel (Ctrl+V) ke template.`);
    } catch (e) {
        showToast(`Salin manual: ${token}`);
    }
}

function toggleWaTokenVisibility() {
    const inp = document.getElementById('setWaToken');
    const ico = document.getElementById('waTokenEyeIcon');
    const txt = document.getElementById('waTokenEyeText');
    if (!inp) return;
    const isHidden = inp.type === 'password';
    inp.type = isHidden ? 'text' : 'password';
    if (ico) ico.className = isHidden ? 'fa-solid fa-eye-slash mr-1' : 'fa-solid fa-eye mr-1';
    if (txt) txt.textContent = isHidden ? 'Tutup' : 'Lihat';
}

function switchMasterSub(sub) {
    if (!canViewAllExecutive()) return;
    if (isAdminKantor() && (sub === 'wainvoice' || sub === 'backup')) {
        showToast('Menu WA & Invoice dan Backup hanya dapat diakses Superadmin!', true);
        return;
    }
    activeMasterSub = sub;
    if (typeof resetTableLimit === 'function') resetTableLimit('master_riwayat');
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: 0, behavior: 'auto' });
    }
    renderMaster();
}

function resetMasterFilters() {
    if (!canViewAllExecutive()) return;
    ['mSearchAdmin', 'mSearchPkg', 'mSearchProv', 'mSearchCat', 'mSearchHist', 'mSearchCover'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    ['mRoleAdmin', 'mProvPkg', 'mTypeCat', 'mTypeHist', 'mKecCover', 'mProvCover', 'mStatusCover'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = 'ALL';
    });
    if (typeof resetTableLimit === 'function') resetTableLimit('master_riwayat');
    renderMasterTable();
    showToast('Filter Master direset.');
}

function getDraftWaInvoiceConfig() {
    if (!isRealSuper()) return { ...state.settings };
    return {
        ...state.settings,
        tplBillChat: document.getElementById('setTplBill')?.value.trim() || DEFAULT_WA_CONFIG.tplBillChat,
        tplPaidChat: document.getElementById('setTplPaid')?.value.trim() || DEFAULT_WA_CONFIG.tplPaidChat,
        tplNewCustChat: document.getElementById('setTplNewCust')?.value || DEFAULT_WA_CONFIG.tplNewCustChat,
        invCompany: document.getElementById('setInvCompany')?.value.trim() || DEFAULT_WA_CONFIG.invCompany,
        invTagline: document.getElementById('setInvTagline')?.value.trim() || '',
        invPrefix: document.getElementById('setInvPrefix')?.value.trim() || 'INV-AGM',
        invAddress: document.getElementById('setInvAddress')?.value.trim() || '',
        invBank: document.getElementById('setInvBank')?.value.trim() || '',
        invFooter: document.getElementById('setInvFooter')?.value.trim() || '',
        invProviderLabel: document.getElementById('setInvProviderLabel')?.value.trim() || 'Provider',
        waEndpoint: document.getElementById('setWaEndpoint')?.value.trim() || 'https://api.fonnte.com/send',
        waToken: document.getElementById('setWaToken')?.value.trim() || '',
        autoSendReceiptOnPay: document.getElementById('setAutoReceipt')?.value === 'true'
    };
}

function resetWaTemplateDefault() {
    if (!isSuper()) return;
    const billEl = document.getElementById('setTplBill');
    const paidEl = document.getElementById('setTplPaid');
    const newEl = document.getElementById('setTplNewCust');
    if (billEl) billEl.value = DEFAULT_WA_CONFIG.tplBillChat;
    if (paidEl) paidEl.value = DEFAULT_WA_CONFIG.tplPaidChat;
    if (newEl) newEl.value = DEFAULT_WA_CONFIG.tplNewCustChat;
    showToast('Template WA diisi ulang ke format E-Invoice terbaru. Klik "Simpan Pengaturan" untuk menyimpan.');
}

function previewInvoiceFromSettings(mode = 'PAID') {
    if (!canViewAllExecutive()) return;
    const draftCfg = getDraftWaInvoiceConfig();
    if (mode === 'PAID') {
        const matchedPay = state.payments.find(p => stateIndex.customers?.has(p.pelanggan_id) || state.customers.some(c => c.id === p.pelanggan_id)) || state.payments[0] || null;
        const custId = matchedPay?.pelanggan_id || state.customers[0]?.id || '';
        openInvoiceSlipModal(custId, matchedPay?.id || null, 'PAID', draftCfg);
    } else if (mode === 'BILL_NEW') {
        const sampleCust = state.customers.find(c => {
            if (!isCustomerNewFirstBill(c)) return false;
            const pr = state.prospek.find(p => p.pelanggan_id === c.id);
            return pr && pr.status_psb !== 'Follow Up' && Number(pr.biaya_pasang || 0) > 0;
        }) || state.customers.find(c => isCustomerNewFirstBill(c))
            || state.customers.find(c => c.status !== 'Lunas' && c.status !== 'Putus')
            || state.customers[0] || null;
        openInvoiceSlipModal(sampleCust?.id || '', null, 'BILL_NEW', draftCfg);
    } else {
        const sampleCust = state.customers.find(c => c.status !== 'Lunas' && c.status !== 'Putus' && !isCustomerNewFirstBill(c))
            || state.customers.find(c => c.status !== 'Lunas' && c.status !== 'Putus')
            || state.customers[0] || null;
        openInvoiceSlipModal(sampleCust?.id || '', null, 'BILL', draftCfg);
    }
}

async function saveWaInvoiceConfigToSupabase() {
    if (!isRealSuper()) return;

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const newCfg = getDraftWaInvoiceConfig();
        const oldSettingsSnap = { ...state.settings };
        try {
            const { error } = await supabaseClient
                .from('pengaturan_aplikasi')
                .upsert({ kunci: 'WA_INVOICE_CONFIG', nilai: newCfg, updated_at: new Date().toISOString() }, { onConflict: 'kunci' });
            if (error) throw error;
            state.settings = newCfg;
            await logAudit('SETTINGS', 'PENGATURAN_APLIKASI', 'Update Template WA, Auto-WA Fonnte & Custom Invoice', {
                ops: [{ action: 'upsert', table: 'pengaturan_aplikasi', pk: 'kunci', row: { kunci: 'WA_INVOICE_CONFIG', nilai: oldSettingsSnap, updated_at: new Date().toISOString() } }]
            });
            showToast('Pengaturan Template WA, Fonnte & Struk Invoice berhasil disimpan!');
        } catch (err) {
            console.error('saveWaInvoiceConfigToSupabase Error:', err);
            showToast('Gagal menyimpan pengaturan: ' + (err.message || err), true);
        }
    });
}

function openKomisiConfigModal() {
    if (!isSuper()) return;
    const cfg = getKomisiConfig();

    document.getElementById('masterModalTitle').textContent = 'Pengaturan Target & Rumus Komisi Mitra';
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-slate-600 dark:text-slate-300">
                <i class="fa-solid fa-circle-info text-amber-500 mr-1"></i>
                Perubahan langsung berlaku ke perhitungan <b>Fee PSB</b>, <b>Bonus Over-Target</b>, <b>Komisi Bulanan</b>, dan <b>Status Beku</b> di seluruh aplikasi (Superadmin, Admin Kantor &amp; Admin Utama tetap Rp 0).
            </div>

            <div class="space-y-2">
                <div class="font-extrabold text-amber-500 uppercase text-[11px]">1. Fee Pasang Baru (PSB) &amp; Bonus Over-Target</div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Biaya Pasang Normal (%)</label>
                        <input id="setKomPersenPasang" type="number" min="0" max="100" value="${cfg.persenBiayaPasang}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Bonus BP Over-Target (%)</label>
                        <input id="setKomPersenBpOver" type="number" min="0" max="100" value="${Number(cfg.persenBiayaPasangOverTarget ?? 100)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Pengali Target Over (&times; Bulanan)</label>
                        <input id="setKomKaliFreelance" type="number" min="1" max="20" value="${Number(cfg.kaliTargetFreelance ?? 3)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Maks Target Over-Target (PSB)</label>
                        <input id="setKomMaxFreelance" type="number" min="1" value="${Number(cfg.maxTargetPsbFreelance ?? 12)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Batas Paket Tinggi (Rp)</label>
                        <input id="setKomBatasTinggi" type="number" step="5000" min="0" value="${cfg.batasHargaTinggi}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Fee Paket Tinggi (%)</label>
                        <input id="setKomPersenTinggi" type="number" min="0" max="100" value="${cfg.persenPaketTinggi}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Batas Menengah (Rp)</label>
                        <input id="setKomBatasMenengah" type="number" step="5000" min="0" value="${cfg.batasHargaMenengah}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Fee Menengah (Rp)</label>
                        <input id="setKomNomMenengah" type="number" step="5000" min="0" value="${cfg.nominalPaketMenengah}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div class="col-span-2">
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Fee Dasar (Rp)</label>
                        <input id="setKomNomDasar" type="number" step="5000" min="0" value="${cfg.nominalPaketDasar}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                </div>
            </div>

            <div class="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <div class="font-extrabold text-emerald-500 uppercase text-[11px]">2. Komisi Bulanan &amp; Target Client Baru</div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Komisi Penuh (%)</label>
                        <input id="setKomBulanan" type="number" step="0.5" min="0" max="100" value="${Number(cfg.persenKomisiBulananPenuh ?? 5)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Komisi Belum Target (%)</label>
                        <input id="setKomBulananTurun" type="number" step="0.5" min="0" max="100" value="${Number(cfg.persenKomisiBulananTurun ?? 3)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Tarif Dasar / Beku (%)</label>
                        <input id="setKomBulananBeku" type="number" step="0.5" min="0" max="100" value="${Number(cfg.persenKomisiBulananBeku ?? 1)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kelipatan Client (1 Baru)</label>
                        <input id="setKomKelipatanTarget" type="number" step="10" min="1" value="${cfg.kelipatanTargetPelanggan ?? 50}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Beku Jika 0 Baru (Bulan)</label>
                        <input id="setKomBatasBeku" type="number" min="0" max="12" value="${cfg.batasBulanBeku ?? 2}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Minimal Bayar Ke-</label>
                        <input id="setKomMinBayar" type="number" min="1" max="12" value="${cfg.minKaliBayarKomisi ?? 2}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Paket &le; Ini Komisi 0 (Rp)</label>
                        <input id="setKomMinHargaPaket" type="number" step="1000" min="0" value="${Number(cfg.minHargaPaketKomisi ?? 111000)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Syarat 100% Lunas</label>
                        <select id="setKomSyaratLunas" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                            <option value="false" ${!cfg.syaratSemuaLunas ? 'selected' : ''}>Tidak (Per Client)</option>
                            <option value="true" ${cfg.syaratSemuaLunas ? 'selected' : ''}>Ya (Wajib 100%)</option>
                        </select>
                    </div>
                </div>
            </div>

            <div class="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <div class="font-extrabold text-rose-500 uppercase text-[11px]">3. Ketentuan Putus Dini</div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Batas Masa Langganan (Bulan)</label>
                    <input id="setKomBatasPutus" type="number" min="1" max="24" value="${Number(cfg.batasBulanPutus ?? 6)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    <div class="text-[10px] text-slate-400 mt-1">Jika pelanggan putus sebelum batas bulan ini, tarif komisi bulanan menyesuaikan ke Tarif Dasar (${Number(cfg.persenKomisiBulananBeku ?? 1)}%) sampai ada pengganti PSB baru &ge; (Jumlah Putus + 1).</div>
                </div>
            </div>

            <div class="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="resetKomisiConfigDefault()" class="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-bold">
                    <i class="fa-solid fa-rotate-left mr-1"></i> Default
                </button>
                <div class="flex gap-2">
                    <button type="button" onclick="closeModal('masterModal')" class="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button type="button" onclick="saveKomisiConfigToSupabase()" class="px-4 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">
                        <i class="fa-solid fa-floppy-disk mr-1"></i> Simpan
                    </button>
                </div>
            </div>
        </div>
    `;
    openModal('masterModal');
}

async function saveKomisiConfigToSupabase() {
    if (!isSuper()) return;

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const maxFr = Math.max(1, Number(document.getElementById('setKomMaxFreelance')?.value || 12));
        const newCfg = {
            kaliTargetFreelance: Math.max(1, Number(document.getElementById('setKomKaliFreelance')?.value || 3)),
            maxTargetPsbFreelance: maxFr,
            targetPsbFreelance: maxFr,
            persenBiayaPasangOverTarget: Math.max(0, Number(document.getElementById('setKomPersenBpOver')?.value ?? 100)),
            persenBiayaPasang: Math.max(0, Number(document.getElementById('setKomPersenPasang')?.value || 0)),
            batasHargaTinggi: Math.max(0, Number(document.getElementById('setKomBatasTinggi')?.value || 0)),
            persenPaketTinggi: Math.max(0, Number(document.getElementById('setKomPersenTinggi')?.value || 0)),
            batasHargaMenengah: Math.max(0, Number(document.getElementById('setKomBatasMenengah')?.value || 0)),
            nominalPaketMenengah: Math.max(0, Number(document.getElementById('setKomNomMenengah')?.value || 0)),
            nominalPaketDasar: Math.max(0, Number(document.getElementById('setKomNomDasar')?.value || 0)),
            persenKomisiBulananPenuh: Math.max(0, Number(document.getElementById('setKomBulanan')?.value ?? 5)),
            persenKomisiBulananTurun: Math.max(0, Number(document.getElementById('setKomBulananTurun')?.value ?? 3)),
            persenKomisiBulananBeku: Math.max(0, Number(document.getElementById('setKomBulananBeku')?.value ?? 1)),
            kelipatanTargetPelanggan: Math.max(1, Number(document.getElementById('setKomKelipatanTarget')?.value || 50)),
            batasBulanBeku: Math.max(0, Number(document.getElementById('setKomBatasBeku')?.value ?? 2)),
            minKaliBayarKomisi: Math.max(1, Number(document.getElementById('setKomMinBayar')?.value || 2)),
            minHargaPaketKomisi: Math.max(0, Number(document.getElementById('setKomMinHargaPaket')?.value ?? 111000)),
            syaratSemuaLunas: document.getElementById('setKomSyaratLunas')?.value === 'true',
            batasBulanPutus: Math.max(1, Number(document.getElementById('setKomBatasPutus')?.value ?? 6))
        };

        const oldKomisiSnap = { ...getKomisiConfig() };
        try {
            const { error } = await supabaseClient
                .from('pengaturan_aplikasi')
                .upsert({ kunci: 'KOMISI_CONFIG', nilai: newCfg, updated_at: new Date().toISOString() }, { onConflict: 'kunci' });
            if (error) throw error;
            state.komisiConfig = newCfg;
            await logAudit('SETTINGS', 'PENGATURAN_APLIKASI', 'Update Master Komisi & Fee PSB', {
                ops: [{ action: 'upsert', table: 'pengaturan_aplikasi', pk: 'kunci', row: { kunci: 'KOMISI_CONFIG', nilai: oldKomisiSnap, updated_at: new Date().toISOString() } }]
            });
            closeModal('masterModal', true);
            renderAll();
            showToast('Pengaturan Master Komisi & Fee PSB berhasil disimpan!');
        } catch (err) {
            console.error('saveKomisiConfigToSupabase Error:', err);
            showToast('Gagal menyimpan Master Komisi: ' + (err.message || err), true);
        }
    });
}

function resetKomisiConfigDefault() {
    if (!isSuper()) return;
    askConfirm('Reset Rumus Komisi', 'Kembalikan seluruh rumus Fee PSB & Komisi Bulanan ke pengaturan awal?', async () => {
        if (!(await syncBeforeWrite())) return;
        const oldKomisiSnap = { ...getKomisiConfig() };
        try {
            const { error } = await supabaseClient
                .from('pengaturan_aplikasi')
                .upsert({ kunci: 'KOMISI_CONFIG', nilai: DEFAULT_KOMISI_CONFIG, updated_at: new Date().toISOString() }, { onConflict: 'kunci' });
            if (error) throw error;
            state.komisiConfig = { ...DEFAULT_KOMISI_CONFIG };
            await logAudit('SETTINGS', 'PENGATURAN_APLIKASI', 'Reset Master Komisi ke Default', {
                ops: [{ action: 'upsert', table: 'pengaturan_aplikasi', pk: 'kunci', row: { kunci: 'KOMISI_CONFIG', nilai: oldKomisiSnap, updated_at: new Date().toISOString() } }]
            });
            closeModal('masterModal', true);
            renderAll();
            showToast('Master Komisi dikembalikan ke pengaturan default!');
        } catch (err) {
            console.error('resetKomisiConfigDefault Error:', err);
            showToast('Gagal reset Master Komisi: ' + (err.message || err), true);
        }
    });
}

// ================= PERATURAN LENGKAP & KALKULATOR SIMULASI FEE PSB & KOMISI MITRA =================
function openKomisiRulesModal() {
    const cfg = getKomisiConfig();
    const minBayar = Math.max(1, Number(cfg.minKaliBayarKomisi ?? 2));
    const kaliFreelance = Number(cfg.kaliTargetFreelance ?? 3);
    const maxFreelance = Number(cfg.maxTargetPsbFreelance ?? 12);
    const persenBpOver = Number(cfg.persenBiayaPasangOverTarget ?? 100);
    const batasPutus = Number(cfg.batasBulanPutus ?? 6);
    const rateFull = Number(cfg.persenKomisiBulananPenuh ?? 5);
    const rateTurun = Number(cfg.persenKomisiBulananTurun ?? 3);
    const rateBeku = Number(cfg.persenKomisiBulananBeku ?? 1);
    const kelTarget = Number(cfg.kelipatanTargetPelanggan ?? 50);
    const batasBeku = Number(cfg.batasBulanBeku ?? 2);
    const minHarga = Number(cfg.minHargaPaketKomisi ?? 111000);

    document.getElementById('masterModalTitle').textContent = 'Peraturan Lengkap Fee PSB & Komisi Mitra';
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs leading-relaxed">
            <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                <div class="font-extrabold text-amber-500 uppercase text-[11px]"><i class="fa-solid fa-plug-circle-plus mr-1.5"></i>1. Skema Mitra Freelance &amp; Fee Pasang Baru (PSB)</div>
                <ul class="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-200">
                    <li><b>Skema Kemitraan Berbasis Hasil:</b> Seluruh Mitra / Sales beroperasi secara fleksibel berbasis hasil melalui <b>Fee Pasang Baru (PSB)</b>, <b>Bonus Over-Target</b>, dan <b>Komisi Bulanan berulang</b>.</li>
                    <li><b>Tarif Normal PSB:</b> <b>${cfg.persenBiayaPasang}% × Biaya Pasang</b> + <b>Fee Paket</b>:
                        <div class="pl-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-300">
                            • Harga Paket &ge; <b>${formatRupiah(cfg.batasHargaTinggi)}</b> &rarr; <b>${cfg.persenPaketTinggi}% × Harga Paket</b><br>
                            • Harga Paket &ge; <b>${formatRupiah(cfg.batasHargaMenengah)}</b> &rarr; <b>${formatRupiah(cfg.nominalPaketMenengah)}</b><br>
                            • Paket Lainnya (Dasar) &rarr; <b>${formatRupiah(cfg.nominalPaketDasar)}</b>
                        </div>
                    </li>
                    <li><b>Target Over-Target Progresif:</b> <b>${kaliFreelance} × Target Syarat Komisi Bulanan</b> dengan batas maksimal <b>${maxFreelance} PSB</b> (mis. &le;${kelTarget} client &rarr; ${Math.min(maxFreelance, kaliFreelance)} PSB, ${kelTarget + 1}–${kelTarget * 2} client &rarr; ${Math.min(maxFreelance, kaliFreelance * 2)} PSB, dst. maks ${maxFreelance} PSB).</li>
                    <li><b>Bonus Over-Target:</b> PSB ke-1 s/d batas target mendapat tarif normal; setiap tambahan PSB di atas target langsung mendapat <b>${persenBpOver}% Biaya Pasang + Fee Paket</b>.</li>
                    <li><b>Syarat Cair &amp; Hitung PSB:</b> Pelanggan berstatus <b>Terpasang</b>, minimal sudah <b>Reg / Bayar pertama kali</b>, dan tidak berstatus <b>Putus</b>.</li>
                </ul>
            </div>

            <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                <div class="font-extrabold text-emerald-500 uppercase text-[11px]"><i class="fa-solid fa-award mr-1.5"></i>2. Komisi Bulanan (${rateFull}% / ${rateTurun}% / ${rateBeku}%)</div>
                <ul class="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-200">
                    <li><b>Tarif Penuh (${rateFull}% × Harga Paket):</b> jika PSB baru bulan ini &ge; target (<b>1 baru / kelipatan ${kelTarget} client aktif</b>).</li>
                    <li><b>Tarif Belum Target (${rateTurun}% × Harga Paket):</b> jika PSB baru bulan ini belum mencapai target.</li>
                    <li><b>Tarif Dasar / Beku (${rateBeku}%):</b> jika <b>${batasBeku} bulan berturut-turut</b> mendapat 0 PSB baru (kembali normal begitu mendapat minimal 1 PSB baru).</li>
                    <li><b>Syarat Pelanggan Eligible:</b> Status <b>Lunas</b> di periode berjalan, sudah bayar minimal <b>${minBayar}×</b> (Registrasi Gratis Rp 0 tidak dihitung), harga paket <b>&gt; ${formatRupiah(minHarga)}</b>, dan provider mengaktifkan Komisi Bulanan.${cfg.syaratSemuaLunas ? ' <b>Wajib 100% pelanggan lunas.</b>' : ''}</li>
                    <li>Pelanggan hasil <b>Reaktivasi</b> dari status Putus tidak dihitung sebagai PSB baru untuk target komisi bulanan.</li>
                </ul>
            </div>

            <div class="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 space-y-1.5">
                <div class="font-extrabold text-rose-500 uppercase text-[11px]"><i class="fa-solid fa-triangle-exclamation mr-1.5"></i>3. Ketentuan Putus Dini (&lt; ${batasPutus} Bulan)</div>
                <ul class="list-disc pl-4 space-y-1 text-slate-700 dark:text-slate-200">
                    <li>Berlaku bagi pelanggan yang putus sebelum masa berlangganan <b>${batasPutus} bulan</b> (efektif sejak bulan putus sampai bulan ke-${batasPutus} sejak pasang).</li>
                    <li><b>Penyesuaian Tarif Komisi Bulanan:</b> tarif komisi bulanan menyesuaikan ke <b>Tarif Dasar (${rateBeku}%)</b> sampai Mitra mendapat pengganti PSB baru &ge; <b>(Jumlah Putus Dini + 1)</b> pada bulan berjalan.</li>
                    <li><b>Opsi Toleransi:</b> Superadmin dapat memberikan <b>Toleransi (Tarif Penuh ${rateFull}%)</b> saat pencairan komisi sesuai pertimbangan lapangan.</li>
                </ul>
            </div>

            <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                <i class="fa-solid fa-shield-halved text-amber-500 mr-1"></i>
                <b>Catatan Role Internal:</b> Akun <b>Superadmin</b>, <b>Admin Kantor</b>, dan <b>Admin Utama</b> tidak mendapatkan Fee PSB maupun Komisi Bulanan sistem (Rp 0).
            </div>

            <div class="p-3 rounded-xl bg-purple-500/10 border border-purple-500/30 space-y-2">
                <div class="font-extrabold text-purple-400 uppercase text-[11px]">
                    <i class="fa-solid fa-scale-balanced mr-1.5"></i>4. Evaluasi Keadilan &amp; Perbandingan Industri (Siung &amp; Siping)
                </div>
                <div class="rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <table class="table-fit text-left text-[11px]">
                        <thead class="bg-slate-100 dark:bg-slate-900 font-bold text-[10px] uppercase">
                            <tr>
                                <th class="p-1.5 w-[22%]">Aspek</th>
                                <th class="p-1.5 w-[24%]">Siung</th>
                                <th class="p-1.5 w-[24%]">Siping</th>
                                <th class="p-1.5 w-[30%] text-amber-500">AGM Kediri</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-200 dark:divide-slate-800 text-slate-700 dark:text-slate-200">
                            <tr>
                                <td class="p-1.5 font-bold">Skema Kerja</td>
                                <td class="p-1.5">Target ketat per bulan</td>
                                <td class="p-1.5">Agency / kuota tetap</td>
                                <td class="p-1.5 font-semibold">100% Mitra Freelance fleksibel berbasis hasil</td>
                            </tr>
                            <tr>
                                <td class="p-1.5 font-bold">Insentif PSB</td>
                                <td class="p-1.5">&plusmn; Rp 75–100 rb/PSB + tiering</td>
                                <td class="p-1.5">Komisi PSB + bonus performa</td>
                                <td class="p-1.5 font-semibold">Fee Paket ${cfg.persenPaketTinggi}% + ${cfg.persenBiayaPasang}% BP (${persenBpOver}% BP over-target)</td>
                            </tr>
                            <tr>
                                <td class="p-1.5 font-bold">Target Over-Target</td>
                                <td class="p-1.5">Flat per aktivasi</td>
                                <td class="p-1.5">Flat per aktivasi</td>
                                <td class="p-1.5 font-semibold">Progresif ${kaliFreelance}&times; Target Bulanan (Maks ${maxFreelance} PSB)</td>
                            </tr>
                            <tr>
                                <td class="p-1.5 font-bold">Komisi Bulanan</td>
                                <td class="p-1.5 text-rose-400">Tidak ada (bayar 1×)</td>
                                <td class="p-1.5 text-rose-400">Tidak ada (bayar 1×)</td>
                                <td class="p-1.5 font-bold text-emerald-500">Ada ${rateFull}% / ${rateTurun}% / ${rateBeku}% tiap bulan selama aktif</td>
                            </tr>
                            <tr>
                                <td class="p-1.5 font-bold">Ketentuan Putus</td>
                                <td class="p-1.5">Penalti macet awal</td>
                                <td class="p-1.5">Evaluasi supervisor</td>
                                <td class="p-1.5">Putus Dini &lt;${batasPutus} bln &rarr; Tarif Dasar ${rateBeku}%, pulih dengan pengganti + opsi Toleransi</td>
                            </tr>
                        </tbody>
                    </table>
                </div>

                <div class="space-y-1.5 text-[11px] text-slate-700 dark:text-slate-200">
                    <div class="font-extrabold text-emerald-500">Evaluasi bagi Mitra Freelance (Kompetitif, Fleksibel &amp; Berkelanjutan)</div>
                    <ul class="list-disc pl-4 space-y-1">
                        <li><b>Potensi Penghasilan Berulang Melampaui Kompetitor:</b> Berbeda dari Siung/Siping yang membuat sales mulai dari nol setiap bulan, sistem ini memberi <b>komisi bulanan berulang (${rateFull}% / ${rateTurun}% / ${rateBeku}%)</b> selama pelanggan aktif &amp; lunas. Dengan 100–200 client aktif dan 15 PSB, total hasil dapat mencapai kisaran <b>Rp 3,3 jt – Rp 3,65 jt/bulan</b>.</li>
                        <li><b>Ramah Pemula &amp; Cepat Over-Target:</b> Target progresif <b>${kaliFreelance}× Target Bulanan (Maks ${maxFreelance} PSB)</b> membuat mitra pemula (&le;${kelTarget} client) cukup mencapai <b>${Math.min(maxFreelance, kaliFreelance)} PSB</b> untuk langsung merasakan bonus over-target <b>${persenBpOver}% Biaya Pasang + Fee Paket</b>.</li>
                        <li><b>Adil &amp; Transparan:</b> Semakin banyak pelanggan yang dirawat tetap aktif &amp; lunas, semakin besar pendapatan rutin bulanan yang diterima — ditambah opsi <b>Toleransi</b> khusus Superadmin saat pencairan komisi.</li>
                    </ul>

                    <div class="pt-0.5"><b>Kesimpulan:</b> Skema ini realistis, fleksibel, saling menguntungkan, dan berkelanjutan bagi AGM Kediri maupun Mitra yang aktif mencari PSB sekaligus merawat wilayahnya.</div>
                </div>
                <div class="pt-1.5 border-t border-purple-500/20 text-right text-[10px] font-bold italic text-purple-400">
                    Note: By Gemini AI Neon Pro
                </div>
            </div>

            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="closeModal('masterModal')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openKomisiCalculatorModal() {
    if (!state.user) return;
    const cfg = getKomisiConfig();
    const defaultPkg = (state.packages || [])[0] || null;
    const defaultPkgHarga = Number(defaultPkg?.harga || 150000);
    const titleLabel = canViewAllExecutive() ? 'Kalkulator Simulasi Komisi & Fee Mitra' : 'Kalkulator Simulasi Jerih Payah & Komisi';

    document.getElementById('masterModalTitle').textContent = titleLabel;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-slate-600 dark:text-slate-300">
                <i class="fa-solid fa-calculator text-sky-500 mr-1"></i>
                Simulasi menggunakan rumus aktif Master Komisi Mitra Freelance. Ubah angka di bawah untuk melihat estimasi <b>Fee Pasang (PSB)</b>, <b>Bonus Over-Target</b>, <b>Komisi Bulanan</b>, dan <b>Total Hasil</b> secara langsung.
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div class="font-extrabold text-amber-500 uppercase text-[11px]">1. Simulasi Pasang Baru (PSB)</div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Jumlah Pasang Baru (PSB)</label>
                        <input id="calcPsbCount" type="number" min="0" value="5" oninput="recalcKomisiCalculator()" class="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Preset Paket (Opsional)</label>
                        <select id="calcPkgPreset" onchange="const opt=this.options[this.selectedIndex]; if(opt&&opt.dataset.harga){document.getElementById('calcHargaPaket').value=opt.dataset.harga;} recalcKomisiCalculator();" class="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                            <option value="">-- Input Harga Manual --</option>
                            ${(state.packages || []).map(p => `<option value="${p.id}" data-harga="${Number(p.harga || 0)}" ${defaultPkg && defaultPkg.id === p.id ? 'selected' : ''}>${escapeHtml(getProviderName(p.provider_id))} • ${escapeHtml(p.nama_paket)} (${formatRupiah(p.harga)})</option>`).join('')}
                        </select>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Harga Paket (Rp)</label>
                        <input id="calcHargaPaket" type="number" step="5000" min="0" value="${defaultPkgHarga}" oninput="recalcKomisiCalculator()" class="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Biaya Pasang (Rp)</label>
                        <input id="calcBiayaPasang" type="number" step="10000" min="0" value="100000" oninput="recalcKomisiCalculator()" class="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                </div>

                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
                    <div class="font-extrabold text-emerald-500 uppercase text-[11px]">2. Simulasi Komisi Bulanan</div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Total Client Aktif Wilayah</label>
                        <input id="calcClientAktif" type="number" min="0" value="100" oninput="recalcKomisiCalculator()" class="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Client Lunas (&ge;${Math.max(1, Number(cfg.minKaliBayarKomisi ?? 2))}x Bayar)</label>
                        <input id="calcClientLunas" type="number" min="0" value="90" oninput="recalcKomisiCalculator()" class="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div class="grid grid-cols-2 gap-1.5">
                        <div>
                            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Status Beku (0 Baru &ge;${Number(cfg.batasBulanBeku ?? 2)} Bln)</label>
                            <select id="calcIsFrozen" onchange="recalcKomisiCalculator()" class="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                                <option value="0" selected>Aktif (Tidak Beku)</option>
                                <option value="1">Beku (${Number(cfg.persenKomisiBulananBeku ?? 1)}%)</option>
                            </select>
                        </div>
                        <div>
                            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Putus Dini (&lt;${Number(cfg.batasBulanPutus ?? 6)} Bln)</label>
                            <input id="calcPutusCount" type="number" min="0" value="0" oninput="recalcKomisiCalculator()" class="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                        </div>
                    </div>
                    <div id="calcRuleHint" class="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-[10px] text-slate-600 dark:text-slate-300 leading-relaxed"></div>
                </div>
            </div>

            <div id="calcResultBox" class="p-3.5 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 text-white border border-amber-500/40 space-y-2"></div>

            <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
    recalcKomisiCalculator();
}

function recalcKomisiCalculator() {
    const cfg = getKomisiConfig();
    const psbCount = Math.max(0, Number(document.getElementById('calcPsbCount')?.value || 0));
    const hargaPaket = Math.max(0, Number(document.getElementById('calcHargaPaket')?.value || 0));
    const biayaPasang = Math.max(0, Number(document.getElementById('calcBiayaPasang')?.value || 0));
    const clientAktif = Math.max(0, Number(document.getElementById('calcClientAktif')?.value || 0));
    const clientLunas = Math.max(0, Number(document.getElementById('calcClientLunas')?.value || 0));
    const isFrozen = document.getElementById('calcIsFrozen')?.value === '1';
    const putusCount = Math.max(0, Number(document.getElementById('calcPutusCount')?.value || 0));

    // Hitung Fee PSB per unit (Mitra Freelance)
    const persenPasang = Number(cfg.persenBiayaPasang || 0);
    const feePasangUnit = Math.round(biayaPasang * (persenPasang / 100));
    let feePaketUnit = Number(cfg.nominalPaketDasar || 0);
    if (hargaPaket >= Number(cfg.batasHargaTinggi || 0)) {
        feePaketUnit = Math.round(hargaPaket * (Number(cfg.persenPaketTinggi || 0) / 100));
    } else if (hargaPaket >= Number(cfg.batasHargaMenengah || 0)) {
        feePaketUnit = Number(cfg.nominalPaketMenengah || 0);
    }
    const feePerPsb = feePasangUnit + feePaketUnit;
    const persenBpOver = Math.max(0, Number(cfg.persenBiayaPasangOverTarget ?? 100));
    const overTargetUnitFee = Math.round(biayaPasang * (persenBpOver / 100)) + feePaketUnit;
    const totalFeeFreelance = feePerPsb * psbCount;

    // Hitung Target Komisi Bulanan (%)
    const kelipatan = Math.max(1, Number(cfg.kelipatanTargetPelanggan || 50));
    const targetBaru = clientAktif > 0 ? Math.max(1, Math.ceil(clientAktif / kelipatan)) : 1;

    const flEval = typeof evaluateFreelancePsbTarget === 'function'
        ? evaluateFreelancePsbTarget(psbCount, totalFeeFreelance, {
            targetKomisiBulanan: targetBaru,
            normalUnitFee: feePerPsb,
            overTargetUnitFee
        })
        : { targetFreelance: Math.min(12, targetBaru * 3), kaliTargetFreelance: 3, maxTargetPsbFreelance: 12, withinTargetCount: psbCount, isTargetTembus: false, overTargetCount: 0, bonusOverTarget: 0, komisiPasangFinal: totalFeeFreelance, mode: 'FREELANCE' };

    const rateFull = Math.max(0, Number(cfg.persenKomisiBulananPenuh ?? 5));
    const rateTurun = Math.max(0, Number(cfg.persenKomisiBulananTurun ?? 3));
    const rateBeku = Math.max(0, Number(cfg.persenKomisiBulananBeku ?? 1));
    const minHargaPaket = Number(cfg.minHargaPaketKomisi ?? 111000);
    const batasPutus = Math.max(1, Number(cfg.batasBulanPutus ?? 6));

    // Evaluasi ketentuan putus dini (identik dengan Tab Komisi & getAdminKomisiInfo)
    const syaratGantiFreelance = putusCount > 0 ? (putusCount + 1) : 0;
    const isChurnForfeited = putusCount > 0 && psbCount < syaratGantiFreelance;

    let appliedRate = 0;
    let statusBadge = '';
    if (isChurnForfeited) {
        appliedRate = rateBeku;
        statusBadge = `<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 font-bold">PUTUS DINI — TARIF DASAR (${rateBeku}%)</span>`;
    } else if (isFrozen) {
        appliedRate = rateBeku;
        statusBadge = `<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-400 font-bold">KOMISI BEKU (${rateBeku}%)</span>`;
    } else if (psbCount >= targetBaru) {
        appliedRate = rateFull;
        statusBadge = `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold">KOMISI PENUH (${rateFull}%)</span>`;
    } else {
        appliedRate = rateTurun;
        statusBadge = `<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">KOMISI TURUN (${rateTurun}%)</span>`;
    }

    const modeBadge = flEval.overTargetCount > 0
        ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">OVER-TARGET (+${flEval.overTargetCount} PSB)</span>`
        : '<span class="px-1.5 py-0.5 rounded bg-slate-500/30 text-slate-200 font-bold">MITRA FREELANCE</span>';

    const pkgEligibleKomisi = !(minHargaPaket > 0 && hargaPaket <= minHargaPaket);
    const totalKomisiBulanan = pkgEligibleKomisi ? Math.round(clientLunas * hargaPaket * (appliedRate / 100)) : 0;
    const totalHasil = flEval.komisiPasangFinal + totalKomisiBulanan;

    const hintEl = document.getElementById('calcRuleHint');
    if (hintEl) {
        const targetPsbLine = `Target Over-Target: <b>${psbCount}/${flEval.targetFreelance} PSB</b> (${flEval.kaliTargetFreelance || 3}× Target Bulanan, Maks ${flEval.maxTargetPsbFreelance || 12})<br>`;
        const overLine = flEval.overTargetCount > 0
            ? `<br>Bonus Over-Target: <b class="text-emerald-400">+${flEval.overTargetCount} PSB × ${formatRupiah(overTargetUnitFee)} = ${formatRupiah(flEval.bonusOverTarget)}</b> (${persenBpOver}% BP + Fee Paket)`
            : '';
        const putusLine = isChurnForfeited
            ? `<br><span class="text-rose-400 font-bold">Putus &lt;${batasPutus} Bln (${putusCount}): Tarif Dasar ${rateBeku}% (Pulih jika &ge;${syaratGantiFreelance} PSB)</span>`
            : '';
        const minPkgLine = !pkgEligibleKomisi
            ? `<br><span class="text-rose-400 font-bold">Harga paket &le; ${formatRupiah(minHargaPaket)} &rarr; Komisi Bulanan Rp 0</span>`
            : '';
        hintEl.innerHTML = `${targetPsbLine}Target Komisi Bulanan: <b>${targetBaru} PSB</b> (${clientAktif} client / ${kelipatan})<br>Fee Normal/PSB: <b>${formatRupiah(feePerPsb)}</b> • Fee Over-Target/PSB: <b>${formatRupiah(overTargetUnitFee)}</b>${overLine}${putusLine}${minPkgLine}`;
    }

    const resEl = document.getElementById('calcResultBox');
    if (resEl) {
        const totalLbl = canViewAllExecutive() ? 'TOTAL KOMISI & FEE MITRA' : 'TOTAL JERIH PAYAH';
        const feeBoxLabel = flEval.overTargetCount > 0
            ? `Fee PSB (${flEval.withinTargetCount} Normal + ${flEval.overTargetCount} Over)`
            : `Fee Pasang / PSB (${psbCount}x)`;
        resEl.innerHTML = `
            <div class="flex flex-wrap items-center justify-between gap-1 text-[10px] border-b border-white/10 pb-1.5">
                <span class="text-slate-300 font-bold uppercase">Rincian Simulasi Hasil</span>
                <div class="flex flex-wrap gap-1">${modeBadge} ${statusBadge}</div>
            </div>
            <div class="space-y-1.5">
                <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5">
                    <span class="text-[11px] text-amber-300 font-bold uppercase">${feeBoxLabel}</span>
                    <span class="text-sm font-black">${formatRupiah(flEval.komisiPasangFinal)}</span>
                </div>
                <div class="flex items-center justify-between px-3 py-2 rounded-xl bg-white/5">
                    <span class="text-[11px] text-emerald-300 font-bold uppercase">Komisi Bulanan (${clientLunas}x)</span>
                    <span class="text-sm font-black">${formatRupiah(totalKomisiBulanan)}</span>
                </div>
            </div>
            <div class="flex items-center justify-between pt-2 border-t border-amber-500/30">
                <span class="text-xs font-extrabold text-amber-300 uppercase">${totalLbl}</span>
                <span class="text-lg sm:text-xl font-black text-amber-400">${formatRupiah(totalHasil)}</span>
            </div>
        `;
    }
}

function renderMaster() {
    if (!state.user || !canViewAllExecutive()) return;

    const catBtn = document.getElementById('mBtn-categories');
    let coverBtn = document.getElementById('mBtn-coverareas');
    let komisiBtn = document.getElementById('mBtn-komisi');
    let riwayatBtn = document.getElementById('mBtn-riwayat');
    let waBtn = document.getElementById('mBtn-wainvoice');
    let backupBtn = document.getElementById('mBtn-backup');

    if (catBtn && canViewAllExecutive()) {
        if (!coverBtn) {
            coverBtn = document.createElement('button');
            coverBtn.id = 'mBtn-coverareas';
            coverBtn.className = 'master-btn py-2 px-3 rounded-lg';
            coverBtn.setAttribute('onclick', "switchMasterSub('coverareas')");
            coverBtn.innerHTML = '<i class="fa-solid fa-map-marked-alt mr-1"></i>Cover Area';
            catBtn.parentElement.appendChild(coverBtn);
        }
        if (!komisiBtn) {
            komisiBtn = document.createElement('button');
            komisiBtn.id = 'mBtn-komisi';
            komisiBtn.className = 'master-btn py-2 px-3 rounded-lg';
            komisiBtn.setAttribute('onclick', "switchMasterSub('komisi')");
            komisiBtn.innerHTML = '<i class="fa-solid fa-percent mr-1"></i>Komisi';
            catBtn.parentElement.appendChild(komisiBtn);
        }
        if (!riwayatBtn) {
            riwayatBtn = document.createElement('button');
            riwayatBtn.id = 'mBtn-riwayat';
            riwayatBtn.className = 'master-btn py-2 px-3 rounded-lg';
            riwayatBtn.setAttribute('onclick', "switchMasterSub('riwayat')");
            riwayatBtn.innerHTML = '<i class="fa-solid fa-clock-rotate-left mr-1"></i>Riwayat';
            catBtn.parentElement.appendChild(riwayatBtn);
        }
        if (!waBtn) {
            waBtn = document.createElement('button');
            waBtn.id = 'mBtn-wainvoice';
            waBtn.className = 'master-btn py-2 px-3 rounded-lg';
            waBtn.setAttribute('onclick', "switchMasterSub('wainvoice')");
            waBtn.innerHTML = '<i class="fa-brands fa-whatsapp mr-1"></i>WA & Invoice';
            catBtn.parentElement.appendChild(waBtn);
        }
        if (!backupBtn) {
            backupBtn = document.createElement('button');
            backupBtn.id = 'mBtn-backup';
            backupBtn.className = 'master-btn py-2 px-3 rounded-lg';
            backupBtn.setAttribute('onclick', "switchMasterSub('backup')");
            backupBtn.innerHTML = '<i class="fa-solid fa-database mr-1"></i>Backup';
            catBtn.parentElement.appendChild(backupBtn);
        }
    }

    const adminsBtn = document.getElementById('mBtn-admins');
    if (adminsBtn) adminsBtn.style.display = '';
    if (waBtn) waBtn.style.display = isAdminKantor() ? 'none' : '';
    if (backupBtn) backupBtn.style.display = isAdminKantor() ? 'none' : '';

    if (isAdminKantor() && (activeMasterSub === 'wainvoice' || activeMasterSub === 'backup')) {
        activeMasterSub = 'admins';
    }

    document.querySelectorAll('.master-btn').forEach(b => {
        b.className = 'master-btn py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500';
    });
    const act = document.getElementById(`mBtn-${activeMasterSub}`);
    if (act) act.className = 'master-btn py-2 px-3 rounded-lg gold-gradient text-slate-950 font-extrabold shadow';

    const addBtn = document.getElementById('btnAddMasterItem');
    const expMasterBtn = document.getElementById('btnExportMaster');
    const showAddBtn = isSuper() && !['backup', 'wainvoice', 'komisi', 'riwayat'].includes(activeMasterSub);
    const showExpBtn = isSuper() && !['backup', 'wainvoice', 'komisi'].includes(activeMasterSub);
    if (addBtn) addBtn.style.display = showAddBtn ? 'inline-flex' : 'none';
    if (expMasterBtn) expMasterBtn.classList.toggle('hidden', !showExpBtn);

    const filterBar = document.getElementById('masterFilterBar');
    if (filterBar && lastMasterFilterSub !== activeMasterSub) {
        lastMasterFilterSub = activeMasterSub;
        const resetBtnHtml = `<button onclick="resetMasterFilters()" class="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-xs font-semibold"><i class="fa-solid fa-rotate-left mr-1"></i> Reset</button>`;
        const inputCls = 'px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs';
        const selectCls = 'px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs font-medium';

        if (activeMasterSub === 'admins') {
            filterBar.innerHTML = `
                <select id="mRoleAdmin" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Role</option>
                    <option value="admin">Admin Wilayah</option>
                    <option value="admin_kantor">Admin Kantor</option>
                    <option value="admin_utama">Admin Utama</option>
                    <option value="superadmin">Superadmin</option>
                </select>
                <input id="mSearchAdmin" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari nama / user / wilayah / WA..." class="${inputCls} w-44">${resetBtnHtml}`;
        } else if (activeMasterSub === 'packages') {
            filterBar.innerHTML = `
                <select id="mProvPkg" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Provider</option>
                    ${state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('')}
                </select>
                <input id="mSearchPkg" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari nama paket..." class="${inputCls} w-36">${resetBtnHtml}`;
        } else if (activeMasterSub === 'providers') {
            filterBar.innerHTML = `<input id="mSearchProv" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari nama / WA provider..." class="${inputCls} w-44">${resetBtnHtml}`;
        } else if (activeMasterSub === 'categories') {
            filterBar.innerHTML = `
                <select id="mTypeCat" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Jenis</option>
                    <option value="Pemasukan">Pemasukan</option>
                    <option value="Pengeluaran">Pengeluaran</option>
                </select>
                <input id="mSearchCat" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari nama kategori..." class="${inputCls} w-36">${resetBtnHtml}`;
        } else if (activeMasterSub === 'coverareas') {
            const kecList = Array.from(new Set((state.coverAreas || []).map(a => String(a.kecamatan || '').trim()).filter(Boolean)))
                .sort((a, b) => a.localeCompare(b, 'id'));
            filterBar.innerHTML = `
                <select id="mKecCover" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Kecamatan</option>
                    ${kecList.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('')}
                </select>
                <select id="mProvCover" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Provider</option>
                    ${state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('')}
                </select>
                <select id="mStatusCover" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Status</option>
                    <option value="Aktif">Aktif</option>
                    <option value="Segera Hadir">Segera Hadir</option>
                    <option value="Nonaktif">Nonaktif</option>
                </select>
                <input id="mSearchCover" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari desa / kecamatan..." class="${inputCls} w-40">${resetBtnHtml}`;
        } else if (activeMasterSub === 'riwayat') {
            const jenisList = Array.from(new Set((state.history || []).map(h => h.jenis_aksi).filter(Boolean))).sort();
            filterBar.innerHTML = `
                <select id="mTypeHist" onchange="renderMasterTable()" class="${selectCls}">
                    <option value="ALL">Semua Aksi</option>
                    ${jenisList.map(j => `<option value="${escapeHtml(j)}">${escapeHtml(j)}</option>`).join('')}
                </select>
                <input id="mSearchHist" oninput="debounceCall('master', renderMasterTable)" placeholder="Cari keterangan / admin..." class="${inputCls} w-44">${resetBtnHtml}`;
        } else {
            filterBar.innerHTML = '';
        }
    } else if (filterBar) {
        // Segarkan opsi dropdown dinamis agar provider / jenis aksi baru langsung terbaca tanpa ganti tab
        if (activeMasterSub === 'packages') {
            const provEl = document.getElementById('mProvPkg');
            if (provEl) {
                const prev = provEl.value || 'ALL';
                provEl.innerHTML = '<option value="ALL">Semua Provider</option>' +
                    state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
                if ([...provEl.options].some(o => o.value === prev)) provEl.value = prev;
            }
        } else if (activeMasterSub === 'coverareas') {
            const kecEl = document.getElementById('mKecCover');
            if (kecEl) {
                const prev = kecEl.value || 'ALL';
                const kecList = Array.from(new Set((state.coverAreas || []).map(a => String(a.kecamatan || '').trim()).filter(Boolean)))
                    .sort((a, b) => a.localeCompare(b, 'id'));
                kecEl.innerHTML = '<option value="ALL">Semua Kecamatan</option>' +
                    kecList.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('');
                if ([...kecEl.options].some(o => o.value === prev)) kecEl.value = prev;
            }
            const pcEl = document.getElementById('mProvCover');
            if (pcEl) {
                const prev = pcEl.value || 'ALL';
                pcEl.innerHTML = '<option value="ALL">Semua Provider</option>' +
                    state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
                if ([...pcEl.options].some(o => o.value === prev)) pcEl.value = prev;
            }
        } else if (activeMasterSub === 'riwayat') {
            const histEl = document.getElementById('mTypeHist');
            if (histEl) {
                const prev = histEl.value || 'ALL';
                const jenisList = Array.from(new Set((state.history || []).map(h => h.jenis_aksi).filter(Boolean))).sort();
                histEl.innerHTML = '<option value="ALL">Semua Aksi</option>' +
                    jenisList.map(j => `<option value="${escapeHtml(j)}">${escapeHtml(j)}</option>`).join('');
                if ([...histEl.options].some(o => o.value === prev)) histEl.value = prev;
            }
        }
    }

    renderMasterTable();

    // Muat data non-kritis secara lazy saat sub-tab terkait dibuka
    if (activeMasterSub === 'riwayat' && typeof isHistoryLoaded === 'function' && !isHistoryLoaded() && typeof ensureHistoryLoaded === 'function') {
        ensureHistoryLoaded().then((ok) => {
            if (ok && activeTab === 'master' && activeMasterSub === 'riwayat') {
                renderMaster();
            }
        });
    }
    if (activeMasterSub === 'backup' && typeof isMapsAreaLoaded === 'function' && !isMapsAreaLoaded() && typeof ensureMapsAreaLoaded === 'function') {
        ensureMapsAreaLoaded().then((ok) => {
            if (ok && activeTab === 'master' && activeMasterSub === 'backup') {
                renderMasterTable();
            }
        });
    }
}

// ================= SELECTIVE UNDO DENGAN VALIDASI LOGIKA PROSES =================
function validateUndoSafety(targetEntry, fullStack) {
    const targetIdx = fullStack.findIndex(x => x.id === targetEntry.id);
    const newerEntries = targetIdx > 0 ? fullStack.slice(0, targetIdx) : [];
    const ops = targetEntry.ops || [];

    const deletedInThisUndo = new Set(
        ops.filter(o => o.action === 'delete').map(o => `${o.table}:${o.id}`)
    );
    const upsertedInThisUndo = new Set(
        ops.filter(o => o.action === 'upsert').map(o => `${o.table}:${o.row?.[o.pk || 'id']}`)
    );

    const warnings = [];

    for (const op of ops) {
        const pk = op.pk || 'id';
        const rowId = op.action === 'delete' ? op.id : op.row?.[pk];

        // 1. Jika Undo akan MENGHAPUS pelanggan (batal tambah / batal aktivasi PSB)
        if (op.action === 'delete' && op.table === 'pelanggan') {
            const custPays = getCustomerPayments(rowId).filter(p => !deletedInThisUndo.has(`riwayat_bayar_pelanggan:${p.id}`));
            if (custPays.length > 0) {
                return { ok: false, reason: `Pelanggan ini sudah memiliki ${custPays.length} riwayat pembayaran. Batalkan/hapus pembayarannya terlebih dahulu.` };
            }
            const paidFeeProsp = state.prospek.find(p => p.pelanggan_id === rowId && p.status_fee === 'Sudah Cair' && !upsertedInThisUndo.has(`prospek_psb:${p.id}`));
            if (paidFeeProsp) {
                return { ok: false, reason: `Fee PSB untuk "${paidFeeProsp.nama_calon}" sudah dicairkan. Batalkan aksi Cairkan Fee terlebih dahulu.` };
            }
            const paidProvKomProsp = state.prospek.find(p => p.pelanggan_id === rowId && p.status_komisi_provider === 'Sudah Masuk' && !upsertedInThisUndo.has(`prospek_psb:${p.id}`));
            if (paidProvKomProsp) {
                return { ok: false, reason: `Komisi PSB Provider untuk "${paidProvKomProsp.nama_calon}" sudah dikonfirmasi masuk kas. Batalkan aksi Konfirmasi Komisi Provider terlebih dahulu.` };
            }
        }

        // 2. Jika Undo akan MENGHAPUS pembayaran (batal klik Bayar) yang ternyata sudah masuk SETOR_KANTOR
        if (op.action === 'delete' && op.table === 'riwayat_bayar_pelanggan') {
            const settledLater = newerEntries.find(ne =>
                ne.jenis_aksi === 'SETOR_KANTOR' &&
                (ne.ops || []).some(no => no.table === 'riwayat_bayar_pelanggan' && no.row?.id === rowId)
            );
            if (settledLater) {
                return { ok: false, reason: `Pembayaran ini sudah disetor lewat aksi SETOR_KANTOR (${settledLater.waktu_wib}). Batalkan aksi SETOR_KANTOR tersebut terlebih dahulu.` };
            }
            // Cek langsung status_setor pada data pembayaran (antisipasi jika aksi SETOR_KANTOR sudah tergeser dari antrean Undo)
            const existingPay = (state.payments || []).find(p => p.id === rowId);
            const isDirectSettledInSameUndo = Boolean(existingPay?.transaksi_id && deletedInThisUndo.has(`transaksi:${existingPay.transaksi_id}`));
            const isTitipLunas = String(existingPay?.catatan_plus_minus || '').toLowerCase().includes('lunas dari titip bayar');
            if (
                existingPay &&
                Number(existingPay.nominal || 0) > 0 &&
                typeof isPaymentSettledStatus === 'function' &&
                isPaymentSettledStatus(existingPay.status_setor) &&
                !isDirectSettledInSameUndo &&
                !isTitipLunas
            ) {
                return { ok: false, reason: `Pembayaran periode "${existingPay.periode_bulan || '-'}" sudah berstatus Sudah Setor Kantor. Batalkan transaksi setoran kantornya terlebih dahulu.` };
            }
        }

        // 3. Jika Undo akan MEMULIHKAN pembayaran, pastikan pelanggannya masih ada (atau ikut dipulihkan)
        if (op.action === 'upsert' && op.table === 'riwayat_bayar_pelanggan') {
            const cid = op.row?.pelanggan_id;
            if (cid && !(stateIndex.customers?.has(cid) || state.customers.some(c => c.id === cid)) && !upsertedInThisUndo.has(`pelanggan:${cid}`)) {
                return { ok: false, reason: `Data pelanggan pemilik pembayaran ini sudah terhapus. Pulihkan data pelanggannya terlebih dahulu.` };
            }
        }

        // 4. Jika Undo akan MENGHAPUS data Master yang sudah terpakai
        if (op.action === 'delete' && op.table === 'paket') {
            const used = state.customers.some(c => c.paket_id === rowId) || state.prospek.some(p => p.paket_id === rowId);
            if (used) return { ok: false, reason: 'Paket ini sudah dipakai oleh pelanggan/prospek. Hapus atau ubah paket pelanggan tersebut dulu.' };
        }
        if (op.action === 'delete' && op.table === 'provider') {
            const used = state.packages.some(p => p.provider_id === rowId)
                || state.customers.some(c => c.provider_id === rowId)
                || state.prospek.some(p => p.provider_id === rowId)
                || (state.mapsArea || []).some(m => m.provider_id === rowId);
            if (used) return { ok: false, reason: 'Provider ini sudah memiliki paket/pelanggan/prospek/area Maps. Hapus data terkait terlebih dahulu.' };
        }
        if (op.action === 'delete' && op.table === 'user_admin') {
            const used = state.customers.some(c => c.admin_id === rowId || c.marketing_id === rowId)
                || state.prospek.some(p => p.marketing_id === rowId)
                || (state.mapsArea || []).some(m => m.admin_id === rowId);
            if (used) return { ok: false, reason: 'Admin ini sudah menangani pelanggan/prospek/area Maps. Pindahkan/hapus data terkait terlebih dahulu.' };
        }

        // 5. Deteksi apakah ada aksi lebih baru yang mengubah baris data yang sama
        const newerTouch = newerEntries.find(ne =>
            (ne.ops || []).some(no => {
                const nPk = no.pk || 'id';
                const nId = no.action === 'delete' ? no.id : no.row?.[nPk];
                return no.table === op.table && nId === rowId;
            })
        );
        if (newerTouch) {
            warnings.push(`Aksi lebih baru [${newerTouch.jenis_aksi}] (${newerTouch.waktu_wib}) juga mengubah data yang sama.`);
        }
    }

    return { ok: true, warnings: Array.from(new Set(warnings)) };
}

async function undoActionById(entryId = null) {
    if (!isSuper()) {
        showToast('Fitur batalkan aksi hanya untuk Superadmin!', true);
        return;
    }

    const stack = Array.isArray(state.undoStack) ? state.undoStack : [];
    const target = entryId ? stack.find(x => x.id === entryId) : stack[0];
    if (!target) {
        renderMasterTable();
        showToast('Aksi tersebut sudah tidak tersedia di antrean Undo.', true);
        return;
    }

    if (typeof isMapsAreaLoaded === 'function' && !isMapsAreaLoaded() && typeof ensureMapsAreaLoaded === 'function') {
        await ensureMapsAreaLoaded();
    }
    const check = validateUndoSafety(target, stack);
    if (!check.ok) {
        showToast(`Undo diblokir demi keamanan data: ${check.reason}`, true);
        return;
    }

    const warnTxt = check.warnings.length > 0
        ? ` PERHATIAN: ${check.warnings.join(' ')}`
        : '';

    askConfirm(
        'Batalkan Aksi Terpilih (Undo Tersinkron)',
        `Batalkan aksi "${target.jenis_aksi}" (${target.waktu_wib}) oleh ${target.nama_admin}: "${target.keterangan}"? Semua data terkait akan dikembalikan & direkonsiliasi.${warnTxt}`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshStack = Array.isArray(state.undoStack) ? state.undoStack : [];
            const freshTarget = freshStack.find(x => x.id === target.id);
            if (!freshTarget) {
                renderAll();
                showToast('Aksi tersebut sudah dibatalkan oleh admin lain.', true);
                return;
            }

            if (typeof isMapsAreaLoaded === 'function' && !isMapsAreaLoaded() && typeof ensureMapsAreaLoaded === 'function') {
                await ensureMapsAreaLoaded();
            }
            const freshCheck = validateUndoSafety(freshTarget, freshStack);
            if (!freshCheck.ok) {
                renderAll();
                showToast(`Undo diblokir: ${freshCheck.reason}`, true);
                return;
            }

            try {
                const touchedCustIds = new Set(freshTarget.reconcileCustomers || []);
                let needReconcileBalances = Boolean(freshTarget.reconcileBalances);
                const ops = freshTarget.ops || [];

                for (const op of ops) {
                    if (op.table === 'riwayat_bayar_pelanggan') {
                        needReconcileBalances = true;
                        if (op.row?.pelanggan_id) touchedCustIds.add(op.row.pelanggan_id);
                        if (op.action === 'delete') {
                            const existingPay = state.payments.find(p => p.id === op.id);
                            if (existingPay?.pelanggan_id) touchedCustIds.add(existingPay.pelanggan_id);
                        }
                    }
                }

                // 1. Prioritaskan eksekusi atomik di server via RPC PostgreSQL
                let executedAtomically = false;
                const { data: rpcRes, error: rpcErr } = await supabaseClient.rpc('agm_execute_undo_ops', {
                    p_ops: ops
                });

                if (!rpcErr) {
                    if (rpcRes && rpcRes.ok === false) {
                        throw new Error(rpcRes.message || 'Eksekusi atomik Undo ditolak oleh server.');
                    }
                    executedAtomically = true;
                } else if (typeof isRpcMissingError !== 'function' || !isRpcMissingError(rpcErr)) {
                    throw rpcErr;
                }

                // 2. Fallback client-side dengan compensating rollback jika RPC belum dipasang di Supabase
                if (!executedAtomically) {
                    const rollbackOps = [];
                    try {
                        for (const op of ops) {
                            const pk = op.pk || 'id';
                            const targetId = op.action === 'delete' ? op.id : op.row?.[pk];
                            let prevRow = null;
                            if (targetId !== undefined && targetId !== null && targetId !== '') {
                                const { data: existingRow } = await supabaseClient
                                    .from(op.table)
                                    .select('*')
                                    .eq(pk, targetId)
                                    .maybeSingle();
                                prevRow = existingRow || null;
                            }

                            if (op.action === 'delete') {
                                const { error } = await supabaseClient.from(op.table).delete().eq(pk, op.id);
                                if (error) throw error;
                                if (prevRow) rollbackOps.push({ action: 'upsert', table: op.table, pk, row: prevRow });
                            } else if (op.action === 'upsert') {
                                if (op.table === 'user_admin') {
                                    const exists = Boolean(prevRow);
                                    if (exists) {
                                        const { id: admId, pin: admPin, ...patch } = op.row || {};
                                        if (admPin) patch.pin = admPin;
                                        const { error } = await supabaseClient.from('user_admin').update(patch).eq('id', admId);
                                        if (error) throw error;
                                        rollbackOps.push({ action: 'upsert', table: 'user_admin', pk: 'id', row: prevRow });
                                    } else {
                                        const insertRow = { ...(op.row || {}) };
                                        if (!insertRow.pin) insertRow.pin = '1234';
                                        const { error } = await supabaseClient.from('user_admin').insert(insertRow);
                                        if (error) throw error;
                                        rollbackOps.push({ action: 'delete', table: 'user_admin', pk: 'id', id: insertRow.id });
                                    }
                                } else {
                                    const { error } = await supabaseClient.from(op.table).upsert(op.row, { onConflict: pk });
                                    if (error) throw error;
                                    if (prevRow) rollbackOps.push({ action: 'upsert', table: op.table, pk, row: prevRow });
                                    else if (targetId) rollbackOps.push({ action: 'delete', table: op.table, pk, id: targetId });
                                }
                            }
                        }
                    } catch (stepErr) {
                        // Kembalikan operasi yang sempat berhasil dalam urutan terbalik agar data tidak setengah ter-undo
                        for (let i = rollbackOps.length - 1; i >= 0; i--) {
                            const rb = rollbackOps[i];
                            try {
                                if (rb.action === 'delete') {
                                    await supabaseClient.from(rb.table).delete().eq(rb.pk || 'id', rb.id);
                                } else if (rb.action === 'upsert') {
                                    await supabaseClient.from(rb.table).upsert(rb.row, { onConflict: rb.pk || 'id' });
                                }
                            } catch (rbErr) {
                                console.error('Rollback Undo Error:', rbErr);
                            }
                        }
                        throw stepErr;
                    }
                }

                await loadAllSupabaseData(false);

                for (const cid of touchedCustIds) {
                    if (stateIndex.customers?.has(cid) || state.customers.some(c => c.id === cid)) {
                        await reconcileCustomerStateInDB(cid);
                    }
                }
                if (needReconcileBalances) {
                    await reconcileAllAdminBalancesInDB(false);
                }

                const latestStack = typeof fetchLatestUndoStackFromDB === 'function'
                    ? await fetchLatestUndoStackFromDB()
                    : freshStack;
                const nextStack = latestStack.filter(x => x.id !== freshTarget.id);
                await saveUndoStackToDB(nextStack);
                await logAudit('BATALKAN_AKSI', freshTarget.tabel || 'SISTEM', `Undo [${freshTarget.jenis_aksi}]: ${freshTarget.keterangan}`);

                renderAll();
                showToast(`Aksi "${freshTarget.jenis_aksi}" berhasil dibatalkan & seluruh data tersinkron!`);
            } catch (err) {
                console.error('Undo Error:', err);
                showToast('Gagal membatalkan aksi (perubahan dikembalikan): ' + (err.message || err), true);
            }
        }
    );
}

async function clearAllHistory() {
    if (!isRealSuper()) {
        showToast('Fitur bersihkan riwayat hanya untuk Superadmin utama!', true);
        return;
    }

    if (typeof isHistoryLoaded === 'function' && !isHistoryLoaded() && typeof ensureHistoryLoaded === 'function') {
        await ensureHistoryLoaded();
    }
    const totalHist = (state.history || []).length;
    const totalUndo = (state.undoStack || []).length;
    if (totalHist === 0 && totalUndo === 0) {
        renderMasterTable();
        showToast('Riwayat aktivitas sudah kosong.');
        return;
    }

    askConfirm(
        'Bersihkan Semua Riwayat',
        `Hapus seluruh catatan riwayat aktivitas (${totalHist} log) dan kosongkan antrean Undo (${totalUndo} aksi)? Data pelanggan, pembayaran, dan pembukuan tidak akan terhapus.`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            try {
                const oldStack = typeof fetchLatestUndoStackFromDB === 'function'
                    ? await fetchLatestUndoStackFromDB()
                    : (Array.isArray(state.undoStack) ? state.undoStack : []);
                const { error } = await supabaseClient
                    .from('riwayat')
                    .delete()
                    .neq('id', '');
                if (error) throw error;

                await saveUndoStackToDB([], oldStack);
                await loadAllSupabaseData(false);
                renderAll();
                showToast('Seluruh riwayat aktivitas & antrean Undo berhasil dibersihkan!');
            } catch (err) {
                console.error('Clear History Error:', err);
                showToast('Gagal membersihkan riwayat: ' + (err.message || err), true);
            }
        }
    );
}

function renderMasterTable() {
    if (!state.user || !canViewAllExecutive()) return;
    const box = document.getElementById('masterContentBox');
    const title = document.getElementById('masterSectionTitle');
    if (!box || !title) return;

    const canEdit = isSuper();

    if (activeMasterSub === 'riwayat') {
        title.textContent = canEdit
            ? 'Master Riwayat Aktivitas & Pembatalan Aksi (Undo Bebas Pilih)'
            : 'Master Riwayat Aktivitas (Mode Pantau / Read-Only)';
        if (typeof isHistoryLoaded === 'function' && !isHistoryLoaded()) {
            box.innerHTML = `<div class="p-6 text-center text-xs text-slate-400"><i class="fa-solid fa-circle-notch fa-spin text-amber-500 mr-1"></i>Memuat riwayat aktivitas...</div>`;
            return;
        }
        const tF = document.getElementById('mTypeHist')?.value || 'ALL';
        const q = (document.getElementById('mSearchHist')?.value || '').toLowerCase();
        const list = (state.history || []).filter(h =>
            (tF === 'ALL' || h.jenis_aksi === tF) &&
            (!q || String(h.keterangan || '').toLowerCase().includes(q) || String(h.nama_admin || '').toLowerCase().includes(q) || String(h.tabel || '').toLowerCase().includes(q) || String(h.jenis_aksi || '').toLowerCase().includes(q))
        );
        filteredExportData.master = list;

        const stack = Array.isArray(state.undoStack) ? state.undoStack : [];
        const latestUndo = stack[0] || null;
        const undoIdSet = new Set(stack.map(s => s.id));

        const undoBannerHtml = !canEdit ? `
            <div class="p-3 bg-slate-100 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div class="text-slate-500 dark:text-slate-300">
                    <i class="fa-solid fa-eye text-amber-500 mr-1"></i><b>Mode Pantau (Read-Only):</b> Menampilkan ${list.length} catatan riwayat aktivitas. Pembatalan aksi (Undo) dan pembersihan riwayat khusus Superadmin.
                </div>
            </div>
        ` : latestUndo ? `
            <div class="p-3 bg-rose-500/10 border-b border-rose-500/30 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div class="space-y-0.5 min-w-0 flex-1">
                    <div class="font-extrabold text-rose-500 uppercase text-[11px]">
                        <i class="fa-solid fa-rotate-left mr-1"></i>${stack.length} Aksi Siap Dibatalkan (Pilih baris mana saja di tabel bawah)
                    </div>
                    <div class="font-bold text-slate-800 dark:text-slate-100">
                        Terbaru: [${escapeHtml(latestUndo.jenis_aksi)}] ${escapeHtml(latestUndo.keterangan)}
                    </div>
                    <div class="text-[10px] text-slate-500 dark:text-slate-400">
                        ${escapeHtml(latestUndo.waktu_wib)} &bull; Oleh: <b>${escapeHtml(latestUndo.nama_admin)}</b>
                    </div>
                </div>
                ${isRealSuper() ? `
                <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button onclick="clearAllHistory()" class="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-extrabold text-xs">
                        <i class="fa-solid fa-trash-can mr-1"></i> Bersihkan Riwayat
                    </button>
                </div>` : ''}
            </div>
        ` : `
            <div class="p-3 bg-slate-100 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div class="text-slate-500 dark:text-slate-400 min-w-0 flex-1">
                    <i class="fa-solid fa-circle-info text-amber-500 mr-1"></i>Belum ada aksi di antrean Undo. Lakukan aksi (Bayar, Edit, Hapus, Setor, PSB, Master, Maps), maka tombol Batalkan akan muncul di setiap baris riwayatnya.
                </div>
                ${isRealSuper() ? `
                <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button onclick="clearAllHistory()" class="px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 font-extrabold text-xs">
                        <i class="fa-solid fa-trash-can mr-1"></i> Bersihkan Riwayat
                    </button>
                </div>` : ''}
            </div>
        `;

        const filterSig = [tF, q].join('|');
        const limit = typeof getTableLimit === 'function' ? getTableLimit('master_riwayat', filterSig) : list.length;
        const visibleList = list.slice(0, limit);

        const rowsHtml = visibleList.length ? visibleList.map(h => {
            const isLatestUndo = canEdit && latestUndo && latestUndo.id === h.id;
            const isUndoRecord = h.jenis_aksi === 'BATALKAN_AKSI';
            const inStack = undoIdSet.has(h.id);
            const badgeCls = isUndoRecord
                ? 'bg-rose-500/15 text-rose-500'
                : isLatestUndo
                ? 'bg-amber-500/20 text-amber-500'
                : 'bg-blue-500/15 text-blue-400';

            return `
            <tr class="${isLatestUndo ? 'bg-amber-500/[0.06]' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}">
                <td class="p-2.5 text-[11px] font-semibold">${escapeHtml(h.waktu_wib || '-')}</td>
                <td class="p-2.5">
                    <span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}">${escapeHtml(h.jenis_aksi || '-')}</span>
                    <div class="font-bold mt-0.5 text-slate-900 dark:text-white">${escapeHtml(h.nama_admin || '-')}</div>
                    <div class="text-[10px] text-slate-400">${escapeHtml(h.tabel || '-')}</div>
                </td>
                <td class="p-2.5 text-slate-700 dark:text-slate-200">${escapeHtml(h.keterangan || '-')}</td>
                <td class="p-2.5 text-center">
                    ${canEdit && inStack ? `
                        <button onclick="undoActionById('${h.id}')" class="px-2.5 py-1 rounded-lg ${isLatestUndo ? 'bg-rose-600 hover:bg-rose-500' : 'bg-amber-600 hover:bg-amber-500'} text-white font-bold text-[10px] shadow" title="Batalkan aksi ini">
                            <i class="fa-solid fa-rotate-left"></i> Batalkan
                        </button>
                    ` : isUndoRecord ? `
                        <span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 text-[10px] font-bold">Hasil Undo</span>
                    ` : `<span class="text-[10px] text-slate-400">${canEdit ? '-' : 'Read-Only'}</span>`}
                </td>
            </tr>`;
        }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('master_riwayat', list.length, visibleList.length, 4, 'renderMasterTable') : '')
            : `<tr><td colspan="4" class="p-6 text-center text-slate-400">Belum ada catatan riwayat pada filter ini.</td></tr>`;

        box.innerHTML = `
            ${undoBannerHtml}
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[20%]">Waktu WIB</th>
                        <th class="p-2.5 w-[24%]">Aksi & Admin</th>
                        <th class="p-2.5 w-[38%]">Keterangan</th>
                        <th class="p-2.5 w-[18%] text-center">${canEdit ? 'Aksi Undo' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${rowsHtml}</tbody>
            </table>`;
        return;
    }

    if (activeMasterSub === 'komisi') {
        filteredExportData.master = [];
        const cfg = getKomisiConfig();
        const periodCode = getCurrentPeriodCode();
        const curPeriod = getCurrentPeriodLabel();
        const minBayar = Math.max(1, Number(cfg.minKaliBayarKomisi ?? 2));
        title.textContent = canEdit
            ? 'Master Rumus Fee Pasang (PSB) & Komisi Bulanan'
            : 'Master Rumus Fee Pasang (PSB) & Komisi Bulanan (Read-Only)';

        const eligibleAdmins = state.admins.filter(a => !isNoFeeRole(a.id));
        const batasPutusDini = Number(cfg.batasBulanPutus ?? 6);
        const adminStatusRows = eligibleAdmins.length ? eligibleAdmins.map(adm => {
            const info = getAdminKomisiInfo(adm, periodCode);
            const badgeHtml = info.isChurnForfeited
                ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold text-[10px]"><i class="fa-solid fa-circle-exclamation mr-1"></i>Tarif Dasar ${info.appliedRate}% (Putus &lt;${batasPutusDini} Bln • Butuh ${info.syaratGantiFreelance} Baru)</span>`
                : info.isFrozen
                ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold text-[10px]"><i class="fa-solid fa-snowflake mr-1"></i>Dibekukan (0 Baru ${info.zeroStreak} Bln)</span>`
                : info.rateStatus === 'PENUH'
                ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold text-[10px]">Penuh (${info.appliedRate}%)</span>`
                : `<span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold text-[10px]">Belum Target (${info.appliedRate}%)</span>`;

            return `
                <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td class="p-2.5">
                        <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(adm.nama_lengkap)}</div>
                        <div class="text-[10px] text-slate-400 uppercase">${escapeHtml(adm.role)} • ${escapeHtml(adm.wilayah || '-')}</div>
                    </td>
                    <td class="p-2.5">
                        <div class="font-bold">${info.totalAktifAll} Client Aktif</div>
                        <div class="text-[10px] text-slate-400">Lunas &ge;${minBayar}x: <b>${info.eligibleCount}</b></div>
                    </td>
                    <td class="p-2.5">
                        <div class="font-bold ${info.newThisMonth >= info.targetBaru ? 'text-emerald-500' : 'text-amber-500'}">${info.newThisMonth} / ${info.targetBaru} Baru</div>
                        <div class="mt-0.5">${badgeHtml}</div>
                    </td>
                    <td class="p-2.5">
                        <div class="font-extrabold ${info.isFrozen && info.appliedRate <= 0 ? 'text-rose-500' : 'text-teal-500'}">${info.isFrozen && info.appliedRate <= 0 ? 'Rp 0 (Beku)' : formatRupiah(info.sisaKomisi)}</div>
                        ${info.paidKomisi > 0 ? `<div class="text-[10px] text-slate-400">Sudah cair: ${formatRupiah(info.paidKomisi)}</div>` : ''}
                    </td>
                </tr>`;
        }).join('') : `<tr><td colspan="4" class="p-5 text-center text-slate-400">Belum ada mitra / agen wilayah.</td></tr>`;

        box.innerHTML = `
            <div class="p-4 space-y-4 text-xs">
                <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30">
                    <div>
                        <div class="font-extrabold text-sm text-amber-500"><i class="fa-solid fa-sliders mr-1.5"></i>Pengaturan Rumus Aktif (Mitra Freelance)</div>
                        <div class="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5">
                            ${canEdit
                                ? 'Klik tombol di samping untuk mengubah persentase, nominal, target kelipatan, atau aturan beku.'
                                : 'Mode Pantau (Read-Only): Perubahan rumus komisi & fee PSB hanya dapat dilakukan oleh Superadmin.'}
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button onclick="openKomisiRulesModal()" class="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-extrabold shadow">
                            <i class="fa-solid fa-book-open mr-1"></i> Peraturan Lengkap
                        </button>
                        <button onclick="openKomisiCalculatorModal()" class="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold shadow">
                            <i class="fa-solid fa-calculator mr-1"></i> Kalkulator Simulasi
                        </button>
                        ${canEdit ? `
                            <button onclick="resetKomisiConfigDefault()" class="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-bold">
                                <i class="fa-solid fa-rotate-left mr-1"></i> Reset Default
                            </button>
                            <button onclick="openKomisiConfigModal()" class="px-4 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">
                                <i class="fa-solid fa-pen-to-square mr-1"></i> Ubah Rumus Komisi
                            </button>
                        ` : `<span class="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-bold text-[11px] flex items-center">Read-Only</span>`}
                    </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div class="font-extrabold text-amber-500 uppercase text-[11px]"><i class="fa-solid fa-plug-circle-plus mr-1"></i>1. Rumus Fee Pasang Baru (PSB)</div>
                        <div class="flex justify-between"><span class="text-slate-400">Fee Biaya Pasang Normal:</span><b>${cfg.persenBiayaPasang}% dari Biaya Pasang</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Paket &ge; ${formatRupiah(cfg.batasHargaTinggi)}:</span><b>${cfg.persenPaketTinggi}% Harga Paket</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Paket &ge; ${formatRupiah(cfg.batasHargaMenengah)}:</span><b>${formatRupiah(cfg.nominalPaketMenengah)}</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Paket Lainnya (Dasar):</span><b>${formatRupiah(cfg.nominalPaketDasar)}</b></div>
                    </div>

                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div class="font-extrabold text-sky-500 uppercase text-[11px]"><i class="fa-solid fa-bolt mr-1"></i>2. Target &amp; Bonus Over-Target</div>
                        <div class="flex justify-between"><span class="text-slate-400">Skema Aktif:</span><b class="text-sky-500">100% Mitra Freelance</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Target Over-Target:</span><b>${Number(cfg.kaliTargetFreelance ?? 3)}&times; Target Bulanan</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Batas Maks Target:</span><b>Maks ${Number(cfg.maxTargetPsbFreelance ?? 12)} PSB / Bulan</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Bonus PSB di Atas Target:</span><b class="text-emerald-500">${cfg.persenBiayaPasangOverTarget ?? 100}% BP + Fee Paket</b></div>
                    </div>

                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div class="font-extrabold text-emerald-500 uppercase text-[11px]"><i class="fa-solid fa-award mr-1"></i>3. Rumus Komisi Bulanan</div>
                        <div class="flex justify-between"><span class="text-slate-400">Tarif Penuh (Tercapai):</span><b class="text-emerald-500">${Number(cfg.persenKomisiBulananPenuh ?? 5)}% Harga Paket</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Tarif Belum Target / 0 Baru:</span><b class="text-amber-500">${Number(cfg.persenKomisiBulananTurun ?? 3)}% Harga Paket</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Tarif Dasar / Beku:</span><b class="text-rose-500">${Number(cfg.persenKomisiBulananBeku ?? 1)}%</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Target Client Baru:</span><b>1 Baru / Kelipatan ${cfg.kelipatanTargetPelanggan ?? 50} Client</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Aturan Beku &amp; Syarat:</span><b class="text-rose-500">Beku ${cfg.batasBulanBeku ?? 2} Bln 0 Baru • Bayar &ge;${minBayar}x</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Paket &le; ${formatRupiah(cfg.minHargaPaketKomisi ?? 111000)}:</span><b class="text-rose-500">Komisi Bulanan Rp 0</b></div>
                    </div>

                    <div class="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
                        <div class="font-extrabold text-rose-500 uppercase text-[11px]"><i class="fa-solid fa-triangle-exclamation mr-1"></i>4. Ketentuan Putus Dini</div>
                        <div class="flex justify-between"><span class="text-slate-400">Batas Masa Langganan:</span><b class="text-rose-500">&lt; ${Number(cfg.batasBulanPutus ?? 6)} Bulan</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Penyesuaian Komisi:</span><b class="text-rose-500">Tarif Dasar (${Number(cfg.persenKomisiBulananBeku ?? 1)}%)</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Syarat Pulih Penuh:</span><b>Baru &ge; (Putus Dini + 1)</b></div>
                        <div class="flex justify-between"><span class="text-slate-400">Opsi Toleransi:</span><b class="text-amber-500">Khusus Superadmin (${Number(cfg.persenKomisiBulananPenuh ?? 5)}%)</b></div>
                    </div>
                </div>

                <div class="space-y-1.5">
                    <div class="font-extrabold text-[11px] uppercase text-slate-500 dark:text-slate-400">
                        <i class="fa-solid fa-users-gear text-amber-500 mr-1"></i>Status Target &amp; Komisi Bulanan Mitra (${escapeHtml(curPeriod)})
                    </div>
                    <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                        <table class="table-fit text-left text-xs">
                            <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                                <tr>
                                    <th class="p-2.5 w-[26%]">Mitra / Sales</th>
                                    <th class="p-2.5 w-[24%]">Pelanggan &amp; Eligible</th>
                                    <th class="p-2.5 w-[28%]">Target Baru &amp; Status</th>
                                    <th class="p-2.5 w-[22%]">Sisa Komisi</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${adminStatusRows}</tbody>
                        </table>
                    </div>
                </div>
            </div>`;
        return;
    }
	
	if (activeMasterSub === 'wainvoice') {
        filteredExportData.master = [];
        const cfg = state.settings;
        const roAttr = canEdit ? '' : 'readonly';
        const disAttr = canEdit ? '' : 'disabled';
        const roCls = canEdit ? '' : ' opacity-75 cursor-not-allowed';
        title.textContent = canEdit
            ? 'Pengaturan Template Chat WA, Fonnte & Custom Struk E-Invoice'
            : 'Template Chat WA & Struk E-Invoice (Read-Only)';

        const fonnteSectionHtml = canEdit ? `
            <div class="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
                <div class="font-bold text-emerald-500 uppercase text-[11px]">
                    <i class="fa-solid fa-robot mr-1"></i>Auto-WA Gateway (Fonnte) — Khusus Superadmin
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Endpoint API</label>
                        <input id="setWaEndpoint" value="${escapeHtml(cfg.waEndpoint || 'https://api.fonnte.com/send')}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono">
                    </div>
                    <div>
                        <div class="flex items-center justify-between mb-1">
                            <label class="font-bold text-slate-400 text-[10px] uppercase">Token API Fonnte</label>
                            <button type="button" onclick="toggleWaTokenVisibility()" class="text-[10px] font-bold text-amber-500 hover:underline cursor-pointer">
                                <i id="waTokenEyeIcon" class="fa-solid fa-eye mr-1"></i><span id="waTokenEyeText">Lihat</span>
                            </button>
                        </div>
                        <input id="setWaToken" type="password" value="${escapeHtml(cfg.waToken || '')}" placeholder="Tempel Token Fonnte..." class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kirim Struk Otomatis Saat Bayar</label>
                        <select id="setAutoReceipt" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                            <option value="false" ${!cfg.autoSendReceiptOnPay ? 'selected' : ''}>Nonaktif (Kirim Manual)</option>
                            <option value="true" ${cfg.autoSendReceiptOnPay ? 'selected' : ''}>Aktif (Otomatis Kirim WA)</option>
                        </select>
                    </div>
                </div>
            </div>
        ` : '';

        box.innerHTML = `
            <div class="p-4 space-y-4 text-xs">
                ${!canEdit ? `
                    <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-300">
                        <i class="fa-solid fa-eye text-amber-500 mr-1"></i><b>Mode Pantau (Read-Only):</b> Anda dapat melihat template &amp; preview struk E-Invoice. Perubahan pengaturan dan konfigurasi Auto-WA Gateway khusus Superadmin.
                    </div>
                ` : ''}
                <div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] space-y-1.5">
                    <div class="text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300"><i class="fa-solid fa-copy mr-1"></i>Variabel Otomatis (Klik untuk salin):</div>
                    <div class="flex flex-wrap gap-1 font-mono">
                        ${['{nama}', '{provider}', '{paket}', '{nominal}', '{nominal_awal}', '{nominal_bulanan}', '{bulan_depan}', '{tgl_tagih}', '{periode}', '{tgl_bayar}', '{admin}', '{alamat}', '{no_invoice}', '{link_invoice}', '{perusahaan}', '{rekening}', '{footer}'].map(v =>
                            `<button type="button" onclick="copyWaVarChip('${v}')" class="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold cursor-pointer transition" title="Klik untuk menyalin ${v}">${v}</button>`
                        ).join('')}
                    </div>
                </div>
                <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
                    <div>
                        <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1"><i class="fa-solid fa-user-plus text-sky-500 mr-1"></i>Template WA Pelanggan Baru</label>
                        <textarea id="setTplNewCust" rows="9" ${roAttr} class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 leading-relaxed${roCls}">${escapeHtml(cfg.tplNewCustChat || DEFAULT_WA_CONFIG.tplNewCustChat)}</textarea>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1"><i class="fa-solid fa-bell text-amber-500 mr-1"></i>Template WA Penagihan</label>
                        <textarea id="setTplBill" rows="9" ${roAttr} class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 leading-relaxed${roCls}">${escapeHtml(cfg.tplBillChat)}</textarea>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-500 dark:text-slate-300 text-[10px] uppercase mb-1"><i class="fa-solid fa-receipt text-emerald-500 mr-1"></i>Template WA Bukti Bayar Lunas</label>
                        <textarea id="setTplPaid" rows="9" ${roAttr} class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 leading-relaxed${roCls}">${escapeHtml(cfg.tplPaidChat)}</textarea>
                    </div>
                </div>
                <div class="border-t border-slate-200 dark:border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Perusahaan</label><input id="setInvCompany" ${roAttr} value="${escapeHtml(cfg.invCompany)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold${roCls}"></div>
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Tagline Layanan</label><input id="setInvTagline" ${roAttr} value="${escapeHtml(cfg.invTagline)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700${roCls}"></div>
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Prefix No. Invoice</label><input id="setInvPrefix" ${roAttr} value="${escapeHtml(cfg.invPrefix)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono${roCls}"></div>
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Label Provider di Struk</label><input id="setInvProviderLabel" ${roAttr} value="${escapeHtml(cfg.invProviderLabel || 'Provider')}" placeholder="Provider" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold${roCls}"></div>
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Alamat & Kontak Kantor</label><input id="setInvAddress" ${roAttr} value="${escapeHtml(cfg.invAddress)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700${roCls}"></div>
                    <div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Info Rekening Pembayaran</label><input id="setInvBank" ${roAttr} value="${escapeHtml(cfg.invBank)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700${roCls}"></div>
                    <div class="sm:col-span-2 lg:col-span-3"><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Footer / Ucapan Struk</label><input id="setInvFooter" ${roAttr} value="${escapeHtml(cfg.invFooter)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700${roCls}"></div>
                </div>
                ${fonnteSectionHtml}
                <div class="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    ${canEdit ? `
                        <button onclick="resetWaTemplateDefault()" class="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-bold" title="Isi ulang Template Tagihan & Lunas sesuai format E-Invoice terbaru">
                            <i class="fa-solid fa-rotate-left mr-1"></i> Reset Template WA
                        </button>
                    ` : `<span class="text-[11px] text-slate-400 font-semibold">Preview tersedia untuk mode Read-Only</span>`}
                    <div class="flex flex-wrap gap-2">
                        ${canEdit ? `<button onclick="testSendFonnteFromSettings()" class="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow"><i class="fa-solid fa-paper-plane mr-1"></i> Tes WA</button>` : ''}
                        <button onclick="previewInvoiceFromSettings('BILL_NEW')" class="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold shadow"><i class="fa-solid fa-user-plus mr-1"></i> Preview Awal</button>
                        <button onclick="previewInvoiceFromSettings('BILL')" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold shadow"><i class="fa-solid fa-file-invoice mr-1"></i> Preview Tagihan</button>
                        <button onclick="previewInvoiceFromSettings('PAID')" class="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold shadow"><i class="fa-solid fa-receipt mr-1"></i> Preview Lunas</button>
                        ${canEdit ? `<button onclick="saveWaInvoiceConfigToSupabase()" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow"><i class="fa-solid fa-floppy-disk mr-1"></i> Simpan Pengaturan</button>` : ''}
                    </div>
                </div>
            </div>`;
        return;
    }
	
	if (activeMasterSub === 'backup') {
        filteredExportData.master = [];
        title.textContent = canEdit ? 'Backup & Restore JSON Database' : 'Backup & Restore JSON Database (Khusus Superadmin)';
        if (!canEdit) {
            box.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Fitur Backup &amp; Restore JSON hanya tersedia untuk Superadmin.</div>`;
            return;
        }
        const lastBackupAt = localStorage.getItem('AGM_LAST_BACKUP_AT') || '';
        const tblStats = [
            { l: 'Pelanggan', c: (state.customers || []).length, ic: 'fa-users', clr: 'text-amber-500' },
            { l: 'Transaksi Kas', c: (state.transactions || []).length, ic: 'fa-wallet', clr: 'text-emerald-500' },
            { l: 'Riwayat Bayar', c: (state.payments || []).length, ic: 'fa-receipt', clr: 'text-blue-500' },
            { l: 'Prospek PSB', c: (state.prospek || []).length, ic: 'fa-bullhorn', clr: 'text-purple-500' },
            { l: 'User & Agen', c: (state.admins || []).length, ic: 'fa-users-gear', clr: 'text-sky-500' },
            { l: 'Paket WiFi', c: (state.packages || []).length, ic: 'fa-wifi', clr: 'text-cyan-500' },
            { l: 'Provider', c: (state.providers || []).length, ic: 'fa-tower-broadcast', clr: 'text-teal-500' },
            { l: 'Area Maps', c: (state.mapsArea || []).length, ic: 'fa-map-location-dot', clr: 'text-rose-500' }
        ];
        const totalAllRows = tblStats.reduce((s, x) => s + x.c, 0);
        box.innerHTML = `
            <div class="p-4 space-y-4 text-xs">
                <div class="flex flex-wrap gap-3 items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                    <div>
                        <div class="font-bold text-sm">Backup Lengkap Seluruh Tabel Supabase (${totalAllRows} Baris Termuat)</div>
                        <div class="text-slate-400 mt-0.5">
                            ${lastBackupAt
                                ? `<i class="fa-solid fa-circle-check text-emerald-500 mr-1"></i>Backup terakhir di perangkat ini: <b class="text-slate-600 dark:text-slate-200">${escapeHtml(lastBackupAt)}</b>`
                                : `<i class="fa-solid fa-clock text-amber-500 mr-1"></i>Belum pernah mengunduh backup di perangkat ini.`}
                        </div>
                        <div class="text-[11px] text-slate-400 mt-1">
                            <i class="fa-solid fa-shield-halved text-emerald-500 mr-1"></i>Unduh JSON mengambil <b>100% seluruh 11 tabel</b> langsung dari Supabase (termasuk transaksi &amp; bayar &gt;14 bulan, pengaturan rumus komisi, area maps, dan log riwayat).
                        </div>
                    </div>
                    <div class="flex flex-wrap gap-2">
                        <button onclick="downloadBackupJSON()" class="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold shadow"><i class="fa-solid fa-download mr-1"></i> Unduh JSON</button>
                        <label class="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/25 border border-amber-500/30 text-amber-600 dark:text-amber-300 font-bold cursor-pointer"><i class="fa-solid fa-upload mr-1"></i> Restore JSON <input type="file" accept=".json" onchange="restoreBackupJSON(this)" class="hidden"></label>
                    </div>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    ${tblStats.map(t => `
                        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                            <div>
                                <div class="text-[10px] font-bold uppercase text-slate-400">${t.l}</div>
                                <div class="text-base font-black mt-0.5">${t.c}</div>
                            </div>
                            <i class="fa-solid ${t.ic} text-lg ${t.clr} opacity-75"></i>
                        </div>
                    `).join('')}
                </div>
            </div>`;
        return;
    }

    if (activeMasterSub === 'admins') {
        title.textContent = canEdit
            ? 'Master User & Agen (Admin, Admin Kantor, Admin Utama, Superadmin)'
            : 'Master User & Agen (Mode Pantau / Read-Only)';
        const roleF = document.getElementById('mRoleAdmin')?.value || 'ALL';
        const q = (document.getElementById('mSearchAdmin')?.value || '').toLowerCase();
        const list = state.admins.filter(a =>
            (roleF === 'ALL' || a.role === roleF) &&
            (!q ||
                (a.nama_lengkap || '').toLowerCase().includes(q) ||
                (a.username || '').toLowerCase().includes(q) ||
                (a.wilayah || '').toLowerCase().includes(q) ||
                (a.nomor_wa || '').includes(q))
        );
        filteredExportData.master = list;
        const curPeriod = getCurrentPeriodLabel();

        box.innerHTML = `
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[26%]">Nama &amp; Role</th>
                        <th class="p-2.5 w-[22%]">Wilayah &amp; WA</th>
                        <th class="p-2.5 w-[34%]">Saldo Setoran &amp; Tagihan Area</th>
                        <th class="p-2.5 w-[18%] text-center">${canEdit ? 'Aksi' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${list.map(a => {
                    const sum = typeof getAdminSetorSummary === 'function'
                        ? getAdminSetorSummary(a.id)
                        : { sudahBulanIni: Number(a.saldo_sudah_setor || 0), belumAkumulasi: Number(a.saldo_belum_setor || 0) };
                    const areaCusts = state.customers.filter(c => c.admin_id === a.id && c.status !== 'Putus');
                    const areaTotal = areaCusts.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);
                    const isProtectedRole = a.role === 'superadmin' || a.role === 'admin_utama';
                    const canEditRow = canEdit && (!isAdminKantor() || !isProtectedRole);
                    const waNum = String(a.nomor_wa || '').trim();
                    return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td class="p-2.5">
                            <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(a.nama_lengkap)}</div>
                            <div class="flex flex-wrap items-center gap-1 mt-0.5">
                                <span class="text-[10px] text-amber-500 font-bold uppercase">${escapeHtml(a.role.replace('_', ' '))}</span>
                            </div>
                            <div class="text-[10px] text-slate-400">User: ${escapeHtml(a.username)}</div>
                        </td>
                        <td class="p-2.5">
                            <div class="font-semibold">${escapeHtml(a.wilayah || '-')}</div>
                            ${waNum ? `<a href="https://wa.me/${cleanPhone62(waNum)}" target="_blank" class="text-[11px] text-emerald-500 hover:underline font-bold inline-flex items-center gap-1 mt-0.5"><i class="fa-brands fa-whatsapp"></i>${escapeHtml(waNum)}</a>` : '<div class="text-[10px] text-slate-400">-</div>'}
                        </td>
                        <td class="p-2.5 space-y-0.5">
                            <div>Sudah (${escapeHtml(curPeriod)}): <b class="text-emerald-500">${formatRupiah(sum.sudahBulanIni)}</b></div>
                            <div>Belum (Akumulasi): <b class="text-rose-500">${formatRupiah(sum.belumAkumulasi)}</b></div>${areaCusts.length > 0 ? `<div class="text-[10px] text-slate-400">Area: <b>${areaCusts.length} Client</b> (${formatRupiah(areaTotal)})</div>` : ''}
                        </td>
                        <td class="p-2.5 text-center">${canEditRow ? `
                            <div class="flex justify-center gap-1">
                                <button onclick="copyAdminCekLink('${a.id}')" class="p-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400" title="Salin Link Cek Jangkauan"><i class="fa-solid fa-link"></i></button>
                                <button onclick="openMasterItemModal('admins','${a.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit User"><i class="fa-solid fa-pen"></i></button>
                                ${a.id !== state.user.id ? `<button onclick="deleteMasterItem('admins','${a.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus User"><i class="fa-solid fa-trash"></i></button>` : ''}
                            </div>
                        ` : `
                            <div class="flex justify-center items-center gap-1">
                                <button onclick="copyAdminCekLink('${a.id}')" class="p-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400" title="Salin Link Cek Jangkauan"><i class="fa-solid fa-link"></i></button>
                                <span class="text-[10px] text-slate-400">${canEdit ? 'Dilindungi' : 'Read-Only'}</span>
                            </div>
                        `}</td>
                    </tr>`;
                }).join('') || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada data user/agen.</td></tr>`}</tbody>
            </table>`;
        return;
    }
	
	if (activeMasterSub === 'packages') {
        title.textContent = canEdit ? 'Master Paket WiFi & Komisi PSB Provider' : 'Master Paket WiFi (Mode Pantau / Read-Only)';
        const provF = document.getElementById('mProvPkg')?.value || 'ALL';
        const q = (document.getElementById('mSearchPkg')?.value || '').toLowerCase();
        const list = state.packages.filter(p =>
            (provF === 'ALL' || p.provider_id === provF) &&
            (!q || p.nama_paket.toLowerCase().includes(q) || (p.kecepatan || '').toLowerCase().includes(q))
        );
        filteredExportData.master = list;

        box.innerHTML = `
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[28%]">Nama Paket</th>
                        <th class="p-2.5 w-[24%]">Provider &amp; Speed</th>
                        <th class="p-2.5 w-[28%]">Harga &amp; Komisi PSB</th>
                        <th class="p-2.5 w-[20%] text-center">${canEdit ? 'Aksi' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${list.map(p => {
                    const activeCustCnt = state.customers.filter(c => c.paket_id === p.id && c.status !== 'Putus').length;
                    return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td class="p-2.5">
                            <div class="font-bold">${escapeHtml(p.nama_paket)}</div>
                            <div class="text-[10px] text-slate-400">${activeCustCnt} Client Aktif</div>
                        </td>
                        <td class="p-2.5"><div class="font-semibold text-slate-900 dark:text-white">${escapeHtml(getProviderName(p.provider_id))}</div><div class="text-[10px] text-amber-500 font-bold">${escapeHtml(p.kecepatan || '-')}</div></td>
                        <td class="p-2.5">
                            <div class="font-extrabold text-emerald-500">${formatRupiah(p.harga)}<span class="text-[10px] font-normal text-slate-400">/bln</span></div>
                            <div class="text-[10px] text-blue-400 font-semibold">Komisi PSB Prov: ${formatRupiah(p.komisi_psb_provider || 0)}</div>
                        </td>
                        <td class="p-2.5 text-center">${canEdit ? `
                            <div class="flex justify-center gap-1">
                                <button onclick="openMasterItemModal('packages','${p.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Paket"><i class="fa-solid fa-pen"></i></button>
                                <button onclick="deleteMasterItem('packages','${p.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Paket"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        ` : `<span class="text-[10px] text-slate-400">Read-Only</span>`}</td>
                    </tr>`;
                }).join('') || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada data paket.</td></tr>`}</tbody>
            </table>`;
        return;
    }

    if (activeMasterSub === 'providers') {
        title.textContent = canEdit ? 'Master Provider Internet' : 'Master Provider Internet (Mode Pantau / Read-Only)';
        const q = (document.getElementById('mSearchProv')?.value || '').toLowerCase();
        const list = state.providers.filter(p =>
            !q ||
            (p.nama_provider || '').toLowerCase().includes(q) ||
            (p.kontak_wa || '').toLowerCase().includes(q) ||
            (p.keterangan || '').toLowerCase().includes(q)
        );
        filteredExportData.master = list;

        box.innerHTML = `
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[28%]">Nama Provider</th>
                        <th class="p-2.5 w-[22%]">Kontak WA</th>
                        <th class="p-2.5 w-[16%] text-center">Komisi Bulanan</th>
                        <th class="p-2.5 w-[18%]">Paket / Client</th>
                        <th class="p-2.5 w-[16%] text-center">${canEdit ? 'Aksi' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${list.map(p => {
                    const pkgCount = state.packages.filter(pk => pk.provider_id === p.id).length;
                    const custCount = state.customers.filter(c => c.provider_id === p.id && c.status !== 'Putus').length;
                    const waNum = p.kontak_wa || '';
                    const kbAktif = typeof isProviderKomisiBulananActive === 'function' ? isProviderKomisiBulananActive(p.id) : (p.komisi_bulanan !== false);
                    return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td class="p-2.5"><div class="font-bold text-slate-900 dark:text-white">${escapeHtml(p.nama_provider)}</div>${p.keterangan ? `<div class="text-[10px] text-slate-400">${escapeHtml(p.keterangan)}</div>` : ''}</td>
                        <td class="p-2.5">${waNum ? `<a href="https://wa.me/${cleanPhone62(waNum)}" target="_blank" class="text-emerald-500 font-bold"><i class="fa-brands fa-whatsapp mr-1"></i>${escapeHtml(waNum)}</a>` : '<span class="text-slate-400">-</span>'}</td>
                        <td class="p-2.5 text-center">
                            <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${kbAktif ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}">
                                ${kbAktif ? 'Ya' : 'Tidak'}
                            </span>
                        </td>
                        <td class="p-2.5"><div class="font-semibold">${pkgCount} Paket</div><div class="text-[10px] text-slate-400">${custCount} Client Aktif</div></td>
                        <td class="p-2.5 text-center">${canEdit ? `
                            <div class="flex justify-center gap-1">
                                <button onclick="openMasterItemModal('providers','${p.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Provider"><i class="fa-solid fa-pen"></i></button>
                                <button onclick="deleteMasterItem('providers','${p.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Provider"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        ` : `<span class="text-[10px] text-slate-400">Read-Only</span>`}</td>
                    </tr>`;
                }).join('') || `<tr><td colspan="5" class="p-6 text-center text-slate-400">Tidak ada data provider.</td></tr>`}</tbody>
            </table>`;
        return;
    }

    if (activeMasterSub === 'categories') {
        title.textContent = canEdit ? 'Master Kategori Pembukuan' : 'Master Kategori Pembukuan (Mode Pantau / Read-Only)';
        const tF = document.getElementById('mTypeCat')?.value || 'ALL';
        const q = (document.getElementById('mSearchCat')?.value || '').toLowerCase();
        const list = state.categories.filter(c =>
            (tF === 'ALL' || c.jenis === tF) &&
            (!q || (c.nama_kategori || '').toLowerCase().includes(q))
        );
        filteredExportData.master = list;

        const trxUsageMap = new Map();
        (state.transactions || []).forEach(t => {
            const key = `${t.jenis}|${String(t.kategori || '').trim().toLowerCase()}`;
            trxUsageMap.set(key, (trxUsageMap.get(key) || 0) + 1);
        });

        box.innerHTML = `
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[44%]">Nama Kategori</th>
                        <th class="p-2.5 w-[34%]">Jenis &amp; Pemakaian</th>
                        <th class="p-2.5 w-[22%] text-center">${canEdit ? 'Aksi' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${list.map(c => {
                    const isSys = isSystemCategoryName(c.nama_kategori);
                    const usedCnt = trxUsageMap.get(`${c.jenis}|${String(c.nama_kategori || '').trim().toLowerCase()}`) || 0;
                    return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td class="p-2.5">
                            <div class="font-bold inline-flex items-center gap-1.5 flex-wrap">
                                <span>${escapeHtml(c.nama_kategori)}</span>
                                ${isSys ? `<span class="px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-400 text-[10px] font-bold"><i class="fa-solid fa-lock mr-0.5"></i>Sistem</span>` : ''}
                            </div>
                        </td>
                        <td class="p-2.5">
                            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${c.jenis === 'Pemasukan' ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}">${escapeHtml(c.jenis)}</span>
                            <div class="text-[10px] text-slate-400 mt-0.5">${usedCnt} Transaksi</div>
                        </td>
                        <td class="p-2.5 text-center">${canEdit ? (isSys ? `
                            <span class="text-[10px] text-slate-400 font-semibold" title="Kategori bawaan sistem tidak dapat diubah/dihapus">Dilindungi</span>
                        ` : `
                            <div class="flex justify-center gap-1">
                                <button onclick="openMasterItemModal('categories','${c.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Kategori"><i class="fa-solid fa-pen"></i></button>
                                <button onclick="deleteMasterItem('categories','${c.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Kategori"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        `) : `<span class="text-[10px] text-slate-400">Read-Only</span>`}</td>
                    </tr>`;
                }).join('') || `<tr><td colspan="3" class="p-6 text-center text-slate-400">Tidak ada data kategori.</td></tr>`}</tbody>
            </table>`;
        return;
    }

    if (activeMasterSub === 'coverareas') {
        title.textContent = canEdit ? 'Master Cover Area Jangkauan (Desa/Kecamatan per Provider)' : 'Master Cover Area Jangkauan (Read-Only)';
        if (state._crmTablesReady === false) {
            filteredExportData.master = [];
            box.innerHTML = `<div class="p-5 text-xs text-amber-600 dark:text-amber-300 font-semibold"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Tabel <b>cover_area_wilayah</b> belum dibuat di Supabase. Jalankan script <code>sql/crm_cover_area_setup.sql</code> terlebih dahulu.</div>`;
            return;
        }
        const kecF = document.getElementById('mKecCover')?.value || 'ALL';
        const provF = document.getElementById('mProvCover')?.value || 'ALL';
        const stF = document.getElementById('mStatusCover')?.value || 'ALL';
        const q = (document.getElementById('mSearchCover')?.value || '').toLowerCase().trim();

        const list = (state.coverAreas || []).filter(a => {
            if (kecF !== 'ALL' && String(a.kecamatan || '') !== kecF) return false;
            if (stF !== 'ALL' && String(a.status || 'Aktif') !== stF) return false;
            const pmap = Array.isArray(a.provider_paket_map) ? a.provider_paket_map : [];
            if (provF !== 'ALL' && !pmap.some(m => m.provider_id === provF)) return false;
            if (q) {
                const hay = `${a.kabupaten || ''} ${a.kecamatan || ''} ${a.desa || ''} ${a.catatan || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
        filteredExportData.master = list;

        const leadCountByArea = new Map();
        (state.crmLeads || []).forEach(l => {
            if (l.cover_area_id) leadCountByArea.set(l.cover_area_id, (leadCountByArea.get(l.cover_area_id) || 0) + 1);
        });

        box.innerHTML = `
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-800 uppercase font-bold text-[10px]">
                    <tr>
                        <th class="p-2.5 w-[26%]">Kecamatan &amp; Desa</th>
                        <th class="p-2.5 w-[38%]">Provider &amp; Paket Tercover</th>
                        <th class="p-2.5 w-[20%]">Status &amp; Lead</th>
                        <th class="p-2.5 w-[16%] text-center">${canEdit ? 'Aksi' : 'Status'}</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-800">${list.map(a => {
                    const pmap = Array.isArray(a.provider_paket_map) ? a.provider_paket_map : [];
                    const provHtml = pmap.length ? pmap.map(m => {
                        const pName = getProviderName(m.provider_id);
                        const allPkgs = state.packages.filter(pk => pk.provider_id === m.provider_id);
                        const selectedCnt = m.all_packages !== false
                            ? allPkgs.length
                            : (Array.isArray(m.paket_ids) ? m.paket_ids.length : 0);
                        const pkgText = m.all_packages !== false ? `Semua (${selectedCnt})` : `${selectedCnt} Paket`;
                        return `<span class="inline-block px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-bold mr-1 mb-1">${escapeHtml(pName)} • ${escapeHtml(pkgText)}</span>`;
                    }).join('') : '<span class="text-[10px] text-slate-400">Belum ada provider dipilih</span>';

                    const st = a.status || 'Aktif';
                    const stCls = st === 'Aktif'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : st === 'Segera Hadir'
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-slate-500/15 text-slate-400';
                    const leadCnt = leadCountByArea.get(a.id) || 0;

                    return `
                    <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td class="p-2.5">
                            <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(a.desa || '-')}</div>
                            <div class="text-[11px] text-amber-500 font-semibold">Kec. ${escapeHtml(a.kecamatan || '-')}</div>
                            <div class="text-[10px] text-slate-400">${escapeHtml(a.kabupaten || 'Kediri')}</div>
                        </td>
                        <td class="p-2.5">${provHtml}${a.catatan ? `<div class="text-[10px] text-slate-400 italic mt-0.5">${escapeHtml(a.catatan)}</div>` : ''}</td>
                        <td class="p-2.5">
                            <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${stCls}">${escapeHtml(st)}</span>
                            <div class="text-[10px] text-slate-400 mt-1">${leadCnt} Cek Jangkauan</div>
                        </td>
                        <td class="p-2.5 text-center">${canEdit ? `
                            <div class="flex justify-center gap-1">
                                <button onclick="openMasterItemModal('coverareas','${a.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Cover Area"><i class="fa-solid fa-pen"></i></button>
                                <button onclick="deleteMasterItem('coverareas','${a.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Cover Area"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        ` : `<span class="text-[10px] text-slate-400">Read-Only</span>`}</td>
                    </tr>`;
                }).join('') || `<tr><td colspan="4" class="p-6 text-center text-slate-400">Belum ada data Cover Area. Klik "+ Tambah" untuk menambahkan kecamatan &amp; desa tercover.</td></tr>`}</tbody>
            </table>`;
        return;
    }
}

// ================= CRUD MODAL MASTER DATA (KHUSUS SUPERADMIN) =================
function openMasterAddModal() {
    return openMasterItemModal(activeMasterSub, null);
}

async function openMasterItemModal(subType = null, editId = null) {
    if (!isSuper()) return;
    const type = subType || activeMasterSub;
    if (type === 'admins' && editId && isAdminKantor()) {
        const targetAdm = stateIndex.admins.get(editId) || state.admins.find(a => a.id === editId);
        if (targetAdm && (targetAdm.role === 'superadmin' || targetAdm.role === 'admin_utama')) {
            showToast('Admin Kantor tidak dapat mengedit akun Admin Utama atau Superadmin!', true);
            return;
        }
    }
    if (!['admins', 'packages', 'providers', 'categories', 'coverareas'].includes(type)) return;

    if (editId) {
        if (!(await syncBeforeWrite())) return;
    }

    const titleEl = document.getElementById('masterModalTitle');
    const bodyEl = document.getElementById('masterModalBody');
    if (!titleEl || !bodyEl) return;

    if (type === 'admins') {
        const item = editId ? (stateIndex.admins.get(editId) || state.admins.find(a => a.id === editId)) : null;
        if (editId && !item) { renderMasterTable(); showToast('Data user sudah dihapus oleh admin lain.', true); return; }

        titleEl.textContent = item ? 'Edit User / Agen' : 'Tambah User / Agen Baru';
        bodyEl.innerHTML = `
            <div class="space-y-2.5 text-xs">
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Lengkap *</label>
                    <input id="mAdmNama" oninput="applyInputCase(this, 'upper')" value="${escapeHtml(item?.nama_lengkap || '')}" placeholder="Nama lengkap mitra / agen / admin" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold uppercase">
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Username Login *</label>
                        <input id="mAdmUser" oninput="applyInputCase(this, 'lower')" autocapitalize="none" autocorrect="off" spellcheck="false" value="${escapeHtml(item?.username || '')}" placeholder="tanpa spasi" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">${item ? 'PIN Baru (Opsional)' : 'PIN Login *'}</label>
                        <input id="mAdmPin" type="password" inputmode="numeric" placeholder="${item ? 'Kosongkan jika tetap' : 'Min 4 digit'}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    </div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Role / Hak Akses</label>
                        <select id="mAdmRole" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                            <option value="admin" ${(item?.role || 'admin') === 'admin' ? 'selected' : ''}>Admin Wilayah (Collector)</option>
                            <option value="admin_kantor" ${item?.role === 'admin_kantor' ? 'selected' : ''}>Admin Kantor (Akses Penuh kecuali WA &amp; Backup)</option>
                            ${isRealSuper() ? `
                                <option value="admin_utama" ${item?.role === 'admin_utama' ? 'selected' : ''}>Admin Utama (Pantau)</option>
                                <option value="superadmin" ${item?.role === 'superadmin' ? 'selected' : ''}>Superadmin</option>
                            ` : ''}
                        </select>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Wilayah / Area</label>
                        <input id="mAdmWilayah" oninput="applyInputCase(this, 'title')" value="${escapeHtml(item?.wilayah || '')}" placeholder="Mis: Kediri Barat" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    </div>
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nomor WhatsApp</label>
                    <input id="mAdmWa" value="${escapeHtml(item?.nomor_wa || '')}" placeholder="08xxxxxxxxxx" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button onclick="saveMasterItem('admins', '${item?.id || ''}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
                </div>
            </div>`;
        openModal('masterModal');
        return;
    }

    if (type === 'packages') {
        const item = editId ? (stateIndex.packages.get(editId) || state.packages.find(p => p.id === editId)) : null;
        if (editId && !item) { renderMasterTable(); showToast('Data paket sudah dihapus oleh admin lain.', true); return; }

        titleEl.textContent = item ? 'Edit Paket WiFi' : 'Tambah Paket WiFi Baru';
        bodyEl.innerHTML = `
            <div class="space-y-2.5 text-xs">
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Provider *</label>
                    <select id="mPkgProv" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                        ${state.providers.map(p => `<option value="${p.id}" ${item?.provider_id === p.id ? 'selected' : ''}>${escapeHtml(p.nama_provider)}</option>`).join('')}
                    </select>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Paket *</label>
                        <input id="mPkgNama" value="${escapeHtml(item?.nama_paket || '')}" placeholder="Mis: Home 20" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kecepatan</label>
                        <input id="mPkgSpeed" value="${escapeHtml(item?.kecepatan || '')}" placeholder="Mis: 20 Mbps" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    </div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Harga Bulanan (Rp) *</label>
                        <input id="mPkgHarga" type="number" step="5000" min="0" value="${Number(item?.harga || 0)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Komisi PSB Provider (Rp)</label>
                        <input id="mPkgKomisiPsb" type="number" step="5000" min="0" value="${Number(item?.komisi_psb_provider || 0)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button onclick="saveMasterItem('packages', '${item?.id || ''}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
                </div>
            </div>`;
        openModal('masterModal');
        return;
    }

    if (type === 'providers') {
        const item = editId ? (stateIndex.providers.get(editId) || state.providers.find(p => p.id === editId)) : null;
        if (editId && !item) { renderMasterTable(); showToast('Data provider sudah dihapus oleh admin lain.', true); return; }

        titleEl.textContent = item ? 'Edit Provider' : 'Tambah Provider Baru';
        bodyEl.innerHTML = `
            <div class="space-y-2.5 text-xs">
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Provider *</label>
                    <input id="mProvNama" value="${escapeHtml(item?.nama_provider || '')}" placeholder="Mis: AGM Fiber / MyRepublic" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kontak WA Provider</label>
                    <input id="mProvWa" value="${escapeHtml(item?.kontak_wa || '')}" placeholder="08xxxxxxxxxx" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Komisi Bulanan</label>
                    <select id="mProvKomisiBulanan" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                        <option value="true" ${(item ? (typeof isProviderKomisiBulananActive === 'function' ? isProviderKomisiBulananActive(item.id) : item.komisi_bulanan !== false) : true) ? 'selected' : ''}>Ya (Dapat Komisi Bulanan)</option>
                        <option value="false" ${(item && !(typeof isProviderKomisiBulananActive === 'function' ? isProviderKomisiBulananActive(item.id) : item.komisi_bulanan !== false)) ? 'selected' : ''}>Tidak (Komisi Bulanan = Rp 0)</option>
                    </select>
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Keterangan</label>
                    <input id="mProvKet" value="${escapeHtml(item?.keterangan || '')}" placeholder="Opsional" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button onclick="saveMasterItem('providers', '${item?.id || ''}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
                </div>
            </div>`;
        openModal('masterModal');
        return;
    }

    if (type === 'categories') {
        const item = editId ? state.categories.find(c => c.id === editId) : null;
        if (editId && !item) { renderMasterTable(); showToast('Data kategori sudah dihapus oleh admin lain.', true); return; }

        titleEl.textContent = item ? 'Edit Kategori Pembukuan' : 'Tambah Kategori Pembukuan';
        bodyEl.innerHTML = `
            <div class="space-y-2.5 text-xs">
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Kategori *</label>
                    <input id="mCatNama" value="${escapeHtml(item?.nama_kategori || '')}" placeholder="Mis: Pembayaran Tagihan WiFi / Listrik" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Jenis Transaksi</label>
                    <select id="mCatJenis" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                        <option value="Pemasukan" ${(item?.jenis || 'Pemasukan') === 'Pemasukan' ? 'selected' : ''}>Pemasukan</option>
                        <option value="Pengeluaran" ${item?.jenis === 'Pengeluaran' ? 'selected' : ''}>Pengeluaran</option>
                    </select>
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button onclick="saveMasterItem('categories', '${item?.id || ''}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
                </div>
            </div>`;
        openModal('masterModal');
        return;
    }

    if (type === 'coverareas') {
        if (state._crmTablesReady === false) {
            showToast('Jalankan dulu sql/crm_cover_area_setup.sql di Supabase SQL Editor.', true);
            return;
        }
        const item = editId ? (stateIndex.coverAreas?.get(editId) || (state.coverAreas || []).find(a => a.id === editId)) : null;
        if (editId && !item) { renderMasterTable(); showToast('Data cover area sudah dihapus.', true); return; }

        const existingMap = new Map((Array.isArray(item?.provider_paket_map) ? item.provider_paket_map : []).map(m => [m.provider_id, m]));
        const provChecklistHtml = state.providers.length ? state.providers.map(pr => {
            const entry = existingMap.get(pr.id) || null;
            const isChecked = Boolean(entry);
            const allPkgsChecked = !entry || entry.all_packages !== false;
            const chosenIds = new Set(Array.isArray(entry?.paket_ids) ? entry.paket_ids : []);
            const provPkgs = state.packages.filter(pk => pk.provider_id === pr.id);
            return `
            <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                <label class="flex items-center justify-between gap-2 cursor-pointer">
                    <span class="inline-flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                        <input type="checkbox" class="mCovProvChk rounded" data-prov-id="${pr.id}" ${isChecked ? 'checked' : ''} onchange="toggleCoverProvBox('${pr.id}', this.checked)">
                        <span><i class="fa-solid fa-tower-broadcast text-amber-500 mr-1"></i>${escapeHtml(pr.nama_provider)}</span>
                    </span>
                    <span class="text-[10px] text-slate-400">${provPkgs.length} Paket</span>
                </label>
                <div id="mCovProvBox-${pr.id}" class="${isChecked ? '' : 'hidden'} pl-5 space-y-1.5 border-t border-slate-200 dark:border-slate-800 pt-2">
                    <label class="inline-flex items-center gap-1.5 font-bold text-emerald-500 cursor-pointer">
                        <input type="checkbox" class="mCovAllPkgChk rounded" data-prov-id="${pr.id}" ${allPkgsChecked ? 'checked' : ''} onchange="toggleCoverAllPkg('${pr.id}', this.checked)">
                        <span>Semua Paket ${escapeHtml(pr.nama_provider)}</span>
                    </label>
                    <div id="mCovPkgList-${pr.id}" class="${allPkgsChecked ? 'hidden' : ''} grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        ${provPkgs.length ? provPkgs.map(pk => `
                            <label class="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] cursor-pointer">
                                <input type="checkbox" class="mCovPkgChk rounded" data-prov-id="${pr.id}" value="${pk.id}" ${chosenIds.has(pk.id) ? 'checked' : ''}>
                                <span class="truncate"><b>${escapeHtml(pk.nama_paket)}</b> (${formatRupiah(pk.harga)})</span>
                            </label>
                        `).join('') : '<span class="text-[10px] text-slate-400">Belum ada paket untuk provider ini.</span>'}
                    </div>
                </div>
            </div>`;
        }).join('') : '<div class="text-slate-400 text-xs">Belum ada data Provider di Master Provider.</div>';

        titleEl.textContent = item ? 'Edit Cover Area Jangkauan' : 'Tambah Cover Area Jangkauan';
        bodyEl.innerHTML = `
            <div class="space-y-2.5 text-xs">
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kabupaten / Kota</label>
                        <input id="mCovKab" value="${escapeHtml(item?.kabupaten || 'Kediri')}" oninput="applyInputCase(this, 'title')" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Kecamatan *</label>
                        <input id="mCovKec" value="${escapeHtml(item?.kecamatan || '')}" oninput="applyInputCase(this, 'title')" placeholder="Mis: Pare" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    </div>
                </div>
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Desa / Kelurahan * ${item ? '' : '<span class="text-amber-500 font-normal">(Bisa ketik banyak desa sekaligus dipisah koma)</span>'}</label>
                    ${item
                        ? `<input id="mCovDesa" value="${escapeHtml(item.desa || '')}" oninput="applyInputCase(this, 'title')" placeholder="Mis: Tulungrejo" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">`
                        : `<textarea id="mCovDesa" rows="2" placeholder="Mis: Tulungrejo, Pelem, Bendo, Darungan" class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold"></textarea>`
                    }
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Status Cover</label>
                        <select id="mCovStatus" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                            <option value="Aktif" ${(item?.status || 'Aktif') === 'Aktif' ? 'selected' : ''}>Aktif (Tercover)</option>
                            <option value="Segera Hadir" ${item?.status === 'Segera Hadir' ? 'selected' : ''}>Segera Hadir</option>
                            <option value="Nonaktif" ${item?.status === 'Nonaktif' ? 'selected' : ''}>Nonaktif (Sembunyikan)</option>
                        </select>
                    </div>
                    <div>
                        <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Catatan Area (Opsional)</label>
                        <input id="mCovKet" value="${escapeHtml(item?.catatan || '')}" placeholder="Mis: Ready sekitar Pasar" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    </div>
                </div>
                <div class="space-y-1.5">
                    <label class="block font-bold text-amber-500 text-[10px] uppercase">Provider &amp; Paket yang Tersedia di Area Ini *</label>
                    <div class="space-y-2 max-h-60 overflow-y-auto pr-1">${provChecklistHtml}</div>
                </div>
                <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                    <button onclick="saveMasterItem('coverareas', '${item?.id || ''}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
                </div>
            </div>`;
        openModal('masterModal');
    }
}

function toggleCoverProvBox(provId, checked) {
    const box = document.getElementById(`mCovProvBox-${provId}`);
    if (box) box.classList.toggle('hidden', !checked);
}

function toggleCoverAllPkg(provId, allChecked) {
    const list = document.getElementById(`mCovPkgList-${provId}`);
    if (list) list.classList.toggle('hidden', allChecked);
}

async function saveMasterItem(type, editId = '') {
    if (!isSuper()) return;

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        try {
            if (type === 'admins') {
                const nama = toUpperText((document.getElementById('mAdmNama')?.value || '').trim());
                const username = (document.getElementById('mAdmUser')?.value || '').trim().toLowerCase();
                const pin = (document.getElementById('mAdmPin')?.value || '').trim();
                const role = document.getElementById('mAdmRole')?.value || 'admin';
                const wilayah = toTitleCaseText((document.getElementById('mAdmWilayah')?.value || '').trim());
                const nomor_wa = (document.getElementById('mAdmWa')?.value || '').trim();

                if (!nama || !username) { showToast('Nama dan username wajib diisi!', true); return; }
                if (/\s/.test(username)) { showToast('Username tidak boleh mengandung spasi!', true); return; }
                if (!editId && pin.length < 4) { showToast('PIN login minimal 4 digit/karakter!', true); return; }
                if (editId && pin && pin.length < 4) { showToast('PIN baru minimal 4 digit/karakter!', true); return; }

                const dup = state.admins.find(a => String(a.username || '').toLowerCase() === username && a.id !== editId);
                if (dup) { showToast(`Username "${username}" sudah digunakan!`, true); return; }

                if (isAdminKantor() && (role === 'superadmin' || role === 'admin_utama')) {
                    showToast('Admin Kantor tidak dapat menetapkan role Admin Utama atau Superadmin!', true);
                    return;
                }

                if (editId) {
                    const oldItem = stateIndex.admins.get(editId) || state.admins.find(a => a.id === editId);
                    if (!oldItem) { closeModal('masterModal', true); renderAll(); return; }
                    if (isAdminKantor() && (oldItem.role === 'superadmin' || oldItem.role === 'admin_utama')) {
                        showToast('Admin Kantor tidak dapat mengubah akun Admin Utama atau Superadmin!', true);
                        return;
                    }
                    const patch = { nama_lengkap: nama, username, role, wilayah, nomor_wa };
                    if (pin) patch.pin = pin;
                    await dbUpdate('user_admin', editId, patch);
                    await logAudit('MASTER', 'USER_ADMIN', `Edit user ${nama} (${role})`, {
                        ops: [{ action: 'upsert', table: 'user_admin', row: { ...oldItem } }]
                    });
                } else {
                    const newId = genId('ADM');
                    await dbInsert('user_admin', {
                        id: newId,
                        nama_lengkap: nama,
                        username,
                        pin,
                        role,
                        wilayah,
                        nomor_wa,
                        saldo_belum_setor: 0,
                        saldo_sudah_setor: 0
                    });
                    await logAudit('MASTER', 'USER_ADMIN', `Tambah user ${nama} (${role})`, {
                        ops: [{ action: 'delete', table: 'user_admin', id: newId }]
                    });
                }
            } else if (type === 'packages') {
                const provider_id = document.getElementById('mPkgProv')?.value || null;
                const nama_paket = (document.getElementById('mPkgNama')?.value || '').trim();
                const kecepatan = (document.getElementById('mPkgSpeed')?.value || '').trim();
                const harga = Math.max(0, Number(document.getElementById('mPkgHarga')?.value || 0));
                const komisi_psb_provider = Math.max(0, Number(document.getElementById('mPkgKomisiPsb')?.value || 0));

                if (!nama_paket || harga <= 0) { showToast('Nama paket dan harga wajib diisi!', true); return; }

                if (editId) {
                    const oldItem = stateIndex.packages.get(editId) || state.packages.find(p => p.id === editId);
                    if (!oldItem) { closeModal('masterModal', true); renderAll(); return; }
                    await dbUpdate('paket', editId, { provider_id, nama_paket, kecepatan, harga, komisi_psb_provider });
                    await logAudit('MASTER', 'PAKET', `Edit paket ${nama_paket} (${formatRupiah(harga)})`, {
                        ops: [{ action: 'upsert', table: 'paket', row: { ...oldItem } }]
                    });
                } else {
                    const newId = genId('PKG');
                    await dbInsert('paket', { id: newId, provider_id, nama_paket, kecepatan, harga, komisi_psb_provider });
                    await logAudit('MASTER', 'PAKET', `Tambah paket ${nama_paket} (${formatRupiah(harga)})`, {
                        ops: [{ action: 'delete', table: 'paket', id: newId }]
                    });
                }
            } else if (type === 'providers') {
                const nama_provider = (document.getElementById('mProvNama')?.value || '').trim();
                const kontak_wa = (document.getElementById('mProvWa')?.value || '').trim();
                const komisi_bulanan = (document.getElementById('mProvKomisiBulanan')?.value ?? 'true') === 'true';
                const keterangan = (document.getElementById('mProvKet')?.value || '').trim();

                if (!nama_provider) { showToast('Nama provider wajib diisi!', true); return; }

                const dupProv = state.providers.find(p =>
                    String(p.nama_provider || '').trim().toLowerCase() === nama_provider.toLowerCase() && p.id !== editId);
                if (dupProv) { showToast(`Provider "${nama_provider}" sudah ada!`, true); return; }

                if (editId) {
                    const oldItem = stateIndex.providers.get(editId) || state.providers.find(p => p.id === editId);
                    if (!oldItem) { closeModal('masterModal', true); renderAll(); return; }
                    await dbUpdate('provider', editId, { nama_provider, kontak_wa, komisi_bulanan, keterangan });
                    await logAudit('MASTER', 'PROVIDER', `Edit provider ${nama_provider}`, {
                        ops: [{ action: 'upsert', table: 'provider', row: { ...oldItem } }]
                    });
                } else {
                    const newId = genId('PRV');
                    await dbInsert('provider', { id: newId, nama_provider, kontak_wa, komisi_bulanan, keterangan });
                    await logAudit('MASTER', 'PROVIDER', `Tambah provider ${nama_provider}`, {
                        ops: [{ action: 'delete', table: 'provider', id: newId }]
                    });
                }
            } else if (type === 'categories') {
                const nama_kategori = (document.getElementById('mCatNama')?.value || '').trim();
                const jenis = document.getElementById('mCatJenis')?.value || 'Pemasukan';

                if (!nama_kategori) { showToast('Nama kategori wajib diisi!', true); return; }

                const dupCat = state.categories.find(c =>
                    String(c.nama_kategori || '').trim().toLowerCase() === nama_kategori.toLowerCase() &&
                    c.jenis === jenis &&
                    c.id !== editId
                );
                if (dupCat) { showToast(`Kategori "${nama_kategori}" (${jenis}) sudah ada!`, true); return; }

                if (editId) {
                    const oldItem = state.categories.find(c => c.id === editId);
                    if (!oldItem) { closeModal('masterModal', true); renderAll(); return; }
                    if (isSystemCategoryName(oldItem.nama_kategori)) {
                        showToast(`Kategori sistem "${oldItem.nama_kategori}" dilindungi dan tidak dapat diubah!`, true);
                        return;
                    }
                    await dbUpdate('kategori_transaksi', editId, { nama_kategori, jenis });
                    await logAudit('MASTER', 'KATEGORI_TRANSAKSI', `Edit kategori ${nama_kategori} (${jenis})`, {
                        ops: [{ action: 'upsert', table: 'kategori_transaksi', row: { ...oldItem } }]
                    });
                } else {
                    const newId = genId('CAT');
                    await dbInsert('kategori_transaksi', { id: newId, nama_kategori, jenis });
                    await logAudit('MASTER', 'KATEGORI_TRANSAKSI', `Tambah kategori ${nama_kategori} (${jenis})`, {
                        ops: [{ action: 'delete', table: 'kategori_transaksi', id: newId }]
                    });
                }
            } else if (type === 'coverareas') {
                if (state._crmTablesReady === false) {
                    showToast('Tabel cover_area_wilayah belum dibuat di Supabase.', true);
                    return;
                }
                const kabupaten = toTitleCaseText((document.getElementById('mCovKab')?.value || 'Kediri').trim()) || 'Kediri';
                const kecamatan = toTitleCaseText((document.getElementById('mCovKec')?.value || '').trim());
                const desaRaw = (document.getElementById('mCovDesa')?.value || '').trim();
                const status = document.getElementById('mCovStatus')?.value || 'Aktif';
                const catatan = (document.getElementById('mCovKet')?.value || '').trim();

                if (!kecamatan || !desaRaw) {
                    showToast('Kecamatan dan Desa wajib diisi!', true);
                    return;
                }

                const provider_paket_map = [];
                document.querySelectorAll('.mCovProvChk:checked').forEach(chk => {
                    const pid = chk.dataset.provId;
                    if (!pid) return;
                    const allChk = document.querySelector(`.mCovAllPkgChk[data-prov-id="${pid}"]`);
                    const all_packages = allChk ? allChk.checked : true;
                    const paket_ids = all_packages
                        ? []
                        : Array.from(document.querySelectorAll(`.mCovPkgChk[data-prov-id="${pid}"]:checked`)).map(el => el.value);
                    if (!all_packages && paket_ids.length === 0) return;
                    provider_paket_map.push({ provider_id: pid, all_packages, paket_ids });
                });

                if (status === 'Aktif' && provider_paket_map.length === 0) {
                    showToast('Pilih minimal 1 Provider dan Paket yang tersedia untuk status Aktif!', true);
                    return;
                }

                if (editId) {
                    const desa = toTitleCaseText(desaRaw);
                    const oldItem = stateIndex.coverAreas?.get(editId) || (state.coverAreas || []).find(a => a.id === editId);
                    if (!oldItem) { closeModal('masterModal', true); renderAll(); return; }
                    const dupArea = (state.coverAreas || []).find(a =>
                        a.id !== editId &&
                        String(a.kecamatan || '').trim().toLowerCase() === kecamatan.toLowerCase() &&
                        String(a.desa || '').trim().toLowerCase() === desa.toLowerCase()
                    );
                    if (dupArea) { showToast(`Area ${desa}, Kec. ${kecamatan} sudah ada!`, true); return; }

                    await dbUpdate('cover_area_wilayah', editId, {
                        kabupaten, kecamatan, desa, status, provider_paket_map, catatan,
                        updated_at: new Date().toISOString()
                    });
                    await logAudit('MASTER', 'COVER_AREA_WILAYAH', `Edit Cover Area ${desa}, Kec. ${kecamatan} (${status})`, {
                        ops: [{ action: 'upsert', table: 'cover_area_wilayah', row: { ...oldItem } }]
                    });
                } else {
                    const desaList = Array.from(new Set(
                        desaRaw.split(/[\n,]+/).map(s => toTitleCaseText(s.trim())).filter(Boolean)
                    ));
                    if (!desaList.length) { showToast('Minimal 1 nama desa wajib diisi!', true); return; }

                    const dupDesas = desaList.filter(d => (state.coverAreas || []).some(a =>
                        String(a.kecamatan || '').trim().toLowerCase() === kecamatan.toLowerCase() &&
                        String(a.desa || '').trim().toLowerCase() === d.toLowerCase()
                    ));
                    const newDesas = desaList.filter(d => !dupDesas.includes(d));
                    if (!newDesas.length) {
                        showToast(`Semua desa tersebut di Kec. ${kecamatan} sudah terdaftar!`, true);
                        return;
                    }

                    const undoOps = [];
                    for (const desa of newDesas) {
                        const newId = genId('COV');
                        await dbInsert('cover_area_wilayah', {
                            id: newId, kabupaten, kecamatan, desa, status, provider_paket_map, catatan
                        });
                        undoOps.push({ action: 'delete', table: 'cover_area_wilayah', id: newId });
                    }
                    await logAudit('MASTER', 'COVER_AREA_WILAYAH', `Tambah ${newDesas.length} Cover Area di Kec. ${kecamatan}: ${newDesas.join(', ')}`, {
                        ops: undoOps
                    });
                }
            }

            const reloadMap = { admins: 'user_admin', packages: 'paket', providers: 'provider', categories: 'kategori_transaksi', coverareas: 'cover_area_wilayah' };
            closeModal('masterModal', true);
            await reloadSupabaseTables(reloadMap[type] ? [reloadMap[type]] : []);
            renderAll();
            showToast('Data master berhasil disimpan!');
        } catch (e) {
            console.error('saveMasterItem Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan data master.');
        }
    });
}

function deleteMasterItem(type, id) {
    if (!isSuper()) return;
    if (type === 'admins' && isAdminKantor()) {
        const targetAdm = stateIndex.admins.get(id) || state.admins.find(a => a.id === id);
        if (targetAdm && (targetAdm.role === 'superadmin' || targetAdm.role === 'admin_utama')) {
            showToast('Admin Kantor tidak dapat menghapus akun Admin Utama atau Superadmin!', true);
            return;
        }
    }

    if (type === 'admins' && id === state.user.id) {
        showToast('Tidak dapat menghapus akun yang sedang aktif login!', true);
        return;
    }

    const tableMap = {
        admins: { table: 'user_admin', label: 'User / Agen' },
        packages: { table: 'paket', label: 'Paket WiFi' },
        providers: { table: 'provider', label: 'Provider' },
        categories: { table: 'kategori_transaksi', label: 'Kategori' },
        coverareas: { table: 'cover_area_wilayah', label: 'Cover Area' }
    };
    const meta = tableMap[type];
    if (!meta) return;

    askConfirm(`Hapus ${meta.label}`, `Yakin ingin menghapus data ${meta.label} ini?`, async () => {
        if (!(await syncBeforeWrite())) return;
        if ((type === 'admins' || type === 'providers') && typeof isMapsAreaLoaded === 'function' && !isMapsAreaLoaded() && typeof ensureMapsAreaLoaded === 'function') {
            await ensureMapsAreaLoaded();
        }

        let oldRow = null;
        let descName = id;

        if (type === 'admins') {
            oldRow = stateIndex.admins.get(id) || state.admins.find(a => a.id === id);
            descName = oldRow?.nama_lengkap || id;
            const sumAdm = typeof getAdminSetorSummary === 'function'
                ? getAdminSetorSummary(id)
                : { belumAkumulasi: Number(oldRow?.saldo_belum_setor || 0) };
            if (Number(sumAdm.belumAkumulasi || 0) > 0) {
                showToast(`Gagal hapus: User "${descName}" masih memiliki saldo belum setor sebesar ${formatRupiah(sumAdm.belumAkumulasi)}.`, true);
                return;
            }
            const used = state.customers.some(c => c.admin_id === id || c.marketing_id === id)
                || state.prospek.some(p => p.marketing_id === id)
                || (state.mapsArea || []).some(m => m.admin_id === id)
                || (state.transactions || []).some(t => t.admin_id === id)
                || (state.payments || []).some(p => p.admin_id === id || p.admin_klik_bayar === id);
            if (used) {
                showToast('Gagal hapus: User ini masih terhubung ke Pelanggan / Prospek / Pembukuan / Riwayat Bayar / Area Maps.', true);
                return;
            }
        } else if (type === 'packages') {
            oldRow = stateIndex.packages.get(id) || state.packages.find(p => p.id === id);
            descName = oldRow?.nama_paket || id;
            const used = state.customers.some(c => c.paket_id === id) || state.prospek.some(p => p.paket_id === id);
            if (used) {
                showToast('Gagal hapus: Paket ini masih digunakan oleh Pelanggan atau Prospek PSB.', true);
                return;
            }
        } else if (type === 'providers') {
            oldRow = stateIndex.providers.get(id) || state.providers.find(p => p.id === id);
            descName = oldRow?.nama_provider || id;
            const used = state.packages.some(p => p.provider_id === id)
                || state.customers.some(c => c.provider_id === id)
                || state.prospek.some(p => p.provider_id === id)
                || (state.mapsArea || []).some(m => m.provider_id === id)
                || (state.coverAreas || []).some(a => Array.isArray(a.provider_paket_map) && a.provider_paket_map.some(m => m.provider_id === id));
            if (used) {
                showToast('Gagal hapus: Provider ini masih memiliki Paket / Pelanggan / Prospek / Area Maps / Cover Area.', true);
                return;
            }
        } else if (type === 'coverareas') {
            oldRow = stateIndex.coverAreas?.get(id) || (state.coverAreas || []).find(a => a.id === id);
            descName = oldRow ? `${oldRow.desa}, Kec. ${oldRow.kecamatan}` : id;
        } else if (type === 'categories') {
            oldRow = state.categories.find(c => c.id === id);
            descName = oldRow?.nama_kategori || id;
            if (oldRow && isSystemCategoryName(oldRow.nama_kategori)) {
                showToast(`Gagal hapus: Kategori sistem "${descName}" dilindungi oleh sistem.`, true);
                return;
            }
            const catLow = String(oldRow?.nama_kategori || '').trim().toLowerCase();
            const usedTrxCount = (state.transactions || []).filter(t =>
                t.jenis === oldRow?.jenis && String(t.kategori || '').trim().toLowerCase() === catLow
            ).length;
            if (usedTrxCount > 0) {
                showToast(`Gagal hapus: Kategori "${descName}" masih dipakai pada ${usedTrxCount} transaksi pembukuan.`, true);
                return;
            }
        }

        if (!oldRow) { renderAll(); return; }

        try {
            await dbDelete(meta.table, id);
            await logAudit('MASTER', meta.table.toUpperCase(), `Hapus ${meta.label} ${descName}`, {
                ops: [{ action: 'upsert', table: meta.table, row: { ...oldRow } }]
            });
            await reloadSupabaseTables([meta.table]);
            renderAll();
            showToast(`${meta.label} "${descName}" berhasil dihapus.`);
        } catch (e) {
            console.error('deleteMasterItem Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menghapus data master.');
        }
    });
}

// ================= BACKUP & RESTORE JSON DATABASE (KHUSUS SUPERADMIN) =================
function sanitizeBackupRow(row) {
    const clean = {};
    Object.keys(row || {}).forEach(k => {
        if (k.startsWith('_')) return;
        if (row[k] !== undefined) clean[k] = row[k];
    });
    return clean;
}

async function downloadBackupJSON() {
    if (!isRealSuper()) {
        showToast('Fitur backup database hanya untuk Superadmin!', true);
        return;
    }
    if (typeof downloadFullBackupJSON !== 'function') {
        showToast('Modul backup database belum siap. Muat ulang halaman lalu coba lagi.', true);
        return;
    }
    const ok = await downloadFullBackupJSON();
    if (ok) {
        try { localStorage.setItem('AGM_LAST_BACKUP_AT', getWIBTimestamp()); } catch (e) {}
        if (activeMasterSub === 'backup') renderMasterTable();
    }
}

function restoreBackupJSON(inputEl) {
    if (!isRealSuper()) {
        showToast('Fitur restore database hanya untuk Superadmin!', true);
        return;
    }
    const file = inputEl?.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        try {
            const parsed = JSON.parse(String(reader.result || '{}'));
            const rawTables = parsed?.tables && typeof parsed.tables === 'object' ? parsed.tables : parsed;
            if (!rawTables || typeof rawTables !== 'object') {
                showToast('Format file JSON backup tidak valid!', true);
                return;
            }
            const tables = {};
            Object.keys(rawTables).forEach(k => {
                tables[k.toLowerCase()] = rawTables[k];
            });
            const hasKnownTable = ['pelanggan', 'user_admin', 'provider', 'paket', 'transaksi', 'riwayat_bayar_pelanggan', 'prospek_psb', 'maps_area', 'pengaturan_aplikasi']
                .some(name => Array.isArray(tables[name]));
            if (!hasKnownTable) {
                showToast('Format file JSON backup tidak valid!', true);
                return;
            }

            const totalRowsPreview = Object.values(tables).reduce((s, v) => s + (Array.isArray(v) ? v.length : 0), 0);

            askConfirm(
                'Konfirmasi Restore Database JSON',
                `Restore ${totalRowsPreview} baris data dari "${file.name}"? Data dengan ID yang sama akan diperbarui, data yang terhapus akan dikembalikan, dan PIN akun user yang sudah ada tetap aman tidak tertimpa.`,
                async () => {
                    if (!(await syncBeforeWrite())) return;

                    const orderedTables = [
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
                        { name: 'riwayat', pk: 'id' }
                    ];

                    const restoredWithTempPin = [];
                    const CHUNK_SIZE = 200;
                    let totalRestored = 0;

                    try {
                        for (const tbl of orderedTables) {
                            const rawRows = tables[tbl.name];
                            if (!Array.isArray(rawRows) || !rawRows.length) continue;

                            // Deduplikasi berdasarkan primary key agar batch upsert tidak gagal (anti ON CONFLICT duplicate row)
                            const uniqueMap = new Map();
                            rawRows.forEach(r => {
                                const normalized = typeof normalizeRestoreRow === 'function'
                                    ? normalizeRestoreRow(tbl.name, r)
                                    : sanitizeBackupRow(r);
                                const pkVal = normalized?.[tbl.pk];
                                if (pkVal) uniqueMap.set(pkVal, normalized);
                            });
                            const cleanRows = Array.from(uniqueMap.values());
                            if (!cleanRows.length) continue;

                            // Penanganan khusus user_admin:
                            // - User yang sudah ada di DB: UPDATE tanpa menyentuh kolom PIN (PIN aktif saat ini 100% aman!)
                            // - User baru / yang sempat terhapus di DB: INSERT pakai PIN backup (atau sementara '1234' jika kosong)
                            if (tbl.name === 'user_admin') {
                                const { data: freshAdminIds, error: admFetchErr } = await supabaseClient
                                    .from('user_admin')
                                    .select('id');
                                if (admFetchErr) throw new Error(`[user_admin check] ${admFetchErr.message}`);
                                const existingIds = new Set((freshAdminIds || state.admins || []).map(a => a.id));
                                for (const row of cleanRows) {
                                    if (existingIds.has(row.id)) {
                                        const { id, pin, ...updatePatch } = row;
                                        const { error } = await supabaseClient
                                            .from('user_admin')
                                            .update(updatePatch)
                                            .eq('id', id);
                                        if (error) {
                                            throw new Error(`[user_admin update ${id}] ${error.message || error.details || 'Error'}`);
                                        }
                                        totalRestored++;
                                    } else {
                                        const insertRow = { ...row };
                                        if (!insertRow.pin) {
                                            insertRow.pin = '1234';
                                            restoredWithTempPin.push(insertRow.username || insertRow.nama_lengkap || insertRow.id);
                                        }
                                        const { error } = await supabaseClient
                                            .from('user_admin')
                                            .insert(insertRow);
                                        if (error) {
                                            throw new Error(`[user_admin insert ${insertRow.id}] ${error.message || error.details || 'Error'}`);
                                        }
                                        totalRestored++;
                                    }
                                }
                                continue;
                            }

                            // Tabel lain: upsert bertahap per 200 baris agar stabil untuk database besar
                            for (let i = 0; i < cleanRows.length; i += CHUNK_SIZE) {
                                const chunk = cleanRows.slice(i, i + CHUNK_SIZE);
                                const { error } = await supabaseClient
                                    .from(tbl.name)
                                    .upsert(chunk, { onConflict: tbl.pk });
                                if (error) {
                                    throw new Error(`[${tbl.name}] ${error.message || error.details || error.hint || 'Gagal upsert'}`);
                                }
                                totalRestored += chunk.length;
                            }
                        }

                        await loadAllSupabaseData(false);
                        if (typeof ensureMapsAreaLoaded === 'function') await ensureMapsAreaLoaded(true);
                        if (typeof reconcileAllAdminBalancesInDB === 'function') {
                            await reconcileAllAdminBalancesInDB(false);
                        }
                        await logAudit('RESTORE', 'SISTEM', `Restore JSON backup (${totalRestored} baris) dari file ${file.name}`);
                        renderAll();

                        if (restoredWithTempPin.length > 0) {
                            showToast(`Restore ${totalRestored} baris selesai! User baru (${restoredWithTempPin.join(', ')}) diberi PIN sementara 1234, harap segera ubah.`);
                        } else {
                            showToast(`Restore ${totalRestored} baris JSON selesai & seluruh saldo disinkronkan!`);
                        }
                    } catch (err) {
                        console.error('restoreBackupJSON Error:', err);
                        const errMsg = err?.message || err?.details || (typeof err === 'object' ? JSON.stringify(err) : String(err));
                        showToast('Gagal restore JSON: ' + errMsg, true);
                    }
                }
            );
        } catch (err) {
            showToast('File JSON rusak atau tidak dapat dibaca.', true);
        } finally {
            inputEl.value = '';
        }
    };
    reader.readAsText(file);
}