// ============================================================
// MODUL DASHBOARD (4 KARTU INTI) & 9 KARTU PELANGGAN (modules/dashboard.js)
// ============================================================

const _scopedCustsForSetor = {
    DASHBOARD: [],
    PELANGGAN: []
};

const _scopedUnfilteredFlag = {
    DASHBOARD: true,
    PELANGGAN: true
};

// ================= HELPER HITUNG SETORAN (SHARED) =================
// Sudah Setor: khusus bulan berjalan (reset tiap tanggal 1)
// Belum Setor: tetap akumulasi lintas bulan sampai disetor
function computeSetorTotals(scopedCusts, admFilter, isUnfilteredScope) {
    let totalSudahSetor = 0;
    let totalBelumSetor = 0;
    const filteredIds = isUnfilteredScope ? null : new Set(scopedCusts.map(c => c.id));

    state.payments.forEach(p => {
        const amt = Number(p.nominal || 0);
        if (amt <= 0 || String(p.status_setor || '').toLowerCase().includes('gratis')) return;
        if (filteredIds && !filteredIds.has(p.pelanggan_id)) return;

        const holderId = resolvePaymentHolderAdminId(p);
        if (admFilter !== 'ALL' && holderId !== admFilter) return;

        if (isPaymentSettledStatus(p.status_setor)) {
            if (isCurrentMonthDateISO(p.tanggal_bayar)) {
                totalSudahSetor += amt;
            }
        } else {
            totalBelumSetor += amt;
        }
    });

    return { totalSudahSetor, totalBelumSetor };
}

// Cek apakah pelanggan lunas bulan ini karena Registrasi Gratis (Rp 0)
function isCustomerRegGratisThisMonth(cust) {
    if (!cust || cust.status !== 'Lunas') return false;
    const logs = typeof getCustomerPayments === 'function' ? getCustomerPayments(cust.id) : [];
    if (!logs.length) return false;
    const p = getWIBParts();
    const yStr = String(p.year);
    const mIdx = (Number(p.month) || 1) - 1;
    const shortLbl = `${(MONTHS_SHORT[mIdx] || '').toLowerCase()} ${yStr}`.trim();
    const fullLbl = `${(MONTHS_FULL[mIdx] || '').toLowerCase()} ${yStr}`.trim();
    const periodPay = logs.find(x => {
        const pb = String(x.periode_bulan || '').toLowerCase().trim();
        return pb === shortLbl || pb === fullLbl;
    });
    if (!periodPay) return false;
    if (typeof isRegistrationPaymentLog === 'function') return isRegistrationPaymentLog(periodPay);
    return Number(periodPay.nominal || 0) <= 0 || String(periodPay.status_setor || '').toLowerCase().includes('gratis');
}

// ================= 4 KARTU INTI DASHBOARD (OPSI 1) =================
function buildDashboardCoreCardsHTML(baseCusts, admFilter, isUnfilteredScope, activeStatusKey = '') {
    const aktif = baseCusts.filter(c => c.status !== 'Putus');
    const lunas = baseCusts.filter(c => c.status === 'Lunas');
    const lunasRegGratis = lunas.filter(c => isCustomerRegGratisThisMonth(c));
    const lunasBerbayar = lunas.filter(c => !isCustomerRegGratisThisMonth(c));
    const prioritas = baseCusts.filter(c => c.status !== 'Lunas' && c.status !== 'Putus');
    const telat = prioritas.filter(c => c.status === 'Telat Bayar' || c.status === 'Nunggak');
    const belum = prioritas.filter(c => c.status === 'Belum Bayar');
    const baruUnpaid = prioritas.filter(c => c.status === 'Pelanggan Baru');

    const { totalSudahSetor, totalBelumSetor } = computeSetorTotals(baseCusts, admFilter, isUnfilteredScope);

    const sumBase = arr => arr.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);
    const sumEff = arr => arr.reduce((s, c) => s + getEffectiveBillInfo(c).effectiveBill, 0);

    // Kecualikan Registrasi Gratis (Rp 0) dari nominal uang masuk Progress Lunas agar akurat dengan kas
    const regGratisSet = new Set(lunasRegGratis.map(c => c.id));
    const aktifBerbayar = aktif.filter(c => !regGratisSet.has(c.id));
    const targetAktifRp = sumBase(aktifBerbayar);
    const lunasRp = sumBase(lunasBerbayar);
    const pctLunas = aktif.length > 0 ? Math.round((lunas.length / aktif.length) * 100) : 0;
    const curPeriod = getCurrentPeriodLabel();
    const regGratisNote = lunasRegGratis.length > 0 ? ` • ${lunasRegGratis.length} Reg Rp 0` : '';

    const activeCls = (key) => activeStatusKey === key ? 'kpi-active' : '';

    const hLunas = isStatCardHidden('dash_lunas');
    const hPrio = isStatCardHidden('dash_prioritas');
    const hSudah = isStatCardHidden('dash_sudah_setor');
    const hBelum = isStatCardHidden('dash_belum_setor');

    const html = `
        <!-- 1. PROGRESS LUNAS BULAN INI -->
        <div onclick="handleSummaryCardClick('Lunas', 'DASHBOARD')" class="kpi-card kpi-tint-emerald ${activeCls('Lunas')} flex flex-col justify-between" title="Klik untuk melihat pelanggan Sudah Lunas">
            <div class="kpi-head">
                <span class="kpi-label-wrap"><span class="kpi-dot" style="background:#10b981;"></span><span class="kpi-label">${formatStatTitle('Progress Lunas', 'dash_lunas')}</span></span>
                <div class="flex items-center gap-1 shrink-0">
                    <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-extrabold">${hLunas ? '••%' : `${pctLunas}%`}</span>
                    ${renderCardEyeBtn('dash_lunas')}
                </div>
            </div>
            <div>
                <div class="kpi-val truncate" title="${lunasRegGratis.length > 0 ? `Tidak termasuk ${lunasRegGratis.length} Registrasi Gratis (Rp 0)` : 'Nominal berbayar vs target aktif'}">${formatStatRupiah(lunasRp, 'dash_lunas')}</div>
                <div class="kpi-sub">${hLunas ? '••••' : `${lunas.length}/${aktif.length} Aktif${regGratisNote} • Target ${formatStatRupiah(targetAktifRp, 'dash_lunas')}`}</div>
            </div>
            <div class="kpi-progress">
                <div class="kpi-progress-fill" style="width:${hLunas ? 0 : pctLunas}%;"></div>
            </div>
        </div>

        <!-- 2. PRIORITAS TAGIH -->
        <div onclick="handleSummaryCardClick('UNPAID', 'DASHBOARD')" class="kpi-card kpi-tint-amber ${activeCls('UNPAID')} flex flex-col justify-between" title="Klik untuk melihat daftar Prioritas Tagih">
            <div class="kpi-head">
                <span class="kpi-label-wrap"><span class="kpi-dot" style="background:#f59e0b;"></span><span class="kpi-label">${formatStatTitle('Prioritas Tagih', 'dash_prioritas')}</span></span>
                <div class="flex items-center gap-1 shrink-0">
                    <span class="text-[10px] font-bold text-amber-500">${hPrio ? '••' : `${prioritas.length} Client`}</span>
                    ${renderCardEyeBtn('dash_prioritas')}
                </div>
            </div>
            <div>
                <div class="kpi-val truncate">${formatStatRupiah(sumEff(prioritas), 'dash_prioritas')}</div>
                <div class="kpi-sub">${hPrio ? '•••• • •••• • ••••' : `Telat ${telat.length} • Belum ${belum.length} • Baru ${baruUnpaid.length}`}</div>
            </div>
        </div>

        <!-- 3. SUDAH SETOR (BULAN BERJALAN) -->
        <div onclick="handleSummaryCardClick('SUDAH_SETOR', 'DASHBOARD')" class="kpi-card kpi-tint-teal flex flex-col justify-between" title="Klik untuk melihat rincian Sudah Setor bulan ${escapeHtml(curPeriod)}">
            <div class="kpi-head">
                <span class="kpi-label-wrap"><span class="kpi-dot" style="background:#14b8a6;"></span><span class="kpi-label">${formatStatTitle('Sudah Setor', 'dash_sudah_setor')}</span></span>
                <div class="flex items-center gap-1 shrink-0">
                    <i class="fa-solid fa-arrow-up-right-from-square text-[9px] text-teal-500"></i>
                    ${renderCardEyeBtn('dash_sudah_setor')}
                </div>
            </div>
            <div>
                <div class="kpi-val truncate">${formatStatRupiah(totalSudahSetor, 'dash_sudah_setor')}</div>
                <div class="kpi-sub">${hSudah ? '••••' : `${escapeHtml(curPeriod)} • Klik rincian`}</div>
            </div>
        </div>

        <!-- 4. BELUM SETOR (AKUMULASI) -->
        <div onclick="handleSummaryCardClick('BELUM_SETOR', 'DASHBOARD')" class="kpi-card ${totalBelumSetor > 0 ? 'kpi-tint-purple' : 'kpi-tint-slate'} flex flex-col justify-between" title="Klik untuk melihat rincian Belum Setor (akumulasi)">
            <div class="kpi-head">
                <span class="kpi-label-wrap"><span class="kpi-dot" style="background:${totalBelumSetor > 0 ? '#cba85c' : '#94a3b8'};"></span><span class="kpi-label">${formatStatTitle('Belum Setor', 'dash_belum_setor')}</span></span>
                <div class="flex items-center gap-1 shrink-0">
                    <i class="fa-solid fa-arrow-up-right-from-square text-[9px] text-amber-500"></i>
                    ${renderCardEyeBtn('dash_belum_setor')}
                </div>
            </div>
            <div>
                <div class="kpi-val truncate">${formatStatRupiah(totalBelumSetor, 'dash_belum_setor')}</div>
                <div class="kpi-sub">${hBelum ? '••••' : (totalBelumSetor > 0 ? 'Akumulasi • Klik rincian' : 'Clear (Sudah setor semua)')}</div>
            </div>
        </div>
    `;

    return { totalBelumSetor, html };
}

