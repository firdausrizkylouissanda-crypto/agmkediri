// ============================================================
// MODUL PEMBUKUAN, RIWAYAT SETOR KANTOR, RIWAYAT BAYAR & E-INVOICE SETOR
// File: modules/transaksi.js
// ============================================================

let activeTrxSub = 'kas';

function syncMonthFilterSelect(selectId, dateValues = []) {
    const sel = document.getElementById(selectId);
    if (!sel) return getCurrentYearMonthWIB();

    const curYm = getCurrentYearMonthWIB();
    const prevVal = sel.dataset.inited === '1' ? (sel.value || curYm) : curYm;

    const ymSet = new Set([curYm]);
    dateValues.forEach(d => {
        const ym = String(d || '').slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(ym)) ymSet.add(ym);
    });

    const sortedYms = Array.from(ymSet).sort((a, b) => b.localeCompare(a));
    sel.innerHTML = sortedYms.map(ym => {
        const [y, m] = ym.split('-');
        const mName = MONTHS_FULL[Number(m) - 1] || m;
        return `<option value="${ym}">${mName} ${y}</option>`;
    }).join('') + '<option value="ALL">Semua Bulan</option>';

    sel.value = (prevVal === 'ALL' || ymSet.has(prevVal)) ? prevVal : curYm;
    sel.dataset.inited = '1';
    return sel.value;
}

function switchTrxSub(sub) {
    activeTrxSub = sub || 'kas';

    ['kas', 'gaji', 'setor', 'riwayat_bayar'].forEach(key => {
        const panel = document.getElementById(`trxPanel-${key}`);
        const btn = document.getElementById(`trxSub-${key}`);
        const isActive = key === activeTrxSub;

        if (panel) panel.classList.toggle('hidden', !isActive);
        if (btn) {
            btn.className = isActive
                ? 'py-2 px-2 rounded-lg gold-gradient text-slate-950 font-extrabold shadow'
                : 'py-2 px-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500';
        }
    });

    if (activeTrxSub === 'kas') renderTransaksi();
    else if (activeTrxSub === 'gaji') renderGajiKomisiTab();
    else if (activeTrxSub === 'setor') renderSetorHistory();
    else if (activeTrxSub === 'riwayat_bayar') renderRiwayatBayarTab();

    const subBar = document.getElementById('trxSub-kas')?.parentElement;
    if (subBar && typeof window !== 'undefined') {
        const targetY = Math.max(0, subBar.getBoundingClientRect().top + window.scrollY - 68);
        if (window.scrollY > targetY + 10) {
            window.scrollTo({ top: targetY, behavior: 'smooth' });
        }
    }
}

// ================= SUB-TAB 1: ARUS KAS =================
function toggleTrxQuickType(jenis) {
    const tEl = document.getElementById('trxTypeFilter');
    const cEl = document.getElementById('trxCatFilter');
    if (tEl) {
        tEl.value = (tEl.value === jenis && jenis !== 'ALL') ? 'ALL' : jenis;
    }
    if (typeof syncTrxFilterCategories === 'function') syncTrxFilterCategories();
    if (cEl && cEl.value !== 'ALL' && ![...cEl.options].some(o => o.value === cEl.value)) {
        cEl.value = 'ALL';
    }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_kas');
    renderTransaksi();
}

function toggleTrxQuickCategory(jenis, kat) {
    const tEl = document.getElementById('trxTypeFilter');
    const cEl = document.getElementById('trxCatFilter');
    const isSame = tEl?.value === jenis && cEl?.value === kat;
    if (isSame) {
        if (tEl) tEl.value = 'ALL';
        if (typeof syncTrxFilterCategories === 'function') syncTrxFilterCategories();
        if (cEl) cEl.value = 'ALL';
    } else {
        if (tEl) tEl.value = jenis;
        if (typeof syncTrxFilterCategories === 'function') syncTrxFilterCategories();
        if (cEl) {
            if (![...cEl.options].some(o => o.value === kat)) {
                const opt = document.createElement('option');
                opt.value = kat;
                opt.textContent = `${kat} (${jenis})`;
                cEl.appendChild(opt);
            }
            cEl.value = kat;
        }
    }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_kas');
    renderTransaksi();
}

function jumpToUnsettledPayments(ym = '') {
    switchTrxSub('riwayat_bayar');
    const mEl = document.getElementById('rbMonthFilter');
    if (mEl && ym && [...mEl.options].some(o => o.value === ym)) {
        mEl.value = ym;
    }
    const stEl = document.getElementById('rbStatusFilter');
    if (stEl) stEl.value = 'BELUM';
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_rb');
    renderRiwayatBayarTab();
}

function resetTrxFilters() {
    ['trxSearch', 'trxSearchDesktop', 'trxDateFrom', 'trxDateTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    const aEl = document.getElementById('trxAdminFilter');
    if (aEl && !isCollector()) aEl.value = 'ALL';
    const tEl = document.getElementById('trxTypeFilter');
    if (tEl) tEl.value = 'ALL';
    syncTrxFilterCategories();
    const cEl = document.getElementById('trxCatFilter');
    if (cEl) cEl.value = 'ALL';
    const mEl = document.getElementById('trxMonthFilter');
    if (mEl) { mEl.dataset.inited = '1'; mEl.value = getCurrentYearMonthWIB(); }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_kas');
    renderTransaksi();
    showToast('Filter Pembukuan direset.');
}

function renderTransaksi() {
    if (!state.user || isMarketing()) return;
    if (typeof renderExecutiveAnalytics === 'function') renderExecutiveAnalytics();

    if (activeTrxSub === 'gaji') {
        renderGajiKomisiTab();
        return;
    }
    if (activeTrxSub === 'setor') {
        renderSetorHistory();
        return;
    }
    if (activeTrxSub === 'riwayat_bayar') {
        renderRiwayatBayarTab();
        return;
    }

    const mF = syncMonthFilterSelect('trxMonthFilter', state.transactions.map(t => t.tanggal));
    const q = (document.getElementById('trxSearch')?.value || '').toLowerCase();
    const admF = isCollector() ? state.user.id : (document.getElementById('trxAdminFilter')?.value || 'ALL');
    const tF = document.getElementById('trxTypeFilter')?.value || 'ALL';
    const catF = document.getElementById('trxCatFilter')?.value || 'ALL';
    const dFrom = document.getElementById('trxDateFrom')?.value || '';
    const dTo = document.getElementById('trxDateTo')?.value || '';

    const payByTrxId = new Map();
    state.payments.forEach(p => {
        if (p.transaksi_id) payByTrxId.set(p.transaksi_id, p);
    });

    // Scope dasar (role, periode/tanggal, admin, pencarian) sebelum potong jenis/kategori
    const baseList = state.transactions.filter(t => {
        if (isCollector()) {
            // Admin wilayah melihat pembukuannya sendiri (Pemasukan tagihan + Pengeluaran Setor Kantor)
            if (t.admin_id !== state.user.id) return false;
        } else {
            // Pembukuan Superadmin / Admin Utama:
            // 1. Pengeluaran kategori "Setor Kantor" milik admin tidak masuk pengeluaran Superadmin
            const isSetorKantorOut = t.jenis === 'Pengeluaran' && String(t.kategori || '').toLowerCase() === 'setor kantor';
            if (isSetorKantorOut) return false;

            // 2. Tagihan WiFi yang statusnya masih "Belum Setor Kantor" belum masuk ke pembukuan Superadmin
            const linkedPay = payByTrxId.get(t.id);
            if (linkedPay && !isPaymentSettledStatus(linkedPay.status_setor)) return false;

            if (admF !== 'ALL' && t.admin_id !== admF) return false;
        }

        if (mF !== 'ALL' && !dFrom && !dTo && String(t.tanggal || '').slice(0, 7) !== mF) return false;
        if (dFrom && t.tanggal < dFrom) return false;
        if (dTo && t.tanggal > dTo) return false;
        if (q) {
            const admName = getAdminName(t.admin_id).toLowerCase();
            if (!((t.keterangan || '').toLowerCase().includes(q) || (t.kategori || '').toLowerCase().includes(q) || admName.includes(q))) return false;
        }
        return true;
    });

    const list = baseList.filter(t => {
        if (tF !== 'ALL' && t.jenis !== tF) return false;
        if (catF !== 'ALL' && t.kategori !== catF) return false;
        return true;
    });

    filteredExportData.transactions = list;

    const sumIn = list.filter(t => t.jenis === 'Pemasukan').reduce((s, t) => s + Number(t.nominal), 0);
    const sumOut = list.filter(t => t.jenis === 'Pengeluaran').reduce((s, t) => s + Number(t.nominal), 0);

    // Label dinamis untuk kartu ke-3 agar tidak rancu antara kas 1 bulan vs total akumulasi semua bulan
    let netCardLabel = 'Total Uang Ready (Semua)';
    if (dFrom || dTo) {
        netCardLabel = 'Kas Bersih (Rentang Tgl)';
    } else if (mF !== 'ALL') {
        const [yy, mm] = String(mF).split('-');
        const mShort = MONTHS_SHORT[Number(mm) - 1] || mm;
        netCardLabel = `Kas Bersih ${mShort} ${yy}`;
    }

    document.getElementById('trxSumIn').textContent = formatStatRupiah(sumIn, 'trx_in');
    document.getElementById('trxSumOut').textContent = formatStatRupiah(sumOut, 'trx_out');
    document.getElementById('trxSumNet').textContent = formatStatRupiah(sumIn - sumOut, 'trx_net');
    const syncStaticEye = (btnId, cardId, titleId, titleText) => {
        const el = document.getElementById(btnId);
        if (el) el.innerHTML = renderCardEyeBtn(cardId);
        const tEl = document.getElementById(titleId);
        if (tEl) tEl.textContent = formatStatTitle(titleText, cardId);
    };
    syncStaticEye('eyeSlot-trx_in', 'trx_in', 'title-trx_in', 'Total Pemasukan');
    syncStaticEye('eyeSlot-trx_out', 'trx_out', 'title-trx_out', 'Total Pengeluaran');
    syncStaticEye('eyeSlot-trx_net', 'trx_net', 'title-trx_net', netCardLabel);

    // Highlight kartu yang sedang aktif memfilter jenis
    const setCardRing = (elId, active) => {
        const el = document.getElementById(elId);
        if (!el) return;
        el.classList.toggle('ring-2', active);
        el.classList.toggle('ring-amber-400', active);
        el.classList.toggle('opacity-85', !active);
    };
    setCardRing('trxCard-in', tF === 'Pemasukan');
    setCardRing('trxCard-out', tF === 'Pengeluaran');
    setCardRing('trxCard-net', tF === 'ALL' && catF === 'ALL');

    // Info uang belum disetor admin untuk Superadmin / Admin Utama
    const netSubEl = document.getElementById('trxSumNetSub');
    if (netSubEl) {
        if (!isCollector()) {
            const unsettledNom = (state.payments || []).filter(p => {
                if (Number(p.nominal || 0) <= 0) return false;
                if (String(p.status_setor || '').toLowerCase().includes('gratis')) return false;
                if (isPaymentSettledStatus(p.status_setor)) return false;
                if (admF !== 'ALL' && resolvePaymentHolderAdminId(p) !== admF) return false;
                if (mF !== 'ALL' && !dFrom && !dTo && String(p.tanggal_bayar || '').slice(0, 7) !== mF) return false;
                if (dFrom && (!p.tanggal_bayar || p.tanggal_bayar < dFrom)) return false;
                if (dTo && (!p.tanggal_bayar || p.tanggal_bayar > dTo)) return false;
                return true;
            }).reduce((s, p) => s + Number(p.nominal || 0), 0);

            if (unsettledNom > 0) {
                netSubEl.innerHTML = `<button type="button" onclick="event.stopPropagation(); jumpToUnsettledPayments('${escapeHtml(mF)}')" class="text-purple-500 hover:underline font-bold cursor-pointer"><i class="fa-solid fa-clock mr-1"></i>Belum setor admin: ${formatStatRupiah(unsettledNom, 'trx_net')}</button>`;
            } else {
                netSubEl.textContent = `${list.length} transaksi tercatat`;
            }
        } else {
            netSubEl.textContent = `${list.length} transaksi tercatat`;
        }
    }

    // Render bar rekap cepat per kategori (klik untuk filter kategori)
    const catBar = document.getElementById('trxCategorySummaryBar');
    if (catBar) {
        const catMap = new Map();
        baseList.forEach(t => {
            const key = `${t.jenis}|${t.kategori || 'Lainnya'}`;
            const cur = catMap.get(key) || { jenis: t.jenis, kat: t.kategori || 'Lainnya', total: 0, count: 0 };
            cur.total += Number(t.nominal || 0);
            cur.count += 1;
            catMap.set(key, cur);
        });
        const catItems = Array.from(catMap.values()).sort((a, b) => {
            if (a.jenis !== b.jenis) return a.jenis === 'Pemasukan' ? -1 : 1;
            return b.total - a.total;
        });

        if (catItems.length > 0) {
            catBar.classList.remove('hidden');
            catBar.innerHTML = `<span class="text-[10px] uppercase text-slate-400 mr-0.5"><i class="fa-solid fa-tags mr-1"></i>Pos Kas:</span>` +
                catItems.map(it => {
                    const isIn = it.jenis === 'Pemasukan';
                    const isActive = tF === it.jenis && catF === it.kat;
                    const colorCls = isIn
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30';
                    const ringCls = isActive ? 'ring-2 ring-amber-400 shadow' : 'opacity-85 hover:opacity-100';
                    const katJs = String(it.kat || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
                    const nomStr = formatStatRupiah(it.total, isIn ? 'trx_in' : 'trx_out');
                    return `<button type="button" onclick="toggleTrxQuickCategory('${it.jenis}', '${katJs}')" class="px-2 py-0.5 rounded-md border ${colorCls} ${ringCls} transition cursor-pointer inline-flex items-center gap-1" title="Klik untuk memfilter kategori ${escapeHtml(it.kat)} (${it.count} transaksi)"><span>${isIn ? '+' : '-'} ${escapeHtml(it.kat)}:</span><span class="font-extrabold">${nomStr}</span><span class="opacity-75">(${it.count})</span></button>`;
                }).join('');
        } else {
            catBar.classList.add('hidden');
            catBar.innerHTML = '';
        }
    }

    const tbody = document.getElementById('trxTableBody');
    if (!tbody) return;
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center text-slate-400">Tidak ada transaksi kas pada filter ini.</td></tr>`;
        return;
    }

    const filterSig = [mF, admF, q, tF, catF, dFrom, dTo, state.user.id].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('trx_kas', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    tbody.innerHTML = visibleList.map(t => {
        const isIn = t.jenis === 'Pemasukan';
        const admName = getAdminName(t.admin_id);
        const isKfTrx = isKomisiFeePayoutTrx(t);
        const kfMeta = isKfTrx ? resolveKomisiFeeTrxMeta(t) : null;
        const canSeeKfInvoice = isKfTrx && (canViewAllExecutive() || (kfMeta && kfMeta.recipientId === state.user.id));
        const dispKet = isKfTrx ? (kfMeta?.cleanKet || t.keterangan || '-') : (t.keterangan || '-');
        return `
            <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td class="p-2 font-semibold">${formatDateID(t.tanggal)}</td>
                <td class="p-2">
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${isIn ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'}">${t.jenis}</span>
                    <div class="font-bold mt-0.5">${escapeHtml(t.kategori)}</div>
                </td>
                <td class="p-2 text-sm sm:text-[15px] font-extrabold ${isIn ? 'text-emerald-500' : 'text-rose-500'}">${isIn ? '+' : '-'} ${formatRupiah(t.nominal)}</td>
                <td class="p-2 text-slate-500 dark:text-slate-300">
                    <div>${escapeHtml(dispKet)}</div>
                    <div class="text-[10px] text-slate-400 mt-0.5"><i class="fa-solid fa-user-pen mr-1"></i><span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(admName)}</span></div>
                </td>
                <td class="p-2 text-center">
                    ${(isSuper() || canSeeKfInvoice) ? `
                        <div class="flex justify-center gap-1">
                            ${canSeeKfInvoice ? `<button onclick="openKomisiFeeTrxInvoiceModal('${t.id}')" class="p-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-500" title="Lihat &amp; Cetak E-Invoice Komisi / Fee"><i class="fa-solid fa-file-invoice"></i></button>` : ''}
                            ${isSuper() ? `<button onclick="openTransaksiModal('${t.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Transaksi"><i class="fa-solid fa-pen"></i></button>` : ''}
                            ${isSuper() ? `<button onclick="deleteTransaksi('${t.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Transaksi"><i class="fa-solid fa-trash"></i></button>` : ''}
                        </div>
                    ` : '-'}
                </td>
            </tr>
        `;
    }).join('')
        + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('trx_kas', list.length, visibleList.length, 5, 'renderTransaksi') : '')
        + (typeof buildHistoryScopeRowHTML === 'function' ? buildHistoryScopeRowHTML(5) : '');
}

// ================= SUB-TAB 4: KOMISI & FEE MITRA (SUPERADMIN) / JERIH PAYAH (MITRA) =================
function isKomisiFeePayoutTrx(trx) {
    if (!trx || trx.jenis !== 'Pengeluaran') return false;
    const kat = String(trx.kategori || '').toLowerCase().trim();
    return kat === 'fee psb mitra' || kat === 'fee psb marketing'
        || kat === 'komisi bulanan mitra' || kat === 'komisi bulanan marketing';
}

function formatPeriodCodeID(ym) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return String(ym || '-');
    const idx = Number(m[2]) - 1;
    return `${MONTHS_SHORT[idx] || m[2]} ${m[1]}`;
}

