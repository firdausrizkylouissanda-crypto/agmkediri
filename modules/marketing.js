// ============================================================
// MODUL AGEN PEMASARAN (PSB, FOLLOW UP, FEE, KOMISI & KOMISI PROVIDER) (modules/marketing.js)
// ============================================================

function _getPkgKomisiPsbSafe(pkgId) {
    if (typeof getPackageKomisiPsb === 'function') return getPackageKomisiPsb(pkgId);
    return Number(getPackageObj(pkgId)?.komisi_psb_provider || 0);
}

function resetMktFilters() {
    ['mktSearch', 'mktDateFrom', 'mktDateTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    const provEl = document.getElementById('mktProvFilter');
    if (provEl) provEl.value = 'ALL';
    const stEl = document.getElementById('mktStatusFilter');
    if (stEl) stEl.value = 'ALL';
    const aEl = document.getElementById('mktAdminFilter');
    if (aEl && !isMarketing() && !isCollector()) aEl.value = 'ALL';
    if (typeof resetTableLimit === 'function') resetTableLimit('marketing');
    renderMarketing();
    showToast('Filter Mitra / Agen direset.');
}

function isNoFeeRole(adminId) {
    const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
    const role = adm?.role || (adminId === state.user?.id ? state.user?.role : '');
    return role === 'superadmin' || role === 'admin_kantor' || role === 'admin_utama';
}

function getKomisiConfig() {
    return { ...DEFAULT_KOMISI_CONFIG, ...(state.komisiConfig || {}) };
}

function _isCurrentMonthISO(dateStr) {
    if (typeof isCurrentMonthDateISO === 'function') return isCurrentMonthDateISO(dateStr);
    if (!dateStr) return false;
    return String(dateStr).slice(0, 7) === getCurrentPeriodCode();
}

function isRegistrationPaymentLog(p) {
    if (!p) return false;
    const st = String(p.status_setor || '').toLowerCase();
    const note = String(p.catatan_plus_minus || '').toLowerCase();
    if (st.includes('gratis') || st.includes('registrasi') || note.includes('registrasi gratis')) return true;
    return Number(p.nominal || 0) <= 0 && !note.includes('titip bayar');
}

function getProspekInstallDateISO(p) {
    if (!p) return '';
    const linkedCust = p.pelanggan_id
        ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id))
        : null;
    return String(linkedCust?.tanggal_pasang || p.created_at || '').slice(0, 10);
}

function getProspekFeeCairDateISO(p) {
    if (!p) return '';
    const feeTrx = p.transaksi_fee_id
        ? (stateIndex.transactions?.get(p.transaksi_fee_id) || state.transactions.find(t => t.id === p.transaksi_fee_id))
        : null;
    if (feeTrx?.tanggal) return String(feeTrx.tanggal).slice(0, 10);
    return getProspekInstallDateISO(p);
}

function getProspekBpDateISO(p) {
    if (!p) return '';
    const bpTrx = stateIndex.transactions?.get(`TRX-BP-${p.id}`) || state.transactions.find(t => t.id === `TRX-BP-${p.id}`);
    if (bpTrx?.tanggal) return String(bpTrx.tanggal).slice(0, 10);
    return getProspekInstallDateISO(p);
}

function hasProspekCustomerPaidOrRegistered(p) {
    if (!p || !p.pelanggan_id) return false;
    const logs = getCustomerPayments(p.pelanggan_id);
    if (logs.length > 0) return true;
    const linkedCust = stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id);
    return Number(linkedCust?.total_kali_bayar || 0) > 0;
}

function isProspekCustomerPutus(p) {
    if (!p || !p.pelanggan_id) return false;
    const linkedCust = stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id);
    return linkedCust?.status === 'Putus';
}

function isProspekWaitingRegPay(p) {
    if (!p || p.status_psb !== 'Terpasang') return false;
    if (isProspekCustomerPutus(p)) return false;
    return !hasProspekCustomerPaidOrRegistered(p);
}

function getProspekInstallWaitInfo(p) {
    const installISO = getProspekInstallDateISO(p);
    if (!installISO || !/^\d{4}-\d{2}-\d{2}$/.test(installISO)) {
        return { installISO: '', installLabel: '-', days: null, waitLabel: '' };
    }
    const todayISO = typeof getWIBDateISO === 'function' ? getWIBDateISO() : new Date().toISOString().slice(0, 10);
    const [y1, m1, d1] = installISO.split('-').map(Number);
    const [y2, m2, d2] = todayISO.split('-').map(Number);
    const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1);
    const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1);
    const days = Math.max(0, Math.floor((t2 - t1) / 86400000));
    const waitLabel = days === 0 ? 'Terpasang hari ini' : `Terpasang ${days} hari lalu`;
    return { installISO, installLabel: formatDateID(installISO), days, waitLabel };
}

function isCustomerEligibleKomisiBulanan(cust, periodCode = getCurrentPeriodCode()) {
    if (!cust || cust.status !== 'Lunas') return false;
    // Jika provider diset Komisi Bulanan = Tidak -> komisi bulanan Rp 0
    if (typeof isProviderKomisiBulananActive === 'function' && !isProviderKomisiBulananActive(cust.provider_id)) {
        return false;
    }
    // Jika harga paket <= batas minimum (default Rp 111.000) -> komisi bulanan Rp 0
    const minHargaPaket = Number(getKomisiConfig().minHargaPaketKomisi ?? 111000);
    if (minHargaPaket > 0 && getPackagePrice(cust.paket_id) <= minHargaPaket) {
        return false;
    }
    const minBayar = Math.max(1, Number(getKomisiConfig().minKaliBayarKomisi ?? 2));
    const logs = getCustomerPayments(cust.id);

    // Registrasi Gratis (Rp 0) tidak dihitung sama sekali sebagai pembayaran komisi
    const nonRegLogs = logs.filter(p => !isRegistrationPaymentLog(p));
    const paidCount = logs.length > 0 ? nonRegLogs.length : Number(cust.total_kali_bayar || 0);
    if (paidCount < minBayar) return false;

    const [yStr, mStr] = String(periodCode || getCurrentPeriodCode()).split('-');
    const mIdx = (Number(mStr) || 1) - 1;
    const shortLbl = `${(MONTHS_SHORT[mIdx] || '').toLowerCase()} ${yStr}`.trim();
    const fullLbl = `${(MONTHS_FULL[mIdx] || '').toLowerCase()} ${yStr}`.trim();

    const periodPay = logs.find(p => {
        const pb = String(p.periode_bulan || '').toLowerCase().trim();
        return pb === shortLbl || pb === fullLbl;
    });

    // Jika periode tersebut belum ada log bayar atau berstatus Registrasi Gratis (Rp 0) -> komisi 0
    if (!periodPay || isRegistrationPaymentLog(periodPay)) {
        return false;
    }
    return true;
}

function computePsbFeeAmount(marketingId, pkgId, biayaPasangVal = 0) {
    if (isNoFeeRole(marketingId)) return { totalFee: 0, feePasang: 0, feePaket: 0, hargaPaket: getPackagePrice(pkgId), persenPasang: 0 };

    const cfg = getKomisiConfig();
    const biayaPasang = Math.max(0, Number(biayaPasangVal || 0));
    const hargaPaket = getPackagePrice(pkgId);

    const persenPasang = Number(cfg.persenBiayaPasang || 0);
    const batasTinggi = Number(cfg.batasHargaTinggi || 0);
    const persenTinggi = Number(cfg.persenPaketTinggi || 0);
    const batasMenengah = Number(cfg.batasHargaMenengah || 0);
    const nomMenengah = Number(cfg.nominalPaketMenengah || 0);
    const nomDasar = Number(cfg.nominalPaketDasar || 0);

    let feePaket = nomDasar;
    if (hargaPaket >= batasTinggi) feePaket = Math.round(hargaPaket * (persenTinggi / 100));
    else if (hargaPaket >= batasMenengah) feePaket = nomMenengah;
    else feePaket = nomDasar;

    const feePasang = Math.round(biayaPasang * (persenPasang / 100));
    return { totalFee: feePasang + feePaket, feePasang, feePaket, hargaPaket, persenPasang };
}

function calcAutoFeeMarketing() {
    const editId = (document.getElementById('pId')?.value || '').trim();
    const editingProsp = editId ? state.prospek.find(x => x.id === editId) : null;
    const mktSel = document.getElementById('pMarketingId');
    const selectedMarketingId = (isSuper() && mktSel && mktSel.value) ? mktSel.value : state.user?.id;
    const bpInput = document.getElementById('pBiayaPasang');
    const feeInput = document.getElementById('pFee');
    const infoEl = document.getElementById('pFeeFormulaInfo');

    if (editingProsp && editingProsp.status_psb === 'Follow Up') {
        if (bpInput) {
            bpInput.value = 0;
            bpInput.readOnly = true;
            bpInput.classList.add('opacity-60', 'cursor-not-allowed');
        }
        if (feeInput) feeInput.value = 0;
        if (infoEl) {
            infoEl.innerHTML = `<span class="text-purple-400 font-semibold"><i class="fa-solid fa-lock mr-1"></i>Status Follow Up: Biaya Pasang &amp; Estimasi Fee dikunci otomatis <b>Rp 0</b>.</span>`;
        }
        return;
    }

    if (bpInput) {
        bpInput.readOnly = false;
        bpInput.classList.remove('opacity-60', 'cursor-not-allowed');
    }

    if (isNoFeeRole(selectedMarketingId)) {
        if (feeInput) feeInput.value = 0;
        if (infoEl) {
            infoEl.innerHTML = `<span class="text-slate-500 dark:text-slate-300 font-semibold"><i class="fa-solid fa-circle-info text-amber-500 mr-1"></i>Fee PSB tidak berlaku untuk Superadmin / Admin Utama (<b>Rp 0</b> &amp; tanpa pengeluaran kas).</span>`;
        }
        return;
    }

    const biayaPasang = Math.max(0, Number(bpInput?.value || 0));
    const pkgId = document.getElementById('pPaket')?.value;
    const res = computePsbFeeAmount(selectedMarketingId, pkgId, biayaPasang);

    if (feeInput) feeInput.value = res.totalFee;
    if (infoEl) {
        infoEl.innerHTML = `${res.persenPasang}% Biaya Pasang (<b>${formatRupiah(res.feePasang)}</b>) + Fee Paket ${formatRupiah(res.hargaPaket)} (<b>${formatRupiah(res.feePaket)}</b>) = <b class="text-amber-500">${formatRupiah(res.totalFee)}</b>`;
    }
}

function handleMktCardClick(statusKey) {
    const el = document.getElementById('mktStatusFilter');
    if (el) {
        el.value = statusKey;
        renderMarketing();
    }
    showToast(`Menampilkan data Mitra / Agen: ${statusKey}`);
}