// ================= 10 KARTU RINGKASAN PELANGGAN (QUIET FINTECH) =================
function buildBillingSummaryCardsHTML(baseCusts, admFilter, isUnfilteredScope, sourceContext, activeStatusKey = '') {
    const aktif = baseCusts.filter(c => c.status !== 'Putus');
    const prioritas = baseCusts.filter(c => c.status !== 'Lunas' && c.status !== 'Putus');
    const lunas = baseCusts.filter(c => c.status === 'Lunas');
    const belum = baseCusts.filter(c => c.status === 'Belum Bayar');
    const telat = baseCusts.filter(c => c.status === 'Telat Bayar' || c.status === 'Nunggak');
    const baru = baseCusts.filter(c => isClientBaruBulanIni(c));
    const baruUnpaidCount = baru.filter(c => c.status !== 'Lunas').length;
    const putus = baseCusts.filter(c => c.status === 'Putus');

    const { totalSudahSetor, totalBelumSetor } = computeSetorTotals(baseCusts, admFilter, isUnfilteredScope);
    const curPeriod = getCurrentPeriodLabel();

    const sumBase = arr => arr.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);
    const sumEff = arr => arr.reduce((s, c) => s + getEffectiveBillInfo(c).effectiveBill, 0);

    const baseIds = new Set(baseCusts.map(c => c.id));
    const komisiInfo = typeof buildKomisiBulananCardInfo === 'function'
        ? buildKomisiBulananCardInfo(admFilter, isUnfilteredScope ? null : (c => baseIds.has(c.id)))
        : { subText: '-', valText: 'Rp 0', cls: 'border-teal-500/40 bg-teal-500/10 text-teal-500' };
    const komisiDot = komisiInfo.isFrozen ? '#f43f5e' : (String(komisiInfo.cls || '').includes('amber') ? '#f59e0b' : '#14b8a6');
    const komisiTint = komisiInfo.isFrozen ? 'kpi-tint-rose' : (String(komisiInfo.cls || '').includes('amber') ? 'kpi-tint-amber' : 'kpi-tint-teal');

    const cards = [
        { cid: 'cust_AKTIF', key: 'AKTIF', label: 'Client Aktif', count: `${aktif.length} Client`, val: formatStatRupiah(sumBase(aktif), 'cust_AKTIF'), dot: '#3b82f6', tint: 'kpi-tint-blue' },
        { cid: 'cust_UNPAID', key: 'UNPAID', label: 'Prioritas', count: `${prioritas.length} Client`, val: formatStatRupiah(sumEff(prioritas), 'cust_UNPAID'), dot: '#f97316', tint: 'kpi-tint-orange' },
        { cid: 'cust_Lunas', key: 'Lunas', label: 'Sudah Lunas', count: `${lunas.length} Client`, val: formatStatRupiah(sumBase(lunas), 'cust_Lunas'), dot: '#10b981', tint: 'kpi-tint-emerald' },
        { cid: 'cust_Belum', key: 'Belum Bayar', label: 'Belum Bayar', count: `${belum.length} Client`, val: formatStatRupiah(sumEff(belum), 'cust_Belum'), dot: '#f59e0b', tint: 'kpi-tint-amber' },
        { cid: 'cust_Telat', key: 'Telat Bayar', label: 'Telat Bayar', count: `${telat.length} Client`, val: formatStatRupiah(sumEff(telat), 'cust_Telat'), dot: '#f43f5e', tint: 'kpi-tint-rose' },
        { cid: 'cust_Baru', key: 'Pelanggan Baru', label: 'Client Baru', count: baru.length > 0 ? `${baru.length} Client (${baruUnpaidCount} Blm)` : '0 Client', val: formatStatRupiah(sumBase(baru), 'cust_Baru'), dot: '#06b6d4', tint: 'kpi-tint-cyan' },
        { cid: 'cust_Putus', key: 'Putus', label: 'Putus', count: `${putus.length} Client`, val: formatStatRupiah(sumBase(putus), 'cust_Putus'), dot: '#94a3b8', tint: 'kpi-tint-slate' },
        { cid: 'cust_SUDAH_SETOR', key: 'SUDAH_SETOR', label: 'Sudah Setor', count: curPeriod, val: formatStatRupiah(totalSudahSetor, 'cust_SUDAH_SETOR'), dot: '#14b8a6', tint: 'kpi-tint-teal' },
        { cid: 'cust_BELUM_SETOR', key: 'BELUM_SETOR', label: 'Belum Setor', count: totalBelumSetor > 0 ? 'Akumulasi' : 'Clear', val: formatStatRupiah(totalBelumSetor, 'cust_BELUM_SETOR'), dot: '#a855f7', tint: 'kpi-tint-purple' },
        { cid: 'cust_KOMISI', key: 'KOMISI', label: 'Komisi Bulanan', count: komisiInfo.subText, val: komisiInfo.valText, dot: komisiDot, tint: komisiTint }
    ];

    return {
        totalBelumSetor,
        html: cards.map(c => {
            const isActive = activeStatusKey && activeStatusKey === c.key;
            const countDisp = formatStatValue(c.count, c.cid, '••••');
            const valDisp = formatStatValue(c.val, c.cid, 'Rp ••••••');
            return `
            <div onclick="handleSummaryCardClick('${c.key}', '${sourceContext}')" class="kpi-card ${c.tint} ${isActive ? 'kpi-active' : ''}" title="Klik untuk melihat data ${c.label}">
                <div class="kpi-head">
                    <span class="kpi-label-wrap"><span class="kpi-dot" style="background:${c.dot};"></span><span class="kpi-label">${formatStatTitle(c.label, c.cid)}</span></span>
                    ${renderCardEyeBtn(c.cid)}
                </div>
                <div class="kpi-val truncate">${valDisp}</div>
                <div class="kpi-sub">${countDisp}</div>
            </div>`;
        }).join('')
    };
}

