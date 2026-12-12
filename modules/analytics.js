// ============================================================
// MODUL ANALITIK EKSEKUTIF & LAPORAN TUTUP BUKU (SUPERADMIN & ADMIN UTAMA)
// File: modules/analytics.js
// ============================================================

const _analyticsCharts = {
    finance: null,
    growth: null,
    adminRate: null,
    providerMix: null,
    arrearsAging: null,
    expenseMix: null,
    adminMyAging: null,
    adminMyTrend: null
};

let _analyticsMonthsRange = 6;
let _analyticsSelectedMonth = ''; // Format YYYY-MM
let _analyticsCollapsed = true;
let _analyticsToggleUserId = '';
let _analyticsLastSig = '';

function _buildAnalyticsRenderSig() {
    const trx = state.transactions || [];
    const pay = state.payments || [];
    const cust = state.customers || [];
    const adm = state.admins || [];
    const prosp = state.prospek || [];
    const isDark = document.documentElement.classList.contains('dark') ? '1' : '0';
    const priv = typeof isStatsPrivacyOn === 'function' ? (isStatsPrivacyOn() ? '1' : '0') : '0';
    const hiddenKey = typeof _hiddenStatCardIds !== 'undefined' ? Array.from(_hiddenStatCardIds).sort().join(',') : '';
    const lastTrx = trx.length ? `${trx[0].id}:${trx[0].nominal}:${trx[0].tanggal}:${trx[trx.length - 1].id}` : '';
    const lastPay = pay.length ? `${pay[0].id}:${pay[0].nominal}:${pay[0].status_setor}:${pay[pay.length - 1].id}` : '';
    const trxSum = trx.reduce((s, t) => s + Number(t.nominal || 0), 0);
    const paySum = pay.reduce((s, p) => s + Number(p.nominal || 0), 0);
    let lunasCnt = 0;
    let putusCnt = 0;
    for (let i = 0; i < cust.length; i++) {
        if (cust[i].status === 'Lunas') lunasCnt++;
        else if (cust[i].status === 'Putus') putusCnt++;
    }
    return [
        state.user?.id || '', state.user?.role || '',
        _analyticsCollapsed ? 'C' : 'O',
        _analyticsSelectedMonth, _analyticsMonthsRange,
        isDark, priv, hiddenKey,
        trx.length, trxSum, lastTrx,
        pay.length, paySum, lastPay,
        cust.length, lunasCnt, putusCnt,
        adm.length, prosp.length
    ].join('|');
}

function isInternalSetorTrx(t) {
    return t && t.jenis === 'Pengeluaran' && String(t.kategori || '').toLowerCase().trim() === 'setor kantor';
}

function getRecentMonthsList(count = 12) {
    const p = getWIBParts();
    let y = Number(p.year);
    let m = Number(p.month) - 1; // 0-11
    const arr = [];
    for (let i = 0; i < count; i++) {
        const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
        arr.push({
            ym,
            year: y,
            monthIdx: m,
            shortLabel: `${MONTHS_SHORT[m]} ${String(y).slice(-2)}`,
            periodShort: `${MONTHS_SHORT[m]} ${y}`,
            periodFull: `${MONTHS_FULL[m]} ${y}`
        });
        m--;
        if (m < 0) { m = 11; y--; }
    }
    return arr.reverse();
}

function computeMonthlyClosingReport(ym) {
    const [yStr, mStr] = String(ym || '').split('-');
    const year = Number(yStr) || Number(getWIBParts().year);
    const monthIdx = (Number(mStr) || Number(getWIBParts().month)) - 1;
    const periodShort = `${MONTHS_SHORT[monthIdx]} ${year}`;
    const periodFull = `${MONTHS_FULL[monthIdx]} ${year}`;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const endOfMonthISO = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    // 1. Target Tagihan Pelanggan Aktif sampai akhir bulan terpilih
    const eligibleCusts = state.customers.filter(c => {
        if (c.status === 'Putus') return false;
        if (c.tanggal_pasang && String(c.tanggal_pasang).slice(0, 10) > endOfMonthISO) return false;
        return true;
    });
    const totalTargetTagihan = eligibleCusts.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);

    // 2. Realisasi Pembayaran Tagihan untuk periode bulan terpilih
    const pShortLow = periodShort.toLowerCase();
    const pFullLow = periodFull.toLowerCase();
    const periodPayments = state.payments.filter(p => {
        const pb = String(p.periode_bulan || '').toLowerCase().trim();
        return pb === pShortLow || pb === pFullLow;
    });
    const paidCustIds = new Set(periodPayments.map(p => p.pelanggan_id));
    const totalRealisasiTagihan = periodPayments.reduce((s, p) => s + Number(p.nominal || 0), 0);
    const persenRealisasi = totalTargetTagihan > 0
        ? Math.min(100, Math.round((totalRealisasiTagihan / totalTargetTagihan) * 100))
        : 0;

    // 3. Arus Kas Transaksi di bulan terpilih (kecuali mutasi internal Setor Kantor)
    const payByTrxId = new Map();
    state.payments.forEach(p => {
        if (p.transaksi_id) payByTrxId.set(p.transaksi_id, p);
    });

    const monthTrxs = state.transactions.filter(t => String(t.tanggal || '').slice(0, 7) === ym);
    const monthTrxsNonSetor = monthTrxs.filter(t => !isInternalSetorTrx(t));

    let kasTagihanWifi = 0;
    let kasBiayaPasang = 0;
    let kasPemasukanLain = 0;
    let kasFeeKomisi = 0;
    let kasOperasionalLain = 0;
    let totalSetorInternal = 0;
    let kasBelumSetor = 0;

    monthTrxs.forEach(t => {
        const nom = Number(t.nominal || 0);
        const kat = String(t.kategori || '').toLowerCase().trim();
        if (t.jenis === 'Pemasukan') {
            if (kat.includes('tagihan wifi')) kasTagihanWifi += nom;
            else if (kat.includes('komisi psb') || kat.includes('biaya pasang')) kasBiayaPasang += nom;
            else kasPemasukanLain += nom;

            const linkedPay = payByTrxId.get(t.id);
            const settled = linkedPay && typeof isPaymentSettledStatus === 'function'
                ? isPaymentSettledStatus(linkedPay.status_setor)
                : true;
            if (linkedPay && !settled) {
                kasBelumSetor += nom;
            }
        } else {
            if (kat === 'setor kantor') totalSetorInternal += nom;
            else if (kat.includes('fee psb') || kat.includes('komisi bulanan')) kasFeeKomisi += nom;
            else kasOperasionalLain += nom;
        }
    });

    const totalPemasukan = kasTagihanWifi + kasBiayaPasang + kasPemasukanLain;
    const kasSudahMasukKantor = Math.max(0, totalPemasukan - kasBelumSetor);
    const totalPengeluaran = kasFeeKomisi + kasOperasionalLain;
    const labaBersih = totalPemasukan - totalPengeluaran;

    // 4. Pertumbuhan Pelanggan di bulan terpilih (prioritaskan kolom tanggal_putus)
    const newCustsCount = state.customers.filter(c => String(c.tanggal_pasang || '').slice(0, 7) === ym).length;
    const churnCustsCount = state.customers.filter(c => {
        if (c.status !== 'Putus') return false;
        const refDate = String(c.tanggal_putus || c.terakhir_bayar || c.tanggal_pasang || '').slice(0, 7);
        return refDate === ym;
    }).length;

    // 5. Performa Per Admin Wilayah untuk bulan terpilih
    const adminStats = state.admins
        .filter(a => a.role !== 'marketing')
        .map(a => {
            const custs = eligibleCusts.filter(c => c.admin_id === a.id);
            const totalCust = custs.length;
            const lunasCust = custs.filter(c => paidCustIds.has(c.id)).length;
            const targetRp = custs.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);
            const custIdSet = new Set(custs.map(c => c.id));
            const realisasiRp = periodPayments
                .filter(p => custIdSet.has(p.pelanggan_id))
                .reduce((s, p) => s + Number(p.nominal || 0), 0);
            const rate = totalCust > 0 ? Math.round((lunasCust / totalCust) * 100) : 0;
            return {
                id: a.id,
                nama: a.nama_lengkap,
                wilayah: a.wilayah || '-',
                totalCust,
                lunasCust,
                belumCust: Math.max(0, totalCust - lunasCust),
                targetRp,
                realisasiRp,
                rate
            };
        })
        .filter(x => x.totalCust > 0)
        .sort((a, b) => b.rate - a.rate || b.totalCust - a.totalCust);

    return {
        ym,
        periodShort,
        periodFull,
        eligibleCustCount: eligibleCusts.length,
        lunasCount: eligibleCusts.filter(c => paidCustIds.has(c.id)).length,
        totalTargetTagihan,
        totalRealisasiTagihan,
        persenRealisasi,
        kasTagihanWifi,
        kasBiayaPasang,
        kasPemasukanLain,
        totalPemasukan,
        kasSudahMasukKantor,
        kasBelumSetor,
        kasFeeKomisi,
        kasOperasionalLain,
        totalPengeluaran,
        totalSetorInternal,
        labaBersih,
        newCustsCount,
        churnCustsCount,
        adminStats,
        monthTrxsNonSetor
    };
}