function renderMarketing() {
    if (!state.user) return;

    // Pengaman otomatis: isi dropdown Provider & Admin jika masih kosong
    const mktProvEl = document.getElementById('mktProvFilter');
    if (mktProvEl && mktProvEl.options.length === 0) {
        mktProvEl.innerHTML = '<option value="ALL">Semua Provider</option>' +
            state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
    }
    const mktAdmEl = document.getElementById('mktAdminFilter');
    if (mktAdmEl && mktAdmEl.options.length === 0) {
        mktAdmEl.innerHTML = '<option value="ALL">Semua Admin</option>' +
            state.admins.map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)} (${a.role})</option>`).join('');
    }

    const q = (document.getElementById('mktSearch')?.value || '').toLowerCase();
    const provF = document.getElementById('mktProvFilter')?.value || 'ALL';
    const admF = (isMarketing() || isCollector()) ? state.user.id : (document.getElementById('mktAdminFilter')?.value || 'ALL');
    const stF = document.getElementById('mktStatusFilter')?.value || 'ALL';
    const dFrom = document.getElementById('mktDateFrom')?.value || '';
    const dTo = document.getElementById('mktDateTo')?.value || '';

    const baseScoped = state.prospek.filter(p => {
        // Status "Follow Up" dapat dilihat oleh semua admin
        if (admF !== 'ALL' && p.marketing_id !== admF && p.status_psb !== 'Follow Up') return false;
        if (provF !== 'ALL' && p.provider_id !== provF) return false;
        const pDate = String(p.created_at || '').slice(0, 10);
        if (dFrom && pDate && pDate < dFrom) return false;
        if (dTo && pDate && pDate > dTo) return false;
        if (q && !(
            p.nama_calon.toLowerCase().includes(q) ||
            (p.alamat || '').toLowerCase().includes(q) ||
            (p.nomor_wa || '').includes(q) ||
            (p.catatan || '').toLowerCase().includes(q)
        )) return false;
        return true;
    });

    const filtered = baseScoped.filter(p => {
        const noFee = p.status_psb === 'Follow Up' || isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee' || Number(p.fee_marketing || 0) <= 0;
        const isWaitingRegPay = isProspekWaitingRegPay(p);

        if (stF === 'ALL') {
            // Pada tampilan default, sembunyikan yang sudah Registrasi/Bayar atau pelanggan terkait sudah Putus
            if (hasProspekCustomerPaidOrRegistered(p) || isProspekCustomerPutus(p)) return false;
            return true;
        }
        if (stF === 'Prospek') return p.status_psb === 'Prospek';
        if (stF === 'Pending') return p.status_psb === 'Pending';
        if (stF === 'Follow Up') return p.status_psb === 'Follow Up';
        if (stF === 'Terpasang') return isWaitingRegPay;
        if (stF === 'Menunggu Reg/Bayar') return isWaitingRegPay;
        if (stF === 'Belum Cair') return p.status_psb === 'Terpasang' && !noFee && p.status_fee === 'Belum Cair' && Number(p.fee_marketing || 0) > 0;
        if (stF === 'Sudah Cair') return p.status_psb === 'Terpasang' && !noFee && p.status_fee === 'Sudah Cair' && Number(p.fee_marketing || 0) > 0 && _isCurrentMonthISO(getProspekFeeCairDateISO(p));
        if (stF === 'Komisi Provider') {
            const kProv = Number(p.komisi_provider || _getPkgKomisiPsbSafe(p.paket_id) || 0);
            return p.status_psb === 'Terpasang' && p.status_komisi_provider === 'Belum Masuk' && kProv > 0;
        }
        if (stF === 'Riwayat PSB') return true;
        if (stF === 'Riwayat Biaya Pasang') {
            if (p.status_psb === 'Follow Up' || Number(p.biaya_pasang || 0) <= 0) return false;
            if (!dFrom && !dTo) return _isCurrentMonthISO(getProspekBpDateISO(p));
            return true;
        }
        return true;
    });

    filteredExportData.marketing = filtered;

    const prospekBaru = baseScoped.filter(p => p.status_psb === 'Prospek');
    const prosesPsb = baseScoped.filter(p => p.status_psb === 'Pending');
    const followUp = baseScoped.filter(p => p.status_psb === 'Follow Up');
    const terpasangAll = baseScoped.filter(p => p.status_psb === 'Terpasang');
    // Kartu Terpasang reset setiap awal bulan
    const terpasangBulanIni = terpasangAll.filter(p => _isCurrentMonthISO(getProspekInstallDateISO(p)));
    // Menunggu Reg/Bayar: sudah Terpasang namun pelanggan belum pernah Reg/Bayar (dan tidak Putus)
    const menungguRegBayar = terpasangAll.filter(p => isProspekWaitingRegPay(p));
    // Kartu Fee Belum Cair tetap akumulasi lintas bulan
    const belumCair = terpasangAll.filter(p => !isNoFeeRole(p.marketing_id) && p.status_fee === 'Belum Cair' && Number(p.fee_marketing || 0) > 0);
    // Kartu Fee Sudah Cair reset setiap awal bulan (berdasarkan tanggal pencairan fee)
    const sudahCair = terpasangAll.filter(p => !isNoFeeRole(p.marketing_id) && p.status_fee === 'Sudah Cair' && Number(p.fee_marketing || 0) > 0 && _isCurrentMonthISO(getProspekFeeCairDateISO(p)));
    // Komisi PSB Provider belum masuk kas
    const komisiProvPending = terpasangAll.filter(p => p.status_komisi_provider === 'Belum Masuk' && Number(p.komisi_provider || _getPkgKomisiPsbSafe(p.paket_id) || 0) > 0);
    const totalKomisiProv = komisiProvPending.reduce((s, p) => s + Number(p.komisi_provider || _getPkgKomisiPsbSafe(p.paket_id) || 0), 0);

    const feeBelum = belumCair.reduce((s, p) => s + Number(p.fee_marketing || 0), 0);
    const feeCair = sudahCair.reduce((s, p) => s + Number(p.fee_marketing || 0), 0);
    // Rekap Riwayat Biaya Pasang (default bulan berjalan; mengikuti filter tanggal jika diisi)
    const bpAll = baseScoped.filter(p => {
        if (p.status_psb === 'Follow Up' || Number(p.biaya_pasang || 0) <= 0) return false;
        if (!dFrom && !dTo) return _isCurrentMonthISO(getProspekBpDateISO(p));
        return true;
    });
    let bpMasukCount = 0;
    let bpPendingCount = 0;
    let totalBpMasuk = 0;
    let totalBpPending = 0;
    bpAll.forEach(p => {
        const nom = Number(p.biaya_pasang || 0);
        const bpTrx = stateIndex.transactions?.get(`TRX-BP-${p.id}`) || state.transactions.find(t => t.id === `TRX-BP-${p.id}`);
        if (bpTrx) {
            bpMasukCount++;
            totalBpMasuk += Number(bpTrx.nominal ?? nom);
        } else {
            bpPendingCount++;
            totalBpPending += nom;
        }
    });
    const curPeriod = getCurrentPeriodLabel();
    const bpPeriodLbl = (!dFrom && !dTo) ? curPeriod : 'Filter Tanggal';

    const cardsEl = document.getElementById('marketingSummaryCards');
    if (cardsEl) {
        const mktCards = [
            { cid: 'mkt_Prospek', k: 'Prospek', l: 'Prospek', sub: `${prospekBaru.length} Input Baru`, v: `${prospekBaru.length} Calon`, dot: '#f59e0b', tint: 'kpi-tint-amber' },
            { cid: 'mkt_Pending', k: 'Pending', l: 'Proses PSB', sub: `${prosesPsb.length} Pending`, v: `${prosesPsb.length} Order`, dot: '#0ea5e9', tint: 'kpi-tint-sky' },
            { cid: 'mkt_Menunggu', k: 'Menunggu Reg/Bayar', l: 'Menunggu Reg/Bayar', sub: `${terpasangBulanIni.length} Terpasang (${curPeriod})`, v: `${menungguRegBayar.length} Client`, dot: '#f97316', tint: 'kpi-tint-orange' },
            { cid: 'mkt_BelumCair', k: 'Belum Cair', l: 'Fee Belum Cair', sub: `${belumCair.length} PSB • Akumulasi`, v: formatStatRupiah(feeBelum, 'mkt_BelumCair'), dot: '#f43f5e', tint: 'kpi-tint-rose' },
            { cid: 'mkt_SudahCair', k: 'Sudah Cair', l: 'Fee Sudah Cair', sub: `${sudahCair.length} PSB (${curPeriod})`, v: formatStatRupiah(feeCair, 'mkt_SudahCair'), dot: '#10b981', tint: 'kpi-tint-emerald' },
            { cid: 'mkt_KomisiProv', k: 'Komisi Provider', l: 'Komisi PSB Provider', sub: `${komisiProvPending.length} PSB Pending`, v: formatStatRupiah(totalKomisiProv, 'mkt_KomisiProv'), dot: '#6366f1', tint: 'kpi-tint-indigo' },
            { cid: 'mkt_BiayaPasang', k: 'Riwayat Biaya Pasang', l: 'Biaya Pasang', sub: `${bpMasukCount} Masuk • ${bpPendingCount} Tunggu (${bpPeriodLbl})`, v: formatStatRupiah(totalBpMasuk, 'mkt_BiayaPasang'), dot: '#06b6d4', tint: 'kpi-tint-cyan' },
            { cid: 'mkt_FollowUp', k: 'Follow Up', l: 'Follow Up', sub: 'Terbuka Semua Admin', v: `${followUp.length} Calon`, dot: '#a855f7', tint: 'kpi-tint-purple' }
        ];
        cardsEl.innerHTML = mktCards.map(x => {
            const isActive = stF === x.k;
            const subDisp = formatStatValue(x.sub, x.cid, '••••');
            const valDisp = formatStatValue(x.v, x.cid, '••••');
            return `
            <div onclick="handleMktCardClick('${x.k}')" class="kpi-card ${x.tint} ${isActive ? 'kpi-active' : ''}" title="${escapeHtml(x.l)}">
                <div class="kpi-head">
                    <span class="kpi-label-wrap"><span class="kpi-dot" style="background:${x.dot};"></span><span class="kpi-label">${formatStatTitle(x.l, x.cid)}</span></span>
                    ${renderCardEyeBtn(x.cid)}
                </div>
                <div class="kpi-val truncate">${valDisp}</div>
                <div class="kpi-sub">${subDisp}</div>
            </div>`;
        }).join('');
    }

    renderAdminPayoutBar('mktAdminPayoutBar', 'mktStatsSection', admF, {
        includeSetor: false,
        collapseKey: 'panel_mktConfirm'
    });

    const tbody = document.getElementById('prospekTableBody');
    const tableWrap = document.getElementById('prospekTableWrap');
    const mobileBox = document.getElementById('prospekMobileCards');
    if (!tbody) return;

    const isMobile = typeof isMobileCardViewport === 'function' && isMobileCardViewport() && Boolean(mobileBox);
    if (!filtered.length) {
        if (isMobile) {
            if (tableWrap) tableWrap.classList.add('hidden');
            tbody.innerHTML = '';
            mobileBox.classList.remove('hidden');
            mobileBox.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Tidak ada data prospek PSB pada filter ini.</div>`;
        } else {
            if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
            if (tableWrap) tableWrap.classList.remove('hidden');
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada data prospek PSB pada filter ini.</td></tr>`;
        }
        return;
    }

    const filterSig = [q, provF, admF, stF, dFrom, dTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('marketing', filterSig) : filtered.length;
    const visibleList = filtered.slice(0, limit);

    let summaryBannerHtml = '';
    if (stF === 'Riwayat Biaya Pasang') {
        summaryBannerHtml = `
            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="font-extrabold text-cyan-600 dark:text-cyan-400"><i class="fa-solid fa-receipt mr-1"></i>Riwayat Biaya Pasang (${bpPeriodLbl} • ${filtered.length} PSB)</span>
                <div class="flex flex-wrap gap-2 font-bold">
                    <span class="text-emerald-600 dark:text-emerald-400">Masuk (${bpMasukCount}): ${formatRupiah(totalBpMasuk)}</span>
                    <span class="text-amber-600 dark:text-amber-400">Tunggu (${bpPendingCount}): ${formatRupiah(totalBpPending)}</span>
                    <span class="text-slate-700 dark:text-slate-200">Total: ${formatRupiah(totalBpMasuk + totalBpPending)}</span>
                </div>
            </div>`;
    } else if (stF === 'Riwayat PSB') {
        const paidRegCount = filtered.filter(p => p.status_psb === 'Terpasang' && hasProspekCustomerPaidOrRegistered(p)).length;
        summaryBannerHtml = `
            <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span class="font-extrabold text-amber-600 dark:text-amber-400"><i class="fa-solid fa-clock-rotate-left mr-1"></i>Arsip Riwayat PSB (${filtered.length} Data)</span>
                <div class="flex flex-wrap gap-2 font-bold">
                    <span class="text-emerald-600 dark:text-emerald-400">Aktif &amp; Bayar: ${paidRegCount}</span>
                    <span class="text-orange-600 dark:text-orange-400">Tunggu Reg/Bayar: ${menungguRegBayar.length}</span>
                    <span class="text-sky-600 dark:text-sky-400">Prospek/Pending: ${prospekBaru.length + prosesPsb.length}</span>
                </div>
            </div>`;
    }

    if (isMobile) {
        if (tableWrap) tableWrap.classList.add('hidden');
        tbody.innerHTML = '';
        mobileBox.classList.remove('hidden');
        const bannerCard = summaryBannerHtml
            ? `<div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30">${summaryBannerHtml}</div>`
            : '';
        mobileBox.innerHTML = bannerCard + visibleList.map(p => {
            const linkedCust = p.pelanggan_id ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id)) : null;
            const tglInput = formatDateID(String(p.created_at || '').slice(0, 10));
            const isFollowUp = p.status_psb === 'Follow Up';
            const isProspek = p.status_psb === 'Prospek';
            const isPending = p.status_psb === 'Pending';
            const isWaitingRegPay = isProspekWaitingRegPay(p);
            const waitInfo = p.status_psb === 'Terpasang' ? getProspekInstallWaitInfo(p) : null;
            const waitCls = waitInfo && waitInfo.days !== null
                ? (waitInfo.days >= 7 ? 'text-rose-500 font-bold' : waitInfo.days >= 3 ? 'text-orange-500 font-bold' : 'text-sky-500 font-semibold')
                : 'text-slate-400';
            const noFee = isFollowUp || isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee';
            const displayBp = isFollowUp ? 0 : Number(p.biaya_pasang || 0);
            const displayFee = noFee ? 0 : Number(p.fee_marketing || 0);
            const displayFeeStatus = isFollowUp ? 'Follow Up' : (noFee ? 'Internal' : p.status_fee);
            const feeStatusCls = noFee ? 'text-slate-400' : (p.status_fee === 'Sudah Cair' ? 'text-emerald-500' : 'text-rose-400');
            const bpTrx = stateIndex.transactions?.get(`TRX-BP-${p.id}`) || state.transactions.find(t => t.id === `TRX-BP-${p.id}`) || null;
            const bpMasukKas = Boolean(bpTrx);
            const psbBadgeCls = p.status_psb === 'Terpasang'
                ? 'bg-emerald-500/15 text-emerald-500'
                : isFollowUp
                ? 'bg-purple-500/15 text-purple-400'
                : isPending
                ? 'bg-sky-500/15 text-sky-400'
                : 'bg-amber-500/15 text-amber-500';
            const psbStatusText = isPending ? 'Proses PSB' : p.status_psb;
            const canCairFee = isSuper() && p.status_psb === 'Terpasang' && !noFee && p.status_fee === 'Belum Cair' && displayFee > 0 && hasProspekCustomerPaidOrRegistered(p);

            let primaryBtns = '';
            if (canManagePsbFlow() && isProspek) {
                primaryBtns = `
                    <button type="button" onclick="prosesProspekPsb('${p.id}')" class="m-btn-main bg-sky-600 text-white shadow"><i class="fa-solid fa-gears"></i> Proses PSB</button>
                    <button type="button" onclick="copyProspekData('${p.id}')" class="m-btn-main bg-teal-600 text-white"><i class="fa-solid fa-copy"></i> Copy Data</button>
                `;
            } else if (canManagePsbFlow() && isPending) {
                primaryBtns = `
                    <button type="button" onclick="aktifkanProspek('${p.id}')" class="m-btn-main bg-blue-600 text-white shadow"><i class="fa-solid fa-bolt"></i> Aktifkan PSB</button>
                    <button type="button" onclick="copyProspekData('${p.id}')" class="m-btn-main bg-teal-600 text-white"><i class="fa-solid fa-copy"></i> Copy Data</button>
                `;
            } else if (isWaitingRegPay && linkedCust) {
                const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(linkedCust.id) : null;
                primaryBtns = `
                    <button type="button" onclick="prosesBayarTagihan('${linkedCust.id}')" class="m-btn-main gold-gradient text-slate-950 shadow"><i class="fa-solid fa-check"></i> Bayar</button>
                    <button type="button" onclick="triggerTagihWa('${linkedCust.id}')" class="m-btn-main ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-600 text-white'}"><i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih WA'}</button>
                `;
            } else if (canCairFee) {
                primaryBtns = `
                    <button type="button" onclick="cairkanFeeMarketing('${p.id}')" class="m-btn-main bg-emerald-600 text-white shadow"><i class="fa-solid fa-money-bill-wave"></i> Cairkan Fee</button>
                    ${p.nomor_wa
                        ? `<a href="https://wa.me/${cleanPhone62(p.nomor_wa)}" target="_blank" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-emerald-500"><i class="fa-brands fa-whatsapp"></i> WA</a>`
                        : `<button type="button" onclick="openRouteToProspek('${p.id}')" class="m-btn-main bg-blue-600 text-white"><i class="fa-solid fa-route"></i> Rute</button>`}
                `;
            } else {
                primaryBtns = `
                    ${p.nomor_wa
                        ? `<a href="https://wa.me/${cleanPhone62(p.nomor_wa)}" target="_blank" class="m-btn-main bg-emerald-600 text-white"><i class="fa-brands fa-whatsapp"></i> Chat WA</a>`
                        : `<button type="button" onclick="openRouteToProspek('${p.id}')" class="m-btn-main bg-blue-600 text-white"><i class="fa-solid fa-route"></i> Rute</button>`}
                    <button type="button" onclick="openProspekNoteModal('${p.id}')" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-amber-500"><i class="fa-solid fa-note-sticky"></i> Catatan</button>
                `;
            }

            return `
            <div onclick="openProspekQuickSheet('${p.id}')" class="m-card">
                <div class="m-card-top">
                    <div class="min-w-0 flex-1">
                        <div class="m-card-name truncate">${escapeHtml(p.nama_calon)}</div>
                        <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="inline-block px-2 py-0.5 rounded text-[10px] font-bold ${psbBadgeCls}">${escapeHtml(psbStatusText)}</span>
                            ${linkedCust ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${statusBadge(linkedCust.status)}">${typeof formatStatusLabel === 'function' ? formatStatusLabel(linkedCust.status) : linkedCust.status}</span>` : ''}
                        </div>
                    </div>
                    <div class="shrink-0 text-right">
                        <div class="m-card-amt">${formatRupiah(displayFee)}</div>
                        <div class="text-[10px] ${feeStatusCls} font-bold">${escapeHtml(displayFeeStatus)}</div>
                    </div>
                </div>
                <div class="m-card-meta">
                    <div class="truncate"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(p.provider_id))}</span> • ${escapeHtml(getPackageLabel(p.paket_id))} • BP: <b class="text-slate-700 dark:text-slate-200">${formatRupiah(displayBp)}</b>${displayBp > 0 ? (bpMasukKas ? ' <span class="text-emerald-500 font-semibold">(Masuk)</span>' : ' <span class="text-amber-500 font-semibold">(Tunggu)</span>') : ''}</div>
                    <div class="truncate mt-0.5">${escapeHtml(p.alamat || '-')} • Mitra: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(p.marketing_id))}</span></div>
                    <div class="text-[10.5px] text-slate-400 mt-0.5">Input: ${tglInput}${waitInfo && waitInfo.installISO ? ` • Pasang: ${waitInfo.installLabel}` : ''}${isWaitingRegPay && waitInfo?.waitLabel ? ` • <span class="${waitCls}">${waitInfo.waitLabel}</span>` : ''}</div>
                    ${p.catatan ? `<div class="text-[11px] text-amber-600 dark:text-amber-300 italic mt-0.5 truncate"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(p.catatan)}</div>` : ''}
                </div>
                <div class="m-card-actions" onclick="event.stopPropagation()">
                    ${primaryBtns}
                    <button type="button" onclick="openProspekQuickSheet('${p.id}')" class="m-btn-more" title="Aksi lainnya (Copy Data, Rute, Foto, Catatan, Follow Up, Edit, Hapus)">
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>
                </div>
            </div>`;
        }).join('') + (typeof buildLoadMoreCardHTML === 'function' ? buildLoadMoreCardHTML('marketing', filtered.length, visibleList.length, 'renderMarketing') : '');
        return;
    }

    if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
    if (tableWrap) tableWrap.classList.remove('hidden');

    let summaryBannerRow = summaryBannerHtml
        ? `<tr class="${stF === 'Riwayat Biaya Pasang' ? 'bg-cyan-500/10 border-b border-cyan-500/30' : 'bg-amber-500/10 border-b border-amber-500/30'}"><td colspan="4" class="p-2.5">${summaryBannerHtml}</td></tr>`
        : '';

    tbody.innerHTML = summaryBannerRow + visibleList.map(p => {
        const linkedCust = p.pelanggan_id ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id)) : null;
        const tglInput = formatDateID(String(p.created_at || '').slice(0, 10));
        const isFollowUp = p.status_psb === 'Follow Up';
        const isProspek = p.status_psb === 'Prospek';
        const isPending = p.status_psb === 'Pending';
        const isWaitingRegPay = isProspekWaitingRegPay(p);
        const waitInfo = p.status_psb === 'Terpasang' ? getProspekInstallWaitInfo(p) : null;
        const waitCls = waitInfo && waitInfo.days !== null
            ? (waitInfo.days >= 7 ? 'text-rose-500 font-bold' : waitInfo.days >= 3 ? 'text-orange-500 font-bold' : 'text-sky-500 font-semibold')
            : 'text-slate-400';
        const noFee = isFollowUp || isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee';
        const displayBp = isFollowUp ? 0 : Number(p.biaya_pasang || 0);
        const displayFee = noFee ? 0 : Number(p.fee_marketing || 0);
        const displayFeeStatus = isFollowUp
            ? 'Follow Up (Rp 0)'
            : (noFee ? 'Tanpa Fee (Internal)' : p.status_fee);
        const feeStatusCls = noFee ? 'text-slate-400' : (p.status_fee === 'Sudah Cair' ? 'text-emerald-500' : 'text-rose-400');
        const bpTrx = stateIndex.transactions?.get(`TRX-BP-${p.id}`) || state.transactions.find(t => t.id === `TRX-BP-${p.id}`) || null;
        const bpMasukKas = Boolean(bpTrx);
        const bpMasukTgl = bpTrx?.tanggal ? formatDateID(bpTrx.tanggal) : '';
        const hasPhoto = Boolean(p.foto_rumah);

        const psbBadgeCls = p.status_psb === 'Terpasang'
            ? 'bg-emerald-500/15 text-emerald-500'
            : isFollowUp
            ? 'bg-purple-500/15 text-purple-400'
            : isPending
            ? 'bg-sky-500/15 text-sky-400'
            : 'bg-amber-500/15 text-amber-500';
        const psbStatusText = isPending ? 'Proses PSB (Pending)' : p.status_psb;

        return `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2">
                <div class="text-sm sm:text-[15px] font-bold text-amber-400 leading-snug">${escapeHtml(p.nama_calon)}</div>
                ${p.nomor_wa ? `
                    <a href="https://wa.me/${cleanPhone62(p.nomor_wa)}" target="_blank" class="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold text-[11px]">
                        <i class="fa-brands fa-whatsapp"></i> ${escapeHtml(p.nomor_wa)}
                    </a>
                ` : ''}
                <div class="text-xs sm:text-[13px] text-slate-900 dark:text-white mt-1 leading-snug">${escapeHtml(p.alamat || '-')}</div>
                ${p.catatan ? `<div class="text-[11px] text-amber-600 dark:text-amber-300 italic mt-0.5"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(p.catatan)}</div>` : ''}
                <div class="text-[10px] text-slate-400">
                    Tgl Input: ${tglInput}${waitInfo && waitInfo.installISO ? ` • Tgl Pasang: <b class="text-slate-600 dark:text-slate-200">${waitInfo.installLabel}</b>` : ''}
                </div>
                ${isWaitingRegPay && waitInfo?.waitLabel ? `<div class="text-[10px] ${waitCls} mt-0.5"><i class="fa-regular fa-clock mr-0.5"></i>${waitInfo.waitLabel}</div>` : ''}
            </td>
            <td class="p-2">
                <div class="text-[11px] text-slate-400 font-semibold"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(p.provider_id))}</span> • ${escapeHtml(getPackageLabel(p.paket_id))}</div>
                <div class="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 mt-0.5">
                    Biaya Pasang: <b class="text-slate-800 dark:text-slate-100">${formatRupiah(displayBp)}</b>
                    ${displayBp > 0
                        ? (bpMasukKas
                            ? ` <span class="text-[10px] text-emerald-500 font-semibold">(Masuk Kas${bpMasukTgl ? ` • ${bpMasukTgl}` : ''})</span>`
                            : ' <span class="text-[10px] text-amber-500 font-semibold">(Menunggu Reg/Bayar)</span>')
                        : ''}
                </div>
                <div class="text-[11px] text-slate-400 font-semibold mt-0.5">Sales: <span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getAdminName(p.marketing_id))}</span></div>
                ${canManagePsbFlow() ? `
                    <div class="mt-1.5">
                        <button onclick="copyProspekData('${p.id}')" class="px-2 py-1 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-400 font-bold text-[10px]" title="Salin Data PSB (Nama KTP, No HP, Paket, Biaya Pasang, Alamat, Sharelok, Catatan)">
                            <i class="fa-solid fa-copy mr-0.5"></i> Copy Data
                        </button>
                    </div>
                ` : ''}
            </td>
            <td class="p-2">
                <span class="inline-block px-2 py-0.5 rounded text-[11px] font-bold ${psbBadgeCls}">${escapeHtml(psbStatusText)}</span>
                ${linkedCust ? `<span class="ml-1 inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${statusBadge(linkedCust.status)}">Tagihan: ${typeof formatStatusLabel === 'function' ? formatStatusLabel(linkedCust.status) : linkedCust.status}</span>` : ''}
                <div class="text-sm sm:text-[15px] font-extrabold mt-1">Fee: ${formatRupiah(displayFee)}</div>
                <div class="text-[11px] ${feeStatusCls} font-semibold">${escapeHtml(displayFeeStatus)}</div>
                ${canManagePsbFlow() && (isProspek || isPending) ? `
                    <div class="flex flex-wrap gap-1 mt-1.5">
                        ${isProspek ? `
                            <button onclick="prosesProspekPsb('${p.id}')" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] shadow" title="Tahap 1: Ubah status menjadi Pending (Proses PSB)">
                                <i class="fa-solid fa-gears mr-0.5"></i> Proses PSB
                            </button>
                        ` : ''}
                        ${isPending ? `
                            <button onclick="aktifkanProspek('${p.id}')" class="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] shadow" title="Tahap 2: Aktifkan sebagai Pelanggan Terpasang">
                                <i class="fa-solid fa-bolt mr-0.5"></i> Aktifkan PSB
                            </button>
                        ` : ''}
                    </div>
                ` : ''}
            </td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    ${isWaitingRegPay && linkedCust ? `
                        ${(() => {
                            const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(linkedCust.id) : null;
                            return `<button onclick="triggerTagihWa('${linkedCust.id}')" class="px-2 py-1 rounded-lg ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-500/15 text-emerald-500'} font-bold text-[10px]" title="${tagged ? `Sudah ditagih (${escapeHtml(tagged.at)})` : 'Kirim WA Tagihan Client Baru'}">
                                <i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih'}
                            </button>`;
                        })()}
                        <button onclick="openInvoiceSlipModal('${linkedCust.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="E-Invoice Tagihan Pertama">
                            <i class="fa-solid fa-file-invoice"></i> Invoice
                        </button>
                        ${isSuper() ? `<button onclick="prosesRegistrasiGratis('${linkedCust.id}')" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px]">Reg</button>` : ''}
                        <button onclick="prosesBayarTagihan('${linkedCust.id}')" class="px-2 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px]">Bayar</button>
                    ` : ''}
                    <button onclick="openRouteToProspek('${p.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Rute Google Maps">
                        <i class="fa-solid fa-route"></i> Rute
                    </button>
                    <button onclick="openProspekPhotoModal('${p.id}')" class="px-2 py-1 rounded-lg ${hasPhoto ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-500/15 text-slate-400'} font-bold text-[10px]" title="${hasPhoto ? 'Lihat / Ganti Foto Rumah' : 'Upload Foto Rumah'}">
                        <i class="fa-solid fa-camera"></i> Foto
                    </button>
                    <button onclick="openProspekNoteModal('${p.id}')" class="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 font-bold text-[10px]" title="Lihat / Edit Catatan">
                        <i class="fa-solid fa-note-sticky"></i> Catatan
                    </button>
                    ${isSuper() && (isProspek || isPending || isFollowUp) ? `
                        <button onclick="moveProspekToFollowUp('${p.id}')" class="px-2 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-bold text-[10px]" title="${isFollowUp ? 'Kembalikan ke Prospek' : 'Pindahkan ke Follow Up (Biaya Pasang & Fee menjadi Rp 0)'}">
                            <i class="fa-solid fa-right-left"></i> ${isFollowUp ? 'Ke Prospek' : 'Ke Follow Up'}
                        </button>
                    ` : ''}
                    ${isSuper() && p.status_psb === 'Terpasang' && !noFee && p.status_fee === 'Belum Cair' && displayFee > 0 && hasProspekCustomerPaidOrRegistered(p) ? `
                        <button onclick="cairkanFeeMarketing('${p.id}')" class="btn-tbl-compact px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10px]">Cairkan Fee</button>
                    ` : ''}
                    ${isSuper() ? `
                        <button onclick="openProspekModal('${p.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Prospek PSB"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="hapusProspek('${p.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Data Mitra / Agen (+ Pelanggan & Pembukuan)"><i class="fa-solid fa-trash"></i></button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('marketing', filtered.length, visibleList.length, 4, 'renderMarketing') : '');
}