function handleSummaryCardClick(cardKey, sourceContext) {
    if (cardKey === 'SUDAH_SETOR' || cardKey === 'BELUM_SETOR') {
        openSetorDetailModal(cardKey, sourceContext);
        return;
    }
    if (cardKey === 'KOMISI') {
        const el = document.getElementById('custStatusFilter');
        if (el) {
            el.value = 'Lunas';
            renderCustomers();
        }
        showToast('Filter aktif: Pelanggan Sudah Lunas (Dasar Komisi Bulanan)');
        return;
    }

    if (sourceContext === 'PELANGGAN') {
        const el = document.getElementById('custStatusFilter');
        if (el) {
            el.value = cardKey;
            renderCustomers();
        }
    } else {
        const el = document.getElementById('dashStatusFilter');
        if (el) {
            el.value = cardKey === 'AKTIF' ? 'ALL' : cardKey;
            renderDashboard();
        }
    }

    const labelMap = {
        ALL: 'Semua Pelanggan Aktif',
        AKTIF: 'Client Aktif',
        UNPAID: 'Prioritas (Belum Bayar, Telat & Client Baru Belum Bayar)',
        'Pelanggan Baru': 'Client Baru Bulan Ini'
    };
    showToast(`Filter aktif: ${labelMap[cardKey] || cardKey}`);
}

let _setorDetailModalState = { items: [], isSudah: false, limit: 100 };

function _buildSetorDetailPayRowsHTML() {
    const { items, isSudah, limit } = _setorDetailModalState;
    if (!items.length) {
        return `<tr><td colspan="4" class="p-5 text-center text-slate-400">Tidak ada rincian pembayaran pada filter ini.</td></tr>`;
    }
    const visible = items.slice(0, limit);
    const rowsHtml = visible.map(p => `
        <tr class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer" onclick="openPaymentModal('${p.pelanggan_id}')">
            <td class="p-2"><div class="font-bold underline decoration-dotted text-amber-400">${escapeHtml(p.nama_pelanggan || '-')}</div><div class="text-[10px] text-slate-400">${escapeHtml(p.paket || '-')}</div></td>
            <td class="p-2"><div class="font-semibold">${formatDateID(p.tanggal_bayar)}</div><div class="text-[10px] text-amber-500 font-bold">${escapeHtml(p.periode_bulan)}</div></td>
            <td class="p-2"><div class="font-extrabold text-emerald-500">${formatRupiah(p.nominal)}</div><div class="text-[10px] text-slate-400">Admin: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(resolvePaymentHolderAdminId(p)))}</span></div></td>
            <td class="p-2 text-center"><span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${isSudah ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}">${escapeHtml(p.status_setor)}</span></td>
        </tr>
    `).join('');
    const remaining = items.length - visible.length;
    if (remaining <= 0) return rowsHtml;
    const nextBatch = Math.min(typeof TABLE_PAGE_SIZE === 'number' ? TABLE_PAGE_SIZE : 100, remaining);
    return rowsHtml + `
        <tr class="bg-slate-50 dark:bg-slate-900/60">
            <td colspan="4" class="p-3 text-center">
                <div class="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs">
                    <span class="text-slate-500 dark:text-slate-400">Menampilkan <b>${visible.length.toLocaleString('id-ID')}</b> dari <b>${items.length.toLocaleString('id-ID')}</b> pembayaran</span>
                    <button type="button" onclick="loadMoreSetorDetailRows()" class="px-4 py-1.5 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                        <i class="fa-solid fa-angles-down mr-1"></i> Muat ${nextBatch} data berikutnya (Sisa ${remaining.toLocaleString('id-ID')})
                    </button>
                </div>
            </td>
        </tr>`;
}

function loadMoreSetorDetailRows() {
    const step = typeof TABLE_PAGE_SIZE === 'number' ? TABLE_PAGE_SIZE : 100;
    _setorDetailModalState.limit += step;
    const tbody = document.getElementById('setorDetailPayRows');
    if (tbody) tbody.innerHTML = _buildSetorDetailPayRowsHTML();
}