function ensureAnalyticsContainer() {
    let sec = document.getElementById('superAnalyticsSection');
    if (sec) return sec;

    const trxTab = document.getElementById('tab-transaksi');
    if (!trxTab) return null;

    sec = document.createElement('div');
    sec.id = 'superAnalyticsSection';
    sec.className = 'hidden bg-white dark:bg-slate-900 rounded-2xl border border-amber-500/30 shadow-sm overflow-hidden mb-3';
    trxTab.insertAdjacentElement('afterbegin', sec);
    return sec;
}

function toggleAnalyticsPanel() {
    _analyticsCollapsed = !_analyticsCollapsed;
    if (typeof setUserTogglePref === 'function') setUserTogglePref('panel_analytics', _analyticsCollapsed);
    renderExecutiveAnalytics(true);
}

function changeAnalyticsRange(months) {
    _analyticsMonthsRange = Number(months) === 12 ? 12 : 6;
    renderExecutiveAnalytics(true);
}

function changeAnalyticsMonth(ym) {
    _analyticsSelectedMonth = ym;
    renderExecutiveAnalytics(true);
}

function destroyAnalyticsCharts() {
    Object.keys(_analyticsCharts).forEach(k => {
        if (_analyticsCharts[k]) {
            try { _analyticsCharts[k].destroy(); } catch (e) {}
            _analyticsCharts[k] = null;
        }
    });
}