function openProspekQuickSheet(prospekId) {
    const p = stateIndex.prospek?.get(prospekId) || state.prospek.find(x => x.id === prospekId);
    if (!p || typeof openRowActionSheet !== 'function') return;
    const linkedCust = p.pelanggan_id ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id)) : null;
    const isFollowUp = p.status_psb === 'Follow Up';
    const isProspek = p.status_psb === 'Prospek';
    const isPending = p.status_psb === 'Pending';
    const isWaitingRegPay = isProspekWaitingRegPay(p);
    const noFee = isFollowUp || isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee';
    const displayFee = noFee ? 0 : Number(p.fee_marketing || 0);
    const hasPhoto = Boolean(p.foto_rumah);
    const items = [];

    if (canManagePsbFlow()) {
        items.push({
            label: 'Salin Data PSB',
            icon: 'fa-solid fa-copy',
            icoBg: 'bg-teal-500/15 text-teal-400',
            onClick: () => copyProspekData(p.id)
        });
        if (isProspek) {
            items.push({
                label: 'Proses PSB (Ubah ke Pending)',
                icon: 'fa-solid fa-gears',
                icoBg: 'bg-sky-500/15 text-sky-400',
                onClick: () => prosesProspekPsb(p.id)
            });
        }
        if (isPending) {
            items.push({
                label: 'Aktifkan PSB (Jadi Pelanggan)',
                icon: 'fa-solid fa-bolt',
                icoBg: 'bg-blue-500/15 text-blue-400',
                onClick: () => aktifkanProspek(p.id)
            });
        }
    }
    if (isWaitingRegPay && linkedCust) {
        if (isSuper()) {
            items.push({
                label: 'Registrasi Gratis',
                icon: 'fa-solid fa-user-check',
                icoBg: 'bg-sky-500/15 text-sky-400',
                onClick: () => prosesRegistrasiGratis(linkedCust.id)
            });
        }
        items.push({
            label: 'E-Invoice Tagihan Pertama',
            icon: 'fa-solid fa-file-invoice',
            icoBg: 'bg-blue-500/15 text-blue-400',
            onClick: () => openInvoiceSlipModal(linkedCust.id)
        });
        items.push({
            label: 'Bayar Tagihan Client Baru',
            icon: 'fa-solid fa-check',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => prosesBayarTagihan(linkedCust.id)
        });
    }
    if (linkedCust) {
        items.push({
            label: 'Riwayat Pembayaran',
            icon: 'fa-solid fa-receipt',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => openPaymentModal(linkedCust.id)
        });
    }
    if (p.nomor_wa) {
        items.push({
            label: 'Chat WhatsApp',
            icon: 'fa-brands fa-whatsapp',
            icoBg: 'bg-emerald-500/15 text-emerald-500',
            onClick: () => window.open(`https://wa.me/${cleanPhone62(p.nomor_wa)}`, '_blank')
        });
    }
    items.push(
        {
            label: 'Rute Google Maps',
            icon: 'fa-solid fa-route',
            icoBg: 'bg-blue-500/15 text-blue-400',
            onClick: () => openRouteToProspek(p.id)
        },
        {
            label: hasPhoto ? 'Lihat / Ganti Foto Lokasi' : 'Upload Foto Lokasi',
            icon: 'fa-solid fa-camera',
            icoBg: hasPhoto ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-500/15 text-slate-400',
            badge: hasPhoto ? 'Ada' : '',
            onClick: () => openProspekPhotoModal(p.id)
        },
        {
            label: 'Lihat / Edit Catatan PSB',
            icon: 'fa-solid fa-note-sticky',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => openProspekNoteModal(p.id)
        }
    );
    if (isSuper() && (isProspek || isPending || isFollowUp)) {
        items.push({
            label: isFollowUp ? 'Kembalikan ke Prospek' : 'Pindahkan ke Follow Up',
            icon: 'fa-solid fa-right-left',
            icoBg: 'bg-purple-500/15 text-purple-400',
            onClick: () => moveProspekToFollowUp(p.id)
        });
    }
    if (isSuper() && p.status_psb === 'Terpasang' && !noFee && p.status_fee === 'Belum Cair' && displayFee > 0 && hasProspekCustomerPaidOrRegistered(p)) {
        items.push({
            label: `Cairkan Fee (${formatRupiah(displayFee)})`,
            icon: 'fa-solid fa-money-bill-wave',
            icoBg: 'bg-emerald-500/15 text-emerald-500',
            onClick: () => cairkanFeeMarketing(p.id)
        });
    }
    if (isSuper()) {
        items.push(
            {
                label: 'Edit Prospek PSB',
                icon: 'fa-solid fa-pen',
                icoBg: 'bg-amber-500/15 text-amber-500',
                onClick: () => openProspekModal(p.id)
            },
            {
                label: 'Hapus Data Mitra / PSB',
                icon: 'fa-solid fa-trash',
                icoBg: 'bg-rose-500/15 text-rose-500',
                danger: true,
                onClick: () => hapusProspek(p.id)
            }
        );
    }
    openRowActionSheet(
        p.nama_calon,
        `${p.status_psb} • ${getProviderName(p.provider_id)} • ${getPackageLabel(p.paket_id)}`,
        items
    );
}

async function openProspekNoteModal(prospekId) {
    if (!(await syncBeforeWrite())) return;
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) { renderAll(); showToast('Data prospek tidak ditemukan.', true); return; }

    document.getElementById('masterModalTitle').textContent = `Catatan PSB: ${p.nama_calon}`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] space-y-0.5">
            <div class="font-bold">${escapeHtml(p.nama_calon)} • <span class="text-amber-500">${escapeHtml(p.status_psb)}</span></div>
            <div class="text-slate-500 dark:text-slate-300">${escapeHtml(p.alamat || '-')} (${escapeHtml(getProviderName(p.provider_id))} • ${escapeHtml(getPackageLabel(p.paket_id))})</div>
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Catatan / Keterangan</label>
            <textarea id="quickProspekNote" rows="4" placeholder="Tulis hasil follow up, kendala ODP, jadwal pasang, dll..." class="w-full p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm">${escapeHtml(p.catatan || '')}</textarea>
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
            <button onclick="saveProspekNote('${p.id}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan Catatan</button>
        </div>
    `;
    openModal('masterModal');
}

async function saveProspekNote(prospekId) {
    const newNote = (document.getElementById('quickProspekNote')?.value || '').trim();
    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        const oldP = state.prospek.find(x => x.id === prospekId);
        if (!oldP) { closeModal('masterModal', true); renderAll(); showToast('Prospek sudah dihapus.', true); return; }

        try {
            await dbUpdate('prospek_psb', prospekId, { catatan: newNote });
            const undoOps = [{ action: 'upsert', table: 'prospek_psb', row: { ...oldP } }];
            if (oldP.pelanggan_id) {
                const linkedCust = stateIndex.customers?.get(oldP.pelanggan_id) || state.customers.find(c => c.id === oldP.pelanggan_id);
                if (linkedCust) {
                    undoOps.push({ action: 'upsert', table: 'pelanggan', row: { ...linkedCust } });
                    await dbUpdate('pelanggan', linkedCust.id, { catatan: newNote });
                }
            }
            await logAudit('PSB_CATATAN', 'PROSPEK_PSB', `Update catatan PSB ${oldP.nama_calon}: ${newNote || '(kosong)'}`, { ops: undoOps });
            closeModal('masterModal', true);
            await reloadSupabaseTables(oldP.pelanggan_id ? ['prospek_psb', 'pelanggan'] : ['prospek_psb']);
            renderAll();
            showToast('Catatan prospek berhasil disimpan!');
        } catch (e) {
            console.error('saveProspekNote Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan catatan prospek.');
        }
    });
}

async function moveProspekToFollowUp(prospekId) {
    if (!isSuper()) return;
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) { renderAll(); showToast('Data prospek tidak ditemukan.', true); return; }
    if (p.status_psb === 'Terpasang') {
        showToast('Prospek sudah berstatus Terpasang.', true);
        return;
    }

    const nextStatus = p.status_psb === 'Follow Up' ? 'Prospek' : 'Follow Up';
    const msg = nextStatus === 'Follow Up'
        ? `Pindahkan "${p.nama_calon}" ke status Follow Up? Biaya Pasang dan Estimasi Fee akan otomatis diubah menjadi Rp 0, tombol Proses/Aktifkan PSB disembunyikan, dan data bisa dilihat oleh semua admin.`
        : `Kembalikan status "${p.nama_calon}" dari Follow Up menjadi Prospek? Estimasi fee akan dihitung ulang sesuai paket dan tombol Proses PSB akan tampil kembali.`;

    askConfirm(`Ubah Status ke ${nextStatus}`, msg, async () => {
        if (!(await syncBeforeWrite())) return;
        const freshP = state.prospek.find(x => x.id === prospekId);
        if (!freshP || freshP.status_psb === 'Terpasang') { renderAll(); return; }

        try {
            let patch;
            if (nextStatus === 'Follow Up') {
                patch = {
                    status_psb: 'Follow Up',
                    biaya_pasang: 0,
                    fee_marketing: 0,
                    status_fee: 'Tanpa Fee'
                };
            } else {
                const noFee = isNoFeeRole(freshP.marketing_id);
                const feeCalc = computePsbFeeAmount(freshP.marketing_id, freshP.paket_id, freshP.biaya_pasang || 0);
                patch = {
                    status_psb: 'Prospek',
                    fee_marketing: noFee ? 0 : feeCalc.totalFee,
                    status_fee: noFee ? 'Tanpa Fee' : 'Belum Cair'
                };
            }

            await dbUpdate('prospek_psb', freshP.id, patch);
            await logAudit(
                'FOLLOW_UP',
                'PROSPEK_PSB',
                `Ubah status PSB ${freshP.nama_calon} -> ${nextStatus}${nextStatus === 'Follow Up' ? ' (Biaya Pasang Rp 0, Fee Rp 0)' : ''}`,
                { ops: [{ action: 'upsert', table: 'prospek_psb', row: { ...freshP } }] }
            );
            await reloadSupabaseTables(['prospek_psb']);
            renderAll();
            showToast(nextStatus === 'Follow Up'
                ? `"${freshP.nama_calon}" dipindahkan ke Follow Up (Biaya Pasang & Fee Rp 0).`
                : `Status "${freshP.nama_calon}" dikembalikan ke Prospek.`);
        } catch (e) {
            console.error('moveProspekToFollowUp Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal mengubah status Follow Up.');
        }
    });
}

async function openProspekModal(editId = null, skipSync = false) {
    if (editId && isSuper() && !skipSync) {
        if (!(await syncBeforeWrite())) return;
    }

    const provSel = document.getElementById('pProvider');
    if (provSel) {
        provSel.innerHTML = state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
    }

    const mktWrap = document.getElementById('pMarketingWrap');
    const mktSel = document.getElementById('pMarketingId');
    if (mktWrap && mktSel) {
        if (isSuper()) {
            mktWrap.classList.remove('hidden');
            mktSel.innerHTML = state.admins.map(a =>
                `<option value="${a.id}">${escapeHtml(a.nama_lengkap)} (${escapeHtml(a.role.replace('_', ' '))})</option>`
            ).join('');
        } else {
            mktWrap.classList.add('hidden');
            mktSel.innerHTML = '';
        }
    }

    const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const titleEl = document.getElementById('prospekModalTitle');
    const btnEl = document.getElementById('btnSaveProspek');
    const pCoordStEl = document.getElementById('pCoordStatus');
    const bannerEl = document.getElementById('pLinkedCustBanner');

    if (editId && isSuper()) {
        const p = state.prospek.find(x => x.id === editId);
        if (!p) { renderAll(); showToast('Data prospek sudah dihapus oleh admin lain.', true); return; }
        if (titleEl) titleEl.textContent = 'Edit Prospek Pasang Baru (PSB)';
        if (btnEl) btnEl.textContent = 'Simpan Perubahan';
        setV('pId', p.id);
        setV('pFromLeadId', '');
        if (mktSel) mktSel.value = p.marketing_id || state.user.id;
        setV('pNama', p.nama_calon || '');
        setV('pWa', p.nomor_wa || '');
        setV('pAlamat', p.alamat || '');
        setV('pSharelok', p.sharelok || '');
        setV('pCatatan', p.catatan || '');
        if (typeof setFormPhotoPreview === 'function') setFormPhotoPreview('p', p.foto_rumah || '');

        const linkedCust = p.pelanggan_id
            ? (stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id))
            : null;
        let existingCoord = typeof parseCoordsFromText === 'function' ? parseCoordsFromText(p.sharelok) : null;
        if (!existingCoord && linkedCust && typeof extractLatLng === 'function') {
            existingCoord = extractLatLng(linkedCust);
        }
        if (pCoordStEl) {
            pCoordStEl.innerHTML = existingCoord
                ? `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-circle-check mr-1"></i>Koordinat tersimpan: ${existingCoord.lat.toFixed(6)}, ${existingCoord.lng.toFixed(6)}</span>`
                : (p.sharelok ? `<span class="text-amber-500 font-semibold"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Koordinat belum terekstrak. Klik tombol sihir atau GPS.</span>` : '');
        }
        if (bannerEl) {
            if (linkedCust) {
                const stLbl = typeof formatStatusLabel === 'function' ? formatStatusLabel(linkedCust.status) : (linkedCust.status || '-');
                bannerEl.innerHTML = `
                    <div class="text-slate-600 dark:text-slate-300">
                        <div class="font-bold text-sky-500"><i class="fa-solid fa-link mr-1"></i>Sudah Terpasang (Data Billing)</div>
                        <div class="text-[10px] text-slate-400">Pasang: <b>${formatDateID(linkedCust.tanggal_pasang)}</b> • Tagih: <b class="text-amber-400">Tgl ${linkedCust.tanggal_penagihan || '-'}</b> • Status: <b>${escapeHtml(stLbl)}</b> • Admin: <b class="text-slate-900 dark:text-white">${escapeHtml(getAdminName(linkedCust.admin_id))}</b></div>
                    </div>
                    <button type="button" onclick="closeModal('prospekModal'); openCustomerModal('${linkedCust.id}')" class="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px] shrink-0">
                        <i class="fa-solid fa-user-pen mr-1"></i>Edit Billing
                    </button>
                `;
                bannerEl.classList.remove('hidden');
            } else {
                bannerEl.innerHTML = '';
                bannerEl.classList.add('hidden');
            }
        }

        setV('pProvider', p.provider_id || '');
        syncPaketDropdown('pProvider', 'pPaket', p.paket_id || '');
        setV('pBiayaPasang', p.status_psb === 'Follow Up' ? 0 : Number(p.biaya_pasang || 0));
        calcAutoFeeMarketing();
    } else {
        if (titleEl) titleEl.textContent = 'Input Prospek Pasang Baru (PSB)';
        if (btnEl) btnEl.textContent = 'Kirim Order PSB';
        setV('pId', '');
        setV('pFromLeadId', '');
        if (isSuper() && mktSel) mktSel.value = state.user.id;
        setV('pNama', '');
        setV('pWa', '');
        setV('pAlamat', '');
        setV('pSharelok', '');
        setV('pCatatan', '');
        if (typeof setFormPhotoPreview === 'function') setFormPhotoPreview('p', '');
        if (pCoordStEl) pCoordStEl.innerHTML = '';
        if (bannerEl) {
            bannerEl.innerHTML = '';
            bannerEl.classList.add('hidden');
        }
        syncPaketDropdown('pProvider', 'pPaket');
        setV('pBiayaPasang', 0);
        calcAutoFeeMarketing();
    }
    openModal('prospekModal');
}