function openSetorDetailModal(mode, sourceContext = 'DASHBOARD') {
    const isSudah = mode === 'SUDAH_SETOR';
    const curPeriod = getCurrentPeriodLabel();
    const ctxKey = sourceContext === 'PELANGGAN' ? 'PELANGGAN' : 'DASHBOARD';
    const admFilter = isCollector() ? state.user.id
        : (ctxKey === 'PELANGGAN'
            ? (document.getElementById('custAdminFilter')?.value || 'ALL')
            : (document.getElementById('dashAdminFilter')?.value || 'ALL'));

    const isUnfiltered = _scopedUnfilteredFlag[ctxKey] !== false;
    const scopedCusts = Array.isArray(_scopedCustsForSetor[ctxKey]) ? _scopedCustsForSetor[ctxKey] : state.customers;
    const scopedCustIds = new Set(scopedCusts.map(c => c.id));

    const scopedAdmins = state.admins.filter(a => a.role !== 'marketing' && (admFilter === 'ALL' || a.id === admFilter));

    const filteredAdminSudah = {};
    const filteredAdminBelum = {};
    scopedAdmins.forEach(a => {
        filteredAdminSudah[a.id] = 0;
        filteredAdminBelum[a.id] = 0;
    });

    const matchingPayments = [];
    state.payments.forEach(p => {
        const amt = Number(p.nominal || 0);
        if (amt <= 0 || String(p.status_setor || '').toLowerCase().includes('gratis')) return;
        if (!isUnfiltered && !scopedCustIds.has(p.pelanggan_id)) return;

        const holderId = resolvePaymentHolderAdminId(p);
        if (admFilter !== 'ALL' && holderId !== admFilter) return;

        const settled = isPaymentSettledStatus(p.status_setor);
        const settledThisMonth = settled && isCurrentMonthDateISO(p.tanggal_bayar);

        if (holderId && filteredAdminSudah[holderId] !== undefined) {
            if (settledThisMonth) filteredAdminSudah[holderId] += amt;
            else if (!settled) filteredAdminBelum[holderId] += amt;
        }
        if (isSudah ? settledThisMonth : !settled) matchingPayments.push(p);
    });

    const totalNominal = matchingPayments.reduce((s, p) => s + Number(p.nominal || 0), 0);

    document.getElementById('payModalTitle').textContent = isSudah
        ? `Rincian Sudah Setor (${curPeriod})`
        : 'Rincian Belum Setor Kantor (Akumulasi)';
    document.getElementById('payModalSub').textContent = `${matchingPayments.length} Transaksi • Total ${formatRupiah(totalNominal)}${!isUnfiltered ? ' (Sesuai Filter Custom)' : ''}`;

    const adminRows = scopedAdmins.map(a => {
        const sudahVal = filteredAdminSudah[a.id] || 0;
        const belumVal = filteredAdminBelum[a.id] || 0;
        const totalSaldoBelumGlobal = Number(a.saldo_belum_setor || 0);

        return `
        <tr class="border-b border-slate-200 dark:border-slate-800">
            <td class="p-2"><div class="font-bold text-slate-900 dark:text-white">${escapeHtml(a.nama_lengkap)}</div><div class="text-[10px] text-slate-400 uppercase">${escapeHtml(a.role.replace('_', ' '))}</div></td>
            <td class="p-2 font-extrabold text-emerald-500">${formatRupiah(sudahVal)}</td>
            <td class="p-2 font-extrabold text-rose-500">${formatRupiah(belumVal)}</td>
            <td class="p-2 text-center">
                ${isSuper() && totalSaldoBelumGlobal > 0 ? `
                    <button onclick="closeModal('paymentModal'); openSetorKantorQuick('${a.id}')" class="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] shadow">Setor</button>
                ` : `<span class="text-[10px] text-slate-400">${belumVal > 0 ? 'Menunggu' : 'Clear'}</span>`}
            </td>
        </tr>`;
    }).join('');

    const pageSize = typeof TABLE_PAGE_SIZE === 'number' ? TABLE_PAGE_SIZE : 100;
    _setorDetailModalState = { items: matchingPayments, isSudah, limit: pageSize };
    const payRows = _buildSetorDetailPayRowsHTML();

    document.getElementById('paymentModalBody').innerHTML = `
        ${!isUnfiltered ? `
            <div class="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-600 dark:text-amber-300 font-semibold">
                <i class="fa-solid fa-filter mr-1"></i>Menampilkan rincian &amp; total setoran berdasarkan <b>filter custom aktif</b> (${scopedCusts.length} pelanggan).
            </div>
        ` : ''}
        <div class="space-y-1.5">
            <div class="font-bold text-[11px] uppercase text-slate-400">Rekap Saldo Setoran Per Admin ${!isUnfiltered ? '(Sesuai Filter)' : ''}</div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold">
                        <tr><th class="p-2 w-[32%]">Admin</th><th class="p-2 w-[24%]">Sudah (${escapeHtml(curPeriod)})</th><th class="p-2 w-[24%]">Belum (Akumulasi)</th><th class="p-2 w-[20%] text-center">Aksi</th></tr>
                    </thead>
                    <tbody>${adminRows}</tbody>
                </table>
            </div>
        </div>
        <div class="space-y-1.5">
            <div class="font-bold text-[11px] uppercase text-amber-500">Daftar Pembayaran Pelanggan (${matchingPayments.length} Data)</div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold">
                        <tr><th class="p-2 w-[28%]">Pelanggan</th><th class="p-2 w-[22%]">Tanggal</th><th class="p-2 w-[26%]">Nominal & Agen</th><th class="p-2 w-[24%] text-center">Status</th></tr>
                    </thead>
                    <tbody id="setorDetailPayRows">${payRows}</tbody>
                </table>
            </div>
        </div>
    `;
    openModal('paymentModal');
}

// ================= TAB 1: DASHBOARD =================
function resetDashFilters() {
    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    if (!isCollector()) setV('dashAdminFilter', 'ALL');
    setV('dashProvFilter', 'ALL');
    setV('dashSearch', '');
    setV('dashSearchDesktop', '');
    setV('dashStatusFilter', 'UNPAID');
    setV('dashDayFrom', '');
    setV('dashDayTo', '');
    if (typeof resetTableLimit === 'function') resetTableLimit('dashboard');
    renderDashboard();
    showToast('Filter Dashboard direset.');
}

function applyDashQuickFilter(mode) {
    const stEl = document.getElementById('dashStatusFilter');
    const dfEl = document.getElementById('dashDayFrom');
    const dtEl = document.getElementById('dashDayTo');
    const todayDay = Number(getWIBParts().day) || 1;

    if (mode === 'TODAY') {
        const alreadyToday = (stEl?.value === 'UNPAID') && (Number(dfEl?.value) === todayDay) && (Number(dtEl?.value) === todayDay);
        if (stEl) stEl.value = 'UNPAID';
        if (dfEl) dfEl.value = alreadyToday ? '' : String(todayDay);
        if (dtEl) dtEl.value = alreadyToday ? '' : String(todayDay);
    } else if (mode === 'NUNGGAK') {
        if (stEl) stEl.value = stEl.value === 'Nunggak' ? 'UNPAID' : 'Nunggak';
        if (dfEl) dfEl.value = '';
        if (dtEl) dtEl.value = '';
    } else {
        if (stEl) stEl.value = 'UNPAID';
        if (dfEl) dfEl.value = '';
        if (dtEl) dtEl.value = '';
    }
    if (typeof resetTableLimit === 'function') resetTableLimit('dashboard');
    renderDashboard();
}