function resolveKomisiFeeTrxMeta(trx) {
    const katLow = String(trx?.kategori || '').toLowerCase().trim();
    const isFee = katLow.includes('fee psb');
    const rawKet = String(trx?.keterangan || '');
    const linkedProspeks = isFee && trx?.id
        ? (stateIndex.prospekByFeeTrxId?.get(trx.id) || [])
        : [];

    let recipientId = '';
    let periodCode = String(trx?.tanggal || '').slice(0, 7);

    // 1. Cek tag [KOMISI:ADM-xxx:YYYY-MM]
    const komMatch = rawKet.match(/\[KOMISI:([^:\]]+):(\d{4}-\d{2})\]/);
    if (komMatch) {
        recipientId = komMatch[1];
        periodCode = komMatch[2];
    }
    // 2. Cek prospek terhubung (Fee PSB)
    if (!recipientId && linkedProspeks.length > 0) {
        recipientId = linkedProspeks[0].marketing_id || '';
    }
    // 3. Fallback cocokkan nama mitra dari keterangan
    if (!recipientId && rawKet) {
        const lowKet = rawKet.toLowerCase();
        const matchedAdm = (state.admins || []).find(a =>
            a.nama_lengkap && lowKet.includes(String(a.nama_lengkap).toLowerCase())
        );
        if (matchedAdm) recipientId = matchedAdm.id;
    }

    const recipientAdm = recipientId
        ? (stateIndex.admins?.get(recipientId) || state.admins.find(a => a.id === recipientId) || null)
        : null;
    const cleanKet = rawKet.replace(/\s*\[KOMISI:[^\]]+\]/g, '').trim() || '-';

    return {
        isFee,
        typeLabel: isFee ? 'Fee PSB Mitra' : 'Komisi Bulanan Mitra',
        recipientId,
        recipientAdm,
        recipientName: recipientAdm?.nama_lengkap || 'Mitra / Agen',
        recipientWilayah: recipientAdm?.wilayah || '-',
        periodCode,
        linkedProspeks,
        cleanKet
    };
}