async function saveProspek() {
    const editId = (document.getElementById('pId')?.value || '').trim();
    const fromLeadId = (document.getElementById('pFromLeadId')?.value || '').trim();
    const nama = toUpperText((document.getElementById('pNama')?.value || '').trim());
    const waVal = (document.getElementById('pWa')?.value || '').trim();
    if (!nama) { showToast('Nama calon pelanggan wajib diisi!', true); return; }

    const marketingId = isSuper()
        ? (document.getElementById('pMarketingId')?.value || state.user.id)
        : state.user.id;

    if (!editId && waVal) {
        const waNorm = cleanPhone62(waVal);
        const activeOtherPsb = waNorm
            ? (state.prospek || []).find(x =>
                ['Prospek', 'Pending', 'Terpasang'].includes(x.status_psb) &&
                x.marketing_id !== marketingId &&
                cleanPhone62(x.nomor_wa) === waNorm
            )
            : null;
        if (activeOtherPsb && !isSuper()) {
            showToast(`Nomor WA ini sudah lebih dulu masuk Prospek PSB oleh ${getAdminName(activeOtherPsb.marketing_id)}!`, true);
            return;
        }
    }

    calcAutoFeeMarketing();

    const noFee = isNoFeeRole(marketingId);
    const biayaPasang = Math.max(0, Number(document.getElementById('pBiayaPasang')?.value || 0));
    const feeMarketing = noFee ? 0 : Number(document.getElementById('pFee')?.value || 0);
    const catatanVal = (document.getElementById('pCatatan')?.value || '').trim();
    const selectedPhotoFile = document.getElementById('pFotoFile')?.files?.[0] || null;
    const keepPhotoUrl = (document.getElementById('pFotoUrl')?.value || '').trim();

    const doSave = async () => {
        if (!(await syncBeforeWrite())) return;

        try {
            if (editId && isSuper()) {
                const oldP = state.prospek.find(x => x.id === editId);
                if (!oldP) {
                    closeModal('prospekModal', true);
                    renderAll();
                    showToast('Prospek tersebut sudah dihapus oleh admin lain.', true);
                    return;
                }

                let finalFotoUrl = keepPhotoUrl;
                if (selectedPhotoFile) {
                    finalFotoUrl = await uploadHousePhoto(selectedPhotoFile, editId);
                }

                const oldPSnap = { ...oldP };
                const oldFeeTrx = oldP.transaksi_fee_id ? (stateIndex.transactions?.get(oldP.transaksi_fee_id) || state.transactions.find(t => t.id === oldP.transaksi_fee_id)) : null;
                const bpTrxId = `TRX-BP-${editId}`;
                const oldBpTrx = stateIndex.transactions?.get(bpTrxId) || state.transactions.find(t => t.id === bpTrxId) || null;
                const isFollowUp = oldP.status_psb === 'Follow Up';
                const finalBp = isFollowUp ? 0 : biayaPasang;
                const finalFee = (isFollowUp || noFee) ? 0 : feeMarketing;

                const undoOps = [{ action: 'upsert', table: 'prospek_psb', row: oldPSnap }];
                if (oldFeeTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldFeeTrx } });
                if (oldBpTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldBpTrx } });

                const payload = {
                    marketing_id: marketingId,
                    nama_calon: nama,
                    nomor_wa: waVal,
                    alamat: toTitleCaseText((document.getElementById('pAlamat')?.value || '').trim()),
                    sharelok: (document.getElementById('pSharelok')?.value || '').trim(),
                    provider_id: document.getElementById('pProvider')?.value || null,
                    paket_id: document.getElementById('pPaket')?.value || null,
                    biaya_pasang: finalBp,
                    fee_marketing: finalFee,
                    catatan: catatanVal,
                    foto_rumah: finalFotoUrl
                };

                if (oldP.status_psb === 'Terpasang' && oldP.status_komisi_provider !== 'Sudah Masuk') {
                    const newProvKom = _getPkgKomisiPsbSafe(payload.paket_id);
                    payload.komisi_provider = newProvKom;
                    payload.status_komisi_provider = newProvKom > 0 ? 'Belum Masuk' : 'Tanpa Komisi';
                }

                if (isFollowUp || noFee) {
                    payload.status_fee = 'Tanpa Fee';
                    payload.transaksi_fee_id = null;
                    if (oldP.transaksi_fee_id) {
                        const siblings = state.prospek.filter(x => x.id !== editId && x.transaksi_fee_id === oldP.transaksi_fee_id);
                        if (siblings.length > 0 && oldFeeTrx) {
                            const remNom = siblings.reduce((s, x) => s + Number(x.fee_marketing || 0), 0);
                            if (remNom > 0) {
                                const remNames = siblings.map(x => x.nama_calon).join(', ');
                                const sName = getAdminName(siblings[0].marketing_id);
                                await dbUpdate('transaksi', oldP.transaksi_fee_id, {
                                    nominal: remNom,
                                    keterangan: siblings.length > 1
                                        ? `Fee PSB ${sName} (${siblings.length} PSB: ${remNames})`
                                        : `Fee PSB ${sName} - Pelanggan ${remNames}`
                                });
                            } else {
                                await dbDelete('transaksi', oldP.transaksi_fee_id);
                            }
                        } else {
                            await dbDelete('transaksi', oldP.transaksi_fee_id);
                        }
                    }
                } else {
                    if (oldP.status_fee === 'Tanpa Fee') {
                        payload.status_fee = 'Belum Cair';
                    }
                    if (oldP.status_fee === 'Sudah Cair' && oldP.transaksi_fee_id) {
                        const siblings = state.prospek.filter(x => x.transaksi_fee_id === oldP.transaksi_fee_id);
                        const newTotal = siblings.reduce((s, x) => s + (x.id === editId ? finalFee : Number(x.fee_marketing || 0)), 0);
                        if (newTotal > 0) {
                            const ket = siblings.length > 1
                                ? `Fee PSB ${getAdminName(marketingId)} (${siblings.length} PSB: ${siblings.map(x => x.id === editId ? nama : x.nama_calon).join(', ')})`
                                : `Fee PSB ${getAdminName(marketingId)} - Pelanggan ${nama}`;
                            await dbUpdate('transaksi', oldP.transaksi_fee_id, {
                                nominal: newTotal,
                                keterangan: ket
                            });
                        } else {
                            await dbDelete('transaksi', oldP.transaksi_fee_id);
                            payload.transaksi_fee_id = null;
                            payload.status_fee = 'Tanpa Fee';
                        }
                    }
                }

                await dbUpdate('prospek_psb', editId, payload);

                // Sinkronisasi penuh ke data Pelanggan jika prospek sudah terpasang
                if (oldP.pelanggan_id) {
                    const linkedCust = stateIndex.customers?.get(oldP.pelanggan_id) || state.customers.find(c => c.id === oldP.pelanggan_id);
                    if (linkedCust) {
                        undoOps.push({ action: 'upsert', table: 'pelanggan', row: { ...linkedCust } });
                        let coord = typeof parseCoordsFromText === 'function' ? parseCoordsFromText(payload.sharelok) : null;
                        if (!coord && typeof isShortMapsUrl === 'function' && isShortMapsUrl(payload.sharelok) && typeof resolveShortMapsUrl === 'function') {
                            coord = await resolveShortMapsUrl(payload.sharelok);
                        }
                        const custPatch = {
                            nama_ktp: payload.nama_calon,
                            nomor_wa: payload.nomor_wa,
                            alamat: payload.alamat,
                            sharelok: payload.sharelok,
                            provider_id: payload.provider_id,
                            paket_id: payload.paket_id,
                            marketing_id: payload.marketing_id,
                            catatan: payload.catatan,
                            foto_rumah: finalFotoUrl
                        };
                        if (payload.marketing_id !== oldP.marketing_id) {
                            const newSalesUser = stateIndex.admins.get(payload.marketing_id) || state.admins.find(a => a.id === payload.marketing_id);
                            if (newSalesUser && newSalesUser.role !== 'marketing') {
                                custPatch.admin_id = newSalesUser.id;
                            }
                        }
                        if (coord) {
                            custPatch.latitude = coord.lat;
                            custPatch.longitude = coord.lng;
                        } else if (!payload.sharelok) {
                            custPatch.latitude = null;
                            custPatch.longitude = null;
                        }
                        await dbUpdate('pelanggan', linkedCust.id, custPatch);
                    }
                }

                const deferredPhotoDeletes = (oldP.foto_rumah && oldP.foto_rumah !== finalFotoUrl)
                    ? [oldP.foto_rumah]
                    : [];

                if (oldBpTrx) {
                    if (finalBp > 0) {
                        await dbUpdate('transaksi', bpTrxId, {
                            nominal: finalBp,
                            keterangan: `Biaya Pasang PSB - ${nama} (Sales: ${getAdminName(marketingId)})`
                        });
                    } else {
                        await dbDelete('transaksi', bpTrxId);
                    }
                } else if (finalBp > 0 && oldP.pelanggan_id && typeof getCustomerPayments === 'function' && getCustomerPayments(oldP.pelanggan_id).length > 0) {
                    await dbInsert('transaksi', {
                        id: bpTrxId,
                        tanggal: getWIBDateISO(),
                        jenis: 'Pemasukan',
                        kategori: 'Komisi PSB',
                        nominal: finalBp,
                        keterangan: `Biaya Pasang PSB - ${nama} (Sales: ${getAdminName(marketingId)})`,
                        admin_id: state.user.id
                    });
                    undoOps.unshift({ action: 'delete', table: 'transaksi', id: bpTrxId });
                }

                await logAudit('PSB', 'PROSPEK_PSB', `Edit prospek ${nama} (Sales: ${getAdminName(marketingId)}, Biaya Pasang: ${formatRupiah(finalBp)})`, {
                    ops: undoOps,
                    deferredPhotoDeletes
                });
                closeModal('prospekModal', true);
                await reloadSupabaseTables(['prospek_psb', 'pelanggan', 'transaksi']);
                renderAll();
                showToast('Data prospek PSB & pelanggan terkait diperbarui!');
            } else {
                const newId = genId('PSB');
                let finalFotoUrl = '';
                if (selectedPhotoFile) {
                    finalFotoUrl = await uploadHousePhoto(selectedPhotoFile, newId);
                }

                const payload = {
                    id: newId,
                    marketing_id: marketingId,
                    nama_calon: nama,
                    nomor_wa: waVal,
                    alamat: toTitleCaseText((document.getElementById('pAlamat')?.value || '').trim()),
                    sharelok: (document.getElementById('pSharelok')?.value || '').trim(),
                    provider_id: document.getElementById('pProvider')?.value || null,
                    paket_id: document.getElementById('pPaket')?.value || null,
                    biaya_pasang: biayaPasang,
                    status_psb: 'Prospek',
                    fee_marketing: feeMarketing,
                    status_fee: noFee ? 'Tanpa Fee' : 'Belum Cair',
                    catatan: catatanVal,
                    foto_rumah: finalFotoUrl
                };

                await dbInsert('prospek_psb', payload);

                if (state._crmTablesReady !== false && (fromLeadId || waVal)) {
                    try {
                        await supabaseClient.rpc('agm_claim_crm_lead_to_psb', {
                            p_lead_id: fromLeadId || null,
                            p_prospek_id: newId,
                            p_nomor_wa: waVal
                        });
                    } catch (claimErr) {
                        console.warn('agm_claim_crm_lead_to_psb skipped:', claimErr);
                    }
                }

                await logAudit('PSB', 'PROSPEK_PSB', `Input PSB ${nama} (Sales: ${getAdminName(marketingId)}, Biaya Pasang: ${formatRupiah(biayaPasang)})`, {
                    ops: [{ action: 'delete', table: 'prospek_psb', id: newId }]
                });
                closeModal('prospekModal', true);
                await reloadSupabaseTables(state._crmTablesReady !== false ? ['prospek_psb', 'crm_leads'] : ['prospek_psb']);
                renderAll();
                showToast(biayaPasang > 0
                    ? 'Order PSB dikirim! Biaya Pasang akan masuk Pembukuan saat klik Reg / Bayar pertama kali.'
                    : 'Order PSB berhasil dikirim!');
            }
        } catch (e) {
            console.error('saveProspek Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan data prospek PSB.');
        }
    };

    const existingProsp = editId ? state.prospek.find(x => x.id === editId) : null;
    const dupWarnings = typeof findDuplicateCustomerOrProspek === 'function'
        ? findDuplicateCustomerOrProspek({
            nama,
            wa: waVal,
            excludeProspekId: editId || null,
            excludeCustId: existingProsp?.pelanggan_id || null
        })
        : [];

    if (dupWarnings.length > 0) {
        showToast('Peringatan: Ditemukan Nama atau Nomor WA yang sama!', true);
        askConfirm(
            'Peringatan Data Duplikat',
            `${dupWarnings.join(' | ')}. Apakah Anda tetap ingin menyimpan data PSB ini?`,
            doSave
        );
        return;
    }

    await withWriteLock(doSave);
}

// ================= AUTO-COPY DATA PSB & ALUR 2 TAHAP (PROSES PSB -> AKTIFKAN PSB) =================
async function copyProspekData(prospekId) {
    if (!canManagePsbFlow()) {
        showToast('Aksi Data hanya untuk Superadmin, Admin Kantor, dan Admin Utama!', true);
        return;
    }
    const p = stateIndex.prospek?.get(prospekId) || state.prospek.find(x => x.id === prospekId);
    if (!p) { showToast('Data prospek tidak ditemukan.', true); return; }

    const paketLabel = getPackageLabel(p.paket_id);
    const biayaPasangVal = p.status_psb === 'Follow Up' ? 0 : Number(p.biaya_pasang || 0);
    const text = [
        `Nama KTP: ${p.nama_calon || '-'}`,
        `Nomor HP: ${p.nomor_wa || '-'}`,
        `Paket: ${paketLabel}`,
        `Biaya Pasang: ${formatRupiah(biayaPasangVal)}`,
        `Alamat: ${p.alamat || '-'}`,
        `Sharelok: ${p.sharelok || '-'}`,
        `Catatan: ${p.catatan || '-'}`
    ].join('\n');

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(text);
        } else {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        showToast(`Data PSB "${p.nama_calon}" berhasil disalin!`);
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast(`Data PSB "${p.nama_calon}" berhasil disalin!`);
    }
}

async function prosesProspekPsb(prospekId) {
    if (!canManagePsbFlow()) {
        showToast('Aksi Proses PSB hanya untuk Superadmin, Admin Kantor, dan Admin Utama!', true);
        return;
    }
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) { renderAll(); showToast('Data prospek tidak ditemukan.', true); return; }
    if (p.status_psb !== 'Prospek') {
        renderAll();
        showToast(`Prospek "${p.nama_calon}" sudah berstatus ${p.status_psb}.`, true);
        return;
    }

    askConfirm(
        'Proses PSB (Tahap 1)',
        `Ubah status "${p.nama_calon}" dari Prospek menjadi Proses PSB (Pending)? Setelah teknisi selesai pasang, klik "Aktifkan PSB" untuk mengaktifkan pelanggan.`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshP = state.prospek.find(x => x.id === prospekId);
            if (!freshP || freshP.status_psb !== 'Prospek') {
                renderAll();
                showToast('Prospek sudah diproses atau berubah status oleh admin lain.', true);
                return;
            }
            const oldPSnap = { ...freshP };
            try {
                await dbUpdate('prospek_psb', freshP.id, { status_psb: 'Pending' });
                await logAudit('PSB', 'PROSPEK_PSB', `Proses PSB (Pending) ${freshP.nama_calon}`, {
                    ops: [{ action: 'upsert', table: 'prospek_psb', row: oldPSnap }]
                });
                await reloadSupabaseTables(['prospek_psb']);
                renderAll();
                showToast(`"${freshP.nama_calon}" masuk tahap Proses PSB (Pending). Klik "Aktifkan PSB" jika sudah terpasang.`);
            } catch (e) {
                console.error('prosesProspekPsb Error:', e);
                if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal memproses status PSB.');
            }
        }
    );
}