function renderExecutiveAnalytics(force = false) {
    const sec = ensureAnalyticsContainer();
    if (!sec) return;

    if (!state.user) {
        _analyticsToggleUserId = '';
        _analyticsLastSig = '';
        destroyAnalyticsCharts();
        sec.classList.add('hidden');
        sec.innerHTML = '';
        return;
    }

    if (state.user.id !== _analyticsToggleUserId) {
        _analyticsToggleUserId = state.user.id;
        _analyticsCollapsed = typeof getUserTogglePref === 'function'
            ? getUserTogglePref('panel_analytics', true)
            : true;
    }

    if (!canViewAllExecutive()) {
        if (isCollector()) {
            const pSig = _buildAnalyticsRenderSig();
            if (!force && pSig === _analyticsLastSig && sec.innerHTML) return;
            _analyticsLastSig = pSig;
            renderAdminPersonalAnalytics(sec);
            return;
        }
        _analyticsLastSig = '';
        destroyAnalyticsCharts();
        sec.classList.add('hidden');
        sec.innerHTML = '';
        return;
    }

    sec.classList.remove('hidden');

    const months12 = getRecentMonthsList(12);
    if (!_analyticsSelectedMonth || !months12.some(m => m.ym === _analyticsSelectedMonth)) {
        _analyticsSelectedMonth = months12[months12.length - 1].ym;
    }

    const sig = _buildAnalyticsRenderSig();
    if (!force && sig === _analyticsLastSig && sec.innerHTML) {
        return;
    }
    _analyticsLastSig = sig;

    const report = computeMonthlyClosingReport(_analyticsSelectedMonth);
    const isProfit = report.labaBersih >= 0;

    sec.innerHTML = `
        <div class="p-3 sm:p-4 bg-gradient-to-r from-amber-500/10 via-transparent to-emerald-500/10 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
                <div class="w-8 h-8 rounded-xl gold-gradient text-slate-950 flex items-center justify-center font-black shrink-0 shadow">
                    <i class="fa-solid fa-chart-line"></i>
                </div>
                <div class="min-w-0">
                    <div class="text-xs sm:text-sm font-extrabold text-amber-500 truncate">Analitik Eksekutif &amp; Laporan Tutup Buku</div>
                    <div class="text-[10px] text-slate-400">${isAdminUtama() ? 'Mode Pantau (Read-Only)' : 'Superadmin'} • Laba Rugi bersih tanpa mutasi internal Setor Kantor</div>
                </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
                <select onchange="changeAnalyticsMonth(this.value)" class="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold text-amber-500 text-xs" title="Pilih Bulan Tutup Buku">
                    ${[...months12].reverse().map(m => `<option value="${m.ym}" ${m.ym === _analyticsSelectedMonth ? 'selected' : ''}>${escapeHtml(m.periodFull)}</option>`).join('')}
                </select>
                ${isSuper() ? `
                    <button onclick="exportClosingReportExcel()" class="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shadow flex items-center gap-1" title="Unduh Laporan Tutup Buku Excel">
                        <i class="fa-solid fa-file-excel"></i><span>Excel</span>
                    </button>
                    <button onclick="printClosingReportPDF()" class="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] shadow flex items-center gap-1" title="Cetak / Simpan PDF Tutup Buku">
                        <i class="fa-solid fa-file-pdf"></i><span>PDF</span>
                    </button>
                ` : ''}
                <button onclick="toggleAnalyticsPanel()" class="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 font-bold text-[11px] inline-flex items-center gap-1.5">
                    <i class="fa-solid fa-chevron-${_analyticsCollapsed ? 'down' : 'up'}"></i><span>${_analyticsCollapsed ? 'Buka' : 'Tutup'}</span>
                </button>
            </div>
        </div>

        <div class="${_analyticsCollapsed ? 'hidden' : 'block'} p-3 sm:p-4 space-y-4">
            <!-- RINGKASAN TUTUP BUKU BULAN TERPILIH -->
            <div class="space-y-2">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div class="text-[11px] font-extrabold uppercase text-slate-500 dark:text-slate-400">
                        <i class="fa-solid fa-book-bookmark text-amber-500 mr-1"></i>Ringkasan Tutup Buku: <span class="text-amber-500">${escapeHtml(report.periodFull)}</span>
                    </div>
                    <div class="text-[10px] text-slate-400">
                        Realisasi Tagihan: <b class="text-emerald-500">${report.lunasCount}/${report.eligibleCustCount} Client (${report.persenRealisasi}%)</b>
                    </div>
                </div>
                <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 stat-cards-compact">
                    <div class="p-2.5 rounded-xl border border-blue-500/30 bg-blue-500/10">
                        <div class="text-[10px] font-bold uppercase text-blue-400">Target Tagihan</div>
                        <div class="text-xs sm:text-sm font-black text-blue-500 mt-0.5">${formatStatRupiah(report.totalTargetTagihan)}</div>
                        <div class="text-[10px] text-slate-400">${report.eligibleCustCount} Client Aktif</div>
                    </div>
                    <div class="p-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10">
                        <div class="text-[10px] font-bold uppercase text-emerald-400">Terealisasi</div>
                        <div class="text-xs sm:text-sm font-black text-emerald-500 mt-0.5">${formatStatRupiah(report.totalRealisasiTagihan)}</div>
                        <div class="text-[10px] text-emerald-500 font-bold">${report.persenRealisasi}% Terbayar</div>
                    </div>
                    <div class="p-2.5 rounded-xl border border-cyan-500/30 bg-cyan-500/10">
                        <div class="text-[10px] font-bold uppercase text-cyan-400">Biaya Pasang</div>
                        <div class="text-xs sm:text-sm font-black text-cyan-500 mt-0.5">${formatStatRupiah(report.kasBiayaPasang)}</div>
                        <div class="text-[10px] text-slate-400">+${report.newCustsCount} Client Baru</div>
                    </div>
                    <div class="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10">
                        <div class="text-[10px] font-bold uppercase text-amber-500">Fee &amp; Komisi</div>
                        <div class="text-xs sm:text-sm font-black text-amber-500 mt-0.5">${formatStatRupiah(report.kasFeeKomisi)}</div>
                        <div class="text-[10px] text-slate-400">Fee PSB &amp; Bulanan</div>
                    </div>
                    <div class="p-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10">
                        <div class="text-[10px] font-bold uppercase text-rose-400">Operasional</div>
                        <div class="text-xs sm:text-sm font-black text-rose-500 mt-0.5">${formatStatRupiah(report.kasOperasionalLain)}</div>
                        <div class="text-[10px] text-slate-400">Non-Setor Kantor</div>
                    </div>
                    <div class="p-2.5 rounded-xl border ${isProfit ? 'border-emerald-500/50 bg-emerald-500/15' : 'border-rose-500/50 bg-rose-500/15'}">
                        <div class="text-[10px] font-bold uppercase ${isProfit ? 'text-emerald-500' : 'text-rose-500'}">Laba Bersih</div>
                        <div class="text-xs sm:text-sm font-black ${isProfit ? 'text-emerald-500' : 'text-rose-500'} mt-0.5">${formatStatRupiah(report.labaBersih)}</div>
                        <div class="text-[10px] text-slate-400">Net Cashflow</div>
                    </div>
                </div>

                <!-- REKONSILIASI TRANSPARAN POSISI KAS KANTOR VS ADMIN -->
                <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div class="text-slate-600 dark:text-slate-300">
                        <i class="fa-solid fa-scale-balanced text-amber-500 mr-1"></i>
                        <b>Posisi Pemasukan ${escapeHtml(report.periodShort)}:</b>
                        Total <b class="text-slate-800 dark:text-white">${formatStatRupiah(report.totalPemasukan)}</b>
                        &rarr; Sudah Masuk Kas Kantor <b class="text-emerald-500">${formatStatRupiah(report.kasSudahMasukKantor)}</b>
                        ${report.kasBelumSetor > 0
                            ? ` &bull; Masih di Admin (Belum Setor) <b class="text-purple-500">${formatStatRupiah(report.kasBelumSetor)}</b>`
                            : ` &bull; <b class="text-emerald-500">Semua sudah setor kantor</b>`}
                    </div>
                    <span class="text-[10px] text-slate-400">Tutup Buku berbasis omzet bulan berjalan (stabil lintas bulan)</span>
                </div>
            </div>

            <!-- KONTROL RENTANG GRAFIK -->
            <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div class="text-[11px] font-extrabold uppercase text-slate-500 dark:text-slate-400">
                    <i class="fa-solid fa-chart-column text-amber-500 mr-1"></i>Visualisasi Tren (${_analyticsMonthsRange} Bulan Terakhir)
                </div>
                <div class="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px] font-bold">
                    <button onclick="changeAnalyticsRange(6)" class="px-2.5 py-1 rounded-lg ${_analyticsMonthsRange === 6 ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'text-slate-500'}">6 Bulan</button>
                    <button onclick="changeAnalyticsRange(12)" class="px-2.5 py-1 rounded-lg ${_analyticsMonthsRange === 12 ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'text-slate-500'}">12 Bulan</button>
                </div>
            </div>

            <!-- 3 GRAFIK CHART.JS -->
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-money-bill-trend-up text-emerald-500 mr-1"></i>Pemasukan vs Pengeluaran
                    </div>
                    <div class="h-52 relative"><canvas id="chartFinanceTrend"></canvas></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-users-line text-blue-500 mr-1"></i>Pelanggan Baru vs Putus (Churn)
                    </div>
                    <div class="h-52 relative"><canvas id="chartGrowthTrend"></canvas></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-ranking-star text-amber-500 mr-1"></i>Kelancaran Bayar Admin (${escapeHtml(report.periodShort)})
                    </div>
                    <div class="h-52 relative"><canvas id="chartAdminCollection"></canvas></div>
                </div>
            </div>

            <!-- 3 GRAFIK TAMBAHAN: PROVIDER, AGING TUNGGAKAN & KOMPOSISI PENGELUARAN -->
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-3">
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-tower-broadcast text-sky-500 mr-1"></i>Komposisi Pelanggan &amp; Omset Provider
                    </div>
                    <div class="h-52 relative"><canvas id="chartProviderMix"></canvas></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-clock-rotate-left text-rose-500 mr-1"></i>Aging Tunggakan (1, 2, &ge;3 Bulan)
                    </div>
                    <div class="h-52 relative"><canvas id="chartArrearsAging"></canvas></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-chart-pie text-purple-500 mr-1"></i>Komposisi Pengeluaran (${escapeHtml(report.periodShort)})
                    </div>
                    <div class="h-52 relative"><canvas id="chartExpenseMix"></canvas></div>
                </div>
            </div>
        </div>
    `;

    if (!_analyticsCollapsed) {
        setTimeout(() => drawExecutiveCharts(report), 40);
    } else {
        destroyAnalyticsCharts();
    }
}