function renderDashboard() {
    if (!state.user || isMarketing()) return;
    const lblEl = document.getElementById('dashPeriodLabel');
    if (lblEl) lblEl.textContent = getCurrentPeriodLabel();

    const admFilter = isCollector() ? state.user.id : (document.getElementById('dashAdminFilter')?.value || 'ALL');
    const provFilter = document.getElementById('dashProvFilter')?.value || 'ALL';
    const q = (document.getElementById('dashSearch')?.value || '').toLowerCase();
    const stF = document.getElementById('dashStatusFilter')?.value || 'UNPAID';
    const rawDayFrom = (document.getElementById('dashDayFrom')?.value || '').trim();
    const rawDayTo = (document.getElementById('dashDayTo')?.value || '').trim();
    const dayFrom = parseInt(rawDayFrom) || 1;
    const dayTo = parseInt(rawDayTo) || 31;

    // Scope tanpa filter tanggal (untuk hitung badge quick filter Hari Ini & Nunggak)
    const noDayScope = state.customers.filter(c => {
        if (admFilter !== 'ALL' && c.admin_id !== admFilter) return false;
        if (provFilter !== 'ALL' && c.provider_id !== provFilter) return false;
        if (q && !(
            (c.nama_ktp || '').toLowerCase().includes(q) ||
            (c.nomor_wa || '').includes(q) ||
            (c.alamat || '').toLowerCase().includes(q) ||
            (c.catatan || '').toLowerCase().includes(q)
        )) return false;
        return true;
    });

    // 1. baseList (tanpa potong filter status) untuk 4 kartu inti Dashboard
    const baseList = noDayScope.filter(c => {
        const bDay = Number(c.tanggal_penagihan || 1);
        if (bDay < dayFrom || bDay > dayTo) return false;
        return true;
    });

    // 2. list (sesuai filter status) untuk tabel Prioritas
    const curWib = getWIBParts();
    const curY = Number(curWib.year);
    const curM = Number(curWib.month) - 1;
    const unpaidCountMap = new Map();
    const firstUnpaidMap = new Map();

    const list = baseList.filter(c => {
        if (stF === 'UNPAID') return c.status !== 'Lunas' && c.status !== 'Putus';
        if (stF === 'Telat Bayar') return c.status === 'Telat Bayar' || c.status === 'Nunggak';
        if (stF === 'ALL') return c.status !== 'Putus';
        if (stF === 'Pelanggan Baru') return isClientBaruBulanIni(c);
        return c.status === stF;
    });

    list.forEach(c => {
        if (c.status === 'Lunas' || c.status === 'Putus') {
            unpaidCountMap.set(c.id, 0);
            return;
        }
        const um = typeof getUnpaidMonthsUpTo === 'function' ? getUnpaidMonthsUpTo(c, curY, curM) : [];
        unpaidCountMap.set(c.id, um.length);
        if (um.length > 0) firstUnpaidMap.set(c.id, um[0]);
    });

    list.sort((a, b) => {
        const rank = s => s === 'Nunggak' ? 0 : s === 'Telat Bayar' ? 1 : s === 'Belum Bayar' ? 2 : s === 'Pelanggan Baru' ? 3 : 4;
        const rDiff = rank(a.status) - rank(b.status);
        if (rDiff !== 0) return rDiff;
        const uDiff = (unpaidCountMap.get(b.id) || 0) - (unpaidCountMap.get(a.id) || 0);
        if (uDiff !== 0) return uDiff;
        return (a.tanggal_penagihan || 1) - (b.tanggal_penagihan || 1);
    });

    filteredExportData.dashboard = list;

    const isUnfilteredScope = provFilter === 'ALL' && !q && dayFrom === 1 && dayTo === 31;
    _scopedCustsForSetor.DASHBOARD = baseList;
    _scopedUnfilteredFlag.DASHBOARD = isUnfilteredScope;

    const summary = buildDashboardCoreCardsHTML(baseList, admFilter, isUnfilteredScope, stF);
    const cardsEl = document.getElementById('dashboardCards');
    if (cardsEl) cardsEl.innerHTML = summary.html;

    const btnSetor = document.getElementById('btnDashSetor');
    if (btnSetor) {
        if (isSuper() && summary.totalBelumSetor > 0) btnSetor.classList.remove('hidden');
        else btnSetor.classList.add('hidden');
    }

    // Bar setor per masing-masing admin (Superadmin interaktif, Admin Utama Read-Only)
    const setorBar = document.getElementById('dashAdminSetorBar');
    if (setorBar) {
        const pendingAdmins = canViewAllExecutive()
            ? state.admins.filter(a => a.role !== 'marketing' && Number(a.saldo_belum_setor || 0) > 0)
            : [];
        if (pendingAdmins.length > 0) {
            setorBar.classList.remove('hidden');
            setorBar.innerHTML = `
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-emerald-500"><i class="fa-solid fa-hand-holding-dollar mr-1.5"></i>Setoran Admin Menunggu Konfirmasi${isAdminUtama() ? ' (Pantau)' : ''}</span>
                    <span class="text-[10px] text-slate-400">${pendingAdmins.length} Admin</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    ${pendingAdmins.map(a => isSuper() ? `
                        <button onclick="openSetorKantorQuick('${a.id}')" class="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-2 shadow transition active:scale-95">
                            <span>${escapeHtml(a.nama_lengkap)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-black/20 text-[11px] font-extrabold">${formatStatRupiah(a.saldo_belum_setor)}</span>
                            <i class="fa-solid fa-check-double text-[10px]"></i>
                        </button>
                    ` : `
                        <span class="px-3 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-500 text-xs font-bold inline-flex items-center gap-2">
                            <span>${escapeHtml(a.nama_lengkap)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-[11px] font-extrabold">${formatStatRupiah(a.saldo_belum_setor)}</span>
                        </span>
                    `).join('')}
                </div>
            `;
        } else {
            setorBar.classList.add('hidden');
            setorBar.innerHTML = '';
        }
    }

    renderAdminPayoutBar('dashAdminPayoutBar', 'dashAdminSetorBar', admFilter);
    renderDashboardPsbMonitor(admFilter, provFilter, q);

    // Update judul tabel dinamis, ringkasan jumlah/nominal, dan tombol Quick Filter
    const todayDay = Number(curWib.day) || 1;
    const isTodayQuickActive = stF === 'UNPAID' && rawDayFrom === String(todayDay) && rawDayTo === String(todayDay);
    const titleMap = {
        UNPAID: isTodayQuickActive ? `Jatuh Tempo Hari Ini (Tgl ${todayDay})` : 'Prioritas Penagihan',
        Nunggak: 'Nunggak (Bulan Lalu)',
        'Telat Bayar': 'Telat Bayar & Nunggak',
        'Belum Bayar': 'Belum Bayar',
        'Pelanggan Baru': 'Client Baru Bulan Ini',
        Lunas: 'Sudah Lunas',
        Putus: 'Putus Langganan',
        ALL: 'Semua Client Aktif'
    };
    const titleEl = document.getElementById('dashTableTitleText');
    if (titleEl) {
        const daySuffix = (!isTodayQuickActive && (rawDayFrom || rawDayTo)) ? ` (Tgl ${dayFrom}–${dayTo})` : '';
        titleEl.textContent = (titleMap[stF] || stF) + daySuffix;
    }
    const sumEl = document.getElementById('dashTableSummary');
    if (sumEl) {
        const listTotalRp = list.reduce((s, c) => s + (c.status === 'Lunas' ? (isCustomerRegGratisThisMonth(c) ? 0 : getPackagePrice(c.paket_id)) : getEffectiveBillInfo(c).effectiveBill), 0);
        sumEl.textContent = `${list.length} Client • ${formatStatRupiah(listTotalRp, 'dash_prioritas')}`;
    }
    const chipsEl = document.getElementById('dashQuickChips');
    if (chipsEl) {
        const todayDueCount = noDayScope.filter(c => c.status !== 'Lunas' && c.status !== 'Putus' && Number(c.tanggal_penagihan || 1) === todayDay).length;
        const nunggakCount = noDayScope.filter(c => c.status === 'Nunggak').length;
        const isAllPrioActive = stF === 'UNPAID' && !rawDayFrom && !rawDayTo;
        const isNunggakActive = stF === 'Nunggak';
        chipsEl.innerHTML = `
            <button type="button" onclick="applyDashQuickFilter('UNPAID')" class="px-2.5 py-1 rounded-lg transition ${isAllPrioActive ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'}">
                Prioritas
            </button>
            <button type="button" onclick="applyDashQuickFilter('TODAY')" class="px-2.5 py-1 rounded-lg transition ${isTodayQuickActive ? 'bg-amber-600 text-white font-extrabold shadow' : 'bg-amber-500/15 text-amber-500 hover:bg-amber-500/25'}">
                <i class="fa-regular fa-calendar-check mr-1"></i>Tgl ${todayDay} (${todayDueCount})
            </button>
            <button type="button" onclick="applyDashQuickFilter('NUNGGAK')" class="px-2.5 py-1 rounded-lg transition ${isNunggakActive ? 'bg-rose-600 text-white font-extrabold shadow' : 'bg-rose-500/15 text-rose-500 hover:bg-rose-500/25'}">
                <i class="fa-solid fa-triangle-exclamation mr-1"></i>Nunggak (${nunggakCount})
            </button>
        `;
    }

    const tbody = document.getElementById('dashPriorityBody');
    const tableWrap = document.getElementById('dashPriorityTableWrap');
    const mobileBox = document.getElementById('dashPriorityMobileCards');
    if (!tbody) return;

    const isMobile = typeof isMobileCardViewport === 'function' && isMobileCardViewport() && Boolean(mobileBox);
    if (!list.length) {
        if (isMobile) {
            if (tableWrap) tableWrap.classList.add('hidden');
            tbody.innerHTML = '';
            mobileBox.classList.remove('hidden');
            mobileBox.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Tidak ada tagihan pada filter ini.</div>`;
        } else {
            if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
            if (tableWrap) tableWrap.classList.remove('hidden');
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada tagihan pada filter ini.</td></tr>`;
        }
        return;
    }

    const filterSig = [admFilter, provFilter, q, stF, dayFrom, dayTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('dashboard', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    if (isMobile) {
        if (tableWrap) tableWrap.classList.add('hidden');
        tbody.innerHTML = '';
        mobileBox.classList.remove('hidden');
        mobileBox.innerHTML = visibleList.map(c => {
            const bill = getEffectiveBillInfo(c);
            const isNewPaid = isClientBaruBulanIni(c) && c.status === 'Lunas';
            const unpaidCnt = unpaidCountMap.get(c.id) || 0;
            const firstUnpaid = firstUnpaidMap.get(c.id);
            const hasPrevMonthArrears = firstUnpaid && (firstUnpaid.year < curY || (firstUnpaid.year === curY && firstUnpaid.monthIdx < curM));
            const isArrearsCard = c.status === 'Nunggak' || hasPrevMonthArrears;
            const adjMini = c.status !== 'Lunas'
                ? (bill.carryOver > 0
                    ? `<div class="text-[10px] text-emerald-500 font-semibold text-right">(-${formatRupiah(bill.carryOver)} Titip)</div>`
                    : bill.carryOver < 0
                    ? `<div class="text-[10px] text-rose-400 font-semibold text-right">(+${formatRupiah(Math.abs(bill.carryOver))} Kurang)</div>`
                    : '')
                : '';
            const tagged = c.status !== 'Putus' && typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(c.id) : null;
            const dispAmt = formatRupiah(c.status === 'Lunas' ? bill.basePrice : bill.effectiveBill);

            let primaryBtns = '';
            if (c.status === 'Putus') {
                primaryBtns = isSuper()
                    ? `<button type="button" onclick="aktifkanKembaliPelanggan('${c.id}')" class="m-btn-main bg-emerald-600 text-white shadow"><i class="fa-solid fa-rotate-right"></i> Aktifkan</button>`
                    : `<button type="button" onclick="openPaymentModal('${c.id}')" class="m-btn-main bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-100"><i class="fa-solid fa-clock-rotate-left"></i> Riwayat</button>`;
            } else if (c.status === 'Lunas') {
                primaryBtns = `
                    <button type="button" onclick="openPaymentModal('${c.id}')" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200"><i class="fa-solid fa-receipt text-amber-500"></i> Riwayat</button>
                    <button type="button" onclick="triggerTagihWa('${c.id}')" class="m-btn-main ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-600 text-white'}"><i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'WA'}</button>
                `;
            } else {
                primaryBtns = `
                    <button type="button" onclick="prosesBayarTagihan('${c.id}')" class="m-btn-main gold-gradient text-slate-950 shadow"><i class="fa-solid fa-check"></i> Bayar</button>
                    <button type="button" onclick="triggerTagihWa('${c.id}')" class="m-btn-main ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-600 text-white'}"><i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih WA'}</button>
                `;
            }

            const noteParts = [];
            if (c.catatan && String(c.catatan).trim()) noteParts.push(String(c.catatan).trim());
            if (bill.carryNote && !String(bill.carryNote).toLowerCase().includes('registrasi gratis')) {
                noteParts.push(`Note Bayar: ${bill.carryNote}`);
            }
            const noteHtml = noteParts.length
                ? `<div class="dash-note-box"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(noteParts.join(' • '))}</div>`
                : '';

            return `
            <div onclick="openPaymentModal('${c.id}')" class="m-card ${isArrearsCard ? 'm-card-arrears' : ''}">
                <div class="m-card-top">
                    <div class="min-w-0 flex-1">
                        <div class="m-card-name truncate">${escapeHtml(c.nama_ktp)}</div>
                        <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadge(c.status)}">${typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status}</span>
                            ${hasPrevMonthArrears ? `<span class="inline-block px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-extrabold">${unpaidCnt} Bln (${escapeHtml(firstUnpaid.label)})</span>` : ''}
                            ${isNewPaid ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold bg-cyan-500/15 text-cyan-500 border-cyan-500/30">Client Baru</span>` : ''}
                        </div>
                    </div>
                    <div class="shrink-0">
                        <div class="m-card-amt">${dispAmt}</div>
                        ${adjMini}
                    </div>
                </div>
                <div class="m-card-meta">
                    <div class="truncate"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(c.provider_id))}</span> • ${escapeHtml(getPackageLabel(c.paket_id))} • <b class="text-amber-400 font-bold">Tgl ${c.tanggal_penagihan || '-'}</b></div>
                    <div class="truncate mt-0.5">${escapeHtml(c.alamat || '-')} • Agen: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(c.admin_id))}</span></div>
                    <div class="text-[10.5px] text-slate-400 mt-0.5">Pasang: ${formatDateID(c.tanggal_pasang)}${c.status === 'Putus' && c.tanggal_putus ? ` • <span class="text-rose-400 font-semibold">Putus ${formatDateID(c.tanggal_putus)}</span>` : ''}</div>
                    ${noteHtml}
                </div>
                <div class="m-card-actions" onclick="event.stopPropagation()">
                    ${primaryBtns}
                    <button type="button" onclick="openCustomerQuickSheet('${c.id}', 'dashboard')" class="m-btn-more" title="Aksi lainnya (Rute, Maps, Foto, Reg, Copy, Edit)">
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>
                </div>
            </div>`;
        }).join('') + (typeof buildLoadMoreCardHTML === 'function' ? buildLoadMoreCardHTML('dashboard', list.length, visibleList.length, 'renderDashboard') : '');
        return;
    }

    if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
    if (tableWrap) tableWrap.classList.remove('hidden');

    tbody.innerHTML = visibleList.map(c => {
        const bill = getEffectiveBillInfo(c);
        const hasPhoto = Boolean(c.foto_rumah);
        const isNewPaid = isClientBaruBulanIni(c) && c.status === 'Lunas';
        const adjInfo = bill.carryOver > 0
            ? `<div class="text-[10px] text-emerald-500 font-semibold">(-${formatRupiah(bill.carryOver)} Titip)</div>`
            : bill.carryOver < 0
            ? `<div class="text-[10px] text-rose-400 font-semibold">(+${formatRupiah(Math.abs(bill.carryOver))} Kurang)</div>`
            : '';

        const unpaidCnt = unpaidCountMap.get(c.id) || 0;
        const firstUnpaid = firstUnpaidMap.get(c.id);
        const hasPrevMonthArrears = firstUnpaid && (firstUnpaid.year < curY || (firstUnpaid.year === curY && firstUnpaid.monthIdx < curM));
        const rowBgCls = (c.status === 'Nunggak' || hasPrevMonthArrears) ? 'bg-red-500/[0.05]' : '';

        const rowNotes = [];
        if (c.catatan && String(c.catatan).trim()) rowNotes.push(String(c.catatan).trim());
        if (bill.carryNote && !String(bill.carryNote).toLowerCase().includes('registrasi gratis')) {
            rowNotes.push(`Note Bayar: ${bill.carryNote}`);
        }
        const rowNoteHtml = rowNotes.length
            ? `<div class="dash-note-box"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(rowNotes.join(' • '))}</div>`
            : '';

        return `
        <tr onclick="openPaymentModal('${c.id}')" class="${rowBgCls} hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition">
            <td class="p-2">
                <div class="text-sm sm:text-[15px] font-bold text-amber-400 leading-snug">${escapeHtml(c.nama_ktp)}</div>
                <div class="text-xs sm:text-[13px] text-slate-900 dark:text-white mt-0.5 leading-snug">${escapeHtml(c.alamat || '-')}</div>
                ${rowNoteHtml}
                <div class="text-[11px] text-slate-400 font-semibold mt-0.5">Admin: <span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getAdminName(c.admin_id))}</span></div>
            </td>
            <td class="p-2">
                <div class="text-[11px] text-slate-400 font-semibold"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(c.provider_id))}</span> • ${escapeHtml(getPackageLabel(c.paket_id))}</div>
                <div class="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 mt-1">Tgl Tagih: <b class="text-amber-400">Tgl ${c.tanggal_penagihan || '-'}</b></div>
                <div class="text-[10px] text-slate-400 mt-0.5">Pasang: ${formatDateID(c.tanggal_pasang)}</div>
                ${c.status === 'Putus' && c.tanggal_putus ? `<div class="text-[10px] text-rose-400 font-semibold mt-0.5">Putus: ${formatDateID(c.tanggal_putus)}</div>` : ''}
            </td>
            <td class="p-2" onclick="event.stopPropagation()">
                <div class="flex flex-wrap items-center gap-1">
                    <span onclick="openPaymentModal('${c.id}')" class="inline-block px-2 py-0.5 rounded border text-[11px] font-bold cursor-pointer ${statusBadge(c.status)}">${typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status}</span>
                    ${hasPrevMonthArrears ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-extrabold bg-red-600 text-white border-red-500">${unpaidCnt} Bln (${escapeHtml(firstUnpaid.label)})</span>` : ''}
                    ${isNewPaid ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold bg-cyan-500/15 text-cyan-500 border-cyan-500/30">Client Baru</span>` : ''}
                </div>
                <div class="text-sm sm:text-[15px] font-extrabold mt-1">${formatRupiah(c.status === 'Lunas' ? bill.basePrice : bill.effectiveBill)}</div>
                ${c.status !== 'Lunas' ? adjInfo : ''}
                <div class="flex flex-wrap gap-1 mt-1.5">
                    <button onclick="openRouteToCustomer('${c.id}')" class="px-2 py-0.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Rute Google Maps">
                        <i class="fa-solid fa-route"></i> Rute
                    </button>
                    <button onclick="focusCustomerOnMap('${c.id}')" class="px-2 py-0.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 font-bold text-[10px]" title="Titik di Maps ApkWeb">
                        <i class="fa-solid fa-map-pin"></i> Maps
                    </button>
                    <button onclick="openCustomerPhotoModal('${c.id}')" class="px-2 py-0.5 rounded-lg ${hasPhoto ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-500/15 text-slate-400'} font-bold text-[10px]" title="${hasPhoto ? 'Lihat / Ganti Foto Rumah' : 'Upload Foto Rumah'}">
                        <i class="fa-solid fa-camera"></i> Foto
                    </button>
                </div>
            </td>
            <td class="p-2 text-center" onclick="event.stopPropagation()">
                <div class="flex flex-wrap justify-center gap-1">
                    ${c.status !== 'Putus' ? (() => {
                        const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(c.id) : null;
                        return `<button onclick="triggerTagihWa('${c.id}')" class="px-2 py-1 rounded-lg ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-500/15 text-emerald-500'} font-bold text-[10px]" title="${tagged ? `Sudah ditagih (${escapeHtml(tagged.at)}) • Klik untuk kirim ulang` : 'Kirim WA Tagihan'}">
                            <i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih'}
                        </button>`;
                    })() : ''}
                    ${isSuper() && c.status === 'Putus' ? `
                        <button onclick="aktifkanKembaliPelanggan('${c.id}')" class="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] shadow" title="Aktifkan Kembali Pelanggan Mulai Bulan Ini (Tanpa Tunggakan Selama Putus)">
                            <i class="fa-solid fa-rotate-right"></i> Aktifkan
                        </button>
                    ` : ''}
                    ${c.status !== 'Lunas' && c.status !== 'Putus' ? `
                        ${isSuper() ? `
                            <button onclick="prosesRegistrasiGratis('${c.id}')" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] shadow" title="Registrasi Gratis">
                                <i class="fa-solid fa-user-check"></i> Reg
                            </button>
                        ` : ''}
                        <button onclick="prosesBayarTagihan('${c.id}')" class="px-2.5 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px] shadow">
                            <i class="fa-solid fa-check"></i> Bayar
                        </button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('dashboard', list.length, visibleList.length, 4, 'renderDashboard') : '');
}

// ================= MONITOR INPUT PSB BARU, PROSES PSB, TERPASANG & MENUNGGU REG/BAYAR DI DASHBOARD =================
let _dashPsbSubTab = 'PROSPEK';
let _dashPsbCollapsed = false;

function syncDashPsbCollapseFromUser() {
    _dashPsbCollapsed = typeof getUserTogglePref === 'function'
        ? getUserTogglePref('panel_dashPsb', false)
        : false;
}

function switchDashPsbSubTab(tabKey) {
    _dashPsbSubTab = tabKey || 'PROSPEK';
    _dashPsbCollapsed = false;
    if (typeof setUserTogglePref === 'function') setUserTogglePref('panel_dashPsb', false);
    renderDashboard();
}

function toggleDashPsbCollapse() {
    _dashPsbCollapsed = !_dashPsbCollapsed;
    if (typeof setUserTogglePref === 'function') setUserTogglePref('panel_dashPsb', _dashPsbCollapsed);
    renderDashboard();
}

function renderDashboardPsbMonitor(admFilter = 'ALL', provFilter = 'ALL', q = '') {
    const box = document.getElementById('dashPsbMonitorBox');
    if (!box) return;

    if (!canViewAllExecutive()) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }

    const scoped = (state.prospek || []).filter(p => {
        if (admFilter !== 'ALL' && p.marketing_id !== admFilter) return false;
        if (provFilter !== 'ALL' && p.provider_id !== provFilter) return false;
        if (q && !(
            (p.nama_calon || '').toLowerCase().includes(q) ||
            (p.alamat || '').toLowerCase().includes(q) ||
            (p.nomor_wa || '').includes(q)
        )) return false;
        return true;
    });

    const listProspek = scoped.filter(p => p.status_psb === 'Prospek');
    const listPending = scoped.filter(p => p.status_psb === 'Pending');
    const listMenunggu = scoped.filter(p => typeof isProspekWaitingRegPay === 'function' ? isProspekWaitingRegPay(p) : (p.status_psb === 'Terpasang' && !hasProspekCustomerPaidOrRegistered(p)));

    const totalAll = listProspek.length + listPending.length + listMenunggu.length;
    if (totalAll === 0) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }

    const tabMap = {
        PROSPEK: { label: 'Input Baru (Prospek)', list: listProspek, badge: 'bg-amber-500/20 text-amber-500' },
        PENDING: { label: 'Proses PSB (Pending)', list: listPending, badge: 'bg-sky-500/20 text-sky-400' },
        MENUNGGU: { label: 'Sudah Terpasang & Menunggu Reg/Bayar', list: listMenunggu, badge: 'bg-orange-500/20 text-orange-500' }
    };

    const activeList = tabMap[_dashPsbSubTab]?.list || listProspek;
    const rowsHtml = activeList.length ? activeList.slice(0, 15).map(p => {
        const linkedCust = p.pelanggan_id ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id)) : null;
        const isProspek = p.status_psb === 'Prospek';
        const isPending = p.status_psb === 'Pending';
        const isWaiting = typeof isProspekWaitingRegPay === 'function' ? isProspekWaitingRegPay(p) : (p.status_psb === 'Terpasang' && !hasProspekCustomerPaidOrRegistered(p));
        const waitInfo = (isWaiting && typeof getProspekInstallWaitInfo === 'function') ? getProspekInstallWaitInfo(p) : null;
        const waitCls = waitInfo && waitInfo.days !== null
            ? (waitInfo.days >= 7 ? 'text-rose-500 font-bold' : waitInfo.days >= 3 ? 'text-orange-500 font-bold' : 'text-sky-500 font-semibold')
            : 'text-orange-500 font-bold';
        const stCls = isProspek ? 'bg-amber-500/15 text-amber-500' : isPending ? 'bg-sky-500/15 text-sky-400' : 'bg-emerald-500/15 text-emerald-500';
        const stTxt = isPending ? 'Proses PSB (Pending)' : p.status_psb;

        return `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2">
                <div class="text-sm sm:text-[15px] font-bold text-amber-400 leading-snug">${escapeHtml(p.nama_calon)}</div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300">${escapeHtml(p.alamat || '-')}</div>
                <div class="text-[10px] text-slate-400">Sales: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(p.marketing_id))}</span> • ${isWaiting && waitInfo?.installISO ? `Pasang: ${waitInfo.installLabel}` : formatDateID(String(p.created_at || '').slice(0, 10))}</div>
            </td>
            <td class="p-2">
                <div class="text-[11px] font-semibold"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(p.provider_id))}</span> • ${escapeHtml(getPackageLabel(p.paket_id))}</div>
                ${p.catatan ? `<div class="text-[10px] text-amber-500 italic mt-0.5">${escapeHtml(p.catatan)}</div>` : ''}
            </td>
            <td class="p-2">
                <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${stCls}">${escapeHtml(stTxt)}</span>
                ${isWaiting ? `<div class="text-[10px] text-orange-500 font-bold mt-0.5">Menunggu Reg/Bayar</div>` : ''}
                ${isWaiting && waitInfo?.waitLabel ? `<div class="text-[10px] ${waitCls} mt-0.5"><i class="fa-regular fa-clock mr-0.5"></i>${waitInfo.waitLabel}</div>` : ''}
            </td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    <button onclick="copyProspekData('${p.id}')" class="px-2 py-1 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-400 font-bold text-[10px]" title="Salin Data PSB (Nama KTP, No HP, Paket, Biaya Pasang, Alamat, Sharelok, Catatan)">
                        <i class="fa-solid fa-copy mr-0.5"></i> Copy Data
                    </button>
                    ${isProspek ? `
                        <button onclick="prosesProspekPsb('${p.id}')" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] shadow">
                            <i class="fa-solid fa-gears mr-0.5"></i> Proses PSB
                        </button>
                    ` : ''}
                    ${isPending ? `
                        <button onclick="aktifkanProspek('${p.id}')" class="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] shadow">
                            <i class="fa-solid fa-bolt mr-0.5"></i> Aktifkan PSB
                        </button>
                    ` : ''}
                    ${isWaiting && linkedCust ? `
                        ${(() => {
                            const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(linkedCust.id) : null;
                            return `<button onclick="triggerTagihWa('${linkedCust.id}')" class="px-2 py-1 rounded-lg ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-500/15 text-emerald-500'} font-bold text-[10px]" title="${tagged ? `Sudah ditagih (${escapeHtml(tagged.at)})` : 'Kirim WA Tagihan Client Baru'}">
                                <i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih'}
                            </button>`;
                        })()}
                        ${isSuper() ? `<button onclick="prosesRegistrasiGratis('${linkedCust.id}')" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px]">Reg</button>` : ''}
                        <button onclick="prosesBayarTagihan('${linkedCust.id}')" class="px-2 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px]">Bayar</button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('') : `<tr><td colspan="4" class="p-4 text-center text-slate-400 text-xs">Tidak ada data PSB pada tab ini.</td></tr>`;

    box.classList.remove('hidden');
    box.innerHTML = `
        <div class="p-3 ${_dashPsbCollapsed ? '' : 'border-b border-slate-200 dark:border-slate-700'} flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
                <h3 class="text-sm font-bold"><i class="fa-solid fa-plug-circle-bolt text-sky-500 mr-1.5"></i>Monitor PSB &amp; Aktivasi</h3>
                <button type="button" onclick="toggleDashPsbCollapse()" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1.5">
                    <i class="fa-solid ${_dashPsbCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i><span>${_dashPsbCollapsed ? `Buka (${totalAll})` : 'Tutup'}</span>
                </button>
            </div>
            <div class="flex flex-wrap gap-1.5 text-[11px] font-bold">
                ${Object.entries(tabMap).map(([k, cfg]) => {
                    const active = !_dashPsbCollapsed && _dashPsbSubTab === k;
                    return `<button onclick="switchDashPsbSubTab('${k}')" class="px-2.5 py-1 rounded-lg transition ${active ? 'gold-gradient text-slate-950 font-extrabold shadow' : 'bg-slate-100 dark:bg-slate-900 text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'}">
                        ${cfg.label} <span class="ml-1 px-1.5 py-0.2 rounded ${active ? 'bg-black/20 text-slate-950' : cfg.badge}">${cfg.list.length}</span>
                    </button>`;
                }).join('')}
            </div>
        </div>
        ${_dashPsbCollapsed ? '' : `
        <div class="overflow-x-auto">
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-bold text-slate-600 dark:text-slate-300">
                    <tr>
                        <th class="p-2 w-[28%]">Calon / Pelanggan</th>
                        <th class="p-2 w-[26%]">Provider &amp; Paket</th>
                        <th class="p-2 w-[18%]">Status</th>
                        <th class="p-2 w-[28%] text-center">Aksi</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 dark:divide-slate-700">${rowsHtml}</tbody>
            </table>
        </div>`}
    `;
}