async function aktifkanProspek(prospekId) {
    if (!canManagePsbFlow()) {
        showToast('Aksi Aktifkan PSB hanya untuk Superadmin, Admin Kantor, dan Admin Utama!', true);
        return;
    }
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) { renderAll(); showToast('Data prospek tidak ditemukan.', true); return; }
    if (p.status_psb !== 'Pending') {
        renderAll();
        showToast(p.status_psb === 'Prospek'
            ? `Klik "Proses PSB" (Tahap 1) terlebih dahulu sebelum mengaktifkan "${p.nama_calon}"!`
            : `Prospek "${p.nama_calon}" berstatus ${p.status_psb} dan tidak dapat diaktifkan.`, true);
        return;
    }

    const bpAwal = Math.max(0, Number(p.biaya_pasang || 0));
    const komisiProvAwal = _getPkgKomisiPsbSafe(p.paket_id);
    const extraParts = [];
    if (bpAwal > 0) extraParts.push(`Biaya Pasang ${formatRupiah(bpAwal)} masuk Pembukuan saat klik Reg/Bayar pertama kali`);
    if (komisiProvAwal > 0) extraParts.push(`Komisi PSB Provider ${formatRupiah(komisiProvAwal)} akan masuk antrean tombol konfirmasi ${getProviderName(p.provider_id)}`);

    const confirmMsg = extraParts.length > 0
        ? `Pindahkan "${p.nama_calon}" menjadi Pelanggan Aktif di sistem Billing? (${extraParts.join('; ')})`
        : `Pindahkan "${p.nama_calon}" menjadi Pelanggan Aktif di sistem Billing?`;

    askConfirm('Aktifkan Prospek PSB', confirmMsg, async () => {
        if (!(await syncBeforeWrite())) return;
        const freshP = state.prospek.find(x => x.id === prospekId);
        if (!freshP || freshP.status_psb !== 'Pending') {
            renderAll();
            showToast('Prospek ini sudah diproses atau berubah status oleh admin lain.', true);
            return;
        }

        const oldPSnap = { ...freshP };
        try {
            const custId = genId('CST');
            const nowISO = getWIBDateISO();
            let resolvedCoord = typeof parseCoordsFromText === 'function' ? parseCoordsFromText(freshP.sharelok) : null;
            if (!resolvedCoord && typeof isShortMapsUrl === 'function' && isShortMapsUrl(freshP.sharelok) && typeof resolveShortMapsUrl === 'function') {
                resolvedCoord = await resolveShortMapsUrl(freshP.sharelok);
            }
            const noFee = isNoFeeRole(freshP.marketing_id);
            const komisiProv = _getPkgKomisiPsbSafe(freshP.paket_id);

            const salesUser = stateIndex.admins.get(freshP.marketing_id) || state.admins.find(a => a.id === freshP.marketing_id);
            const assignedAdminId = (salesUser && salesUser.role !== 'marketing')
                ? salesUser.id
                : state.user.id;

            await dbInsert('pelanggan', {
                id: custId,
                nama_ktp: freshP.nama_calon,
                nomor_wa: freshP.nomor_wa,
                alamat: freshP.alamat,
                sharelok: freshP.sharelok,
                foto_rumah: freshP.foto_rumah || '',
                latitude: resolvedCoord ? resolvedCoord.lat : null,
                longitude: resolvedCoord ? resolvedCoord.lng : null,
                tanggal_pasang: nowISO,
                tanggal_penagihan: Number(getWIBParts().day),
                provider_id: freshP.provider_id,
                paket_id: freshP.paket_id,
                admin_id: assignedAdminId,
                marketing_id: freshP.marketing_id,
                status: 'Pelanggan Baru',
                catatan: freshP.catatan || ''
            });

            await dbUpdate('prospek_psb', freshP.id, {
                status_psb: 'Terpasang',
                pelanggan_id: custId,
                komisi_provider: komisiProv,
                status_komisi_provider: komisiProv > 0 ? 'Belum Masuk' : 'Tanpa Komisi',
                ...(noFee ? { fee_marketing: 0, status_fee: 'Tanpa Fee' } : {})
            });

            const undoOps = [
                { action: 'upsert', table: 'prospek_psb', row: oldPSnap },
                { action: 'delete', table: 'pelanggan', id: custId }
            ];

            await logAudit('PSB', 'PROSPEK_PSB', `Aktivasi PSB ${freshP.nama_calon} -> ${custId} (Admin: ${getAdminName(assignedAdminId)})`, {
                ops: undoOps
            });
            await reloadSupabaseTables(['prospek_psb', 'pelanggan']);
            renderAll();
            showToast(`${freshP.nama_calon} resmi aktif sebagai pelanggan (Admin: ${getAdminName(assignedAdminId)})!`);
        } catch (e) {
            console.error('aktifkanProspek Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal mengaktifkan prospek PSB.');
        }
    });
}

// ================= KONFIRMASI PEMASUKAN KOMISI PSB PROVIDER (SUPERADMIN) =================
function getPendingProviderKomisiGroups(provFilterId = 'ALL') {
    const map = new Map();
    state.prospek.forEach(p => {
        if (p.status_psb !== 'Terpasang') return;
        if (p.status_komisi_provider !== 'Belum Masuk') return;
        const nom = Number(p.komisi_provider || _getPkgKomisiPsbSafe(p.paket_id) || 0);
        if (nom <= 0) return;

        const provId = p.provider_id || 'UNKNOWN';
        if (provFilterId !== 'ALL' && provId !== provFilterId) return;

        if (!map.has(provId)) {
            map.set(provId, {
                providerId: provId,
                providerName: provId === 'UNKNOWN' ? 'Tanpa Provider' : getProviderName(provId),
                items: [],
                totalKomisi: 0
            });
        }
        const grp = map.get(provId);
        grp.items.push({ ...p, _komisiProv: nom });
        grp.totalKomisi += nom;
    });

    return Array.from(map.values()).sort((a, b) => a.providerName.localeCompare(b.providerName));
}

function openConfirmProviderKomisiModal(providerId) {
    if (!isSuper()) return;
    const grp = getPendingProviderKomisiGroups(providerId)[0];
    if (!grp || !grp.items.length) {
        renderAll();
        showToast('Tidak ada komisi PSB provider yang menunggu konfirmasi.');
        return;
    }

    document.getElementById('payModalTitle').textContent = `Konfirmasi Pemasukan Komisi PSB: ${grp.providerName}`;
    document.getElementById('payModalSub').textContent = `${grp.items.length} Pelanggan Terpasang • Total ${formatRupiah(grp.totalKomisi)}`;

    const rowsHtml = grp.items.map(item => {
        const cust = item.pelanggan_id ? (stateIndex.customers?.get(item.pelanggan_id) || state.customers.find(c => c.id === item.pelanggan_id)) : null;
        const tglAktif = formatDateID(cust?.tanggal_pasang || String(item.created_at || '').slice(0, 10));
        return `
        <tr class="border-b border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2 text-center">
                <input type="checkbox" class="prov-komisi-chk w-4 h-4 cursor-pointer" style="accent-color:#2563eb;" value="${item.id}" data-nom="${item._komisiProv}" checked onchange="recalcProviderKomisiModalTotal()">
            </td>
            <td class="p-2">
                <div class="font-bold text-amber-500">${escapeHtml(item.nama_calon)}</div>
                <div class="text-[10px] text-slate-400">Aktif: ${tglAktif} • Sales: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(item.marketing_id))}</span></div>
            </td>
            <td class="p-2 text-[11px]">${escapeHtml(getPackageLabel(item.paket_id))}</td>
            <td class="p-2 text-right font-extrabold text-blue-500">${formatRupiah(item._komisiProv)}</td>
        </tr>`;
    }).join('');

    document.getElementById('paymentModalBody').innerHTML = `
        <div class="p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-[11px] flex flex-wrap items-center justify-between gap-2">
            <span>Centang pelanggan yang komisinya sudah ditransfer / cair dari <b>${escapeHtml(grp.providerName)}</b>:</span>
            <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer select-none">
                <input id="provKomisiCheckAll" type="checkbox" checked onchange="toggleAllProviderKomisiChk(this.checked)" class="w-4 h-4 cursor-pointer" style="accent-color:#2563eb;">
                <span>Pilih Semua</span>
            </label>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            <table class="table-fit text-left text-xs">
                <thead class="bg-slate-100 dark:bg-slate-900 text-[10px] uppercase font-bold">
                    <tr>
                        <th class="p-2 w-[10%] text-center">Pilih</th>
                        <th class="p-2 w-[38%]">Pelanggan &amp; Sales</th>
                        <th class="p-2 w-[30%]">Paket</th>
                        <th class="p-2 w-[22%] text-right">Komisi PSB</th>
                    </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
                <tfoot class="bg-blue-500/10 font-extrabold text-xs">
                    <tr>
                        <td colspan="3" class="p-2.5 text-right uppercase">Total Masuk Pembukuan (<span id="provKomisiSelectedCount">${grp.items.length}</span> PSB):</td>
                        <td id="provKomisiSelectedTotal" class="p-2.5 text-right text-blue-500 text-sm">${formatRupiah(grp.totalKomisi)}</td>
                    </tr>
                </tfoot>
            </table>
        </div>

        <div class="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
            <button onclick="closeModal('paymentModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 font-bold">Batal</button>
            <button id="btnConfirmProvKomisi" onclick="konfirmasiKomisiProvider('${providerId}')" class="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold shadow">
                <i class="fa-solid fa-check-double mr-1"></i> Konfirmasi Masuk Kas
            </button>
        </div>
    `;
    openModal('paymentModal');
}

function toggleAllProviderKomisiChk(checked) {
    document.querySelectorAll('.prov-komisi-chk').forEach(el => { el.checked = checked; });
    recalcProviderKomisiModalTotal();
}

function recalcProviderKomisiModalTotal() {
    const chks = Array.from(document.querySelectorAll('.prov-komisi-chk'));
    const selected = chks.filter(el => el.checked);
    const total = selected.reduce((s, el) => s + Number(el.dataset.nom || 0), 0);

    const cntEl = document.getElementById('provKomisiSelectedCount');
    const totEl = document.getElementById('provKomisiSelectedTotal');
    const allEl = document.getElementById('provKomisiCheckAll');
    const btnEl = document.getElementById('btnConfirmProvKomisi');

    if (cntEl) cntEl.textContent = selected.length;
    if (totEl) totEl.textContent = formatRupiah(total);
    if (allEl) allEl.checked = selected.length === chks.length && chks.length > 0;
    if (btnEl) btnEl.disabled = selected.length === 0;
}

async function konfirmasiKomisiProvider(providerId) {
    if (!isSuper()) return;
    const selectedIds = Array.from(document.querySelectorAll('.prov-komisi-chk:checked')).map(el => el.value);
    if (!selectedIds.length) {
        showToast('Pilih minimal 1 pelanggan untuk dikonfirmasi!', true);
        return;
    }

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const grp = getPendingProviderKomisiGroups(providerId)[0];
        const idSet = new Set(selectedIds);
        const freshItems = (grp?.items || []).filter(item => idSet.has(item.id));
        if (!freshItems.length) {
            closeModal('paymentModal');
            renderAll();
            showToast('Komisi PSB tersebut sudah dikonfirmasi sebelumnya oleh admin lain.', true);
            return;
        }

        const totalNom = freshItems.reduce((s, x) => s + x._komisiProv, 0);
        const names = freshItems.map(x => x.nama_calon).join(', ');
        const provName = grp.providerName;

        try {
            const trxId = genId('TRX');
            await dbInsert('transaksi', {
                id: trxId,
                tanggal: getWIBDateISO(),
                jenis: 'Pemasukan',
                kategori: 'Komisi PSB',
                nominal: totalNom,
                keterangan: `Pemasukan Komisi PSB Provider ${provName} (${freshItems.length} PSB: ${names})`,
                admin_id: state.user.id
            });

            const freshIds = freshItems.map(x => x.id);
            const { error } = await supabaseClient
                .from('prospek_psb')
                .update({
                    status_komisi_provider: 'Sudah Masuk',
                    transaksi_komisi_provider_id: trxId
                })
                .in('id', freshIds);
            if (error) throw error;

            const undoOps = [
                ...freshItems.map(item => {
                    const orig = state.prospek.find(p => p.id === item.id);
                    return orig ? { action: 'upsert', table: 'prospek_psb', row: { ...orig } } : null;
                }).filter(Boolean),
                { action: 'delete', table: 'transaksi', id: trxId }
            ];

            await logAudit(
                'KOMISI_PSB_PROVIDER',
                'PROSPEK_PSB & TRANSAKSI',
                `Konfirmasi Pemasukan Komisi PSB ${provName} (${freshItems.length} PSB) ${formatRupiah(totalNom)}`,
                { ops: undoOps }
            );

            closeModal('paymentModal');
            await reloadSupabaseTables(['prospek_psb', 'transaksi']);
            renderAll();
            showToast(`Pemasukan Komisi PSB ${provName} (${formatRupiah(totalNom)}) berhasil masuk Pembukuan!`);
        } catch (e) {
            console.error('konfirmasiKomisiProvider Error:', e);
            showToast('Gagal konfirmasi komisi provider: ' + (e.message || e), true);
        }
    });
}

// ================= CAIRKAN FEE PSB & KOMISI BULANAN PER ADMIN (SUPERADMIN & READ-ONLY ADMIN UTAMA) =================
let _komisiInfoMemo = new Map();
let _newCustCountMemo = new Map();
let _earlyChurnMemo = new Map();
let _komisiPaidMemo = new Map();
let _prospekEffectiveFeeMemo = new Map();
let _komisiConfigMemoSig = '';

function clearKomisiMemoCache() {
    _komisiInfoMemo.clear();
    _newCustCountMemo.clear();
    _earlyChurnMemo.clear();
    _komisiPaidMemo.clear();
    _prospekEffectiveFeeMemo.clear();
    _komisiConfigMemoSig = '';
}

function _ensureKomisiMemoFresh() {
    const sig = JSON.stringify(getKomisiConfig());
    if (sig !== _komisiConfigMemoSig) {
        _komisiInfoMemo.clear();
        _newCustCountMemo.clear();
        _earlyChurnMemo.clear();
        _komisiPaidMemo.clear();
        _prospekEffectiveFeeMemo.clear();
        _komisiConfigMemoSig = sig;
    }
}

function getCurrentPeriodCode() {
    const p = getWIBParts();
    return `${p.year}-${p.month}`;
}

function getPrevYearMonthCode(periodCode, monthsBack = 0) {
    const [yStr, mStr] = String(periodCode || getCurrentPeriodCode()).split('-');
    let y = Number(yStr) || Number(getWIBParts().year);
    let m = (Number(mStr) || Number(getWIBParts().month)) - 1 - Number(monthsBack || 0);
    while (m < 0) { m += 12; y--; }
    while (m > 11) { m -= 12; y++; }
    return `${y}-${String(m + 1).padStart(2, '0')}`;
}

function countNewCustomersInMonth(adm, ym) {
    if (!adm || !ym) return 0;
    const memoKey = `${adm.id}|${adm.role || ''}|${ym}`;
    if (_newCustCountMemo.has(memoKey)) return _newCustCountMemo.get(memoKey);
    const count = state.customers.filter(c => {
        if (!c.tanggal_pasang || String(c.tanggal_pasang).slice(0, 7) !== ym) return false;
        // Pelanggan reaktivasi dari Putus tidak dihitung sebagai PSB baru untuk target komisi
        if (String(c.catatan || '').toLowerCase().includes('reaktivasi ')) return false;
        if (adm.role === 'marketing') return c.marketing_id === adm.id;
        return c.admin_id === adm.id || c.marketing_id === adm.id;
    }).length;
    _newCustCountMemo.set(memoKey, count);
    return count;
}

function getKomisiPaidThisPeriod(adminId, periodCode = getCurrentPeriodCode()) {
    const memoKey = `${adminId}|${periodCode}`;
    if (_komisiPaidMemo.has(memoKey)) return _komisiPaidMemo.get(memoKey);
    const tag = `[KOMISI:${adminId}:${periodCode}]`;
    const total = state.transactions
        .filter(t => {
            const kat = String(t.kategori || '').toLowerCase().trim();
            return t.jenis === 'Pengeluaran' &&
                (kat === 'komisi bulanan mitra' || kat === 'komisi bulanan marketing') &&
                String(t.keterangan || '').includes(tag);
        })
        .reduce((s, t) => s + Number(t.nominal || 0), 0);
    _komisiPaidMemo.set(memoKey, total);
    return total;
}

function _ymDiffMonths(fromYm, toYm) {
    const [y1, m1] = String(fromYm || '').split('-').map(Number);
    const [y2, m2] = String(toYm || '').split('-').map(Number);
    if (!y1 || !m1 || !y2 || !m2) return 0;
    return (y2 - y1) * 12 + (m2 - m1);
}

function getAdminEarlyChurnInfo(adm, periodCode = getCurrentPeriodCode()) {
    _ensureKomisiMemoFresh();
    const cfg = getKomisiConfig();
    const batasBulan = Math.max(1, Number(cfg.batasBulanPutus ?? 6));

    if (!adm || isNoFeeRole(adm.id)) {
        return { earlyChurnCount: 0, earlyChurnCustomers: [], batasBulan };
    }

    const memoKey = `${adm.id}|${adm.role || ''}|${periodCode}`;
    if (_earlyChurnMemo.has(memoKey)) return _earlyChurnMemo.get(memoKey);

    const ownedPutus = (state.customers || []).filter(c => {
        if (c.status !== 'Putus') return false;
        if (adm.role === 'marketing') return c.marketing_id === adm.id;
        return c.admin_id === adm.id;
    });

    const earlyChurnCustomers = ownedPutus.filter(c => {
        const pasangYm = String(c.tanggal_pasang || '').slice(0, 7);
        const putusYm = String(c.tanggal_putus || '').slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(pasangYm)) return false;

        // Lama berlangganan sebelum putus harus < batasBulan (6 bulan)
        let tenureMonths = 0;
        if (/^\d{4}-\d{2}$/.test(putusYm)) {
            tenureMonths = Math.max(0, _ymDiffMonths(pasangYm, putusYm));
        } else {
            const nonRegPaid = getCustomerPayments(c.id).filter(p => !isRegistrationPaymentLog(p)).length;
            tenureMonths = nonRegPaid;
        }
        if (tenureMonths >= batasBulan) return false;

        // Penyesuaian komisi bulanan berlaku sejak bulan putus sampai bulan ke-6 sejak pasang
        const monthsSinceInstall = _ymDiffMonths(pasangYm, periodCode);
        if (monthsSinceInstall < 0 || monthsSinceInstall >= batasBulan) return false;
        if (/^\d{4}-\d{2}$/.test(putusYm) && periodCode < putusYm) return false;
        return true;
    });

    const res = {
        earlyChurnCount: earlyChurnCustomers.length,
        earlyChurnCustomers,
        batasBulan
    };
    _earlyChurnMemo.set(memoKey, res);
    return res;
}