async function drawExecutiveCharts(selectedReport) {
    destroyAnalyticsCharts();
    try {
        if (typeof ensureChartJsLoaded === 'function') await ensureChartJsLoaded();
    } catch (e) {
        return;
    }
    if (typeof Chart === 'undefined') return;

    const isDark = document.documentElement.classList.contains('dark');
    const txtColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.14)';

    const months = getRecentMonthsList(_analyticsMonthsRange);
    const labels = months.map(m => m.shortLabel);

    const incomeSeries = [];
    const expenseSeries = [];
    const newCustSeries = [];
    const churnSeries = [];

    months.forEach(m => {
        let inc = 0;
        let exp = 0;
        state.transactions.forEach(t => {
            if (String(t.tanggal || '').slice(0, 7) !== m.ym) return;
            if (isInternalSetorTrx(t)) return;
            const nom = Number(t.nominal || 0);
            if (t.jenis === 'Pemasukan') inc += nom;
            else exp += nom;
        });
        incomeSeries.push(inc);
        expenseSeries.push(exp);

        const newCnt = state.customers.filter(c => String(c.tanggal_pasang || '').slice(0, 7) === m.ym).length;
        const churnCnt = state.customers.filter(c => {
            if (c.status !== 'Putus') return false;
            return String(c.tanggal_putus || c.terakhir_bayar || c.tanggal_pasang || '').slice(0, 7) === m.ym;
        }).length;
        newCustSeries.push(newCnt);
        churnSeries.push(churnCnt);
    });

    const formatShortRp = (val) => {
        const n = Number(val || 0);
        if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(1).replace('.0', '') + 'jt';
        if (Math.abs(n) >= 1000) return Math.round(n / 1000) + 'rb';
        return String(n);
    };

    // 1. Grafik Pemasukan vs Pengeluaran
    const ctxFin = document.getElementById('chartFinanceTrend');
    if (ctxFin) {
        _analyticsCharts.finance = new Chart(ctxFin, {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Pemasukan',
                        data: incomeSeries,
                        backgroundColor: 'rgba(16, 185, 129, 0.8)',
                        borderRadius: 6
                    },
                    {
                        label: 'Pengeluaran',
                        data: expenseSeries,
                        backgroundColor: 'rgba(244, 63, 94, 0.8)',
                        borderRadius: 6
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: txtColor, boxWidth: 10, font: { size: 10 } } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => `${ctx.dataset.label}: ${formatRupiah(ctx.parsed.y)}`
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } },
                    y: { ticks: { color: txtColor, font: { size: 10 }, callback: formatShortRp }, grid: { color: gridColor } }
                }
            }
        });
    }

    // 2. Grafik Pelanggan Baru vs Putus
    const ctxGrow = document.getElementById('chartGrowthTrend');
    if (ctxGrow) {
        _analyticsCharts.growth = new Chart(ctxGrow, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Pelanggan Baru',
                        data: newCustSeries,
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59, 130, 246, 0.18)',
                        fill: true,
                        tension: 0.35,
                        pointRadius: 3
                    },
                    {
                        label: 'Putus (Churn)',
                        data: churnSeries,
                        borderColor: '#f43f5e',
                        backgroundColor: 'rgba(244, 63, 94, 0.12)',
                        fill: true,
                        tension: 0.35,
                        pointRadius: 3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: txtColor, boxWidth: 10, font: { size: 10 } } }
                },
                scales: {
                    x: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: txtColor, font: { size: 10 }, precision: 0 }, grid: { color: gridColor } }
                }
            }
        });
    }

    // 3. Grafik Kelancaran Bayar per Admin Wilayah (%)
    const ctxAdm = document.getElementById('chartAdminCollection');
    if (ctxAdm) {
        const stats = selectedReport.adminStats || [];
        const admLabels = stats.length ? stats.map(s => s.nama.split(' ').slice(0, 2).join(' ')) : ['Belum ada data'];
        const admValues = stats.length ? stats.map(s => s.rate) : [0];
        const admColors = stats.length
            ? stats.map(s => s.rate >= 80 ? 'rgba(16, 185, 129, 0.85)' : s.rate >= 50 ? 'rgba(245, 158, 11, 0.85)' : 'rgba(244, 63, 94, 0.85)')
            : ['rgba(148, 163, 184, 0.4)'];

        _analyticsCharts.adminRate = new Chart(ctxAdm, {
            type: 'bar',
            data: {
                labels: admLabels,
                datasets: [{
                    label: '% Lunas',
                    data: admValues,
                    backgroundColor: admColors,
                    borderRadius: 6
                }]
            },
            options: {
                indexAxis: 'y',
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const st = stats[ctx.dataIndex];
                                if (!st) return '0%';
                                return `${st.rate}% (${st.lunasCust}/${st.totalCust} Client • ${formatRupiah(st.realisasiRp)})`;
                            }
                        }
                    }
                },
                scales: {
                    x: { min: 0, max: 100, ticks: { color: txtColor, font: { size: 10 }, callback: v => v + '%' }, grid: { color: gridColor } },
                    y: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } }
                }
            }
        });
    }

    // 4. Grafik Komposisi Pelanggan & Omset per Provider
    const ctxProv = document.getElementById('chartProviderMix');
    if (ctxProv) {
        const provMap = new Map();
        (state.customers || []).forEach(c => {
            if (c.status === 'Putus') return;
            const pid = c.provider_id || 'NONE';
            const pName = pid === 'NONE' ? 'Tanpa Provider' : getProviderName(pid);
            if (!provMap.has(pid)) provMap.set(pid, { name: pName, count: 0, omset: 0 });
            const item = provMap.get(pid);
            item.count++;
            item.omset += getPackagePrice(c.paket_id);
        });
        const provArr = Array.from(provMap.values()).sort((a, b) => b.count - a.count);
        const palette = ['#3b82f6', '#10b981', '#cba85c', '#8b5cf6', '#f97316', '#ec4899', '#14b8a6', '#64748b'];

        _analyticsCharts.providerMix = new Chart(ctxProv, {
            type: 'doughnut',
            data: {
                labels: provArr.length ? provArr.map(x => x.name) : ['Belum ada data'],
                datasets: [{
                    data: provArr.length ? provArr.map(x => x.count) : [1],
                    backgroundColor: provArr.length ? provArr.map((_, i) => palette[i % palette.length]) : ['rgba(148,163,184,0.3)'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '58%',
                plugins: {
                    legend: { position: 'bottom', labels: { color: txtColor, boxWidth: 10, font: { size: 10 } } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const it = provArr[ctx.dataIndex];
                                if (!it) return 'Belum ada data';
                                return `${it.name}: ${it.count} Client (${formatRupiah(it.omset)}/bln)`;
                            }
                        }
                    }
                }
            }
        });
    }

    // 5. Grafik Aging Tunggakan (1 Bulan, 2 Bulan, >=3 Bulan)
    const ctxAge = document.getElementById('chartArrearsAging');
    if (ctxAge) {
        const curWib = getWIBParts();
        const curY = Number(curWib.year);
        const curM = Number(curWib.month) - 1;
        const buckets = [
            { label: '1 Bulan', count: 0, nominal: 0 },
            { label: '2 Bulan', count: 0, nominal: 0 },
            { label: '≥ 3 Bulan', count: 0, nominal: 0 }
        ];

        (state.customers || []).forEach(c => {
            if (c.status === 'Lunas' || c.status === 'Putus') return;
            const um = typeof getUnpaidMonthsUpTo === 'function' ? getUnpaidMonthsUpTo(c, curY, curM) : [];
            const cnt = um.length;
            if (cnt <= 0) return;
            const bIdx = cnt === 1 ? 0 : cnt === 2 ? 1 : 2;
            buckets[bIdx].count++;
            buckets[bIdx].nominal += cnt * getPackagePrice(c.paket_id);
        });

        _analyticsCharts.arrearsAging = new Chart(ctxAge, {
            type: 'bar',
            data: {
                labels: buckets.map(b => b.label),
                datasets: [{
                    label: 'Jumlah Client',
                    data: buckets.map(b => b.count),
                    backgroundColor: ['rgba(245, 158, 11, 0.8)', 'rgba(249, 115, 22, 0.85)', 'rgba(225, 29, 72, 0.85)'],
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const b = buckets[ctx.dataIndex];
                                return `${b.count} Client • Estimasi ${formatRupiah(b.nominal)}`;
                            }
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: txtColor, font: { size: 10 }, precision: 0 }, grid: { color: gridColor } }
                }
            }
        });
    }

    // 6. Grafik Komposisi Pengeluaran (Fee PSB, Komisi Bulanan, Operasional Lain)
    const ctxExp = document.getElementById('chartExpenseMix');
    if (ctxExp) {
        let outFeePsb = 0;
        let outKomisiBln = 0;
        let outOpsLain = 0;
        (state.transactions || []).forEach(t => {
            if (t.jenis !== 'Pengeluaran') return;
            if (String(t.tanggal || '').slice(0, 7) !== selectedReport.ym) return;
            const kat = String(t.kategori || '').toLowerCase().trim();
            if (kat === 'setor kantor') return;
            const nom = Number(t.nominal || 0);
            if (kat.includes('fee psb')) outFeePsb += nom;
            else if (kat.includes('komisi bulanan')) outKomisiBln += nom;
            else outOpsLain += nom;
        });

        const expItems = [
            { label: 'Fee PSB', val: outFeePsb, color: '#cba85c' },
            { label: 'Komisi Bulanan', val: outKomisiBln, color: '#14b8a6' },
            { label: 'Operasional Lain', val: outOpsLain, color: '#e07a8a' }
        ].filter(x => x.val > 0);

        _analyticsCharts.expenseMix = new Chart(ctxExp, {
            type: 'doughnut',
            data: {
                labels: expItems.length ? expItems.map(x => x.label) : ['Belum ada pengeluaran'],
                datasets: [{
                    data: expItems.length ? expItems.map(x => x.val) : [1],
                    backgroundColor: expItems.length ? expItems.map(x => x.color) : ['rgba(148,163,184,0.3)'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '58%',
                plugins: {
                    legend: { position: 'bottom', labels: { color: txtColor, boxWidth: 10, font: { size: 10 } } },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const it = expItems[ctx.dataIndex];
                                if (!it) return 'Rp 0';
                                return `${it.label}: ${formatRupiah(it.val)}`;
                            }
                        }
                    }
                }
            }
        });
    }
}