function computeMitraPeriodSummary(adm, selectedYm = getCurrentPeriodCode()) {
    const periodCode = selectedYm === 'ALL' ? getCurrentPeriodCode() : selectedYm;
    const psbList = (state.prospek || []).filter(p => {
        if (p.marketing_id !== adm.id || p.status_psb !== 'Terpasang') return false;
        if (isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee') return false;
        if (typeof hasProspekCustomerPaidOrRegistered === 'function' && !hasProspekCustomerPaidOrRegistered(p)) return false;
        if (typeof isProspekCustomerPutus === 'function' && isProspekCustomerPutus(p)) return false;
        if (selectedYm !== 'ALL') {
            const instDate = getProspekInstallDateISO(p);
            if (String(instDate || '').slice(0, 7) !== selectedYm) return false;
        }
        return true;
    }).sort((a, b) => {
        const dA = getProspekInstallDateISO(a);
        const dB = getProspekInstallDateISO(b);
        if (dA !== dB) return dA.localeCompare(dB);
        return String(a.created_at || a.id || '').localeCompare(String(b.created_at || b.id || ''));
    });

    const feeFreelance = psbList.reduce((s, p) => s + Number(p.fee_marketing || 0), 0);
    const komInfo = getAdminKomisiInfo(adm, periodCode);
    const flEval = typeof evaluateFreelancePsbTarget === 'function'
        ? evaluateFreelancePsbTarget(psbList.length, feeFreelance, {
            psbList,
            targetKomisiBulanan: komInfo.targetBaru
        })
        : { targetFreelance: Math.min(12, komInfo.targetBaru * 3), kaliTargetFreelance: 3, maxTargetPsbFreelance: 12, withinTargetCount: psbList.length, isTargetTembus: false, overTargetCount: 0, bonusOverTarget: 0, komisiPasangFinal: feeFreelance, mode: 'FREELANCE' };
    const churnInfo = typeof getAdminEarlyChurnInfo === 'function'
        ? getAdminEarlyChurnInfo(adm, periodCode)
        : { earlyChurnCount: 0, batasBulan: 6 };

    const komisiPasang = flEval.komisiPasangFinal;
    const psbCair = psbList.reduce((s, p, idx) => {
        if (p.status_fee !== 'Sudah Cair') return s;
        const isOver = idx >= (flEval.targetFreelance || 12);
        const effFee = (isOver && typeof computePsbOverTargetFee === 'function')
            ? Math.max(Number(p.fee_marketing || 0), computePsbOverTargetFee(p.marketing_id, p.paket_id, p.biaya_pasang || 0).totalFee)
            : Number(p.fee_marketing || 0);
        return s + effFee;
    }, 0);
    const psbBelum = Math.max(0, komisiPasang - psbCair);
    const komisiBulanan = Number(komInfo.totalKomisi || 0);
    const totalHasil = komisiPasang + komisiBulanan;

    return {
        adm, selectedYm, periodCode, churnInfo, flEval, psbList,
        psbCount: psbList.length, feeFreelance, komisiPasang, psbCair, psbBelum,
        komInfo, komisiBulanan, totalHasil
    };
}

function renderGajiKomisiTab() {
    if (!state.user || isMarketing()) return;

    const isExec = canViewAllExecutive();
    const sectionTitle = isExec ? 'Komisi & Fee Mitra' : 'Jerih Payah';
    const titleEl = document.getElementById('gajiSectionTitle');
    if (titleEl) titleEl.textContent = sectionTitle;
    const subEl = document.getElementById('gajiSectionSub');
    if (subEl) {
        subEl.textContent = isExec
            ? 'Rekap Komisi Pasang (Fee PSB), Bonus Over-Target & Komisi Bulanan seluruh mitra'
            : 'Rincian Komisi Pasang (Fee PSB), Bonus Over-Target & Komisi Bulanan Anda';
    }
    const cfgBtn = document.getElementById('btnGajiMasterConfig');
    if (cfgBtn) cfgBtn.classList.toggle('hidden', !isSuper());

    const dateSamples = [
        ...(state.prospek || []).map(p => getProspekInstallDateISO(p)),
        ...(state.payments || []).map(p => p.tanggal_bayar),
        ...(state.transactions || []).filter(isKomisiFeePayoutTrx).map(t => t.tanggal)
    ];
    const selectedYm = syncMonthFilterSelect('gajiMonthFilter', dateSamples);
    const periodCode = selectedYm === 'ALL' ? getCurrentPeriodCode() : selectedYm;

    const admSel = document.getElementById('gajiAdminFilter');
    const eligibleAdmins = (state.admins || []).filter(a => !isNoFeeRole(a.id));
    if (admSel) {
        admSel.style.display = isCollector() ? 'none' : 'inline-block';
        if (!isCollector()) {
            const prevAdm = admSel.value || 'ALL';
            admSel.innerHTML = '<option value="ALL">Semua Mitra / Agen</option>' +
                eligibleAdmins.map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)} (${escapeHtml(a.wilayah || a.role)})</option>`).join('');
            admSel.value = eligibleAdmins.some(a => a.id === prevAdm) ? prevAdm : 'ALL';
        }
    }

    const admFilter = isCollector() ? state.user.id : (admSel?.value || 'ALL');
    const targetAdmins = isCollector()
        ? [stateIndex.admins.get(state.user.id) || state.user]
        : eligibleAdmins.filter(a => admFilter === 'ALL' || a.id === admFilter);

    const payoutCountMap = new Map();
    (state.transactions || []).forEach(t => {
        if (!isKomisiFeePayoutTrx(t)) return;
        const m = resolveKomisiFeeTrxMeta(t);
        if (m.recipientId) payoutCountMap.set(m.recipientId, (payoutCountMap.get(m.recipientId) || 0) + 1);
    });

    const rowsData = targetAdmins.map(adm => computeMitraPeriodSummary(adm, selectedYm));

    const sumKomisiPasang = rowsData.reduce((s, r) => s + r.komisiPasang, 0);
    const sumKomisiBulanan = rowsData.reduce((s, r) => s + r.komisiBulanan, 0);
    const sumTotal = rowsData.reduce((s, r) => s + r.totalHasil, 0);
    const totalPsbAll = rowsData.reduce((s, r) => s + r.psbCount, 0);

    // Simpan hasil rekap untuk Export Excel sub-tab Komisi & Fee Mitra
    if (typeof filteredExportData !== 'undefined') {
        filteredExportData.gaji = rowsData.map(r => ({
            periode: periodCode,
            nama: r.adm.nama_lengkap || '-',
            role: r.adm.role || '-',
            wilayah: r.adm.wilayah || '-',
            psbCount: r.psbCount,
            targetFreelance: r.flEval.targetFreelance || 12,
            overTargetCount: r.flEval.overTargetCount || 0,
            komisiPasang: r.komisiPasang,
            feePsbCair: r.psbCair,
            feePsbBelum: r.psbBelum,
            komisiBulanan: r.komisiBulanan,
            komisiRate: r.komInfo.appliedRate,
            eligibleCount: r.komInfo.eligibleCount,
            komisiSudahCair: Number(r.komInfo.paidKomisi || 0),
            totalHasil: r.totalHasil
        }));
    }

    const isCurPeriod = periodCode === getCurrentPeriodCode();
    const kCfg = typeof getKomisiConfig === 'function' ? getKomisiConfig() : DEFAULT_KOMISI_CONFIG;
    const rateFull = Math.max(0, Number(kCfg.persenKomisiBulananPenuh ?? 5));

    const cardsBox = document.getElementById('gajiSummaryCards');
    if (cardsBox) {
        const cards = [
            { cid: 'gaji_pasang', l: 'Komisi Pasang (PSB)', v: formatStatRupiah(sumKomisiPasang, 'gaji_pasang'), sub: `${totalPsbAll} PSB Terpasang • ${rowsData.length} Mitra`, dot: '#cba85c', tint: 'kpi-tint-amber' },
            { cid: 'gaji_bulanan', l: 'Komisi Bulanan', v: formatStatRupiah(sumKomisiBulanan, 'gaji_bulanan'), sub: `Periode ${periodCode}`, dot: '#10b981', tint: 'kpi-tint-emerald' },
            { cid: 'gaji_total', l: `Total ${sectionTitle}`, v: formatStatRupiah(sumTotal, 'gaji_total'), sub: 'Komisi Pasang (PSB) + Bulanan', dot: '#a855f7', tint: 'kpi-tint-purple' }
        ];
        cardsBox.innerHTML = cards.map(x => `
            <div class="kpi-card ${x.tint}">
                <div class="kpi-head">
                    <span class="kpi-label-wrap"><span class="kpi-dot" style="background:${x.dot};"></span><span class="kpi-label">${formatStatTitle(x.l, x.cid)}</span></span>
                    ${renderCardEyeBtn(x.cid)}
                </div>
                <div class="kpi-val truncate">${x.v}</div>
                <div class="kpi-sub">${formatStatValue(x.sub, x.cid, '••••')}</div>
            </div>
        `).join('');
    }

    const tbody = document.getElementById('gajiTableBody');
    if (tbody) {
        if (!rowsData.length) {
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">Belum ada data mitra / agen wilayah.</td></tr>`;
        } else {
            tbody.innerHTML = rowsData.map(r => {
                const kBadge = r.komInfo.isChurnForfeited
                    ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">Tarif Dasar ${r.komInfo.appliedRate}% (Putus &lt;${r.churnInfo.batasBulan} Bln • Butuh ${r.komInfo.syaratGantiFreelance} Baru)</span>`
                    : r.komInfo.isFrozen
                    ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[10px] font-bold">Beku (0 Baru ${r.komInfo.zeroStreak} Bln)</span>`
                    : r.komInfo.rateStatus === 'PENUH'
                    ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">Penuh (${r.komInfo.appliedRate}%)</span>`
                    : `<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-bold">Belum Target (${r.komInfo.appliedRate}%)</span>`;

                const canPayoutFee = isSuper() && r.psbBelum > 0;
                const sisaKomisi = Number(r.komInfo.sisaKomisi || 0);
                const paidKomisi = Number(r.komInfo.paidKomisi || 0);
                const canOfferTol = isRealSuper() && isCurPeriod && r.komInfo.appliedRate < rateFull && r.komInfo.eligibleCount > 0 && sisaKomisi <= 0 && paidKomisi === 0;
                const canPayoutKomisi = isSuper() && isCurPeriod && (sisaKomisi > 0 || canOfferTol);
                const histCnt = payoutCountMap.get(r.adm.id) || 0;

                return `
                <tr onclick="openMitraPayoutHistoryModal('${r.adm.id}')" class="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition" title="Klik baris untuk membuka riwayat pencairan Komisi &amp; Fee">
                    <td class="p-2.5">
                        <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(r.adm.nama_lengkap)}</div>
                        <div class="text-[10px] text-slate-400 uppercase">${escapeHtml(r.adm.role)} • ${escapeHtml(r.adm.wilayah || '-')}${histCnt > 0 ? ` • ${histCnt}x cair` : ''}</div>
                        <div class="mt-0.5 flex flex-wrap items-center gap-1">
                            <span class="px-1.5 py-0.5 rounded bg-slate-500/15 text-slate-400 text-[10px] font-bold">Mitra Freelance</span>
                            ${r.flEval.overTargetCount > 0 ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">+${r.flEval.overTargetCount} Over-Target</span>` : ''}
                        </div>
                    </td>
                    <td class="p-2.5">
                        <div class="font-extrabold text-amber-500">${formatRupiah(r.komisiPasang)}</div>
                        <div class="text-[10px] text-slate-400">
                            ${r.psbCount} PSB (Target ${r.flEval.targetFreelance || 12} • ${r.flEval.kaliTargetFreelance || 3}× Bln)${r.flEval.overTargetCount > 0 ? ` • <b class="text-emerald-500">+${r.flEval.overTargetCount} Over-Target</b>` : ''} • Cair ${formatRupiah(r.psbCair)}${r.psbBelum > 0 ? ` • Sisa ${formatRupiah(r.psbBelum)}` : ''}
                        </div>
                        ${canPayoutFee ? `
                            <div class="mt-1.5" onclick="event.stopPropagation()">
                                <button onclick="cairkanFeeAdmin('${r.adm.id}')" class="btn-tbl-compact px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-600 dark:text-amber-300 font-bold text-[10px]" title="Buka modal pencairan Fee PSB">
                                    <i class="fa-solid fa-hand-holding-dollar mr-1"></i> Cairkan Fee PSB
                                </button>
                            </div>
                        ` : ''}
                    </td>
                    <td class="p-2.5">
                        <div class="font-extrabold text-emerald-500">${formatRupiah(r.komisiBulanan)}</div>
                        <div class="text-[10px] text-slate-400">${r.komInfo.eligibleCount} Client • Baru ${r.komInfo.newThisMonth}/${r.komInfo.targetBaru}</div>
                        <div class="mt-0.5 flex flex-wrap items-center gap-1">
                            ${kBadge}
                            ${paidKomisi > 0 && sisaKomisi <= 0 ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-bold"><i class="fa-solid fa-check-double mr-0.5"></i>Sudah Cair</span>` : ''}
                        </div>
                        ${canPayoutKomisi ? `
                            <div class="mt-1.5" onclick="event.stopPropagation()">
                                <button onclick="cairkanKomisiAdmin('${r.adm.id}')" class="btn-tbl-compact px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-bold text-[10px] shadow" title="Cairkan Komisi Bulanan periode berjalan">
                                    <i class="fa-solid fa-coins mr-1"></i> ${sisaKomisi > 0 ? `Cairkan ${formatRupiah(sisaKomisi)}` : 'Cairkan (Toleransi)'}
                                </button>
                            </div>
                        ` : ''}
                    </td>
                    <td class="p-2.5">
                        <div class="font-black text-sm sm:text-base text-purple-500">${formatRupiah(r.totalHasil)}</div>
                        <div class="mt-1.5" onclick="event.stopPropagation()">
                            <button type="button" onclick="openMitraRekapInvoiceModal('${r.adm.id}', '${escapeHtml(selectedYm)}')" class="btn-tbl-compact px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] shadow inline-flex items-center gap-1" title="Lihat &amp; Cetak E-Invoice Rekap Komisi &amp; Fee">
                                <i class="fa-solid fa-file-invoice"></i> Invoice
                            </button>
                        </div>
                    </td>
                </tr>`;
            }).join('');
        }
    }

    renderKomisiFeeHistory();
}

let _gajiHistCollapsed = true;

function _applyKomisiFeeHistoryCollapseUI() {
    const body = document.getElementById('gajiHistBodyWrap');
    const btn = document.getElementById('btnToggleGajiHist');
    if (body) body.classList.toggle('hidden', _gajiHistCollapsed);
    if (btn) {
        btn.innerHTML = _gajiHistCollapsed
            ? '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>'
            : '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>';
    }
}

function syncKomisiFeeHistoryCollapseFromUser() {
    _gajiHistCollapsed = typeof getUserTogglePref === 'function'
        ? getUserTogglePref('panel_gajiHist', true)
        : true;
    _applyKomisiFeeHistoryCollapseUI();
}

function toggleKomisiFeeHistoryPanel() {
    _gajiHistCollapsed = !_gajiHistCollapsed;
    if (typeof setUserTogglePref === 'function') setUserTogglePref('panel_gajiHist', _gajiHistCollapsed);
    _applyKomisiFeeHistoryCollapseUI();
}

function renderKomisiFeeHistory() {
    if (!state.user || isMarketing()) return;
    const tbody = document.getElementById('gajiHistTableBody');
    if (!tbody) return;

    const selectedYm = document.getElementById('gajiMonthFilter')?.value || getCurrentPeriodCode();
    const admFilter = isCollector() ? state.user.id : (document.getElementById('gajiAdminFilter')?.value || 'ALL');
    const typeFilter = document.getElementById('gajiHistTypeFilter')?.value || 'ALL';
    const q = (document.getElementById('gajiHistSearch')?.value || '').trim().toLowerCase();

    const list = (state.transactions || [])
        .filter(isKomisiFeePayoutTrx)
        .map(t => ({ trx: t, meta: resolveKomisiFeeTrxMeta(t) }))
        .filter(({ trx, meta }) => {
            if (admFilter !== 'ALL' && meta.recipientId !== admFilter) return false;
            if (selectedYm !== 'ALL') {
                const trxYm = String(trx.tanggal || '').slice(0, 7);
                if (trxYm !== selectedYm && meta.periodCode !== selectedYm) return false;
            }
            if (typeFilter === 'FEE' && !meta.isFee) return false;
            if (typeFilter === 'KOMISI' && meta.isFee) return false;
            if (q) {
                const prospNames = meta.linkedProspeks.map(p => p.nama_calon || '').join(' ');
                const hay = `${meta.recipientName} ${meta.typeLabel} ${meta.cleanKet} ${prospNames}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        })
        .sort((a, b) => {
            const dCmp = String(b.trx.tanggal || '').localeCompare(String(a.trx.tanggal || ''));
            if (dCmp !== 0) return dCmp;
            return String(b.trx.created_at || b.trx.id || '').localeCompare(String(a.trx.created_at || a.trx.id || ''));
        });

    const totalNom = list.reduce((s, x) => s + Number(x.trx.nominal || 0), 0);
    const sumEl = document.getElementById('gajiHistSummary');
    if (sumEl) {
        sumEl.textContent = list.length
            ? `${list.length} transaksi pencairan • Total ${formatRupiah(totalNom)} • Klik baris untuk riwayat lengkap`
            : 'Belum ada riwayat pencairan komisi & fee pada filter ini';
    }

    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center text-slate-400">Belum ada riwayat pencairan komisi &amp; fee pada filter ini.</td></tr>`;
        return;
    }

    const filterSig = [selectedYm, admFilter, typeFilter, q].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('trx_gaji_hist', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    tbody.innerHTML = visibleList.map(({ trx, meta }) => {
        const badgeCls = meta.isFee
            ? 'bg-amber-500/15 text-amber-500'
            : 'bg-emerald-500/15 text-emerald-500';
        const nomCls = meta.isFee ? 'text-amber-500' : 'text-emerald-500';
        const prospNames = meta.linkedProspeks.length
            ? meta.linkedProspeks.map(p => `${p.nama_calon || '-'} (${formatRupiah(p.fee_marketing || 0)})`).join(', ')
            : '';
        const recorder = getAdminName(trx.admin_id);
        const rowClickAttr = meta.recipientId
            ? `onclick="openMitraPayoutHistoryModal('${meta.recipientId}')" class="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition" title="Klik baris untuk membuka seluruh riwayat pencairan ${escapeHtml(meta.recipientName)}"`
            : `class="hover:bg-slate-50 dark:hover:bg-slate-800/40"`;

        return `
        <tr ${rowClickAttr}>
            <td class="p-2 font-semibold">${formatDateID(trx.tanggal)}</td>
            <td class="p-2">
                <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(meta.recipientName)}</div>
                <div>
                    <span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}">${escapeHtml(meta.typeLabel)}</span>
                </div>
            </td>
            <td class="p-2 text-sm font-extrabold ${nomCls}">${formatRupiah(trx.nominal)}</td>
            <td class="p-2 text-slate-500 dark:text-slate-300">
                <div>${escapeHtml(meta.cleanKet)}</div>
                ${prospNames ? `<div class="mt-0.5 text-[11px] text-sky-600 dark:text-sky-300 font-semibold"><i class="fa-solid fa-users mr-1"></i>${escapeHtml(prospNames)}</div>` : ''}
                <div class="text-[10px] text-slate-400 mt-0.5"><i class="fa-solid fa-user-pen mr-1"></i>Dicatat: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(recorder)}</span></div>
            </td>
            <td class="p-2 text-center" onclick="event.stopPropagation()">
                <button type="button" onclick="openKomisiFeeTrxInvoiceModal('${trx.id}')" class="btn-tbl-compact px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] shadow inline-flex items-center gap-1" title="Lihat &amp; Cetak E-Invoice Bukti Pencairan">
                    <i class="fa-solid fa-file-invoice"></i> Invoice
                </button>
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('trx_gaji_hist', list.length, visibleList.length, 5, 'renderKomisiFeeHistory') : '');
}

async function downloadPrintableInvoicePng(filenameBase = 'E-Invoice-AGM') {
    const box = document.getElementById('printableInvoiceBox');
    if (!box) { showToast('Area E-Invoice tidak ditemukan.', true); return; }
    try {
        showToast('Menyiapkan gambar E-Invoice (.PNG)...');
        if (typeof html2canvas === 'undefined' && typeof _loadExternalScript === 'function') {
            await _loadExternalScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js');
        }
        if (typeof html2canvas === 'undefined') {
            showToast('Library gambar belum siap, gunakan tombol Cetak / PDF.', true);
            return;
        }
        const canvas = await html2canvas(box, {
            scale: 2,
            backgroundColor: '#ffffff',
            useCORS: true,
            logging: false
        });
        const link = document.createElement('a');
        const safeName = String(filenameBase || 'E-Invoice-AGM').replace(/[^A-Za-z0-9_-]/g, '_');
        link.download = `${safeName}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
        showToast('Gambar E-Invoice (.PNG) berhasil diunduh!');
    } catch (err) {
        console.error('downloadPrintableInvoicePng Error:', err);
        showToast('Gagal membuat PNG, gunakan tombol Cetak / PDF.', true);
    }
}

function openMitraPayoutHistoryModal(adminId, typeFilter = 'ALL') {
    if (!state.user) return;
    if (isCollector() && adminId !== state.user.id) {
        showToast('Anda hanya dapat melihat riwayat pencairan Anda sendiri.', true);
        return;
    }

    const adm = stateIndex.admins?.get(adminId) || state.admins.find(a => a.id === adminId);
    if (!adm) {
        showToast('Data mitra tidak ditemukan.', true);
        return;
    }

    const allItems = (state.transactions || [])
        .filter(isKomisiFeePayoutTrx)
        .map(t => ({ trx: t, meta: resolveKomisiFeeTrxMeta(t) }))
        .filter(({ meta }) => meta.recipientId === adm.id)
        .sort((a, b) => {
            const dCmp = String(b.trx.tanggal || '').localeCompare(String(a.trx.tanggal || ''));
            if (dCmp !== 0) return dCmp;
            return String(b.trx.created_at || b.trx.id || '').localeCompare(String(a.trx.created_at || a.trx.id || ''));
        });

    const feeItems = allItems.filter(x => x.meta.isFee);
    const komItems = allItems.filter(x => !x.meta.isFee);
    const totalFee = feeItems.reduce((s, x) => s + Number(x.trx.nominal || 0), 0);
    const totalKom = komItems.reduce((s, x) => s + Number(x.trx.nominal || 0), 0);
    const totalAll = totalFee + totalKom;

    const filtered = typeFilter === 'FEE' ? feeItems : (typeFilter === 'KOMISI' ? komItems : allItems);
    const curYm = document.getElementById('gajiMonthFilter')?.value || getCurrentPeriodCode();
    const waNum = String(adm.nomor_wa || '').trim();

    const chipCls = (k) => typeFilter === k
        ? 'gold-gradient text-slate-950 font-extrabold shadow'
        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold hover:bg-slate-300 dark:hover:bg-slate-700';

    const rowsHtml = filtered.length ? filtered.map(({ trx, meta }) => {
        const badgeCls = meta.isFee ? 'bg-amber-500/15 text-amber-500' : 'bg-emerald-500/15 text-emerald-500';
        const nomCls = meta.isFee ? 'text-amber-500' : 'text-emerald-500';
        const prospTxt = meta.linkedProspeks.length
            ? meta.linkedProspeks.map(p => `${p.nama_calon || '-'} (${formatRupiah(p.fee_marketing || 0)})`).join(', ')
            : '';
        return `
        <div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex justify-between gap-2" style="align-items:flex-start">
            <div class="min-w-0 space-y-0.5">
                <div class="flex flex-wrap items-center gap-1.5">
                    <span class="font-bold text-slate-700 dark:text-slate-200">${formatDateID(trx.tanggal)}</span>
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}">${escapeHtml(meta.typeLabel)}</span>
                </div>
                <div class="text-sm font-black ${nomCls}">${formatRupiah(trx.nominal)}</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-300" style="overflow-wrap:anywhere">${escapeHtml(meta.cleanKet)}</div>
                ${prospTxt ? `<div class="text-[10px] text-sky-600 dark:text-sky-300 font-semibold"><i class="fa-solid fa-users mr-1"></i>${escapeHtml(prospTxt)}</div>` : ''}
            </div>
            <button type="button" onclick="openKomisiFeeTrxInvoiceModal('${trx.id}')" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[10px] shadow shrink-0 inline-flex items-center gap-1" title="Buka E-Invoice pencairan ini">
                <i class="fa-solid fa-file-invoice"></i> Invoice
            </button>
        </div>`;
    }).join('') : `<div class="p-6 text-center text-slate-400">Belum ada riwayat pencairan pada filter ini.</div>`;

    document.getElementById('masterModalTitle').textContent = `Riwayat Komisi & Fee: ${adm.nama_lengkap}`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div>
                    <div class="font-extrabold text-amber-500">${escapeHtml(adm.nama_lengkap)}</div>
                    <div class="text-[11px] text-slate-500 dark:text-slate-400 uppercase">${escapeHtml(adm.role)} • Wilayah ${escapeHtml(adm.wilayah || '-')}</div>
                    ${waNum ? `<a href="https://wa.me/${cleanPhone62(waNum)}" target="_blank" class="text-[11px] text-emerald-500 hover:underline font-bold inline-flex items-center gap-1 mt-0.5"><i class="fa-brands fa-whatsapp"></i>${escapeHtml(waNum)}</a>` : ''}
                </div>
                <button type="button" onclick="openMitraRekapInvoiceModal('${adm.id}', '${escapeHtml(curYm)}')" class="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-[11px] shadow inline-flex items-center gap-1.5">
                    <i class="fa-solid fa-file-invoice"></i> Invoice Rekap (${escapeHtml(curYm === 'ALL' ? 'Aktif' : formatPeriodCodeID(curYm))})
                </button>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div class="p-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-500">
                    <div class="text-[10px] font-bold uppercase opacity-85">Total Fee PSB Cair</div>
                    <div class="text-sm font-black mt-0.5">${formatRupiah(totalFee)}</div>
                    <div class="text-[10px] opacity-80">${feeItems.length} transaksi</div>
                </div>
                <div class="p-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500">
                    <div class="text-[10px] font-bold uppercase opacity-85">Total Komisi Cair</div>
                    <div class="text-sm font-black mt-0.5">${formatRupiah(totalKom)}</div>
                    <div class="text-[10px] opacity-80">${komItems.length} transaksi</div>
                </div>
                <div class="p-2.5 rounded-xl border border-purple-500/50 bg-purple-500/15 text-purple-500">
                    <div class="text-[10px] font-bold uppercase opacity-85">Akumulasi Cair</div>
                    <div class="text-sm font-black mt-0.5">${formatRupiah(totalAll)}</div>
                    <div class="text-[10px] opacity-80">${allItems.length} total pencairan</div>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
                <button type="button" onclick="openMitraPayoutHistoryModal('${adm.id}', 'ALL')" class="px-3 py-1.5 rounded-lg text-[11px] ${chipCls('ALL')}">Semua (${allItems.length})</button>
                <button type="button" onclick="openMitraPayoutHistoryModal('${adm.id}', 'FEE')" class="px-3 py-1.5 rounded-lg text-[11px] ${chipCls('FEE')}">Fee PSB (${feeItems.length})</button>
                <button type="button" onclick="openMitraPayoutHistoryModal('${adm.id}', 'KOMISI')" class="px-3 py-1.5 rounded-lg text-[11px] ${chipCls('KOMISI')}">Komisi Bulanan (${komItems.length})</button>
            </div>

            <div class="space-y-2 max-h-80 overflow-y-auto">
                ${rowsHtml}
            </div>

            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openKomisiFeeTrxInvoiceModal(trxId) {
    const trx = stateIndex.transactions?.get(trxId) || state.transactions.find(t => t.id === trxId);
    if (!trx || !isKomisiFeePayoutTrx(trx)) {
        showToast('Data pencairan komisi / fee tidak ditemukan.', true);
        return;
    }

    const meta = resolveKomisiFeeTrxMeta(trx);
    if (isCollector() && meta.recipientId !== state.user.id) {
        showToast('Anda hanya dapat melihat E-Invoice pencairan Anda sendiri.', true);
        return;
    }

    const cfg = state.settings || DEFAULT_WA_CONFIG;
    const adm = meta.recipientAdm;
    const recorder = getAdminName(trx.admin_id);
    const tail = String(trx.id || '001').replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase();
    const tglCompact = String(trx.tanggal || getWIBDateISO()).replace(/-/g, '');
    const noBukti = `${meta.isFee ? 'FEE' : 'KOM'}/${tglCompact}/${tail}`;
    const periodLbl = formatPeriodCodeID(meta.periodCode);

    const prospRowsHtml = meta.linkedProspeks.length
        ? `<div class="pt-1 space-y-1">
            <div class="text-[10px] font-bold uppercase text-slate-500">Rincian Pelanggan PSB (${meta.linkedProspeks.length}):</div>
            ${meta.linkedProspeks.map((p, idx) => `
                <div class="flex justify-between gap-2 text-[11px]">
                    <span class="text-slate-700">${idx + 1}. ${escapeHtml(p.nama_calon || '-')} <span class="text-slate-500">(${escapeHtml(getPackageLabel(p.paket_id))})</span></span>
                    <b class="shrink-0">${formatRupiah(p.fee_marketing || 0)}</b>
                </div>
            `).join('')}
        </div>`
        : '';

    const waLines = [
        `✅ *BUKTI PENCAIRAN ${meta.typeLabel.toUpperCase()}* ✅`,
        `*${cfg.invCompany || 'ARTHA GLOBAL MANDIRI'}*`,
        `--------------------------------`,
        `No. Bukti : ${noBukti}`,
        `Tanggal : ${formatDateID(trx.tanggal)}`,
        `Mitra / Agen : *${meta.recipientName}* (${meta.recipientWilayah})`,
        `Jenis : ${meta.typeLabel}`,
        ...(!meta.isFee ? [`Periode : ${periodLbl}`] : []),
        `Total Dicairkan : *${formatRupiah(trx.nominal)}*`,
        `Keterangan : ${meta.cleanKet}`,
        ...(meta.linkedProspeks.length ? [`Pelanggan PSB : ${meta.linkedProspeks.map(p => `${p.nama_calon} (${formatRupiah(p.fee_marketing || 0)})`).join(', ')}`] : []),
        `Status : ✅ *SUDAH CAIR* ✅`,
        `--------------------------------`,
        `_${cfg.invFooter || 'Terima kasih.'}_`
    ];
    const waHref = adm?.nomor_wa
        ? `https://wa.me/${cleanPhone62(adm.nomor_wa)}?text=${encodeURIComponent(waLines.join('\n'))}`
        : '';

    const badgePillCls = meta.isFee ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700';
    const totalBoxCls = meta.isFee ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-300';
    const totalTxtCls = meta.isFee ? 'text-amber-700' : 'text-emerald-700';

    const slipHtml = `
        <div id="printableInvoiceBox" class="bg-white text-slate-900 border-2 border-slate-800 rounded-xl p-4 space-y-2.5 text-xs font-sans">
            <div class="text-center border-b-2 border-dashed border-slate-300 pb-2.5">
                <img src="assets/logo.png" alt="Logo" class="h-10 mx-auto mb-1 object-contain" onerror="this.style.display='none'">
                <div class="font-black text-sm uppercase tracking-wide">${escapeHtml(cfg.invCompany || 'ARTHA GLOBAL MANDIRI')}</div>
                <div class="text-[11px] font-semibold text-slate-600">${escapeHtml(cfg.invTagline || '')}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(cfg.invAddress || '')}</div>
            </div>
            <div class="text-center">
                <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${badgePillCls}">
                    E-INVOICE ${escapeHtml(meta.typeLabel.toUpperCase())}
                </span>
            </div>
            <div class="space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">No. Bukti:</span><b class="font-mono text-right">${escapeHtml(noBukti)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Tgl Pencairan:</span><b class="text-right">${formatDateID(trx.tanggal)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Mitra / Agen:</span><b class="text-right">${escapeHtml(meta.recipientName)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Wilayah:</span><b class="text-right">${escapeHtml(meta.recipientWilayah)}</b></div>
                ${!meta.isFee ? `<div class="flex justify-between gap-2"><span class="text-slate-500">Periode Komisi:</span><b class="text-right">${escapeHtml(periodLbl)}</b></div>` : ''}
                <div class="flex justify-between gap-2"><span class="text-slate-500">Dicatat Oleh:</span><b class="text-right">${escapeHtml(recorder)}</b></div>
            </div>
            <div class="border-t border-b border-dashed border-slate-300 py-2 space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">Keterangan:</span><b class="text-right max-w-[65%]">${escapeHtml(meta.cleanKet)}</b></div>
                ${prospRowsHtml}
            </div>
            <div class="flex items-center justify-between border rounded-lg p-2.5 ${totalBoxCls}">
                <div>
                    <div class="text-[10px] uppercase font-bold ${totalTxtCls}">Total Dicairkan</div>
                    <div class="text-base font-black ${totalTxtCls}">${formatRupiah(trx.nominal)}</div>
                </div>
                <span class="px-2.5 py-1 rounded font-black text-xs uppercase bg-emerald-600 text-white">SUDAH CAIR</span>
            </div>
            <div class="text-center text-[10px] text-slate-600 pt-1">
                <div class="italic text-slate-500">${escapeHtml(cfg.invFooter || 'Dokumen bukti pencairan resmi AGM Kediri.')}</div>
            </div>
        </div>
    `;

    document.getElementById('masterModalTitle').textContent = `E-Invoice ${meta.typeLabel}`;
    document.getElementById('masterModalBody').innerHTML = `
        ${slipHtml}
        <div class="flex flex-wrap gap-2 pt-2">
            ${meta.recipientId ? `
                <button type="button" onclick="openMitraPayoutHistoryModal('${meta.recipientId}')" class="py-2.5 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-extrabold text-xs" title="Lihat seluruh riwayat mitra">
                    <i class="fa-solid fa-clock-rotate-left mr-1"></i> Riwayat
                </button>
            ` : ''}
            ${waHref ? `
                <a href="${waHref}" target="_blank" class="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center shadow">
                    <i class="fa-brands fa-whatsapp mr-1"></i> Kirim WA
                </a>
            ` : ''}
            <button type="button" onclick="downloadPrintableInvoicePng('${noBukti.replace(/\//g, '-')}')" class="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs shadow">
                <i class="fa-solid fa-image mr-1"></i> PNG
            </button>
            <button type="button" onclick="printInvoiceBox()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                <i class="fa-solid fa-print mr-1"></i> Cetak / PDF
            </button>
        </div>
    `;
    openModal('masterModal');
}

function openMitraRekapInvoiceModal(adminId, selectedYm = getCurrentPeriodCode()) {
    if (!state.user) return;
    if (isCollector() && adminId !== state.user.id) {
        showToast('Anda hanya dapat melihat E-Invoice Anda sendiri.', true);
        return;
    }

    const adm = stateIndex.admins?.get(adminId) || state.admins.find(a => a.id === adminId);
    if (!adm) {
        showToast('Data mitra tidak ditemukan.', true);
        return;
    }

    const cfg = state.settings || DEFAULT_WA_CONFIG;
    const r = computeMitraPeriodSummary(adm, selectedYm);
    const periodLbl = selectedYm === 'ALL'
        ? `Semua PSB • Komisi ${formatPeriodCodeID(r.periodCode)}`
        : formatPeriodCodeID(r.periodCode);
    const tail = String(adm.id || '001').replace(/[^A-Z0-9]/gi, '').slice(-5).toUpperCase();
    const noBukti = `REKAP-KOM/${String(r.periodCode).replace(/-/g, '')}/${tail}`;

    const paidKomisi = Number(r.komInfo.paidKomisi || 0);
    const sisaKomisi = Number(r.komInfo.sisaKomisi || 0);
    const totalSudahCair = Math.min(r.totalHasil, r.psbCair + paidKomisi);
    const totalBelumCair = Math.max(0, r.totalHasil - totalSudahCair);
    const isAllPaid = r.totalHasil > 0 && totalBelumCair <= 0;
    const isPartialPaid = totalSudahCair > 0 && totalBelumCair > 0;

    const statusBadgeText = isAllPaid ? 'LUNAS CAIR' : (isPartialPaid ? 'SEBAGIAN CAIR' : 'REKAP PERIODE');
    const statusBadgeCls = isAllPaid ? 'bg-emerald-600 text-white' : (isPartialPaid ? 'bg-amber-600 text-white' : 'bg-blue-600 text-white');
    const totalBoxCls = isAllPaid ? 'bg-emerald-50 border-emerald-300' : 'bg-amber-50 border-amber-300';
    const totalTxtCls = isAllPaid ? 'text-emerald-700' : 'text-amber-700';

    const komStatusText = r.komInfo.isChurnForfeited
        ? `Tarif Dasar ${r.komInfo.appliedRate}% (Putus <${r.churnInfo.batasBulan} Bln)`
        : r.komInfo.isFrozen
        ? `Beku ${r.komInfo.appliedRate}% (0 Baru ${r.komInfo.zeroStreak} Bln)`
        : r.komInfo.rateStatus === 'PENUH'
        ? `Penuh (${r.komInfo.appliedRate}%)`
        : `Belum Target (${r.komInfo.appliedRate}%)`;

    const psbDetailHtml = r.psbList.length
        ? `<div class="pt-1 space-y-0.5 text-[10px] text-slate-600">
            ${r.psbList.map((p, idx) => {
                const isOver = idx >= (r.flEval.targetFreelance || 12);
                const itemFee = (isOver && typeof computePsbOverTargetFee === 'function')
                    ? Math.max(Number(p.fee_marketing || 0), computePsbOverTargetFee(p.marketing_id, p.paket_id, p.biaya_pasang || 0).totalFee)
                    : Number(p.fee_marketing || 0);
                return `
                <div class="flex justify-between gap-2">
                    <span>${idx + 1}. ${escapeHtml(p.nama_calon || '-')} (${escapeHtml(p.status_fee || '-')}${isOver ? ' • Over-Target' : ''})</span>
                    <b class="shrink-0">${formatRupiah(itemFee)}</b>
                </div>`;
            }).join('')}
        </div>`
        : '';

    const waLines = [
        `📄 *E-INVOICE REKAP KOMISI & FEE MITRA* 📄`,
        `*${cfg.invCompany || 'ARTHA GLOBAL MANDIRI'}*`,
        `--------------------------------`,
        `No. Bukti : ${noBukti}`,
        `Periode : *${periodLbl}*`,
        `Mitra / Agen : *${adm.nama_lengkap}* (${adm.wilayah || '-'})`,
        `Skema : Mitra Freelance`,
        `--------------------------------`,
        `1. Komisi Pasang (PSB) : *${formatRupiah(r.komisiPasang)}*`,
        `   (${r.psbCount} PSB • Target ${r.flEval.targetFreelance}${r.flEval.overTargetCount > 0 ? ` • +${r.flEval.overTargetCount} Over-Target` : ''} • Cair ${formatRupiah(r.psbCair)})`,
        `2. Komisi Bulanan : *${formatRupiah(r.komisiBulanan)}*`,
        `   (${r.komInfo.eligibleCount} Client Eligible • Baru ${r.komInfo.newThisMonth}/${r.komInfo.targetBaru} • ${komStatusText} • Cair ${formatRupiah(paidKomisi)})`,
        `--------------------------------`,
        `Total Hasil : *${formatRupiah(r.totalHasil)}*`,
        `Sudah Cair : ${formatRupiah(totalSudahCair)} | Sisa : ${formatRupiah(totalBelumCair)}`,
        `Status : *${statusBadgeText}*`,
        `_${cfg.invFooter || 'Terima kasih.'}_`
    ];
    const waHref = adm.nomor_wa
        ? `https://wa.me/${cleanPhone62(adm.nomor_wa)}?text=${encodeURIComponent(waLines.join('\n'))}`
        : '';

    const slipHtml = `
        <div id="printableInvoiceBox" class="bg-white text-slate-900 border-2 border-slate-800 rounded-xl p-4 space-y-2.5 text-xs font-sans">
            <div class="text-center border-b-2 border-dashed border-slate-300 pb-2.5">
                <img src="assets/logo.png" alt="Logo" class="h-10 mx-auto mb-1 object-contain" onerror="this.style.display='none'">
                <div class="font-black text-sm uppercase tracking-wide">${escapeHtml(cfg.invCompany || 'ARTHA GLOBAL MANDIRI')}</div>
                <div class="text-[11px] font-semibold text-slate-600">${escapeHtml(cfg.invTagline || '')}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(cfg.invAddress || '')}</div>
            </div>
            <div class="text-center">
                <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-100 text-amber-700">
                    E-INVOICE REKAP KOMISI &amp; FEE MITRA
                </span>
            </div>
            <div class="space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">No. Bukti:</span><b class="font-mono text-right">${escapeHtml(noBukti)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Periode:</span><b class="text-right text-amber-700">${escapeHtml(periodLbl)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Tgl Cetak:</span><b class="text-right">${formatDateID(getWIBDateISO())}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Mitra / Agen:</span><b class="text-right">${escapeHtml(adm.nama_lengkap)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Wilayah / Skema:</span><b class="text-right">${escapeHtml(adm.wilayah || '-')} • Mitra Freelance</b></div>
            </div>
            <div class="border-t border-b border-dashed border-slate-300 py-2 space-y-2 text-[11px]">
                <div>
                    <div class="flex justify-between gap-2">
                        <span class="font-bold text-slate-700">1. Komisi Pasang (PSB)</span>
                        <b class="text-amber-700">${formatRupiah(r.komisiPasang)}</b>
                    </div>
                    <div class="text-[10px] text-slate-500">
                        ${r.psbCount} PSB (Target ${r.flEval.targetFreelance} • ${r.flEval.kaliTargetFreelance}× Bln)${r.flEval.overTargetCount > 0 ? ` • +${r.flEval.overTargetCount} Over-Target` : ''} • Cair ${formatRupiah(r.psbCair)}
                    </div>
                    ${psbDetailHtml}
                </div>
                <div class="pt-1.5 border-t border-slate-200">
                    <div class="flex justify-between gap-2">
                        <span class="font-bold text-slate-700">2. Komisi Bulanan</span>
                        <b class="text-emerald-700">${formatRupiah(r.komisiBulanan)}</b>
                    </div>
                    <div class="text-[10px] text-slate-500">
                        ${r.komInfo.eligibleCount} Client Eligible • Baru ${r.komInfo.newThisMonth}/${r.komInfo.targetBaru} • ${escapeHtml(komStatusText)} • Cair ${formatRupiah(paidKomisi)}${sisaKomisi > 0 ? ` • Sisa ${formatRupiah(sisaKomisi)}` : ''}
                    </div>
                </div>
            </div>
            <div class="flex items-center justify-between gap-2 border rounded-lg p-2.5 ${totalBoxCls}">
                <div>
                    <div class="text-[10px] uppercase font-bold ${totalTxtCls}">Total Komisi &amp; Fee</div>
                    <div class="text-base font-black ${totalTxtCls}">${formatRupiah(r.totalHasil)}</div>
                    <div class="text-[10px] text-slate-600">Sudah Cair: <b>${formatRupiah(totalSudahCair)}</b> • Sisa: <b>${formatRupiah(totalBelumCair)}</b></div>
                </div>
                <span class="px-2.5 py-1 rounded font-black text-[10px] uppercase shrink-0 ${statusBadgeCls}">${statusBadgeText}</span>
            </div>
            <div class="text-center text-[10px] text-slate-600 pt-1">
                <div class="italic text-slate-500">${escapeHtml(cfg.invFooter || 'Dokumen rekap resmi AGM Kediri.')}</div>
            </div>
        </div>
    `;

    document.getElementById('masterModalTitle').textContent = `E-Invoice Rekap: ${adm.nama_lengkap}`;
    document.getElementById('masterModalBody').innerHTML = `
        ${slipHtml}
        <div class="flex flex-wrap gap-2 pt-2">
            <button type="button" onclick="openMitraPayoutHistoryModal('${adm.id}')" class="py-2.5 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 font-extrabold text-xs" title="Lihat riwayat pencairan mitra">
                <i class="fa-solid fa-clock-rotate-left mr-1"></i> Riwayat
            </button>
            ${waHref ? `
                <a href="${waHref}" target="_blank" class="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center shadow">
                    <i class="fa-brands fa-whatsapp mr-1"></i> Kirim WA
                </a>
            ` : ''}
            <button type="button" onclick="downloadPrintableInvoicePng('${noBukti.replace(/\//g, '-')}')" class="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs shadow">
                <i class="fa-solid fa-image mr-1"></i> PNG
            </button>
            <button type="button" onclick="printInvoiceBox()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                <i class="fa-solid fa-print mr-1"></i> Cetak / PDF
            </button>
        </div>
    `;
    openModal('masterModal');
}

// ================= SUB-TAB 2: RIWAYAT SETOR KANTOR ADMIN & E-INVOICE SETOR =================
function resetSetorHistoryFilters() {
    ['setorSearch', 'setorSearchDesktop', 'setorDateFrom', 'setorDateTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    const tEl = document.getElementById('setorTypeFilter');
    if (tEl) tEl.value = 'ALL';
    const aEl = document.getElementById('setorAdminFilter');
    if (aEl && !isCollector()) aEl.value = 'ALL';
    const mEl = document.getElementById('setorMonthFilter');
    if (mEl) { mEl.dataset.inited = '1'; mEl.value = getCurrentYearMonthWIB(); }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_setor');
    renderSetorHistory();
    showToast('Filter Riwayat Setor direset.');
}

let _legacySetorMatchCache = null;

function clearLegacySetorMatchCache() {
    _legacySetorMatchCache = null;
}

function buildLegacySetorMatchMap() {
    if (_legacySetorMatchCache) return _legacySetorMatchCache;
    const matchMap = new Map();
    const autoPayIds = new Set();
    const manualSetors = [];

    (state.transactions || []).forEach(t => {
        const isSetor = t.jenis === 'Pengeluaran' && String(t.kategori || '').toLowerCase().trim() === 'setor kantor';
        if (!isSetor) return;
        const idStr = String(t.id || '');
        if (idStr.startsWith('TRX-SK-')) {
            autoPayIds.add(idStr.slice('TRX-SK-'.length));
        } else if (!String(t.keterangan || '').includes(' | Atas nama: ')) {
            manualSetors.push(t);
        }
    });

    if (!manualSetors.length) {
        _legacySetorMatchCache = matchMap;
        return matchMap;
    }

    // Kelompokkan pembayaran settled (non-auto) per admin, urut kronologis
    const paysByAdmin = new Map();
    (state.payments || []).forEach(p => {
        if (!p || Number(p.nominal || 0) <= 0 || autoPayIds.has(p.id)) return;
        if (!isPaymentSettledStatus(p.status_setor)) return;
        const holderId = resolvePaymentHolderAdminId(p);
        if (!holderId) return;
        if (!paysByAdmin.has(holderId)) paysByAdmin.set(holderId, []);
        paysByAdmin.get(holderId).push(p);
    });

    paysByAdmin.forEach(arr => {
        arr.sort((a, b) => String(a.tanggal_bayar || '').localeCompare(String(b.tanggal_bayar || '')));
    });

    // Proses setor per admin urut tanggal terlama -> terbaru
    const setorsByAdmin = new Map();
    manualSetors.forEach(t => {
        if (!t.admin_id) return;
        if (!setorsByAdmin.has(t.admin_id)) setorsByAdmin.set(t.admin_id, []);
        setorsByAdmin.get(t.admin_id).push(t);
    });

    setorsByAdmin.forEach((setors, adminId) => {
        setors.sort((a, b) => String(a.tanggal || '').localeCompare(String(b.tanggal || '')));
        const pool = paysByAdmin.get(adminId) || [];
        const usedIds = new Set();

        setors.forEach(trx => {
            const targetNom = Number(trx.nominal || 0);
            const trxDate = String(trx.tanggal || '');
            const cntMatch = String(trx.keterangan || '').match(/\((\d+)\s+transaksi tagihan/i);
            const expectedCount = cntMatch ? Number(cntMatch[1]) : null;

            const candidates = pool.filter(p => !usedIds.has(p.id) && String(p.tanggal_bayar || '') <= trxDate);
            if (!candidates.length || targetNom <= 0) return;

            // 1. Cek kecocokan persis di tanggal yang sama
            const sameDay = candidates.filter(p => String(p.tanggal_bayar || '') === trxDate);
            const sameDaySum = sameDay.reduce((s, p) => s + Number(p.nominal || 0), 0);
            if (sameDay.length > 0 && sameDaySum === targetNom && (expectedCount === null || sameDay.length === expectedCount)) {
                sameDay.forEach(p => usedIds.add(p.id));
                matchMap.set(trx.id, sameDay.map(p => `${p.nama_pelanggan || '-'} (${p.periode_bulan || '-'})`).join(', '));
                return;
            }

            // 2. Cek kecocokan akumulasi kronologis <= tanggal setor
            let runSum = 0;
            const picked = [];
            for (const p of candidates) {
                runSum += Number(p.nominal || 0);
                picked.push(p);
                if (runSum === targetNom && (expectedCount === null || picked.length === expectedCount)) {
                    picked.forEach(x => usedIds.add(x.id));
                    matchMap.set(trx.id, picked.map(x => `${x.nama_pelanggan || '-'} (${x.periode_bulan || '-'})`).join(', '));
                    return;
                }
                if (runSum > targetNom) break;
            }
        });
    });

    _legacySetorMatchCache = matchMap;
    return matchMap;
}

function getSetorCustomerSummary(trx, payByIdMap = null, legacyMatchMap = null) {
    if (!trx) return { baseKet: '-', namesText: '' };
    const rawKet = String(trx.keterangan || '-');
    const isAuto = String(trx.id || '').startsWith('TRX-SK-');

    if (isAuto) {
        const payId = String(trx.id).slice('TRX-SK-'.length);
        const pay = payByIdMap
            ? payByIdMap.get(payId)
            : state.payments.find(p => p.id === payId);
        if (pay) {
            return {
                baseKet: rawKet,
                namesText: `${pay.nama_pelanggan || '-'} (${pay.periode_bulan || '-'} • Bayar ${formatDateID(pay.tanggal_bayar)})`
            };
        }
    }

    const marker = ' | Atas nama: ';
    const idx = rawKet.indexOf(marker);
    if (idx !== -1) {
        return {
            baseKet: rawKet.slice(0, idx),
            namesText: rawKet.slice(idx + marker.length).trim()
        };
    }

    const legacyNames = legacyMatchMap ? legacyMatchMap.get(trx.id) : '';
    if (legacyNames) {
        return {
            baseKet: rawKet,
            namesText: legacyNames
        };
    }

    return { baseKet: rawKet, namesText: '' };
}

function renderSetorHistory() {
    if (!state.user || isMarketing()) return;

    const setorTrxs = state.transactions.filter(t => t.jenis === 'Pengeluaran' && String(t.kategori || '').toLowerCase().trim() === 'setor kantor');
    const mF = syncMonthFilterSelect('setorMonthFilter', setorTrxs.map(t => t.tanggal));

    const q = (document.getElementById('setorSearch')?.value || '').toLowerCase();
    const admF = isCollector() ? state.user.id : (document.getElementById('setorAdminFilter')?.value || 'ALL');
    const typeF = document.getElementById('setorTypeFilter')?.value || 'ALL';
    const dFrom = document.getElementById('setorDateFrom')?.value || '';
    const dTo = document.getElementById('setorDateTo')?.value || '';

    const payByIdMap = (stateIndex.payments && stateIndex.payments.size)
        ? stateIndex.payments
        : new Map((state.payments || []).map(p => [p.id, p]));
    const legacyMatchMap = buildLegacySetorMatchMap();

    const list = setorTrxs.filter(t => {
        if (admF !== 'ALL' && t.admin_id !== admF) return false;
        if (mF !== 'ALL' && !dFrom && !dTo && String(t.tanggal || '').slice(0, 7) !== mF) return false;

        const isAuto = String(t.id || '').startsWith('TRX-SK-');
        if (typeF === 'MANUAL' && isAuto) return false;
        if (typeF === 'AUTO' && !isAuto) return false;

        if (dFrom && t.tanggal < dFrom) return false;
        if (dTo && t.tanggal > dTo) return false;

        if (q) {
            const admName = getAdminName(t.admin_id).toLowerCase();
            const info = getSetorCustomerSummary(t, payByIdMap, legacyMatchMap);
            const ket = `${info.baseKet} ${info.namesText}`.toLowerCase();
            if (!admName.includes(q) && !ket.includes(q)) return false;
        }
        return true;
    });

    if (typeof filteredExportData !== 'undefined') {
        filteredExportData.setor = list.map(t => {
            const isAuto = String(t.id || '').startsWith('TRX-SK-');
            const info = getSetorCustomerSummary(t, payByIdMap, legacyMatchMap);
            return {
                tanggal: t.tanggal,
                admin: getAdminName(t.admin_id),
                tipe: isAuto ? 'Otomatis Superadmin' : 'Konfirmasi Setor',
                nominal: Number(t.nominal || 0),
                keterangan: info.baseKet,
                atasNama: info.namesText || '-'
            };
        });
    }

    const totalNominal = list.reduce((s, t) => s + Number(t.nominal || 0), 0);
    const sumEl = document.getElementById('setorSumTotal');
    const cntEl = document.getElementById('setorSumCount');
    if (sumEl) sumEl.textContent = formatStatRupiah(totalNominal, 'setor_total');
    if (cntEl) cntEl.textContent = formatStatValue(`${list.length} Transaksi`, 'setor_count', '••••');
    const sEye1 = document.getElementById('eyeSlot-setor_total');
    const sEye2 = document.getElementById('eyeSlot-setor_count');
    if (sEye1) sEye1.innerHTML = renderCardEyeBtn('setor_total');
    if (sEye2) sEye2.innerHTML = renderCardEyeBtn('setor_count');
    const sTitle1 = document.getElementById('title-setor_total');
    const sTitle2 = document.getElementById('title-setor_count');
    if (sTitle1) sTitle1.textContent = formatStatTitle('Total Setoran Terkonfirmasi', 'setor_total');
    if (sTitle2) sTitle2.textContent = formatStatTitle('Jumlah Transaksi Setor', 'setor_count');

    const tbody = document.getElementById('setorTableBody');
    if (!tbody) return;
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">Belum ada riwayat setor kantor pada filter ini.</td></tr>`;
        return;
    }

    const filterSig = [mF, q, admF, typeF, dFrom, dTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('trx_setor', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    tbody.innerHTML = visibleList.map(t => {
        const isAuto = String(t.id || '').startsWith('TRX-SK-');
        const admName = getAdminName(t.admin_id);
        const info = getSetorCustomerSummary(t, payByIdMap, legacyMatchMap);
        return `
            <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td class="p-2 font-semibold">${formatDateID(t.tanggal)}</td>
                <td class="p-2">
                    <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(admName)}</div>
                    <span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${isAuto ? 'bg-blue-500/15 text-blue-400' : 'bg-emerald-500/15 text-emerald-500'}">
                        ${isAuto ? 'Otomatis Superadmin' : 'Konfirmasi Setor'}
                    </span>
                </td>
                <td class="p-2 text-sm sm:text-[15px] font-extrabold text-emerald-500">${formatRupiah(t.nominal)}</td>
                <td class="p-2 text-slate-500 dark:text-slate-300">
                    <div>${escapeHtml(info.baseKet)}</div>
                    ${info.namesText ? `<div class="mt-1 text-[11px] text-sky-600 dark:text-sky-300 font-semibold"><i class="fa-solid fa-users mr-1"></i>Atas nama: ${escapeHtml(info.namesText)}</div>` : ''}
                </td>
            </tr>
        `;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('trx_setor', list.length, visibleList.length, 4, 'renderSetorHistory') : '');
}

function openSetorInvoiceModal(trxId) {
    const trx = stateIndex.transactions?.get(trxId) || state.transactions.find(t => t.id === trxId);
    if (!trx) {
        showToast('Data setoran tidak ditemukan.', true);
        return;
    }

    const cfg = state.settings || DEFAULT_WA_CONFIG;
    const adm = stateIndex.admins.get(trx.admin_id) || state.admins.find(a => a.id === trx.admin_id) || null;
    const admName = adm?.nama_lengkap || getAdminName(trx.admin_id);
    const admWilayah = adm?.wilayah || '-';
    const isAuto = String(trx.id || '').startsWith('TRX-SK-');
    const legacyMatchMap = buildLegacySetorMatchMap();
    const info = getSetorCustomerSummary(trx, null, legacyMatchMap);
    const tail = String(trx.id || '001').replace(/[^A-Z0-9]/gi, '').slice(-6).toUpperCase();
    const tglCompact = String(trx.tanggal || getWIBDateISO()).replace(/-/g, '');
    const noBukti = `SETOR/${tglCompact}/${tail}`;

    const waText = [
        `✅ *BUKTI KONFIRMASI SETOR KANTOR* ✅`,
        `*${cfg.invCompany || 'ARTHA GLOBAL MANDIRI'}*`,
        `--------------------------------`,
        `No. Bukti : ${noBukti}`,
        `Tanggal : ${formatDateID(trx.tanggal)}`,
        `Admin : *${admName}* (${admWilayah})`,
        `Tipe : ${isAuto ? 'Setor Otomatis (Superadmin)' : 'Konfirmasi Setor Kantor'}`,
        `Total Disetor : *${formatRupiah(trx.nominal)}*`,
        `Keterangan : ${info.baseKet}`,
        ...(info.namesText ? [`Atas Nama : ${info.namesText}`] : []),
        `Status : ✅ *TERKONFIRMASI* ✅`,
        `--------------------------------`,
        `_${cfg.invFooter || 'Terima kasih.'}_`
    ].join('\n');

    const waHref = adm?.nomor_wa
        ? `https://wa.me/${cleanPhone62(adm.nomor_wa)}?text=${encodeURIComponent(waText)}`
        : '';

    const slipHtml = `
        <div id="printableInvoiceBox" class="bg-white text-slate-900 border-2 border-slate-800 rounded-xl p-4 space-y-2.5 text-xs font-sans">
            <div class="text-center border-b-2 border-dashed border-slate-300 pb-2.5">
                <img src="assets/logo.png" alt="Logo" class="h-10 mx-auto mb-1 object-contain" onerror="this.style.display='none'">
                <div class="font-black text-sm uppercase tracking-wide">${escapeHtml(cfg.invCompany || 'ARTHA GLOBAL MANDIRI')}</div>
                <div class="text-[11px] font-semibold text-slate-600">${escapeHtml(cfg.invTagline || '')}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(cfg.invAddress || '')}</div>
            </div>
            <div class="text-center">
                <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-100 text-emerald-700">
                    E-INVOICE BUKTI SETOR KANTOR
                </span>
            </div>
            <div class="space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">No. Bukti:</span><b class="font-mono text-right">${escapeHtml(noBukti)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Tgl Konfirmasi:</span><b class="text-right">${formatDateID(trx.tanggal)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Admin Penyetor:</span><b class="text-right">${escapeHtml(admName)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Wilayah:</span><b class="text-right">${escapeHtml(admWilayah)}</b></div>
            </div>
            <div class="border-t border-b border-dashed border-slate-300 py-2 space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">Tipe Setor:</span><b class="text-right">${isAuto ? 'Otomatis Klik Superadmin' : 'Konfirmasi Setor Kantor'}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">Keterangan:</span><b class="text-right max-w-[65%]">${escapeHtml(info.baseKet)}</b></div>
                ${info.namesText ? `<div class="flex justify-between gap-2"><span class="text-slate-500 shrink-0">Atas Nama:</span><b class="text-right max-w-[65%] text-sky-700">${escapeHtml(info.namesText)}</b></div>` : ''}
            </div>
            <div class="flex items-center justify-between border rounded-lg p-2.5 bg-emerald-50 border-emerald-300">
                <div>
                    <div class="text-[10px] uppercase font-bold text-emerald-700">Total Setoran Diterima</div>
                    <div class="text-base font-black text-emerald-700">${formatRupiah(trx.nominal)}</div>
                </div>
                <span class="px-2.5 py-1 rounded font-black text-xs uppercase bg-emerald-600 text-white">TERKONFIRMASI</span>
            </div>
            <div class="text-center text-[10px] text-slate-600 pt-1">
                <div class="italic text-slate-500">${escapeHtml(cfg.invFooter || 'Dokumen bukti setoran resmi kantor.')}</div>
            </div>
        </div>
    `;

    document.getElementById('masterModalTitle').textContent = 'E-Invoice Bukti Setor Kantor';
    document.getElementById('masterModalBody').innerHTML = `
        ${slipHtml}
        <div class="flex flex-wrap gap-2 pt-2">
            ${waHref ? `
                <a href="${waHref}" target="_blank" class="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center shadow">
                    <i class="fa-brands fa-whatsapp mr-1"></i> Kirim WA Admin
                </a>
            ` : ''}
            <button onclick="printInvoiceBox()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                <i class="fa-solid fa-print mr-1"></i> Cetak / PDF
            </button>
        </div>
    `;
    openModal('masterModal');
}

// ================= SUB-TAB 3: RIWAYAT PEMBAYARAN PELANGGAN TERPUSAT =================
function toggleRbQuickStatus(statusVal) {
    const stEl = document.getElementById('rbStatusFilter');
    if (stEl) {
        stEl.value = (stEl.value === statusVal && statusVal !== 'ALL') ? 'ALL' : statusVal;
    }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_rb');
    renderRiwayatBayarTab();
}

function resetRiwayatBayarFilters() {
    ['rbSearch', 'rbSearchDesktop', 'rbDateFrom', 'rbDateTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    ['rbStatusFilter', 'rbPeriodFilter'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = 'ALL';
    });
    const aEl = document.getElementById('rbAdminFilter');
    if (aEl && !isCollector()) aEl.value = 'ALL';
    const mEl = document.getElementById('rbMonthFilter');
    if (mEl) { mEl.dataset.inited = '1'; mEl.value = getCurrentYearMonthWIB(); }
    if (typeof resetTableLimit === 'function') resetTableLimit('trx_rb');
    renderRiwayatBayarTab();
    showToast('Filter Riwayat Bayar direset.');
}

function renderRiwayatBayarTab() {
    if (!state.user || isMarketing()) return;

    const mF = syncMonthFilterSelect('rbMonthFilter', state.payments.map(p => p.tanggal_bayar));

    // Isi dropdown periode unik secara dinamis
    const periodSel = document.getElementById('rbPeriodFilter');
    if (periodSel) {
        const prevP = periodSel.value || 'ALL';
        const periods = Array.from(new Set(state.payments.map(p => String(p.periode_bulan || '').trim()).filter(Boolean)))
            .sort((a, b) => parsePeriodOrderKey(b) - parsePeriodOrderKey(a));
        periodSel.innerHTML = '<option value="ALL">Semua Periode</option>' +
            periods.map(per => `<option value="${escapeHtml(per)}">${escapeHtml(per)}</option>`).join('');
        if ([...periodSel.options].some(o => o.value === prevP)) periodSel.value = prevP;
    }

    const q = (document.getElementById('rbSearch')?.value || '').toLowerCase();
    const admF = isCollector() ? state.user.id : (document.getElementById('rbAdminFilter')?.value || 'ALL');
    const stF = document.getElementById('rbStatusFilter')?.value || 'ALL';
    const perF = document.getElementById('rbPeriodFilter')?.value || 'ALL';
    const dFrom = document.getElementById('rbDateFrom')?.value || '';
    const dTo = document.getElementById('rbDateTo')?.value || '';

    const list = state.payments.filter(p => {
        const holderId = resolvePaymentHolderAdminId(p);
        if (admF !== 'ALL' && holderId !== admF) return false;

        const isGratis = Number(p.nominal || 0) === 0 || String(p.status_setor || '').toLowerCase().includes('gratis');
        const settled = isPaymentSettledStatus(p.status_setor);
        if (stF === 'SUDAH' && (isGratis || !settled)) return false;
        if (stF === 'BELUM' && (isGratis || settled)) return false;
        if (stF === 'GRATIS' && !isGratis) return false;

        if (perF !== 'ALL' && String(p.periode_bulan || '').trim() !== perF) return false;
        if (mF !== 'ALL' && !dFrom && !dTo && String(p.tanggal_bayar || '').slice(0, 7) !== mF) return false;
        if (dFrom && (!p.tanggal_bayar || p.tanggal_bayar < dFrom)) return false;
        if (dTo && (!p.tanggal_bayar || p.tanggal_bayar > dTo)) return false;

        if (q) {
            const hay = `${p.nama_pelanggan || ''} ${p.paket || ''} ${p.periode_bulan || ''} ${p.nama_admin_klik_bayar || ''} ${p.catatan_plus_minus || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    if (typeof filteredExportData !== 'undefined') filteredExportData.riwayat_bayar = list;

    const totalNom = list.reduce((s, p) => s + Number(p.nominal || 0), 0);
    const unsettledNom = list
        .filter(p => Number(p.nominal || 0) > 0 && !String(p.status_setor || '').toLowerCase().includes('gratis') && !isPaymentSettledStatus(p.status_setor))
        .reduce((s, p) => s + Number(p.nominal || 0), 0);

    const elNom = document.getElementById('rbSumNominal');
    const elCnt = document.getElementById('rbSumCount');
    const elUns = document.getElementById('rbSumUnsettled');
    if (elNom) elNom.textContent = formatStatRupiah(totalNom, 'rb_total');
    if (elCnt) elCnt.textContent = formatStatValue(`${list.length} Transaksi`, 'rb_count', '••••');
    if (elUns) elUns.textContent = formatStatRupiah(unsettledNom, 'rb_unsettled');

    const syncRbEye = (btnId, cardId, titleId, titleText) => {
        const el = document.getElementById(btnId);
        if (el) el.innerHTML = renderCardEyeBtn(cardId);
        const tEl = document.getElementById(titleId);
        if (tEl) tEl.textContent = formatStatTitle(titleText, cardId);
    };
    syncRbEye('eyeSlot-rb_total', 'rb_total', 'title-rb_total', 'Total Pembayaran');
    syncRbEye('eyeSlot-rb_count', 'rb_count', 'title-rb_count', 'Jumlah Transaksi');
    syncRbEye('eyeSlot-rb_unsettled', 'rb_unsettled', 'title-rb_unsettled', 'Belum Setor Kantor');

    const rbTotalCard = document.getElementById('rbCard-total');
    const rbUnsCard = document.getElementById('rbCard-unsettled');
    if (rbTotalCard) {
        rbTotalCard.classList.toggle('ring-2', stF === 'ALL');
        rbTotalCard.classList.toggle('ring-amber-400', stF === 'ALL');
        rbTotalCard.classList.toggle('opacity-85', stF !== 'ALL');
    }
    if (rbUnsCard) {
        rbUnsCard.classList.toggle('ring-2', stF === 'BELUM');
        rbUnsCard.classList.toggle('ring-amber-400', stF === 'BELUM');
        rbUnsCard.classList.toggle('opacity-85', stF !== 'BELUM');
    }

    const tbody = document.getElementById('rbTableBody');
    if (!tbody) return;
    if (!list.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="p-6 text-center text-slate-400">Tidak ada riwayat pembayaran pada filter ini.</td></tr>`;
        return;
    }

    const filterSig = [mF, q, admF, stF, perF, dFrom, dTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('trx_rb', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    tbody.innerHTML = visibleList.map(p => {
        const cust = stateIndex.customers?.get(p.pelanggan_id) || state.customers.find(c => c.id === p.pelanggan_id);
        const isGratis = Number(p.nominal || 0) === 0 || String(p.status_setor || '').toLowerCase().includes('gratis');
        const settled = isPaymentSettledStatus(p.status_setor);
        const badgeCls = isGratis
            ? 'bg-sky-500/15 text-sky-400'
            : settled
            ? 'bg-emerald-500/15 text-emerald-500'
            : 'bg-amber-500/15 text-amber-500';

        return `
            <tr onclick="openPaymentModal('${p.pelanggan_id}')" class="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer">
                <td class="p-2">
                    <div class="font-bold">${formatDateID(p.tanggal_bayar)}</div>
                    <div class="text-[10px] text-slate-400">${escapeHtml(p.waktu_wib || '-')}</div>
                </td>
                <td class="p-2">
                    <div class="font-bold text-amber-400">${escapeHtml(p.nama_pelanggan || '-')}</div>
                    <div class="text-[10px] text-slate-400">${escapeHtml(p.paket || '-')}</div>
                </td>
                <td class="p-2">
                    <div class="text-[11px] font-bold text-blue-400">${escapeHtml(p.periode_bulan || '-')}</div>
                    <div class="font-extrabold ${isGratis ? 'text-sky-400' : 'text-emerald-500'}">${formatRupiah(p.nominal)}</div>
                </td>
                <td class="p-2">
                    <div class="font-semibold text-[11px] text-slate-900 dark:text-white">${escapeHtml(p.nama_admin_klik_bayar || '-')}</div>
                    <span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${badgeCls}">${escapeHtml(p.status_setor || '-')}</span>
                </td>
                <td class="p-2 text-center" onclick="event.stopPropagation()">
                    <div class="flex flex-wrap justify-center gap-1">
                        <button onclick="openInvoiceSlipModal('${p.pelanggan_id}', '${p.id}')" class="p-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400" title="Struk E-Invoice">
                            <i class="fa-solid fa-print"></i>
                        </button>
                        ${cust && cust.nomor_wa ? `
                            <a href="${buildWaLink(cust, 'PAID', p)}" target="_blank" class="p-1.5 rounded-lg bg-emerald-600 text-white" title="Kirim Bukti WA">
                                <i class="fa-brands fa-whatsapp"></i>
                            </a>
                        ` : ''}
                    </div>
                </td>
            </tr>
        `;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('trx_rb', list.length, visibleList.length, 5, 'renderRiwayatBayarTab') : '');
}

// ================= MODAL CRUD TRANSAKSI ARUS KAS =================
function detectLinkedTransaksiInfo(trx) {
    if (!trx || !trx.id) return null;
    const id = String(trx.id);
    const linkedPay = (state.payments || []).find(p => p.transaksi_id === id);
    if (linkedPay) return `Terhubung ke Riwayat Bayar "${linkedPay.nama_pelanggan || '-'}" (${linkedPay.periode_bulan || '-'}). Perubahan nominal/tanggal ikut disinkronkan otomatis; Jenis dikunci agar akuntansi tetap konsisten.`;
    if (id.startsWith('TRX-BP-')) return 'Terhubung ke Biaya Pasang PSB Mitra / Agen. Perubahan nominal ikut memperbarui Biaya Pasang prospek terkait; Jenis dikunci.';
    if (id.startsWith('TRX-SK-')) return 'Terhubung ke Setor Kantor otomatis pembayaran pelanggan. Jenis transaksi dikunci.';
    const linkedFee = (state.prospek || []).filter(p => p.transaksi_fee_id === id);
    if (linkedFee.length > 0) return `Terhubung ke Pencairan Fee PSB (${linkedFee.length} prospek). Jenis transaksi dikunci.`;
    const linkedProv = (state.prospek || []).filter(p => p.transaksi_komisi_provider_id === id);
    if (linkedProv.length > 0) return `Terhubung ke Komisi PSB Provider (${linkedProv.length} prospek). Jenis transaksi dikunci.`;
    if (String(trx.keterangan || '').includes('[GAJI_POKOK:')) return 'Terhubung ke riwayat pencairan terdahulu. Jenis transaksi dikunci.';
    if (String(trx.keterangan || '').includes('[KOMISI:')) return 'Terhubung ke Pencairan Komisi Bulanan mitra. Jenis transaksi dikunci.';
    return null;
}

async function openTransaksiModal(editId = null) {
    if (!isSuper()) return;
    if (editId) {
        if (!(await syncBeforeWrite())) return;
    }
    const titleEl = document.getElementById('trxModalTitle');
    const warnEl = document.getElementById('trxLinkedWarn');
    const jenisEl = document.getElementById('tJenis');

    if (editId) {
        const t = stateIndex.transactions?.get(editId) || state.transactions.find(x => x.id === editId);
        if (!t) { renderAll(); showToast('Transaksi sudah dihapus oleh admin lain.', true); return; }
        if (titleEl) titleEl.textContent = 'Edit Transaksi Kas';
        document.getElementById('tId').value = t.id;
        document.getElementById('tTanggal').value = t.tanggal || getWIBDateISO();
        if (jenisEl) jenisEl.value = t.jenis || 'Pengeluaran';
        syncTrxCategoryDropdown(t.kategori || '');
        document.getElementById('tNominal').value = Number(t.nominal || 0);
        document.getElementById('tKeterangan').value = t.keterangan || '';

        const linkInfo = detectLinkedTransaksiInfo(t);
        if (warnEl) {
            if (linkInfo) {
                warnEl.innerHTML = `<i class="fa-solid fa-link mr-1"></i>${escapeHtml(linkInfo)}`;
                warnEl.classList.remove('hidden');
            } else {
                warnEl.innerHTML = '';
                warnEl.classList.add('hidden');
            }
        }
        if (jenisEl) jenisEl.disabled = Boolean(linkInfo);
    } else {
        if (titleEl) titleEl.textContent = 'Catat Transaksi Kas';
        document.getElementById('tId').value = '';
        document.getElementById('tTanggal').value = getWIBDateISO();
        if (jenisEl) {
            jenisEl.disabled = false;
            jenisEl.value = 'Pengeluaran';
        }
        if (warnEl) {
            warnEl.innerHTML = '';
            warnEl.classList.add('hidden');
        }
        document.getElementById('tNominal').value = '';
        document.getElementById('tKeterangan').value = '';
        syncTrxCategoryDropdown();
    }
    openModal('transaksiModal');
}

function syncTrxCategoryDropdown(selectedCat = '') {
    const jenis = document.getElementById('tJenis').value;
    const cats = state.categories.filter(c => c.jenis === jenis).map(c => c.nama_kategori);

    if (jenis === 'Pemasukan' && !cats.some(c => c.toLowerCase() === 'komisi psb')) {
        cats.push('Komisi PSB');
    }
    if (jenis === 'Pengeluaran') {
        ['Setor Kantor', 'Fee PSB Mitra', 'Komisi Bulanan Mitra', 'Gaji Internal'].forEach(nama => {
            if (!cats.some(c => c.toLowerCase() === nama.toLowerCase())) cats.push(nama);
        });
    }
    if (selectedCat && !cats.includes(selectedCat)) {
        cats.unshift(selectedCat);
    }

    const sel = document.getElementById('tKategori');
    if (!sel) return;
    sel.innerHTML = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    if (selectedCat) sel.value = selectedCat;
}

async function saveTransaksi() {
    if (!isSuper()) return;
    const editId = (document.getElementById('tId')?.value || '').trim();
    const nominal = Number(document.getElementById('tNominal').value || 0);
    if (nominal <= 0) { showToast('Nominal wajib lebih dari 0!', true); return; }

    const payload = {
        tanggal: document.getElementById('tTanggal').value || getWIBDateISO(),
        jenis: document.getElementById('tJenis').value,
        kategori: document.getElementById('tKategori').value,
        nominal: nominal,
        keterangan: document.getElementById('tKeterangan').value.trim()
    };

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        const oldTrxSnap = editId ? (stateIndex.transactions?.get(editId) || state.transactions.find(x => x.id === editId)) : null;
        if (editId && !oldTrxSnap) {
            closeModal('transaksiModal', true);
            renderAll();
            showToast('Transaksi sudah dihapus oleh admin lain.', true);
            return;
        }
        // Kunci jenis transaksi jika terhubung dengan pembayaran/PSB/gaji/komisi
        if (oldTrxSnap && detectLinkedTransaksiInfo(oldTrxSnap)) {
            payload.jenis = oldTrxSnap.jenis;
        }

        try {
            if (editId) {
                const undoOps = [{ action: 'upsert', table: 'transaksi', row: { ...oldTrxSnap } }];

                const linkedPay = state.payments.find(p => p.transaksi_id === editId);
                const oldPaySnap = linkedPay ? { ...linkedPay } : null;
                const linkedSetorTrx = linkedPay ? (stateIndex.transactions?.get(`TRX-SK-${linkedPay.id}`) || state.transactions.find(t => t.id === `TRX-SK-${linkedPay.id}`)) : null;
                const oldSetorSnap = linkedSetorTrx ? { ...linkedSetorTrx } : null;
                const linkedProsp = editId.startsWith('TRX-BP-')
                    ? state.prospek.find(p => p.id === editId.replace('TRX-BP-', ''))
                    : null;
                const oldProspSnap = linkedProsp ? { ...linkedProsp } : null;

                await dbUpdate('transaksi', editId, payload);

                if (linkedPay) {
                    if (oldPaySnap) undoOps.push({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: oldPaySnap });
                    await dbUpdate('riwayat_bayar_pelanggan', linkedPay.id, {
                        nominal: nominal,
                        tanggal_bayar: payload.tanggal
                    });
                    if (linkedSetorTrx) {
                        if (oldSetorSnap) undoOps.push({ action: 'upsert', table: 'transaksi', row: oldSetorSnap });
                        await dbUpdate('transaksi', linkedSetorTrx.id, {
                            nominal: nominal,
                            tanggal: payload.tanggal
                        });
                    }
                }

                if (linkedProsp) {
                    if (oldProspSnap) undoOps.push({ action: 'upsert', table: 'prospek_psb', row: oldProspSnap });
                    await dbUpdate('prospek_psb', linkedProsp.id, { biaya_pasang: nominal });
                }

                // Sinkron edit nominal ke Fee Marketing (jika transaksi terhubung ke 1 prospek)
                const feeProspeks = state.prospek.filter(p => p.transaksi_fee_id === editId);
                if (feeProspeks.length === 1) {
                    undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...feeProspeks[0] } });
                    await dbUpdate('prospek_psb', feeProspeks[0].id, { fee_marketing: nominal });
                }

                // Sinkron edit nominal ke Komisi PSB Provider (jika transaksi terhubung ke 1 prospek)
                const provKomProspeks = state.prospek.filter(p => p.transaksi_komisi_provider_id === editId);
                if (provKomProspeks.length === 1) {
                    undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...provKomProspeks[0] } });
                    await dbUpdate('prospek_psb', provKomProspeks[0].id, { komisi_provider: nominal });
                }

                const reloadList = ['transaksi'];
                if (linkedPay) reloadList.push('riwayat_bayar_pelanggan', 'user_admin');
                if (linkedProsp || feeProspeks.length === 1 || provKomProspeks.length === 1) reloadList.push('prospek_psb');
                await reloadSupabaseTables(reloadList);
                if (linkedPay) await reconcileAllAdminBalancesInDB(false);

                await logAudit('TRANSAKSI', 'TRANSAKSI', `Edit transaksi ${payload.kategori} (${formatRupiah(nominal)})`, undoOps.length ? {
                    ops: undoOps,
                    reconcileBalances: Boolean(oldPaySnap)
                } : null);
                closeModal('transaksiModal', true);
                renderAll();
                showToast('Transaksi kas berhasil diperbarui!');
            } else {
                const newTrxId = genId('TRX');
                await dbInsert('transaksi', {
                    id: newTrxId,
                    ...payload,
                    admin_id: state.user.id
                });
                await logAudit('TRANSAKSI', 'TRANSAKSI', `Tambah transaksi ${payload.kategori} (${formatRupiah(nominal)})`, {
                    ops: [{ action: 'delete', table: 'transaksi', id: newTrxId }]
                });
                closeModal('transaksiModal', true);
                await reloadSupabaseTables(['transaksi']);
                renderAll();
                showToast('Transaksi kas tercatat!');
            }
        } catch (e) {
            console.error('saveTransaksi Error:', e);
        }
    });
}

async function deleteTransaksi(id) {
    if (!isSuper()) return;

    const trx = stateIndex.transactions?.get(id) || state.transactions.find(t => t.id === id);
    if (!trx) { renderAll(); showToast('Transaksi sudah dihapus sebelumnya.', true); return; }

    const linkedPay = state.payments.find(p => p.transaksi_id === id);
    const linkedFeeProspeks = state.prospek.filter(p => p.transaksi_fee_id === id);
    const linkedProvProspeks = state.prospek.filter(p => p.transaksi_komisi_provider_id === id);
    const isAutoSetorTrx = id.startsWith('TRX-SK-');
    const isManualSetorTrx = !isAutoSetorTrx && trx.jenis === 'Pengeluaran' && String(trx.kategori || '').toLowerCase().trim() === 'setor kantor';

    if (isManualSetorTrx) {
        showToast('Transaksi Setor Kantor manual harus dibatalkan lewat Master -> Riwayat -> Undo agar status setor riwayat bayar ikut kembali!', true);
        return;
    }

    let confirmMsg = `Hapus catatan kas "${trx.kategori}" sebesar ${formatRupiah(trx.nominal)} dari pembukuan?`;
    if (linkedPay) {
        confirmMsg = `Transaksi ini terhubung dengan Riwayat Bayar "${linkedPay.nama_pelanggan}" (${linkedPay.periode_bulan} - ${formatRupiah(linkedPay.nominal)}). Menghapus transaksi ini akan OTOMATIS menghapus riwayat bayar pelanggan, mengembalikan status tagihan, dan menyinkronkan saldo admin. Lanjutkan?`;
    } else if (linkedFeeProspeks.length > 0) {
        confirmMsg = `Transaksi Fee PSB ini terhubung ke ${linkedFeeProspeks.length} prospek Mitra / Agen. Menghapusnya otomatis mereset status Fee menjadi "Belum Cair". Lanjutkan?`;
    } else if (linkedProvProspeks.length > 0) {
        confirmMsg = `Transaksi Komisi Provider ini terhubung ke ${linkedProvProspeks.length} prospek Mitra / Agen. Menghapusnya otomatis mereset status Komisi Provider menjadi "Belum Masuk". Lanjutkan?`;
    } else if (isAutoSetorTrx) {
        confirmMsg = `Menghapus Setor Kantor otomatis ini akan mengembalikan status setor pembayaran terkait menjadi "Belum Setor Kantor". Lanjutkan?`;
    }

    askConfirm(
        'Hapus Transaksi Pembukuan',
        confirmMsg,
        async () => {
            if (linkedPay) {
                await deletePaymentUnified({ paymentId: linkedPay.id, transactionId: id });
                return;
            }

            if (!(await syncBeforeWrite())) return;
            const freshTrx = stateIndex.transactions?.get(id) || state.transactions.find(t => t.id === id);
            if (!freshTrx) { renderAll(); return; }

            const undoOps = [{ action: 'upsert', table: 'transaksi', row: { ...freshTrx } }];
            let needReconcile = false;

            try {
                // Reset Fee PSB Mitra terkait
                const freshFeeProsp = state.prospek.filter(p => p.transaksi_fee_id === id);
                for (const pr of freshFeeProsp) {
                    undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...pr } });
                    await dbUpdate('prospek_psb', pr.id, { status_fee: 'Belum Cair', transaksi_fee_id: null });
                }

                // Reset Komisi PSB Provider terkait
                const freshProvProsp = state.prospek.filter(p => p.transaksi_komisi_provider_id === id);
                for (const pr of freshProvProsp) {
                    undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...pr } });
                    await dbUpdate('prospek_psb', pr.id, { status_komisi_provider: 'Belum Masuk', transaksi_komisi_provider_id: null });
                }

                // Reset Setor Kantor otomatis (TRX-SK-PAY...)
                if (isAutoSetorTrx) {
                    const targetPayId = id.replace('TRX-SK-', '');
                    const targetPay = state.payments.find(p => p.id === targetPayId);
                    if (targetPay) {
                        undoOps.push({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: { ...targetPay } });
                        await dbUpdate('riwayat_bayar_pelanggan', targetPay.id, { status_setor: 'Belum Setor Kantor' });
                        needReconcile = true;
                    }
                }

                await dbDelete('transaksi', id);
                const reloadList = ['transaksi'];
                if (freshFeeProsp.length > 0 || freshProvProsp.length > 0) reloadList.push('prospek_psb');
                if (needReconcile) reloadList.push('riwayat_bayar_pelanggan', 'user_admin');
                await reloadSupabaseTables(reloadList);
                if (needReconcile) await reconcileAllAdminBalancesInDB(false);

                await logAudit('TRANSAKSI', 'TRANSAKSI', `Hapus transaksi ${freshTrx.kategori} (${formatRupiah(freshTrx.nominal)})`, {
                    ops: undoOps,
                    reconcileBalances: needReconcile
                });
                renderAll();
                showToast('Transaksi & data terkait berhasil disinkronkan!');
            } catch (e) {
                console.error('deleteTransaksi Error:', e);
            }
        }
    );
}