function getAdminKomisiInfo(adm, periodCode = getCurrentPeriodCode(), filterFn = null) {
    if (!adm || isNoFeeRole(adm.id)) {
        return {
            custCount: 0, totalAktifAll: 0, lunasCount: 0, eligibleCount: 0,
            targetBaru: 1, newThisMonth: 0, zeroStreak: 0, isFrozen: false,
            earlyChurnCount: 0, isChurnForfeited: false, syaratGantiFreelance: 0,
            appliedRate: 0, rateStatus: 'NONE',
            totalKomisi: 0, paidKomisi: 0, sisaKomisi: 0
        };
    }

    _ensureKomisiMemoFresh();
    const useMemo = typeof filterFn !== 'function';
    const memoKey = useMemo ? `${adm.id}|${adm.role || ''}|${periodCode}` : '';
    if (useMemo && _komisiInfoMemo.has(memoKey)) {
        return { ..._komisiInfoMemo.get(memoKey) };
    }

    const fullScope = adm.role === 'marketing'
        ? state.customers.filter(c => c.status !== 'Putus' && c.marketing_id === adm.id)
        : state.customers.filter(c => c.status !== 'Putus' && c.admin_id === adm.id);

    const custScope = typeof filterFn === 'function' ? fullScope.filter(filterFn) : fullScope;

    const kCfg = getKomisiConfig();
    const rateFull = Math.max(0, Number(kCfg.persenKomisiBulananPenuh ?? 5));
    const rateReduced = Math.max(0, Number(kCfg.persenKomisiBulananTurun ?? 3));
    const rateFrozen = Math.max(0, Number(kCfg.persenKomisiBulananBeku ?? 1));
    const kelipatan = Math.max(1, Number(kCfg.kelipatanTargetPelanggan || 50));
    const batasBeku = Math.max(0, Number(kCfg.batasBulanBeku ?? 2));

    const totalAktifAll = fullScope.length;
    const targetBaru = totalAktifAll > 0 ? Math.max(1, Math.ceil(totalAktifAll / kelipatan)) : 1;
    const newThisMonth = countNewCustomersInMonth(adm, periodCode);

    // Hitung jumlah bulan berturut-turut dengan 0 pelanggan baru (mulai bulan berjalan mundur)
    let zeroStreak = 0;
    for (let i = 0; i < batasBeku; i++) {
        const ym = getPrevYearMonthCode(periodCode, i);
        if (countNewCustomersInMonth(adm, ym) === 0) zeroStreak++;
        else break;
    }

    const isFrozen = totalAktifAll > 0 && batasBeku > 0 && zeroStreak >= batasBeku;
    const churnInfo = getAdminEarlyChurnInfo(adm, periodCode);
    const earlyChurnCount = churnInfo.earlyChurnCount;
    // Skema Mitra Freelance: jika ada pelanggan putus < batasBulan,
    // tarif komisi bulanan menyesuaikan ke Tarif Dasar sampai ada pengganti baru >= (total putus + 1)
    const syaratGantiFreelance = earlyChurnCount > 0 ? (earlyChurnCount + 1) : 0;
    const isChurnForfeited = earlyChurnCount > 0 && newThisMonth < syaratGantiFreelance;

    let appliedRate = 0;
    let rateStatus = 'PENUH';

    if (isChurnForfeited) {
        appliedRate = rateFrozen;
        rateStatus = 'PUTUS_DINI';
    } else if (isFrozen) {
        appliedRate = rateFrozen;
        rateStatus = 'DIBEKUKAN';
    } else if (newThisMonth >= targetBaru) {
        appliedRate = rateFull;
        rateStatus = 'PENUH';
    } else {
        appliedRate = rateReduced;
        rateStatus = 'TURUN';
    }

    const lunasCount = custScope.filter(c => c.status === 'Lunas').length;
    const eligibleCusts = custScope.filter(c => isCustomerEligibleKomisiBulanan(c, periodCode));
    const eligibleCount = eligibleCusts.length;
    const allPaid = custScope.length > 0 && lunasCount === custScope.length;
    const canClaim = appliedRate > 0 && (kCfg.syaratSemuaLunas ? allPaid : (eligibleCount > 0));
    const totalKomisi = canClaim
        ? eligibleCusts.reduce((sum, c) => sum + Math.round(getPackagePrice(c.paket_id) * (appliedRate / 100)), 0)
        : 0;
    const paidKomisi = getKomisiPaidThisPeriod(adm.id, periodCode);
    const sisaKomisi = Math.max(0, totalKomisi - paidKomisi);

    const result = {
        custCount: custScope.length,
        totalAktifAll,
        lunasCount,
        eligibleCount,
        targetBaru,
        newThisMonth,
        zeroStreak,
        isFrozen,
        earlyChurnCount,
        isChurnForfeited,
        syaratGantiFreelance,
        appliedRate,
        rateStatus,
        totalKomisi,
        paidKomisi,
        sisaKomisi
    };
    if (useMemo) _komisiInfoMemo.set(memoKey, result);
    return { ...result };
}

function computePsbOverTargetFee(marketingId, pkgId, biayaPasangVal = 0) {
    if (isNoFeeRole(marketingId)) return { totalFee: 0, feePasang: 0, feePaket: 0, hargaPaket: getPackagePrice(pkgId), persenPasang: 0 };
    const cfg = getKomisiConfig();
    const base = computePsbFeeAmount(marketingId, pkgId, biayaPasangVal);
    const biayaPasang = Math.max(0, Number(biayaPasangVal || 0));
    const persenOver = Math.max(0, Number(cfg.persenBiayaPasangOverTarget ?? 100));
    const feePasang = Math.round(biayaPasang * (persenOver / 100));
    return {
        totalFee: feePasang + base.feePaket,
        feePasang,
        feePaket: base.feePaket,
        hargaPaket: base.hargaPaket,
        persenPasang: persenOver
    };
}

function evaluateFreelancePsbTarget(psbCount, feeFreelance, extraOpts = {}) {
    const cfg = getKomisiConfig();
    const kaliTargetFreelance = Math.max(1, Number(cfg.kaliTargetFreelance ?? 3));
    const maxTargetPsbFreelance = Math.max(1, Number(cfg.maxTargetPsbFreelance ?? 12));
    const targetKomisiBulanan = Math.max(1, Number(extraOpts.targetKomisiBulanan || 1));
    const targetFreelance = Math.min(maxTargetPsbFreelance, Math.max(1, Math.round(targetKomisiBulanan * kaliTargetFreelance)));

    const psb = Math.max(0, Number(psbCount || 0));
    const freelance = Math.max(0, Number(feeFreelance || 0));
    const psbList = Array.isArray(extraOpts.psbList) ? extraOpts.psbList : null;
    const normalUnitFee = Number(extraOpts.normalUnitFee || 0);
    const overTargetUnitFee = Number(extraOpts.overTargetUnitFee || 0);

    const overCnt = Math.max(0, psb - targetFreelance);
    let total = freelance;
    let bonusOver = 0;
    if (overCnt > 0) {
        if (psbList && psbList.length > 0) {
            const within = psbList.slice(0, targetFreelance);
            const over = psbList.slice(targetFreelance);
            const withinFee = within.reduce((s, p) => s + Number(p.fee_marketing || 0), 0);
            bonusOver = over.reduce((s, p) => s + Math.max(Number(p.fee_marketing || 0), computePsbOverTargetFee(p.marketing_id, p.paket_id, p.biaya_pasang || 0).totalFee), 0);
            total = withinFee + bonusOver;
        } else {
            const withinFee = Math.min(psb, targetFreelance) * normalUnitFee;
            bonusOver = overCnt * overTargetUnitFee;
            total = withinFee + bonusOver;
        }
    }

    return {
        targetFreelance,
        kaliTargetFreelance,
        maxTargetPsbFreelance,
        withinTargetCount: Math.min(psb, targetFreelance),
        isTargetTembus: psb >= targetFreelance,
        overTargetCount: overCnt,
        bonusOverTarget: bonusOver,
        komisiPasangFinal: total,
        mode: 'FREELANCE'
    };
}

function buildKomisiBulananCardInfo(admF = 'ALL', filterFn = null) {
    const periodCode = getCurrentPeriodCode();
    const kCfg = getKomisiConfig();
    const batasBeku = Number(kCfg.batasBulanBeku ?? 2);
    const minBayar = Math.max(1, Number(kCfg.minKaliBayarKomisi ?? 2));

    let komisiCustTotal = 0;
    let komisiEligibleTotal = 0;
    let komisiPaidTotal = 0;
    let komisiBulanan = 0;
    let komisiNoFee = false;
    let singleInfo = null;
    let frozenAdminsCount = 0;

    if (admF !== 'ALL') {
        const selectedAdm = stateIndex.admins.get(admF);
        if (isNoFeeRole(admF)) {
            komisiNoFee = true;
        } else {
            singleInfo = getAdminKomisiInfo(selectedAdm, periodCode, filterFn);
            komisiCustTotal = singleInfo.custCount;
            komisiEligibleTotal = singleInfo.eligibleCount;
            komisiPaidTotal = singleInfo.paidKomisi;
            komisiBulanan = singleInfo.sisaKomisi;
            if (singleInfo.isFrozen) frozenAdminsCount = 1;
        }
    } else {
        const eligibleAdmins = state.admins.filter(a => !isNoFeeRole(a.id));
        eligibleAdmins.forEach(adm => {
            const info = getAdminKomisiInfo(adm, periodCode, filterFn);
            komisiCustTotal += info.custCount;
            komisiEligibleTotal += info.eligibleCount;
            komisiPaidTotal += info.paidKomisi;
            komisiBulanan += info.sisaKomisi;
            if (info.isFrozen) frozenAdminsCount++;
        });
    }

    let subText = '';
    let cls = komisiBulanan > 0
        ? 'border-teal-500/50 bg-teal-500/15 text-teal-500'
        : 'border-slate-500/40 bg-slate-500/10 text-slate-400';

    if (komisiNoFee) {
        subText = 'Tanpa Komisi (Internal)';
    } else if (singleInfo) {
        const batasPutus = Number(kCfg.batasBulanPutus ?? 6);
        if (singleInfo.isChurnForfeited) {
            subText = singleInfo.appliedRate > 0
                ? `Tarif Dasar ${singleInfo.appliedRate}% (Putus <${batasPutus} bln)`
                : `Putus <${batasPutus} bln (Butuh ${singleInfo.syaratGantiFreelance} Baru)`;
            cls = 'border-rose-500/50 bg-rose-500/15 text-rose-500';
        } else if (singleInfo.isFrozen) {
            subText = singleInfo.appliedRate > 0
                ? `Beku ${singleInfo.appliedRate}% (0 Baru ${batasBeku} bln)`
                : `DIBEKUKAN (0 Baru ${batasBeku} bln)`;
            cls = 'border-rose-500/50 bg-rose-500/15 text-rose-500';
        } else {
            const rateLabel = `${singleInfo.appliedRate}%`;
            const targetTxt = `Baru ${singleInfo.newThisMonth}/${singleInfo.targetBaru}`;
            subText = `${komisiEligibleTotal}/${komisiCustTotal} ≥${minBayar}x • ${targetTxt} (${rateLabel})`;
            if (singleInfo.rateStatus === 'TURUN' && komisiBulanan > 0) {
                cls = 'border-amber-500/50 bg-amber-500/15 text-amber-500';
            }
        }
    } else {
        const freezeTxt = frozenAdminsCount > 0 ? ` • ${frozenAdminsCount} Beku` : '';
        subText = `${komisiEligibleTotal}/${komisiCustTotal} ≥${minBayar}x${freezeTxt}`;
    }

    const valText = (singleInfo && singleInfo.isFrozen && singleInfo.appliedRate <= 0)
        ? 'DIBEKUKAN'
        : formatStatRupiah(komisiBulanan, 'cust_KOMISI');

    return { subText, valText, cls, komisiBulanan, isFrozen: Boolean(singleInfo && singleInfo.isFrozen) };
}

function getProspekEffectiveFeeInfo(p) {
    const baseFee = Math.max(0, Number(p?.fee_marketing || 0));
    if (!p || !p.id || !p.marketing_id || isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee') {
        return { fee: 0, baseFee: 0, isOverTarget: false, rank: 0, targetFreelance: 0 };
    }
    _ensureKomisiMemoFresh();
    if (_prospekEffectiveFeeMemo.has(p.id)) {
        return _prospekEffectiveFeeMemo.get(p.id);
    }

    const adm = stateIndex.admins.get(p.marketing_id) || state.admins.find(a => a.id === p.marketing_id);
    const ym = String(getProspekInstallDateISO(p) || getCurrentPeriodCode()).slice(0, 7);
    const cfg = getKomisiConfig();
    const kaliTarget = Math.max(1, Number(cfg.kaliTargetFreelance ?? 3));
    const maxTarget = Math.max(1, Number(cfg.maxTargetPsbFreelance ?? 12));
    const komInfo = adm ? getAdminKomisiInfo(adm, ym) : { targetBaru: 1 };
    const targetFreelance = Math.min(maxTarget, Math.max(1, Math.round(Math.max(1, Number(komInfo.targetBaru || 1)) * kaliTarget)));

    const monthPsbs = (state.prospek || []).filter(item => {
        if (item.marketing_id !== p.marketing_id || item.status_psb !== 'Terpasang') return false;
        if (item.status_fee === 'Tanpa Fee') return false;
        if (!hasProspekCustomerPaidOrRegistered(item)) return false;
        if (isProspekCustomerPutus(item)) return false;
        return String(getProspekInstallDateISO(item) || '').slice(0, 7) === ym;
    }).sort((a, b) => {
        const dA = getProspekInstallDateISO(a);
        const dB = getProspekInstallDateISO(b);
        if (dA !== dB) return dA.localeCompare(dB);
        return String(a.created_at || a.id || '').localeCompare(String(b.created_at || b.id || ''));
    });

    const idx = monthPsbs.findIndex(item => item.id === p.id);
    const isOverTarget = idx >= targetFreelance;
    const overFee = isOverTarget ? computePsbOverTargetFee(p.marketing_id, p.paket_id, p.biaya_pasang || 0).totalFee : baseFee;
    const fee = isOverTarget ? Math.max(baseFee, overFee) : baseFee;
    const info = { fee, baseFee, isOverTarget, rank: idx >= 0 ? idx + 1 : 0, targetFreelance };
    _prospekEffectiveFeeMemo.set(p.id, info);
    return info;
}

function getPendingFeeAdmins(adminFilterId = 'ALL') {
    return state.admins
        .filter(a => !isNoFeeRole(a.id) && (adminFilterId === 'ALL' || a.id === adminFilterId))
        .map(adm => {
            const prospeks = state.prospek.filter(p =>
                p.marketing_id === adm.id &&
                p.status_psb === 'Terpasang' &&
                p.status_fee === 'Belum Cair' &&
                hasProspekCustomerPaidOrRegistered(p) &&
                getProspekEffectiveFeeInfo(p).fee > 0
            );
            const totalFee = prospeks.reduce((s, p) => s + getProspekEffectiveFeeInfo(p).fee, 0);
            return { adm, prospeks, totalFee };
        })
        .filter(item => item.totalFee > 0);
}

function toggleAdminConfirmBar(collapseKey, containerId) {
    const body = document.getElementById(`${containerId}_body`);
    const btn = document.getElementById(`${containerId}_toggleBtn`);
    if (!body) return;
    const nextCollapsed = !body.classList.contains('hidden');
    body.classList.toggle('hidden', nextCollapsed);
    if (typeof setUserTogglePref === 'function') setUserTogglePref(collapseKey, nextCollapsed);
    if (btn) {
        btn.innerHTML = nextCollapsed
            ? '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>'
            : '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>';
    }
}