// ================= STATISTIK & TARGET WILAYAH SAYA (KHUSUS ADMIN WILAYAH) =================
function renderAdminPersonalAnalytics(sec) {
    if (!sec || !state.user) return;
    sec.classList.remove('hidden');

    const uid = state.user.id;
    const adm = stateIndex.admins.get(uid) || state.user;
    const periodCode = typeof getCurrentPeriodCode === 'function' ? getCurrentPeriodCode() : getCurrentYearMonthWIB();
    const curPeriod = getCurrentPeriodLabel();

    const myCusts = (state.customers || []).filter(c => c.admin_id === uid && c.status !== 'Putus');
    const myLunas = myCusts.filter(c => c.status === 'Lunas').length;
    const pctLunas = myCusts.length > 0 ? Math.round((myLunas / myCusts.length) * 100) : 0;

    const komInfo = typeof getAdminKomisiInfo === 'function'
        ? getAdminKomisiInfo(adm, periodCode)
        : { newThisMonth: 0, targetBaru: 1, isFrozen: false, isChurnForfeited: false, rateStatus: 'PENUH', appliedRate: 0, earlyChurnCount: 0, syaratGantiFreelance: 0 };
    const pctPsb = komInfo.targetBaru > 0 ? Math.min(100, Math.round((komInfo.newThisMonth / komInfo.targetBaru) * 100)) : 0;

    const statusBadge = komInfo.isChurnForfeited
        ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">Tarif Dasar ${komInfo.appliedRate}% (Putus &lt;6 Bln • Butuh ${komInfo.syaratGantiFreelance} Baru)</span>`
        : komInfo.isFrozen
        ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">Komisi Beku (0 Baru ${komInfo.zeroStreak} Bln)</span>`
        : komInfo.rateStatus === 'PENUH'
        ? `<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">Target Tercapai (${komInfo.appliedRate}%)</span>`
        : `<span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-bold">Belum Target (${komInfo.appliedRate}%)</span>`;

    sec.innerHTML = `
        <div class="p-3 sm:p-4 bg-gradient-to-r from-sky-500/10 via-transparent to-amber-500/10 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
                <div class="w-8 h-8 rounded-xl gold-gradient text-slate-950 flex items-center justify-center font-black shrink-0 shadow">
                    <i class="fa-solid fa-chart-simple"></i>
                </div>
                <div class="min-w-0">
                    <div class="text-xs sm:text-sm font-extrabold text-amber-500 truncate">Statistik &amp; Target Wilayah Saya (${escapeHtml(curPeriod)})</div>
                    <div class="text-[10px] text-slate-400">${escapeHtml(adm.nama_lengkap)} • Wilayah ${escapeHtml(adm.wilayah || '-')}</div>
                </div>
            </div>
            <button onclick="toggleAnalyticsPanel()" class="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 font-bold text-[11px] inline-flex items-center gap-1.5">
                <i class="fa-solid fa-chevron-${_analyticsCollapsed ? 'down' : 'up'}"></i><span>${_analyticsCollapsed ? 'Buka' : 'Tutup'}</span>
            </button>
        </div>

        <div class="${_analyticsCollapsed ? 'hidden' : 'block'} p-3 sm:p-4 space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div class="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                    <div class="flex items-center justify-between">
                        <span class="text-[10px] font-bold uppercase text-emerald-500">Progress Lunas Wilayah Saya</span>
                        <span class="text-xs font-black text-emerald-500">${pctLunas}%</span>
                    </div>
                    <div class="text-sm font-black">${myLunas} / ${myCusts.length} Client Lunas</div>
                    <div class="w-full h-1.5 rounded-full bg-emerald-500/20 overflow-hidden">
                        <div class="h-full rounded-full bg-emerald-500" style="width:${pctLunas}%"></div>
                    </div>
                </div>
                <div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                    <div class="flex items-center justify-between gap-1">
                        <span class="text-[10px] font-bold uppercase text-amber-500">Target Pasang Baru (PSB)</span>
                        ${statusBadge}
                    </div>
                    <div class="text-sm font-black">${komInfo.newThisMonth} / ${komInfo.targetBaru} Client Baru</div>
                    <div class="w-full h-1.5 rounded-full bg-amber-500/20 overflow-hidden">
                        <div class="h-full rounded-full bg-amber-500" style="width:${pctPsb}%"></div>
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-clock-rotate-left text-rose-500 mr-1"></i>Aging Tunggakan Wilayah Saya (1, 2, &ge;3 Bulan)
                    </div>
                    <div class="h-48 relative"><canvas id="chartAdminMyAging"></canvas></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800">
                    <div class="text-xs font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                        <i class="fa-solid fa-users-line text-blue-500 mr-1"></i>Tren Pasang Baru vs Putus Saya (6 Bulan)
                    </div>
                    <div class="h-48 relative"><canvas id="chartAdminMyTrend"></canvas></div>
                </div>
            </div>
        </div>
    `;

    if (!_analyticsCollapsed) {
        setTimeout(() => drawAdminPersonalCharts(uid), 40);
    } else {
        destroyAnalyticsCharts();
    }
}