function renderAdminPayoutBar(containerId, afterElementId, adminFilterId = 'ALL', opts = {}) {
    let bar = document.getElementById(containerId);
    if (!bar) {
        const anchor = document.getElementById(afterElementId);
        if (!anchor || !anchor.parentElement) return;
        bar = document.createElement('div');
        bar.id = containerId;
        bar.className = 'hidden action-center-box p-3 space-y-2.5';
        anchor.insertAdjacentElement('afterend', bar);
    }

    if (!canViewAllExecutive()) {
        bar.classList.add('hidden');
        bar.innerHTML = '';
        return;
    }

    const includeSetor = Boolean(opts.includeSetor);
    const collapseKey = opts.collapseKey || (containerId === 'mktAdminPayoutBar' ? 'panel_mktConfirm' : 'panel_dashConfirm');
    const isCollapsed = typeof getUserTogglePref === 'function' ? getUserTogglePref(collapseKey, true) : true;

    const pendingSetorAdmins = includeSetor
        ? state.admins.filter(a => a.role !== 'marketing' && Number(a.saldo_belum_setor || 0) > 0)
        : [];
    const provFilterId = activeTab === 'marketing'
        ? (document.getElementById('mktProvFilter')?.value || 'ALL')
        : (document.getElementById('dashProvFilter')?.value || 'ALL');
    const provKomisiGroups = getPendingProviderKomisiGroups(provFilterId);
    const feeAdmins = getPendingFeeAdmins(adminFilterId);
    // Hitung status komisi setiap mitra dalam 1x pass (sekalian manfaatkan memo cache)
    const periodCode = getCurrentPeriodCode();
    const komisiAdmins = [];
    const frozenAdmins = [];
    state.admins.forEach(adm => {
        if (isNoFeeRole(adm.id) || (adminFilterId !== 'ALL' && adm.id !== adminFilterId)) return;
        const info = getAdminKomisiInfo(adm, periodCode);
        if (info.sisaKomisi > 0) komisiAdmins.push({ adm, ...info });
        else if (info.isFrozen) frozenAdmins.push({ adm, ...info });
    });

    if (pendingSetorAdmins.length === 0 && provKomisiGroups.length === 0 && feeAdmins.length === 0 && komisiAdmins.length === 0 && frozenAdmins.length === 0) {
        bar.classList.add('hidden');
        bar.innerHTML = '';
        return;
    }

    const sections = [];
    const readOnlyTag = isAdminUtama() ? ' (Pantau)' : '';

    if (pendingSetorAdmins.length > 0) {
        sections.push(`
            <div class="space-y-1.5">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-emerald-500"><i class="fa-solid fa-hand-holding-dollar mr-1.5"></i>Setoran Admin Menunggu Konfirmasi${readOnlyTag}</span>
                    <span class="text-[10px] text-slate-400">${pendingSetorAdmins.length} Admin</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    ${pendingSetorAdmins.map(a => isSuper() ? `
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
            </div>
        `);
    }

    if (provKomisiGroups.length > 0) {
        sections.push(`
            <div class="space-y-1.5 ${sections.length > 0 ? 'pt-2 border-t border-slate-200 dark:border-slate-700' : ''}">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-blue-500"><i class="fa-solid fa-building-circle-check mr-1.5"></i>Konfirmasi Pemasukan Komisi PSB Provider${readOnlyTag}</span>
                    <span class="text-[10px] text-slate-400">${provKomisiGroups.length} Provider</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    ${provKomisiGroups.map(g => isSuper() ? `
                        <button onclick="openConfirmProviderKomisiModal('${g.providerId}')" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-2 shadow transition active:scale-95">
                            <span>${escapeHtml(g.providerName)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-black/20 text-[11px] font-extrabold">${formatStatRupiah(g.totalKomisi)} (${g.items.length} PSB)</span>
                            <i class="fa-solid fa-table-list text-[10px]"></i>
                        </button>
                    ` : `
                        <span class="px-3 py-1.5 rounded-xl bg-blue-500/15 border border-blue-500/40 text-blue-500 text-xs font-bold inline-flex items-center gap-2">
                            <span>${escapeHtml(g.providerName)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-[11px] font-extrabold">${formatStatRupiah(g.totalKomisi)} (${g.items.length} PSB)</span>
                        </span>
                    `).join('')}
                </div>
            </div>
        `);
    }

    if (feeAdmins.length > 0) {
        sections.push(`
            <div class="space-y-1.5 ${sections.length > 0 ? 'pt-2 border-t border-slate-200 dark:border-slate-700' : ''}">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-rose-500"><i class="fa-solid fa-money-bill-wave mr-1.5"></i>Cairkan Fee PSB Admin${readOnlyTag}</span>
                    <span class="text-[10px] text-slate-400">${feeAdmins.length} Admin</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    ${feeAdmins.map(item => isSuper() ? `
                        <button onclick="cairkanFeeAdmin('${item.adm.id}')" class="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-2 shadow transition active:scale-95">
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-black/20 text-[11px] font-extrabold">${formatStatRupiah(item.totalFee)} (${item.prospeks.length} PSB)</span>
                        </button>
                    ` : `
                        <span class="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 text-xs font-bold inline-flex items-center gap-2">
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-[11px] font-extrabold">${formatStatRupiah(item.totalFee)} (${item.prospeks.length} PSB)</span>
                        </span>
                    `).join('')}
                </div>
            </div>
        `);
    }

    if (komisiAdmins.length > 0 || frozenAdmins.length > 0) {
        const curPeriod = getCurrentPeriodLabel();
        sections.push(`
            <div class="space-y-1.5 ${sections.length > 0 ? 'pt-2 border-t border-slate-200 dark:border-slate-700' : ''}">
                <div class="flex items-center justify-between gap-2 text-xs">
                    <span class="font-bold text-teal-500"><i class="fa-solid fa-award mr-1.5"></i>Cairkan Komisi Bulanan (${escapeHtml(curPeriod)})${readOnlyTag}</span>
                    <span class="text-[10px] text-slate-400">${komisiAdmins.length} Siap Cair${frozenAdmins.length ? ` • ${frozenAdmins.length} Dibekukan` : ''}</span>
                </div>
                <div class="flex flex-wrap gap-2">
                    ${komisiAdmins.map(item => {
                        const btnColor = item.rateStatus === 'TURUN' ? 'bg-amber-600 hover:bg-amber-500' : 'bg-teal-600 hover:bg-teal-500';
                        const badgeColor = item.rateStatus === 'TURUN' ? 'bg-amber-500/15 border-amber-500/40 text-amber-500' : 'bg-teal-500/15 border-teal-500/40 text-teal-500';
                        return isSuper() ? `
                        <button onclick="cairkanKomisiAdmin('${item.adm.id}')" class="px-3 py-1.5 rounded-xl ${btnColor} text-white text-xs font-bold flex items-center gap-2 shadow transition active:scale-95">
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="px-1.5 py-0.5 rounded bg-black/20 text-[11px] font-extrabold">${formatStatRupiah(item.sisaKomisi)} (Baru ${item.newThisMonth}/${item.targetBaru})</span>
                        </button>` : `
                        <span class="px-3 py-1.5 rounded-xl border ${badgeColor} text-xs font-bold inline-flex items-center gap-2">
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="text-[11px] font-extrabold">${formatStatRupiah(item.sisaKomisi)} (${item.eligibleCount} Client × ${item.appliedRate}% • Baru ${item.newThisMonth}/${item.targetBaru})</span>
                        </span>`;
                    }).join('')}
                    ${frozenAdmins.map(item => isRealSuper() ? `
                        <button onclick="cairkanKomisiAdmin('${item.adm.id}')" class="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-500 text-xs font-bold inline-flex items-center gap-1.5 transition active:scale-95" title="Komisi dibekukan (0 baru ${item.zeroStreak} bln). Klik sebagai Superadmin jika ingin mencairkan dengan Toleransi.">
                            <i class="fa-solid fa-snowflake"></i>
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="text-[10px] font-extrabold">(Dibekukan • 0 Baru ${item.zeroStreak} Bln)</span>
                        </button>
                    ` : `
                        <span class="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-500 text-xs font-bold inline-flex items-center gap-1.5" title="Komisi dibekukan karena 0 pelanggan baru selama ${item.zeroStreak} bulan berturut-turut. Terbuka otomatis setelah mendapat minimal 1 pelanggan baru.">
                            <i class="fa-solid fa-snowflake"></i>
                            <span>${escapeHtml(item.adm.nama_lengkap)}</span>
                            <span class="text-[10px] font-extrabold">(Dibekukan • 0 Baru ${item.zeroStreak} Bln)</span>
                        </span>
                    `).join('')}
                </div>
            </div>
        `);
    }

    const totalPendingCount = pendingSetorAdmins.length + provKomisiGroups.length + feeAdmins.length + komisiAdmins.length + frozenAdmins.length;
    bar.classList.remove('hidden');
    bar.innerHTML = `
        <div onclick="toggleAdminConfirmBar('${collapseKey}', '${containerId}')" class="flex items-center justify-between gap-2 cursor-pointer select-none">
            <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-xs font-extrabold text-amber-500 truncate"><i class="fa-solid fa-bell-concierge mr-1.5"></i>Konfirmasi &amp; Pencairan${readOnlyTag}</span>
                <span class="px-1.5 py-0.5 rounded bg-rose-500/15 border border-rose-500/30 text-[10px] font-extrabold text-rose-500 shrink-0">${totalPendingCount} Menunggu</span>
            </div>
            <button id="${containerId}_toggleBtn" type="button" onclick="event.stopPropagation(); toggleAdminConfirmBar('${collapseKey}', '${containerId}')" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0">
                <i class="fa-solid ${isCollapsed ? 'fa-chevron-down' : 'fa-chevron-up'}"></i><span>${isCollapsed ? 'Buka' : 'Tutup'}</span>
            </button>
        </div>
        <div id="${containerId}_body" class="${isCollapsed ? 'hidden ' : ''}space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-700">
            ${sections.join('')}
        </div>
    `;
}

async function cairkanFeeAdmin(adminId) {
    if (!isSuper()) return;

    const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
    if (!adm || isNoFeeRole(adm.id)) {
        showToast('Fee PSB tidak berlaku untuk admin ini.', true);
        return;
    }

    const pending = state.prospek.filter(p =>
        p.marketing_id === adm.id &&
        p.status_psb === 'Terpasang' &&
        p.status_fee === 'Belum Cair' &&
        hasProspekCustomerPaidOrRegistered(p) &&
        getProspekEffectiveFeeInfo(p).fee > 0
    );
    if (!pending.length) {
        renderAll();
        showToast(`Tidak ada fee PSB siap cair untuk ${adm.nama_lengkap}.`);
        return;
    }

    const pendingItems = pending.map(p => ({ p, feeInfo: getProspekEffectiveFeeInfo(p) }));
    const totalFee = pendingItems.reduce((s, x) => s + x.feeInfo.fee, 0);

    document.getElementById('payModalTitle').textContent = `Konfirmasi Cairkan Fee PSB: ${adm.nama_lengkap}`;
    document.getElementById('payModalSub').textContent = `${pending.length} PSB Siap Cair • Total ${formatRupiah(totalFee)}`;

    const rowsHtml = pendingItems.map(({ p, feeInfo }) => `
        <tr class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2 text-center">
                <input type="checkbox" class="fee-psb-chk w-4 h-4 cursor-pointer" style="accent-color:#e11d48;" value="${p.id}" data-nom="${feeInfo.fee}" checked onchange="recalcFeeModalTotal()">
            </td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(p.nama_calon || '-')}${feeInfo.isOverTarget ? ' <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-extrabold">Over-Target</span>' : ''}</div>
                <div class="text-[10px] text-slate-400">${escapeHtml(p.alamat || '-')}</div>
            </td>
            <td class="p-2">
                <div class="font-semibold">${escapeHtml(getPackageLabel(p.paket_id))}</div>
                <div class="text-[10px] text-slate-400">Pasang: ${formatDateID(getProspekInstallDateISO(p))}</div>
            </td>
            <td class="p-2 text-right font-extrabold ${feeInfo.isOverTarget ? 'text-emerald-500' : 'text-rose-500'}">${formatRupiah(feeInfo.fee)}</td>
        </tr>
    `).join('');

    document.getElementById('paymentModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] flex items-center justify-between gap-2">
                <span>Centang PSB yang fee-nya akan dicairkan ke <b>${escapeHtml(adm.nama_lengkap)}</b>:</span>
                <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer shrink-0">
                    <input id="feeCheckAll" type="checkbox" checked onchange="toggleAllFeeChk(this.checked)" class="w-4 h-4 cursor-pointer" style="accent-color:#e11d48;">
                    <span>Pilih Semua</span>
                </label>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%] text-center">✓</th>
                            <th class="p-2 w-[34%]">Pelanggan</th>
                            <th class="p-2 w-[32%]">Paket &amp; Tgl Pasang</th>
                            <th class="p-2 w-[24%] text-right">Fee PSB</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                    <div class="text-[10px] font-bold uppercase text-slate-400">Total Fee Terpilih</div>
                    <div id="feeModalCount" class="text-[11px] font-bold text-rose-500">${pending.length} PSB dipilih</div>
                </div>
                <div id="feeModalTotal" class="text-base sm:text-lg font-black text-rose-500">${formatRupiah(totalFee)}</div>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('paymentModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                <button id="btnConfirmFeeModal" onclick="confirmCairkanFeeAdminSelected('${adm.id}')" class="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold shadow">
                    <i class="fa-solid fa-money-bill-wave mr-1"></i> Konfirmasi Cairkan Fee
                </button>
            </div>
        </div>
    `;
    openModal('paymentModal');
}

function toggleAllFeeChk(checked) {
    document.querySelectorAll('.fee-psb-chk').forEach(cb => { cb.checked = checked; });
    recalcFeeModalTotal();
}

function recalcFeeModalTotal() {
    const cbs = Array.from(document.querySelectorAll('.fee-psb-chk'));
    const checked = cbs.filter(c => c.checked);
    const total = checked.reduce((s, c) => s + Number(c.dataset.nom || 0), 0);
    const cntEl = document.getElementById('feeModalCount');
    const totEl = document.getElementById('feeModalTotal');
    const allEl = document.getElementById('feeCheckAll');
    const btnEl = document.getElementById('btnConfirmFeeModal');
    if (cntEl) cntEl.textContent = `${checked.length} PSB dipilih`;
    if (totEl) totEl.textContent = formatRupiah(total);
    if (allEl) allEl.checked = cbs.length > 0 && checked.length === cbs.length;
    if (btnEl) btnEl.disabled = checked.length === 0;
}

async function confirmCairkanFeeAdminSelected(adminId) {
    if (!isSuper()) return;
    const selectedIds = Array.from(document.querySelectorAll('.fee-psb-chk:checked')).map(c => c.value);
    if (!selectedIds.length) { showToast('Pilih minimal 1 PSB untuk dicairkan!', true); return; }
    const idSet = new Set(selectedIds);

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
        if (!adm) { closeModal('paymentModal'); renderAll(); return; }

        const freshPending = state.prospek.filter(p =>
            idSet.has(p.id) &&
            p.marketing_id === adm.id &&
            p.status_psb === 'Terpasang' &&
            p.status_fee === 'Belum Cair' &&
            hasProspekCustomerPaidOrRegistered(p) &&
            getProspekEffectiveFeeInfo(p).fee > 0
        );
        const freshEntries = freshPending.map(p => ({ p, feeInfo: getProspekEffectiveFeeInfo(p) }));
        const freshTotal = freshEntries.reduce((s, x) => s + x.feeInfo.fee, 0);
        if (!freshPending.length || freshTotal <= 0) {
            closeModal('paymentModal');
            renderAll();
            showToast('Fee PSB terpilih sudah dicairkan sebelumnya oleh admin lain.', true);
            return;
        }

        try {
            const trxId = genId('TRX');
            const freshNames = freshEntries.map(({ p, feeInfo }) => feeInfo.isOverTarget ? `${p.nama_calon} (Over-Target)` : p.nama_calon).join(', ');
            await dbInsert('transaksi', {
                id: trxId,
                tanggal: getWIBDateISO(),
                jenis: 'Pengeluaran',
                kategori: 'Fee PSB Mitra',
                nominal: freshTotal,
                keterangan: `Fee PSB ${adm.nama_lengkap} (${freshPending.length} PSB: ${freshNames})`,
                admin_id: state.user.id
            });

            const normalIds = [];
            const upgradedEntries = [];
            freshEntries.forEach(({ p, feeInfo }) => {
                if (feeInfo.fee !== Number(p.fee_marketing || 0)) {
                    upgradedEntries.push({ id: p.id, fee: feeInfo.fee });
                } else {
                    normalIds.push(p.id);
                }
            });
            if (normalIds.length > 0) {
                const { error } = await supabaseClient
                    .from('prospek_psb')
                    .update({ status_fee: 'Sudah Cair', transaksi_fee_id: trxId })
                    .in('id', normalIds);
                if (error) throw error;
            }
            for (const up of upgradedEntries) {
                await dbUpdate('prospek_psb', up.id, {
                    fee_marketing: up.fee,
                    status_fee: 'Sudah Cair',
                    transaksi_fee_id: trxId
                });
            }

            const undoOps = [
                ...freshPending.map(p => ({ action: 'upsert', table: 'prospek_psb', row: { ...p } })),
                { action: 'delete', table: 'transaksi', id: trxId }
            ];
            await logAudit('FEE_MARKETING', 'PROSPEK_PSB & TRANSAKSI', `Cairkan fee ${adm.nama_lengkap} (${freshPending.length} PSB) ${formatRupiah(freshTotal)}`, {
                ops: undoOps
            });

            closeModal('paymentModal');
            await reloadSupabaseTables(['prospek_psb', 'transaksi']);
            renderAll();
            showToast(`Fee PSB ${adm.nama_lengkap} sebesar ${formatRupiah(freshTotal)} berhasil dicairkan!`);
        } catch (e) {
            console.error('confirmCairkanFeeAdminSelected Error:', e);
            showToast('Gagal mencairkan fee PSB: ' + (e.message || e), true);
        }
    });
}

async function cairkanKomisiAdmin(adminId) {
    if (!isSuper()) return;

    const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
    if (!adm || isNoFeeRole(adm.id)) {
        showToast('Komisi bulanan tidak berlaku untuk admin ini.', true);
        return;
    }

    const periodCode = getCurrentPeriodCode();
    const curPeriod = getCurrentPeriodLabel();
    const info = getAdminKomisiInfo(adm, periodCode);

    const kCfg = getKomisiConfig();
    const rateFull = Math.max(0, Number(kCfg.persenKomisiBulananPenuh ?? 5));
    const canOfferToleransi = isRealSuper() && info.appliedRate < rateFull && info.eligibleCount > 0;

    if (!canOfferToleransi && info.isChurnForfeited && info.appliedRate <= 0) {
        renderAll();
        showToast(`Komisi bulanan ${adm.nama_lengkap} menyesuaikan ke Tarif Dasar (${info.appliedRate}%) karena ada ${info.earlyChurnCount} pelanggan putus <${Number(kCfg.batasBulanPutus ?? 6)} bulan (butuh ${info.syaratGantiFreelance} pelanggan baru).`, true);
        return;
    }
    if (!canOfferToleransi && info.isFrozen && info.appliedRate <= 0) {
        renderAll();
        showToast(`Komisi bulanan ${adm.nama_lengkap} DIBEKUKAN (0 pelanggan baru ${info.zeroStreak} bulan berturut-turut). Terbuka lagi setelah mendapat minimal 1 pelanggan baru.`, true);
        return;
    }
    if (!canOfferToleransi && info.sisaKomisi <= 0) {
        renderAll();
        showToast(`Komisi bulanan ${adm.nama_lengkap} periode ${curPeriod} sudah dicairkan atau belum memenuhi syarat.`);
        return;
    }

    const minBayar = Math.max(1, Number(kCfg.minKaliBayarKomisi ?? 2));
    const eligibleCusts = state.customers.filter(c =>
        c.status !== 'Putus' &&
        (adm.role === 'marketing' ? c.marketing_id === adm.id : c.admin_id === adm.id) &&
        isCustomerEligibleKomisiBulanan(c, periodCode)
    );

    const totalFullKomisi = eligibleCusts.reduce((sum, c) => sum + Math.round(getPackagePrice(c.paket_id) * (rateFull / 100)), 0);
    const sisaFullKomisi = Math.max(0, totalFullKomisi - info.paidKomisi);
    if (info.sisaKomisi <= 0 && (!canOfferToleransi || sisaFullKomisi <= 0)) {
        renderAll();
        showToast(`Komisi bulanan ${adm.nama_lengkap} periode ${curPeriod} sudah dicairkan seluruhnya.`);
        return;
    }

    document.getElementById('payModalTitle').textContent = `Konfirmasi Cairkan Komisi Bulanan: ${adm.nama_lengkap}`;
    document.getElementById('payModalSub').textContent = `Periode ${curPeriod} • ${info.eligibleCount}/${info.custCount} Client Eligible (≥${minBayar}x Bayar)`;

    const custRowsHtml = eligibleCusts.map((c, idx) => {
        const pkgPrice = getPackagePrice(c.paket_id);
        const custKom = Math.round(pkgPrice * (info.appliedRate / 100));
        return `
        <tr class="border-b border-slate-200 dark:border-slate-800">
            <td class="p-2 text-slate-400 font-bold">${idx + 1}</td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(c.nama_ktp)}</div>
                <div class="text-[10px] text-slate-400">${escapeHtml(getPackageLabel(c.paket_id))} (<span class="kom-cust-formula" data-price="${pkgPrice}">${formatRupiah(pkgPrice)} × ${info.appliedRate}%</span>)</div>
            </td>
            <td class="p-2 text-right font-extrabold text-teal-500 kom-cust-amt" data-price="${pkgPrice}">${formatRupiah(custKom)}</td>
        </tr>`;
    }).join('') || `<tr><td colspan="3" class="p-4 text-center text-slate-400">Tidak ada pelanggan eligible.</td></tr>`;

    document.getElementById('paymentModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <div class="text-[10px] text-slate-400 font-bold uppercase">Tarif Komisi</div>
                    <div id="komModalRateDisp" class="text-sm font-black text-teal-500 mt-0.5">${info.appliedRate}%</div>
                </div>
                <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <div class="text-[10px] text-slate-400 font-bold uppercase">Target Baru</div>
                    <div class="text-sm font-black mt-0.5">${info.newThisMonth} / ${info.targetBaru}</div>
                </div>
                <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                    <div class="text-[10px] text-slate-400 font-bold uppercase">Sudah Cair</div>
                    <div class="text-sm font-black text-slate-400 mt-0.5">${formatRupiah(info.paidKomisi)}</div>
                </div>
                <div class="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/30">
                    <div class="text-[10px] text-teal-500 font-bold uppercase">Sisa Siap Cair</div>
                    <div id="komModalSisaDisp" class="text-sm font-black text-teal-500 mt-0.5">${formatRupiah(info.sisaKomisi)}</div>
                </div>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-72 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%]">#</th>
                            <th class="p-2 w-[62%]">Pelanggan Lunas (&ge;${minBayar}x Bayar)</th>
                            <th class="p-2 w-[28%] text-right">Komisi</th>
                        </tr>
                    </thead>
                    <tbody>${custRowsHtml}</tbody>
                </table>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                ${canOfferToleransi ? `
                    <label class="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-600 dark:text-amber-300 font-bold text-[11px] cursor-pointer select-none mr-auto" title="Khusus Superadmin: cairkan komisi bulanan utuh dengan tarif penuh ${rateFull}%">
                        <input id="komisiToleransiChk" type="checkbox" onchange="toggleKomisiToleransiModal(${info.appliedRate}, ${rateFull}, ${info.paidKomisi})" class="w-4 h-4 cursor-pointer" style="accent-color:#f59e0b;">
                        <span>Toleransi (Tarif Penuh ${rateFull}%)</span>
                    </label>
                ` : ''}
                <button onclick="closeModal('paymentModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                <button id="btnConfirmKomisiModal" onclick="confirmCairkanKomisiAdmin('${adm.id}')" ${info.sisaKomisi <= 0 ? 'disabled' : ''} class="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-extrabold shadow disabled:opacity-50 disabled:cursor-not-allowed">
                    <i class="fa-solid fa-award mr-1"></i> Konfirmasi Cairkan ${formatRupiah(info.sisaKomisi)}
                </button>
            </div>
        </div>
    `;
    openModal('paymentModal');
}

function toggleKomisiToleransiModal(baseRate, fullRate, paidKomisi) {
    const isTol = isRealSuper() && Boolean(document.getElementById('komisiToleransiChk')?.checked);
    const activeRate = isTol ? Number(fullRate || 0) : Number(baseRate || 0);

    let totalCalc = 0;
    document.querySelectorAll('.kom-cust-amt').forEach(el => {
        const price = Number(el.dataset.price || 0);
        const amt = Math.round(price * (activeRate / 100));
        totalCalc += amt;
        el.textContent = formatRupiah(amt);
    });
    document.querySelectorAll('.kom-cust-formula').forEach(el => {
        const price = Number(el.dataset.price || 0);
        el.textContent = `${formatRupiah(price)} × ${activeRate}%`;
    });

    const sisa = Math.max(0, totalCalc - Number(paidKomisi || 0));
    const rateEl = document.getElementById('komModalRateDisp');
    const sisaEl = document.getElementById('komModalSisaDisp');
    const btnEl = document.getElementById('btnConfirmKomisiModal');

    if (rateEl) rateEl.innerHTML = isTol ? `${activeRate}% <span class="text-[10px] text-amber-500 font-bold">(Toleransi)</span>` : `${activeRate}%`;
    if (sisaEl) sisaEl.textContent = formatRupiah(sisa);
    if (btnEl) {
        btnEl.disabled = sisa <= 0;
        btnEl.innerHTML = `<i class="fa-solid fa-award mr-1"></i> Konfirmasi Cairkan ${formatRupiah(sisa)}`;
    }
}

async function confirmCairkanKomisiAdmin(adminId) {
    if (!isSuper()) return;
    const useToleransi = isRealSuper() && Boolean(document.getElementById('komisiToleransiChk')?.checked);
    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId);
        if (!adm) { closeModal('paymentModal'); renderAll(); return; }

        const periodCode = getCurrentPeriodCode();
        const curPeriod = getCurrentPeriodLabel();
        const freshInfo = getAdminKomisiInfo(adm, periodCode);
        const kCfg = getKomisiConfig();
        const rateFull = Math.max(0, Number(kCfg.persenKomisiBulananPenuh ?? 5));

        let finalRate = freshInfo.appliedRate;
        let finalSisa = freshInfo.sisaKomisi;
        if (useToleransi && freshInfo.eligibleCount > 0) {
            const eligibleCusts = state.customers.filter(c =>
                c.status !== 'Putus' &&
                (adm.role === 'marketing' ? c.marketing_id === adm.id : c.admin_id === adm.id) &&
                isCustomerEligibleKomisiBulanan(c, periodCode)
            );
            const totalFull = eligibleCusts.reduce((sum, c) => sum + Math.round(getPackagePrice(c.paket_id) * (rateFull / 100)), 0);
            finalRate = rateFull;
            finalSisa = Math.max(0, totalFull - freshInfo.paidKomisi);
        }

        if (finalRate <= 0 || finalSisa <= 0) {
            closeModal('paymentModal');
            renderAll();
            showToast('Status atau nominal komisi bulanan baru saja berubah. Silakan cek ulang.', true);
            return;
        }

        const tolTag = useToleransi ? ' • Toleransi Tarif Penuh' : '';

        try {
            const trxId = genId('TRX');
            await dbInsert('transaksi', {
                id: trxId,
                tanggal: getWIBDateISO(),
                jenis: 'Pengeluaran',
                kategori: 'Komisi Bulanan Mitra',
                nominal: finalSisa,
                keterangan: `Komisi Bulanan ${adm.nama_lengkap} Periode ${curPeriod} (${freshInfo.eligibleCount} Client × ${finalRate}% • Baru ${freshInfo.newThisMonth}/${freshInfo.targetBaru}${tolTag}) [KOMISI:${adm.id}:${periodCode}]`,
                admin_id: state.user.id
            });

            await logAudit('KOMISI_BULANAN', 'TRANSAKSI', `Cairkan komisi bulanan ${adm.nama_lengkap} (${curPeriod}) ${formatRupiah(finalSisa)}${tolTag}`, {
                ops: [{ action: 'delete', table: 'transaksi', id: trxId }]
            });

            closeModal('paymentModal');
            await reloadSupabaseTables(['transaksi']);
            renderAll();
            showToast(`Komisi bulanan ${adm.nama_lengkap} sebesar ${formatRupiah(finalSisa)}${tolTag} berhasil dicairkan!`);
        } catch (e) {
            console.error('confirmCairkanKomisiAdmin Error:', e);
            showToast('Gagal mencairkan komisi bulanan: ' + (e.message || e), true);
        }
    });
}

async function cairkanFeeMarketing(prospekId) {
    if (!isSuper()) return;
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) { renderAll(); showToast('Data prospek tidak ditemukan.', true); return; }
    if (isNoFeeRole(p.marketing_id) || Number(p.fee_marketing || 0) <= 0) {
        showToast('Fee PSB tidak berlaku untuk Superadmin / Admin Utama!', true);
        return;
    }
    if (p.status_fee !== 'Belum Cair') {
        renderAll();
        showToast(`Fee Mitra / Agen "${p.nama_calon}" sudah berstatus ${p.status_fee}!`, true);
        return;
    }
    if (!hasProspekCustomerPaidOrRegistered(p)) {
        showToast(`Fee PSB "${p.nama_calon}" belum bisa dicairkan sebelum pelanggan melakukan Registrasi atau Pembayaran!`, true);
        return;
    }

    const salesName = getAdminName(p.marketing_id);
    askConfirm('Cairkan Fee Mitra / Agen', `Cairkan fee ${formatRupiah(p.fee_marketing)} ke ${salesName}?`, async () => {
        if (!(await syncBeforeWrite())) return;
        const freshP = state.prospek.find(x => x.id === prospekId);
        if (!freshP || freshP.status_fee !== 'Belum Cair') {
            renderAll();
            showToast('Fee PSB Mitra ini sudah dicairkan sebelumnya oleh admin lain.', true);
            return;
        }
        if (!hasProspekCustomerPaidOrRegistered(freshP)) {
            renderAll();
            showToast('Fee PSB belum bisa dicairkan sebelum pelanggan melakukan Registrasi atau Pembayaran!', true);
            return;
        }

        const oldPSnap = { ...freshP };
        try {
            const trxId = genId('TRX');
            await dbInsert('transaksi', {
                id: trxId,
                tanggal: getWIBDateISO(),
                jenis: 'Pengeluaran',
                kategori: 'Fee PSB Mitra',
                nominal: Number(freshP.fee_marketing || 0),
                keterangan: `Fee PSB ${salesName} - Pelanggan ${freshP.nama_calon}`,
                admin_id: state.user.id
            });
            await dbUpdate('prospek_psb', freshP.id, { status_fee: 'Sudah Cair', transaksi_fee_id: trxId });
            await logAudit('FEE_MARKETING', 'PROSPEK_PSB & TRANSAKSI', `Cairkan fee ${formatRupiah(freshP.fee_marketing)} (${salesName} - ${freshP.nama_calon})`, {
                ops: [
                    { action: 'upsert', table: 'prospek_psb', row: oldPSnap },
                    { action: 'delete', table: 'transaksi', id: trxId }
                ]
            });
            await reloadSupabaseTables(['prospek_psb', 'transaksi']);
            renderAll();
            showToast('Fee PSB Mitra dicairkan & tercatat di pembukuan!');
        } catch (e) {
            console.error('cairkanFeeMarketing Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal mencairkan fee PSB.');
        }
    });
}

async function hapusProspek(id) {
    if (!isSuper()) return;
    const p = state.prospek.find(x => x.id === id);
    if (!p) { renderAll(); showToast('Data prospek sudah dihapus sebelumnya.', true); return; }

    askConfirm(
        'Hapus Data Mitra / Agen (Sinkron Penuh)',
        `Hapus prospek "${p.nama_calon}"? Jika sudah terpasang / ada biaya pasang / komisi provider / fee sudah cair, data Pelanggan terkait, Riwayat Bayarnya, serta catatan Pembukuan (Komisi PSB, Fee PSB Mitra & Tagihan) juga akan OTOMATIS terhapus.`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshP = state.prospek.find(x => x.id === id);
            if (!freshP) { renderAll(); return; }

            const oldPSnap = { ...freshP };
            const oldCustSnap = freshP.pelanggan_id ? (stateIndex.customers?.get(freshP.pelanggan_id) || state.customers.find(c => c.id === freshP.pelanggan_id)) : null;
            const bpTrxId = `TRX-BP-${freshP.id}`;
            const oldBpTrx = stateIndex.transactions?.get(bpTrxId) || state.transactions.find(t => t.id === bpTrxId) || null;
            let oldFeeTrx = freshP.transaksi_fee_id ? (stateIndex.transactions?.get(freshP.transaksi_fee_id) || state.transactions.find(t => t.id === freshP.transaksi_fee_id)) : null;
            if (!oldFeeTrx && freshP.status_fee === 'Sudah Cair') {
                oldFeeTrx = state.transactions.find(t =>
                    (t.kategori === 'Fee PSB Mitra' || t.kategori === 'Fee PSB Marketing') &&
                    String(t.keterangan || '').toLowerCase().includes(freshP.nama_calon.toLowerCase())
                ) || null;
            }
            const oldProvKomTrx = freshP.transaksi_komisi_provider_id
                ? (stateIndex.transactions?.get(freshP.transaksi_komisi_provider_id) || state.transactions.find(t => t.id === freshP.transaksi_komisi_provider_id))
                : null;

            const oldCustPays = freshP.pelanggan_id ? getCustomerPayments(freshP.pelanggan_id) : [];
            const linkedPayTrxIds = Array.from(new Set([
                ...oldCustPays.map(pay => pay.transaksi_id).filter(Boolean),
                ...oldCustPays.map(pay => `TRX-SK-${pay.id}`).filter(tid => stateIndex.transactions ? stateIndex.transactions.has(tid) : state.transactions.some(t => t.id === tid))
            ]));
            const oldPayTrxs = linkedPayTrxIds
                .map(tid => stateIndex.transactions?.get(tid) || state.transactions.find(t => t.id === tid))
                .filter(Boolean);

            try {
                if (oldBpTrx) await dbDelete('transaksi', oldBpTrx.id);
                if (oldFeeTrx) {
                    const remainingFeeProspeks = state.prospek.filter(x => x.id !== freshP.id && x.transaksi_fee_id === oldFeeTrx.id);
                    const remainingFeeNominal = Math.max(0, Number(oldFeeTrx.nominal || 0) - Number(freshP.fee_marketing || 0));
                    if (remainingFeeProspeks.length > 0 && remainingFeeNominal > 0) {
                        const remNames = remainingFeeProspeks.map(x => x.nama_calon).join(', ');
                        const salesName = getAdminName(remainingFeeProspeks[0].marketing_id);
                        await dbUpdate('transaksi', oldFeeTrx.id, {
                            nominal: remainingFeeNominal,
                            keterangan: `Fee PSB ${salesName} (${remainingFeeProspeks.length} PSB: ${remNames})`
                        });
                    } else {
                        await dbDelete('transaksi', oldFeeTrx.id);
                    }
                }
                if (oldProvKomTrx) {
                    const remainingProvProspeks = state.prospek.filter(x => x.id !== freshP.id && x.transaksi_komisi_provider_id === oldProvKomTrx.id);
                    const remainingProvNominal = Math.max(0, Number(oldProvKomTrx.nominal || 0) - Number(freshP.komisi_provider || 0));
                    if (remainingProvProspeks.length > 0 && remainingProvNominal > 0) {
                        const remNames = remainingProvProspeks.map(x => x.nama_calon).join(', ');
                        const provName = getProviderName(remainingProvProspeks[0].provider_id);
                        await dbUpdate('transaksi', oldProvKomTrx.id, {
                            nominal: remainingProvNominal,
                            keterangan: `Pemasukan Komisi PSB Provider ${provName} (${remainingProvProspeks.length} PSB: ${remNames})`
                        });
                    } else {
                        await dbDelete('transaksi', oldProvKomTrx.id);
                    }
                }

                await dbDelete('prospek_psb', freshP.id);

                if (freshP.pelanggan_id) {
                    if (linkedPayTrxIds.length > 0) {
                        const { error } = await supabaseClient.from('transaksi').delete().in('id', linkedPayTrxIds);
                        if (error) throw error;
                    }
                    await dbDelete('pelanggan', freshP.pelanggan_id);
                }

                // Tunda hapus foto di Storage sampai entry Undo keluar dari antrean agar Undo tidak menghasilkan link foto rusak
                const deferredPhotoDeletes = [];
                if (freshP.foto_rumah) deferredPhotoDeletes.push(freshP.foto_rumah);
                if (oldCustSnap?.foto_rumah) deferredPhotoDeletes.push(oldCustSnap.foto_rumah);

                await reloadSupabaseTables(['prospek_psb', 'pelanggan', 'riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
                await reconcileAllAdminBalancesInDB(false);

                const undoOps = [];
                if (oldCustSnap) undoOps.push({ action: 'upsert', table: 'pelanggan', row: { ...oldCustSnap } });
                if (oldBpTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldBpTrx } });
                if (oldFeeTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldFeeTrx } });
                if (oldProvKomTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldProvKomTrx } });
                oldPayTrxs.forEach(t => undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...t } }));
                oldCustPays.forEach(pay => undoOps.push({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: { ...pay } }));
                undoOps.push({ action: 'upsert', table: 'prospek_psb', row: oldPSnap });

                await logAudit('HAPUS_MARKETING', 'PROSPEK & PELANGGAN & TRANSAKSI', `Hapus data mitra / agen ${freshP.nama_calon} beserta relasinya`, {
                    ops: undoOps,
                    reconcileBalances: true,
                    deferredPhotoDeletes
                });

                renderAll();
                showToast('Data mitra / agen, pelanggan & pembukuan terkait berhasil dihapus!');
            } catch (e) {
                console.error('hapusProspek Error:', e);
                if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menghapus data prospek PSB.');
            }
        }
    );
}