async function drawAdminPersonalCharts(uid) {
    destroyAnalyticsCharts();
    try {
        if (typeof ensureChartJsLoaded === 'function') await ensureChartJsLoaded();
    } catch (e) {
        return;
    }
    if (typeof Chart === 'undefined') return;

    const isDark = document.documentElement.classList.contains('dark');
    const txtColor = isDark ? '#cbd5e1' : '#334155';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.14)';

    // 1. Aging Tunggakan Wilayah Saya
    const ctxAge = document.getElementById('chartAdminMyAging');
    if (ctxAge) {
        const curWib = getWIBParts();
        const curY = Number(curWib.year);
        const curM = Number(curWib.month) - 1;
        const buckets = [
            { label: '1 Bulan', count: 0, nominal: 0 },
            { label: '2 Bulan', count: 0, nominal: 0 },
            { label: '≥ 3 Bulan', count: 0, nominal: 0 }
        ];
        (state.customers || []).forEach(c => {
            if (c.admin_id !== uid || c.status === 'Lunas' || c.status === 'Putus') return;
            const um = typeof getUnpaidMonthsUpTo === 'function' ? getUnpaidMonthsUpTo(c, curY, curM) : [];
            const cnt = um.length;
            if (cnt <= 0) return;
            const bIdx = cnt === 1 ? 0 : cnt === 2 ? 1 : 2;
            buckets[bIdx].count++;
            buckets[bIdx].nominal += cnt * getPackagePrice(c.paket_id);
        });

        _analyticsCharts.adminMyAging = new Chart(ctxAge, {
            type: 'bar',
            data: {
                labels: buckets.map(b => b.label),
                datasets: [{
                    label: 'Jumlah Client',
                    data: buckets.map(b => b.count),
                    backgroundColor: ['rgba(245, 158, 11, 0.8)', 'rgba(249, 115, 22, 0.85)', 'rgba(225, 29, 72, 0.85)'],
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx) => {
                                const b = buckets[ctx.dataIndex];
                                return `${b.count} Client • Estimasi ${formatRupiah(b.nominal)}`;
                            }
                        }
                    }
                },
                scales: {
                    x: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: txtColor, font: { size: 10 }, precision: 0 }, grid: { color: gridColor } }
                }
            }
        });
    }

    // 2. Tren Pasang Baru vs Putus 6 Bulan Pribadi
    const ctxTrend = document.getElementById('chartAdminMyTrend');
    if (ctxTrend) {
        const months = getRecentMonthsList(6);
        const labels = months.map(m => m.shortLabel);
        const newSeries = months.map(m =>
            (state.customers || []).filter(c => (c.admin_id === uid || c.marketing_id === uid) && String(c.tanggal_pasang || '').slice(0, 7) === m.ym).length
        );
        const churnSeries = months.map(m =>
            (state.customers || []).filter(c => {
                if (c.admin_id !== uid || c.status !== 'Putus') return false;
                const refDate = String(c.tanggal_putus || c.terakhir_bayar || c.tanggal_pasang || '').slice(0, 7);
                return refDate === m.ym;
            }).length
        );

        _analyticsCharts.adminMyTrend = new Chart(ctxTrend, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Pasang Baru',
                        data: newSeries,
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59, 130, 246, 0.18)',
                        fill: true,
                        tension: 0.35,
                        pointRadius: 3
                    },
                    {
                        label: 'Putus',
                        data: churnSeries,
                        borderColor: '#f43f5e',
                        backgroundColor: 'rgba(244, 63, 94, 0.12)',
                        fill: true,
                        tension: 0.35,
                        pointRadius: 3
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { labels: { color: txtColor, boxWidth: 10, font: { size: 10 } } }
                },
                scales: {
                    x: { ticks: { color: txtColor, font: { size: 10 } }, grid: { display: false } },
                    y: { beginAtZero: true, ticks: { color: txtColor, font: { size: 10 }, precision: 0 }, grid: { color: gridColor } }
                }
            }
        });
    }
}

// ================= EXPORT LAPORAN TUTUP BUKU EXCEL (.XLSX) =================
async function exportClosingReportExcel() {
    if (!isSuper()) return;
    try {
        if (typeof ensureXlsxLoaded === 'function') await ensureXlsxLoaded();
    } catch (e) {}
    if (typeof XLSX === 'undefined') {
        showToast('Library Excel belum siap. Muat ulang halaman.', true);
        return;
    }

    const r = computeMonthlyClosingReport(_analyticsSelectedMonth);
    const cfg = state.settings || {};

    const summaryRows = [
        ['LAPORAN TUTUP BUKU BULANAN', cfg.invCompany || 'ARTHA GLOBAL MANDIRI'],
        ['Periode', r.periodFull],
        ['Dicetak Pada', getWIBTimestamp()],
        ['Dicetak Oleh', state.user?.nama_lengkap || 'Superadmin'],
        [],
        ['RINGKASAN KEUANGAN & TAGIHAN', 'NOMINAL / NILAI', 'KETERANGAN'],
        ['Total Target Tagihan Aktif', r.totalTargetTagihan, `${r.eligibleCustCount} Pelanggan Aktif`],
        ['Total Tagihan Terealisasi', r.totalRealisasiTagihan, `${r.lunasCount}/${r.eligibleCustCount} Lunas (${r.persenRealisasi}%)`],
        ['Pemasukan Pembayaran WiFi (Kas)', r.kasTagihanWifi, 'Pembukuan Pemasukan Tagihan WiFi'],
        ['Pemasukan Biaya Pasang (PSB)', r.kasBiayaPasang, `+${r.newCustsCount} Pelanggan Baru`],
        ['Pemasukan Lainnya', r.kasPemasukanLain, 'Pemasukan kas di luar WiFi & PSB'],
        ['TOTAL PEMASUKAN BERSIH', r.totalPemasukan, 'Seluruh pembayaran pelanggan di bulan ini'],
        ['  - Sudah Masuk Kas Kantor', r.kasSudahMasukKantor, 'Tersinkron dengan tab Arus Kas Kantor'],
        ['  - Masih di Admin (Belum Setor)', r.kasBelumSetor, 'Menunggu konfirmasi Setor Kantor'],
        ['Pengeluaran Fee PSB & Komisi Bulanan', r.kasFeeKomisi, 'Fee PSB Mitra + Komisi Bulanan Mitra'],
        ['Pengeluaran Operasional Lainnya', r.kasOperasionalLain, 'Di luar mutasi internal Setor Kantor'],
        ['TOTAL PENGELUARAN OPERASIONAL', r.totalPengeluaran, ''],
        ['LABA BERSIH (NET PROFIT)', r.labaBersih, r.labaBersih >= 0 ? 'SURPLUS' : 'DEFISIT'],
        ['Catatan: Mutasi Internal Setor Kantor', r.totalSetorInternal, 'Tidak dihitung sebagai pengeluaran Artha Global Mandiri'],
        [],
        ['PERFORMA PENAGIHAN PER ADMIN WILAYAH', 'TOTAL CLIENT', 'LUNAS', 'BELUM LUNAS', 'KELANCARAN (%)', 'TARGET (RP)', 'TEREALISASI (RP)'],
        ...r.adminStats.map(a => [a.nama, a.totalCust, a.lunasCust, a.belumCust, `${a.rate}%`, a.targetRp, a.realisasiRp])
    ];

    const trxRows = [
        ['TANGGAL', 'JENIS', 'KATEGORI', 'NOMINAL', 'ADMIN', 'KETERANGAN'],
        ...r.monthTrxsNonSetor.map(t => [
            t.tanggal || '-',
            t.jenis || '-',
            t.kategori || '-',
            Number(t.nominal || 0),
            getAdminName(t.admin_id),
            t.keterangan || '-'
        ])
    ];

    const wb = XLSX.utils.book_new();
    const ws1 = XLSX.utils.aoa_to_sheet(summaryRows);
    ws1['!cols'] = [{ wch: 38 }, { wch: 22 }, { wch: 38 }, { wch: 15 }, { wch: 16 }, { wch: 18 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, ws1, 'Ringkasan Tutup Buku');

    const ws2 = XLSX.utils.aoa_to_sheet(trxRows);
    ws2['!cols'] = [{ wch: 14 }, { wch: 14 }, { wch: 26 }, { wch: 16 }, { wch: 20 }, { wch: 48 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Rincian Transaksi');

    const filename = `Laporan-Tutup-Buku-${r.ym}.xlsx`;
    XLSX.writeFile(wb, filename);
    showToast(`Laporan Tutup Buku diunduh: ${filename}`);
}

// ================= CETAK / SIMPAN PDF LAPORAN TUTUP BUKU (A4) =================
function printClosingReportPDF() {
    if (!isSuper()) return;
    const r = computeMonthlyClosingReport(_analyticsSelectedMonth);
    const cfg = state.settings || {};

    const w = window.open('', '_blank', 'width=900,height=750');
    if (!w) {
        showToast('Izinkan pop-up browser untuk mencetak / menyimpan PDF.', true);
        return;
    }

    const adminTableRows = r.adminStats.length ? r.adminStats.map((a, idx) => `
        <tr class="border-b border-slate-200">
            <td class="py-1.5 px-2">${idx + 1}</td>
            <td class="py-1.5 px-2 font-bold">${escapeHtml(a.nama)}</td>
            <td class="py-1.5 px-2 text-center">${a.totalCust}</td>
            <td class="py-1.5 px-2 text-center text-emerald-700 font-bold">${a.lunasCust}</td>
            <td class="py-1.5 px-2 text-center text-rose-600">${a.belumCust}</td>
            <td class="py-1.5 px-2 text-center font-extrabold">${a.rate}%</td>
            <td class="py-1.5 px-2 text-right">${formatRupiah(a.targetRp)}</td>
            <td class="py-1.5 px-2 text-right font-bold text-emerald-700">${formatRupiah(a.realisasiRp)}</td>
        </tr>
    `).join('') : `<tr><td colspan="8" class="p-3 text-center text-slate-400">Tidak ada data admin wilayah pada periode ini.</td></tr>`;

    w.document.write(`<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>Laporan Tutup Buku - ${escapeHtml(r.periodFull)}</title>
    <script src="https://cdn.tailwindcss.com"><\/script>
    <style>
        body { font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        @page { size: A4; margin: 14mm; }
        @media print { .no-print { display: none !important; } body { padding: 0 !important; } }
    </style>
</head>
<body class="bg-white text-slate-900 p-6 font-sans text-xs">
    <div class="max-w-3xl mx-auto space-y-5">
        <div class="flex items-center justify-between border-b-2 border-slate-800 pb-3">
            <div class="flex items-center gap-3">
                <img src="assets/logo.png" alt="Logo" class="h-12 object-contain" onerror="this.style.display='none'">
                <div>
                    <div class="text-base font-black uppercase tracking-wide">${escapeHtml(cfg.invCompany || 'ARTHA GLOBAL MANDIRI')}</div>
                    <div class="text-[11px] text-slate-600">${escapeHtml(cfg.invTagline || '')}</div>
                    <div class="text-[10px] text-slate-500">${escapeHtml(cfg.invAddress || '')}</div>
                </div>
            </div>
            <div class="text-right">
                <div class="text-sm font-black uppercase text-slate-800">LAPORAN TUTUP BUKU BULANAN</div>
                <div class="text-xs font-bold text-amber-700">Periode: ${escapeHtml(r.periodFull)}</div>
                <div class="text-[10px] text-slate-500">Dicetak: ${escapeHtml(getWIBTimestamp())}</div>
            </div>
        </div>

        <div class="grid grid-cols-3 gap-2.5">
            <div class="p-3 rounded-xl border border-slate-300 bg-slate-50">
                <div class="text-[10px] font-bold uppercase text-slate-500">Target Tagihan (${r.eligibleCustCount} Client)</div>
                <div class="text-sm font-black text-slate-800 mt-0.5">${formatRupiah(r.totalTargetTagihan)}</div>
            </div>
            <div class="p-3 rounded-xl border border-emerald-300 bg-emerald-50">
                <div class="text-[10px] font-bold uppercase text-emerald-700">Realisasi Tagihan (${r.persenRealisasi}%)</div>
                <div class="text-sm font-black text-emerald-700 mt-0.5">${formatRupiah(r.totalRealisasiTagihan)}</div>
            </div>
            <div class="p-3 rounded-xl border ${r.labaBersih >= 0 ? 'border-emerald-400 bg-emerald-50' : 'border-rose-400 bg-rose-50'}">
                <div class="text-[10px] font-bold uppercase ${r.labaBersih >= 0 ? 'text-emerald-700' : 'text-rose-700'}">Laba Bersih Bulan Ini</div>
                <div class="text-sm font-black ${r.labaBersih >= 0 ? 'text-emerald-700' : 'text-rose-700'} mt-0.5">${formatRupiah(r.labaBersih)}</div>
            </div>
        </div>

        <div>
            <div class="font-black uppercase text-[11px] text-slate-700 mb-1.5">1. Ringkasan Laba Rugi &amp; Arus Kas</div>
            <table class="w-full border border-slate-300 text-xs">
                <tbody>
                    <tr class="bg-slate-100 font-bold"><td class="p-2" colspan="2">PEMASUKAN</td></tr>
                    <tr class="border-t border-slate-200"><td class="p-2 pl-4">Pembayaran Tagihan WiFi</td><td class="p-2 text-right font-semibold">${formatRupiah(r.kasTagihanWifi)}</td></tr>
                    <tr class="border-t border-slate-200"><td class="p-2 pl-4">Biaya Pasang Baru (PSB) — ${r.newCustsCount} Pelanggan Baru</td><td class="p-2 text-right font-semibold">${formatRupiah(r.kasBiayaPasang)}</td></tr>
                    <tr class="border-t border-slate-200"><td class="p-2 pl-4">Pemasukan Lainnya</td><td class="p-2 text-right font-semibold">${formatRupiah(r.kasPemasukanLain)}</td></tr>
                    <tr class="border-t border-slate-300 bg-emerald-50 font-black text-emerald-800"><td class="p-2">TOTAL PEMASUKAN</td><td class="p-2 text-right">${formatRupiah(r.totalPemasukan)}</td></tr>
                    <tr class="border-t border-slate-200 text-[11px] text-slate-600"><td class="py-1.5 px-2 pl-6">&bull; Sudah Masuk Kas Kantor: <b>${formatRupiah(r.kasSudahMasukKantor)}</b></td><td class="py-1.5 px-2 text-right">Belum Setor (Di Admin): <b class="text-purple-700">${formatRupiah(r.kasBelumSetor)}</b></td></tr>

                    <tr class="bg-slate-100 font-bold border-t border-slate-300"><td class="p-2" colspan="2">PENGELUARAN OPERASIONAL</td></tr>
                    <tr class="border-t border-slate-200"><td class="p-2 pl-4">Fee PSB &amp; Komisi Bulanan</td><td class="p-2 text-right font-semibold">${formatRupiah(r.kasFeeKomisi)}</td></tr>
                    <tr class="border-t border-slate-200"><td class="p-2 pl-4">Pengeluaran Operasional Lainnya</td><td class="p-2 text-right font-semibold">${formatRupiah(r.kasOperasionalLain)}</td></tr>
                    <tr class="border-t border-slate-300 bg-rose-50 font-black text-rose-800"><td class="p-2">TOTAL PENGELUARAN</td><td class="p-2 text-right">${formatRupiah(r.totalPengeluaran)}</td></tr>

                    <tr class="border-t-2 border-slate-800 bg-amber-50 font-black text-sm">
                        <td class="p-2.5">LABA BERSIH (NET PROFIT)</td>
                        <td class="p-2.5 text-right ${r.labaBersih >= 0 ? 'text-emerald-700' : 'text-rose-700'}">${formatRupiah(r.labaBersih)}</td>
                    </tr>
                </tbody>
            </table>
            <div class="text-[10px] text-slate-500 mt-1 italic">
                * Mutasi internal Setor Kantor bulan ini sebesar ${formatRupiah(r.totalSetorInternal)} tidak dihitung sebagai beban pengeluaran Artha Global Mandiri. Pelanggan Putus (Churn) periode ini: ${r.churnCustsCount} client.
            </div>
        </div>

        <div>
            <div class="font-black uppercase text-[11px] text-slate-700 mb-1.5">2. Rekap Kelancaran Penagihan Per Admin Wilayah</div>
            <table class="w-full border border-slate-300 text-xs">
                <thead class="bg-slate-100 text-[10px] uppercase">
                    <tr class="border-b border-slate-300">
                        <th class="py-1.5 px-2 text-left">No</th>
                        <th class="py-1.5 px-2 text-left">Admin Wilayah</th>
                        <th class="py-1.5 px-2 text-center">Aktif</th>
                        <th class="py-1.5 px-2 text-center">Lunas</th>
                        <th class="py-1.5 px-2 text-center">Belum</th>
                        <th class="py-1.5 px-2 text-center">%</th>
                        <th class="py-1.5 px-2 text-right">Target</th>
                        <th class="py-1.5 px-2 text-right">Terealisasi</th>
                    </tr>
                </thead>
                <tbody>${adminTableRows}</tbody>
            </table>
        </div>

        <div class="pt-6 flex justify-between items-end text-xs">
            <div class="text-[10px] text-slate-500">
                Dokumen ini dibuat otomatis oleh Sistem Billing<br>
                <b>${escapeHtml(cfg.invCompany || 'ARTHA GLOBAL MANDIRI')}</b>
            </div>
            <div class="text-center w-48">
                <div class="text-[11px] text-slate-600 mb-12">Mengetahui, Superadmin</div>
                <div class="border-t border-slate-800 pt-1 font-bold">${escapeHtml(state.user?.nama_lengkap || 'Superadmin')}</div>
            </div>
        </div>

        <div class="no-print pt-4 flex justify-center gap-2">
            <button onclick="window.print()" class="px-5 py-2 rounded-xl bg-slate-900 text-amber-300 font-bold text-xs shadow">Cetak / Simpan sebagai PDF</button>
            <button onclick="window.close()" class="px-4 py-2 rounded-xl bg-slate-200 text-slate-700 font-bold text-xs">Tutup</button>
        </div>
    </div>
    <script>
        window.addEventListener('load', () => {
            const go = () => setTimeout(() => window.print(), 250);
            if (document.fonts && document.fonts.ready) document.fonts.ready.then(go);
            else go();
        });
    <\/script>
</body>
</html>`);
    w.document.close();
}