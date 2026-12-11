// ============================================================
// MODUL PELANGGAN, CRUD, FOTO RUMAH & RIWAYAT BAYAR 12 BULAN (modules/customers.js)
// ============================================================

function resetCustFilters() {
    ['custSearch', 'custDayFrom', 'custDayTo', 'custInstallDayFrom', 'custInstallDayTo', 'custInstallFrom', 'custInstallTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    ['custProvFilter', 'custPkgFilter', 'custStatusFilter'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = 'ALL';
    });
    const sortEl = document.getElementById('custSortBy');
    if (sortEl) sortEl.value = 'INSTALL_DESC';
    const aEl = document.getElementById('custAdminFilter');
    if (aEl && !isCollector()) aEl.value = 'ALL';
    if (typeof resetTableLimit === 'function') resetTableLimit('customers');
    renderCustomers();
    showToast('Filter Pelanggan direset.');
}

function renderCustomers() {
    if (!state.user || isMarketing()) return;
    const q = (document.getElementById('custSearch')?.value || '').toLowerCase();
    const provF = document.getElementById('custProvFilter')?.value || 'ALL';
    const pkgF = document.getElementById('custPkgFilter')?.value || 'ALL';
    const admF = isCollector() ? state.user.id : (document.getElementById('custAdminFilter')?.value || 'ALL');
    const stF = document.getElementById('custStatusFilter')?.value || 'ALL';
    const dayFrom = parseInt(document.getElementById('custDayFrom')?.value) || 1;
    const dayTo = parseInt(document.getElementById('custDayTo')?.value) || 31;

    const instDayFromRaw = parseInt(document.getElementById('custInstallDayFrom')?.value);
    const instDayToRaw = parseInt(document.getElementById('custInstallDayTo')?.value);
    const hasInstDayFilter = !isNaN(instDayFromRaw) || !isNaN(instDayToRaw);
    const instDayFrom = !isNaN(instDayFromRaw) ? instDayFromRaw : 1;
    const instDayTo = !isNaN(instDayToRaw) ? instDayToRaw : 31;

    const instFrom = document.getElementById('custInstallFrom')?.value || '';
    const instTo = document.getElementById('custInstallTo')?.value || '';

    // 1. baseList (tanpa potong status) untuk 9 kartu statistik Pelanggan
    const baseList = state.customers.filter(c => {
        if (admF !== 'ALL' && c.admin_id !== admF) return false;
        if (provF !== 'ALL' && c.provider_id !== provF) return false;
        if (pkgF !== 'ALL' && c.paket_id !== pkgF) return false;
        const bDay = Number(c.tanggal_penagihan || 1);
        if (bDay < dayFrom || bDay > dayTo) return false;
        if (hasInstDayFilter) {
            const pParts = String(c.tanggal_pasang || '').split('-');
            const pDay = pParts.length >= 3 ? Number(pParts[2]) : 0;
            if (!pDay || pDay < instDayFrom || pDay > instDayTo) return false;
        }
        if (instFrom && (!c.tanggal_pasang || c.tanggal_pasang < instFrom)) return false;
        if (instTo && (!c.tanggal_pasang || c.tanggal_pasang > instTo)) return false;
        if (q && !(c.nama_ktp.toLowerCase().includes(q) || (c.nomor_wa || '').includes(q) || (c.alamat || '').toLowerCase().includes(q) || (c.catatan || '').toLowerCase().includes(q))) return false;
        return true;
    });

    // 2. list (sesuai filter status kartu yang diklik) untuk tabel Pelanggan
    const list = baseList.filter(c => {
        if (stF === 'ALL') return c.status !== 'Putus';
        if (stF === 'AKTIF') return c.status !== 'Putus';
        if (stF === 'UNPAID') return c.status !== 'Lunas' && c.status !== 'Putus';
        if (stF === 'Telat Bayar') return c.status === 'Telat Bayar' || c.status === 'Nunggak';
        if (stF === 'Pelanggan Baru') return isClientBaruBulanIni(c);
        return c.status === stF;
    });

    const sortBy = document.getElementById('custSortBy')?.value || 'INSTALL_DESC';
    if (sortBy === 'NAME_ASC') {
        list.sort((a, b) => String(a.nama_ktp || '').localeCompare(String(b.nama_ktp || ''), 'id', { sensitivity: 'base' }));
    } else if (sortBy === 'BILL_DAY') {
        list.sort((a, b) => (Number(a.tanggal_penagihan || 1) - Number(b.tanggal_penagihan || 1)) || String(a.nama_ktp || '').localeCompare(String(b.nama_ktp || ''), 'id'));
    } else if (sortBy === 'PRIORITY') {
        const rank = s => s === 'Nunggak' ? 0 : s === 'Telat Bayar' ? 1 : s === 'Belum Bayar' ? 2 : s === 'Pelanggan Baru' ? 3 : s === 'Lunas' ? 4 : 5;
        list.sort((a, b) => (rank(a.status) - rank(b.status)) || (Number(a.tanggal_penagihan || 1) - Number(b.tanggal_penagihan || 1)));
    } else {
        // INSTALL_DESC: Pasang Terbaru di paling atas
        list.sort((a, b) => String(b.tanggal_pasang || '').localeCompare(String(a.tanggal_pasang || '')) || String(b.id || '').localeCompare(String(a.id || '')));
    }

    filteredExportData.customers = list;

    const isUnfilteredScope = provF === 'ALL' && pkgF === 'ALL' && !q && dayFrom === 1 && dayTo === 31 && !hasInstDayFilter && !instFrom && !instTo;
    if (typeof _scopedCustsForSetor !== 'undefined') _scopedCustsForSetor.PELANGGAN = baseList;
    if (typeof _scopedUnfilteredFlag !== 'undefined') _scopedUnfilteredFlag.PELANGGAN = isUnfilteredScope;

    const custSummary = buildBillingSummaryCardsHTML(baseList, admF, isUnfilteredScope, 'PELANGGAN', stF);
    const cardsBox = document.getElementById('customerSummaryCards');
    if (cardsBox) cardsBox.innerHTML = custSummary.html;

    const custTitleMap = {
        ALL: 'Client Aktif',
        AKTIF: 'Client Aktif',
        UNPAID: 'Prioritas (Belum Lunas)',
        Lunas: 'Sudah Lunas',
        'Belum Bayar': 'Belum Bayar',
        'Telat Bayar': 'Telat Bayar & Nunggak',
        Nunggak: 'Nunggak (Bulan Lalu)',
        'Pelanggan Baru': 'Client Baru Bulan Ini',
        Putus: 'Putus Langganan'
    };
    const custTitleEl = document.getElementById('custTableTitleText');
    if (custTitleEl) custTitleEl.textContent = custTitleMap[stF] || stF;
    const custSumEl = document.getElementById('custTableSummary');
    if (custSumEl) {
        const totalRp = list.reduce((s, c) => s + (c.status === 'Lunas' || c.status === 'Putus' ? getPackagePrice(c.paket_id) : getEffectiveBillInfo(c).effectiveBill), 0);
        custSumEl.textContent = `${list.length} Client • ${formatStatRupiah(totalRp, 'cust_AKTIF')}`;
    }

    const tbody = document.getElementById('customerTableBody');
    const tableWrap = document.getElementById('customerTableWrap');
    const mobileBox = document.getElementById('customerMobileCards');
    if (!tbody) return;

    const isMobile = typeof isMobileCardViewport === 'function' && isMobileCardViewport() && Boolean(mobileBox);
    if (!list.length) {
        if (isMobile) {
            if (tableWrap) tableWrap.classList.add('hidden');
            tbody.innerHTML = '';
            mobileBox.classList.remove('hidden');
            mobileBox.innerHTML = `<div class="p-6 text-center text-xs text-slate-400">Tidak ada data pelanggan yang sesuai filter.</div>`;
        } else {
            if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
            if (tableWrap) tableWrap.classList.remove('hidden');
            tbody.innerHTML = `<tr><td colspan="4" class="p-6 text-center text-slate-400">Tidak ada data pelanggan yang sesuai filter.</td></tr>`;
        }
        return;
    }

    const filterSig = [q, provF, pkgF, admF, stF, sortBy, dayFrom, dayTo, hasInstDayFilter ? `${instDayFrom}-${instDayTo}` : '', instFrom, instTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('customers', filterSig) : list.length;
    const visibleList = list.slice(0, limit);

    const curWibC = getWIBParts();
    const curYC = Number(curWibC.year);
    const curMC = Number(curWibC.month) - 1;

    if (isMobile) {
        if (tableWrap) tableWrap.classList.add('hidden');
        tbody.innerHTML = '';
        mobileBox.classList.remove('hidden');
        mobileBox.innerHTML = visibleList.map(c => {
            const bill = getEffectiveBillInfo(c);
            const isNewPaid = isClientBaruBulanIni(c) && c.status === 'Lunas';
            const umC = (c.status !== 'Lunas' && c.status !== 'Putus' && typeof getUnpaidMonthsUpTo === 'function')
                ? getUnpaidMonthsUpTo(c, curYC, curMC) : [];
            const firstUnpaidC = umC.length > 0 ? umC[0] : null;
            const hasPrevArrearsC = firstUnpaidC && (firstUnpaidC.year < curYC || (firstUnpaidC.year === curYC && firstUnpaidC.monthIdx < curMC));
            const isArrearsCard = c.status === 'Nunggak' || hasPrevArrearsC;
            const adjMini = bill.carryOver > 0
                ? `<div class="text-[10px] text-emerald-500 font-semibold text-right">+ Titip ${formatRupiah(bill.carryOver)}</div>`
                : bill.carryOver < 0
                ? `<div class="text-[10px] text-rose-400 font-semibold text-right">- Kurang ${formatRupiah(Math.abs(bill.carryOver))}</div>`
                : '';
            const tagged = c.status !== 'Lunas' && c.status !== 'Putus' && typeof getCustomerTaggedInfo === 'function'
                ? getCustomerTaggedInfo(c.id) : null;

            let primaryBtns = '';
            if (c.status === 'Putus') {
                primaryBtns = isSuper()
                    ? `<button type="button" onclick="aktifkanKembaliPelanggan('${c.id}')" class="m-btn-main bg-emerald-600 text-white shadow"><i class="fa-solid fa-rotate-right"></i> Aktifkan</button>`
                    : `<button type="button" onclick="openPaymentModal('${c.id}')" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200"><i class="fa-solid fa-receipt text-amber-500"></i> Riwayat</button>`;
            } else if (c.status === 'Lunas') {
                primaryBtns = `
                    <button type="button" onclick="openPaymentModal('${c.id}')" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200"><i class="fa-solid fa-receipt text-amber-500"></i> Riwayat</button>
                    ${c.nomor_wa
                        ? `<a href="https://wa.me/${cleanPhone62(c.nomor_wa)}" target="_blank" class="m-btn-main bg-emerald-600 text-white"><i class="fa-brands fa-whatsapp"></i> Chat WA</a>`
                        : `<button type="button" onclick="copyCustomerData('${c.id}')" class="m-btn-main bg-teal-600 text-white"><i class="fa-solid fa-copy"></i> Copy</button>`}
                `;
            } else {
                primaryBtns = `
                    <button type="button" onclick="prosesBayarTagihan('${c.id}')" class="m-btn-main gold-gradient text-slate-950 shadow"><i class="fa-solid fa-check"></i> Bayar</button>
                    <button type="button" onclick="triggerTagihWa('${c.id}')" class="m-btn-main ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-600 text-white'}"><i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih WA'}</button>
                `;
            }

            return `
            <div onclick="openPaymentModal('${c.id}')" class="m-card ${isArrearsCard ? 'm-card-arrears' : ''}">
                <div class="m-card-top">
                    <div class="min-w-0 flex-1">
                        <div class="m-card-name truncate">${escapeHtml(c.nama_ktp)}</div>
                        <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${statusBadge(c.status)}">${typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status}</span>
                            ${hasPrevArrearsC ? `<span class="inline-block px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-extrabold">${umC.length} Bln (${escapeHtml(firstUnpaidC.label)})</span>` : ''}
                            ${isNewPaid ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold bg-cyan-500/15 text-cyan-500 border-cyan-500/30">Client Baru</span>` : ''}
                        </div>
                    </div>
                    <div class="shrink-0">
                        <div class="m-card-amt">${formatRupiah(bill.basePrice)}<span class="text-[10px] font-normal text-slate-400">/bln</span></div>
                        ${adjMini}
                    </div>
                </div>
                <div class="m-card-meta">
                    <div class="truncate"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(c.provider_id))}</span> • ${escapeHtml(getPackageLabel(c.paket_id))} • <b class="text-amber-400 font-bold">Tgl ${c.tanggal_penagihan || '-'}</b></div>
                    <div class="truncate mt-0.5">${escapeHtml(c.alamat || '-')} • Agen: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getAdminName(c.admin_id))}</span></div>
                    <div class="text-[10.5px] text-slate-400 mt-0.5">Pasang: ${formatDateID(c.tanggal_pasang)} • ${c.total_kali_bayar || 0}x Bayar${c.status === 'Putus' && c.tanggal_putus ? ` • <span class="text-rose-400 font-semibold">Putus ${formatDateID(c.tanggal_putus)}</span>` : ''}</div>
                    ${c.catatan ? `<div class="dash-note-box"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(c.catatan)}</div>` : ''}
                </div>
                <div class="m-card-actions" onclick="event.stopPropagation()">
                    ${primaryBtns}
                    <button type="button" onclick="openCustomerQuickSheet('${c.id}', 'customers')" class="m-btn-more" title="Aksi lainnya (Rute, Maps, Foto, Copy Data, Edit, Hapus)">
                        <i class="fa-solid fa-ellipsis"></i>
                    </button>
                </div>
            </div>`;
        }).join('') + (typeof buildLoadMoreCardHTML === 'function' ? buildLoadMoreCardHTML('customers', list.length, visibleList.length, 'renderCustomers') : '');
        return;
    }

    if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
    if (tableWrap) tableWrap.classList.remove('hidden');

    tbody.innerHTML = visibleList.map(c => {
        const bill = getEffectiveBillInfo(c);
        const hasPhoto = Boolean(c.foto_rumah);
        const isNewPaid = isClientBaruBulanIni(c) && c.status === 'Lunas';
        const umC = (c.status !== 'Lunas' && c.status !== 'Putus' && typeof getUnpaidMonthsUpTo === 'function')
            ? getUnpaidMonthsUpTo(c, curYC, curMC) : [];
        const firstUnpaidC = umC.length > 0 ? umC[0] : null;
        const hasPrevArrearsC = firstUnpaidC && (firstUnpaidC.year < curYC || (firstUnpaidC.year === curYC && firstUnpaidC.monthIdx < curMC));
        const rowBgC = (c.status === 'Nunggak' || hasPrevArrearsC) ? 'bg-red-500/[0.05]' : '';
        const adjBadge = bill.carryOver > 0
            ? `<div class="text-[10px] text-emerald-500 font-semibold">+ Titip ${formatRupiah(bill.carryOver)}</div>`
            : bill.carryOver < 0
            ? `<div class="text-[10px] text-rose-400 font-semibold">- Kurang ${formatRupiah(Math.abs(bill.carryOver))}</div>`
            : '';

        return `
        <tr onclick="openPaymentModal('${c.id}')" class="${rowBgC} hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition" title="Klik baris pelanggan untuk membuka riwayat pembayaran">
            <td class="p-2">
                <div class="text-sm sm:text-[15px] font-bold text-amber-400 leading-snug">${escapeHtml(c.nama_ktp)}</div>
                ${c.nomor_wa ? `
                    <a href="https://wa.me/${cleanPhone62(c.nomor_wa)}" target="_blank" onclick="event.stopPropagation()" class="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-bold text-[11px]" title="Buka chat WhatsApp kosong">
                        <i class="fa-brands fa-whatsapp"></i> ${escapeHtml(c.nomor_wa)}
                    </a>
                ` : '<div class="text-[11px] text-slate-400">-</div>'}
                <div class="text-xs sm:text-[13px] text-slate-900 dark:text-white mt-1 leading-snug">${escapeHtml(c.alamat || '-')}</div>
                ${c.catatan ? `<div class="text-[11px] text-amber-600 dark:text-amber-300 italic mt-0.5"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(c.catatan)}</div>` : ''}
            </td>
            <td class="p-2">
                <div class="text-[11px] text-slate-400 font-semibold"><span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getProviderName(c.provider_id))}</span> • ${escapeHtml(getPackageLabel(c.paket_id))}</div>
                <div class="text-sm sm:text-[15px] font-extrabold mt-0.5">${formatRupiah(bill.basePrice)}<span class="text-[10px] font-normal text-slate-400">/bln</span></div>
                ${adjBadge}
                <div class="text-[11px] text-slate-400 font-semibold mt-0.5">Agen: <span class="text-slate-900 dark:text-white font-bold">${escapeHtml(getAdminName(c.admin_id))}</span></div>
                <div class="mt-1" onclick="event.stopPropagation()">
                    <button onclick="copyCustomerData('${c.id}')" class="px-2 py-0.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-400 font-bold text-[10px]" title="Salin Data Pelanggan">
                        <i class="fa-solid fa-copy mr-0.5"></i> Copy Data
                    </button>
                </div>
            </td>
            <td class="p-2">
                <div class="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300">Tgl Tagih: <b class="text-amber-400">Tgl ${c.tanggal_penagihan || '-'}</b></div>
                <div class="text-[10px] text-slate-400 mt-0.5">Pasang: ${formatDateID(c.tanggal_pasang)}</div>
                ${c.status === 'Putus' && c.tanggal_putus ? `<div class="text-[10px] text-rose-400 font-semibold mt-0.5">Putus: ${formatDateID(c.tanggal_putus)}</div>` : ''}
                <div class="text-[10px] text-slate-400 mb-1.5">${c.total_kali_bayar || 0}x Bayar</div>
                <div class="flex flex-wrap gap-1" onclick="event.stopPropagation()">
                    <button onclick="openRouteToCustomer('${c.id}')" class="px-2 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Rute dari Lokasi Saya">
                        <i class="fa-solid fa-route"></i> Rute
                    </button>
                    <button onclick="focusCustomerOnMap('${c.id}')" class="px-2 py-0.5 rounded bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 font-bold text-[10px]" title="Lihat Titik di Maps ApkWeb">
                        <i class="fa-solid fa-map-pin"></i> Maps
                    </button>
                    <button onclick="openCustomerPhotoModal('${c.id}')" class="px-2 py-0.5 rounded ${hasPhoto ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-500/15 text-slate-400'} font-bold text-[10px]" title="${hasPhoto ? 'Lihat / Ganti Foto Rumah' : 'Upload Foto Rumah'}">
                        <i class="fa-solid fa-camera"></i> Foto
                    </button>
                </div>
            </td>
            <td class="p-2 text-center" onclick="event.stopPropagation()">
                <div class="flex flex-wrap justify-center items-center gap-1 mb-1.5">
                    <span onclick="openPaymentModal('${c.id}')" class="inline-block px-2 py-0.5 rounded border text-[11px] font-bold cursor-pointer ${statusBadge(c.status)}">${typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status}</span>
                    ${hasPrevArrearsC ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-extrabold bg-red-600 text-white border-red-500">${umC.length} Bln (${escapeHtml(firstUnpaidC.label)})</span>` : ''}
                    ${isNewPaid ? `<span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold bg-cyan-500/15 text-cyan-500 border-cyan-500/30">Client Baru</span>` : ''}
                </div>
                <div class="flex flex-wrap justify-center gap-1">
                    ${c.status !== 'Lunas' && c.status !== 'Putus' ? `
                        ${(() => {
                            const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(c.id) : null;
                            return `<button onclick="triggerTagihWa('${c.id}')" class="px-2 py-1 rounded-lg ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-500/15 text-emerald-500'} font-bold text-[10px]" title="${tagged ? `Sudah ditagih (${escapeHtml(tagged.at)}) • Klik untuk kirim ulang` : 'Kirim WA Tagihan'}">
                                <i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih'}
                            </button>`;
                        })()}
                        <button onclick="openInvoiceSlipModal('${c.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="${typeof isCustomerNewFirstBill === 'function' && isCustomerNewFirstBill(c) ? 'E-Invoice Tagihan Pertama' : 'E-Invoice Tagihan'}">
                            <i class="fa-solid fa-file-invoice"></i> Invoice
                        </button>
                        ${isSuper() ? `<button onclick="prosesRegistrasiGratis('${c.id}')" class="px-2 py-1 rounded-lg bg-sky-600 text-white font-bold text-[10px]" title="Registrasi Gratis">Reg</button>` : ''}
                        <button onclick="prosesBayarTagihan('${c.id}')" class="px-2 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px]">Bayar</button>
                    ` : ''}
                    ${isSuper() && c.status === 'Putus' ? `
                        <button onclick="aktifkanKembaliPelanggan('${c.id}')" class="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] shadow" title="Aktifkan Kembali Pelanggan Mulai Bulan Ini (Tanpa Tunggakan Selama Putus)">
                            <i class="fa-solid fa-rotate-right"></i> Aktifkan
                        </button>
                    ` : ''}
                    ${isSuper() ? `
                        <button onclick="openCustomerModal('${c.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Pelanggan"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteCustomer('${c.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Pelanggan"><i class="fa-solid fa-trash"></i></button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('customers', list.length, visibleList.length, 4, 'renderCustomers') : '');
}

function openCustomerQuickSheet(customerId, source = 'customers') {
    const c = stateIndex.customers?.get(customerId) || state.customers.find(x => x.id === customerId);
    if (!c || typeof openRowActionSheet !== 'function') return;
    const hasPhoto = Boolean(c.foto_rumah);
    const items = [
        {
            label: 'Riwayat Pembayaran',
            icon: 'fa-solid fa-receipt',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => openPaymentModal(c.id)
        }
    ];
    if (c.status !== 'Lunas' && c.status !== 'Putus') {
        items.push({
            label: (typeof isCustomerNewFirstBill === 'function' && isCustomerNewFirstBill(c)) ? 'E-Invoice Tagihan Pertama' : 'E-Invoice Tagihan',
            icon: 'fa-solid fa-file-invoice',
            icoBg: 'bg-blue-500/15 text-blue-400',
            onClick: () => openInvoiceSlipModal(c.id)
        });
    }
    if (isSuper() && c.status !== 'Lunas' && c.status !== 'Putus') {
        items.push({
            label: 'Registrasi Gratis',
            icon: 'fa-solid fa-user-check',
            icoBg: 'bg-sky-500/15 text-sky-400',
            onClick: () => prosesRegistrasiGratis(c.id)
        });
    }
    if (c.nomor_wa) {
        items.push({
            label: 'Chat WhatsApp',
            icon: 'fa-brands fa-whatsapp',
            icoBg: 'bg-emerald-500/15 text-emerald-500',
            onClick: () => window.open(`https://wa.me/${cleanPhone62(c.nomor_wa)}`, '_blank')
        });
    }
    items.push(
        {
            label: 'Rute Google Maps',
            icon: 'fa-solid fa-route',
            icoBg: 'bg-blue-500/15 text-blue-400',
            onClick: () => openRouteToCustomer(c.id)
        },
        {
            label: 'Lihat Titik di Maps ApkWeb',
            icon: 'fa-solid fa-map-pin',
            icoBg: 'bg-purple-500/15 text-purple-400',
            onClick: () => focusCustomerOnMap(c.id)
        },
        {
            label: hasPhoto ? 'Lihat / Ganti Foto Rumah' : 'Upload Foto Rumah',
            icon: 'fa-solid fa-camera',
            icoBg: hasPhoto ? 'bg-sky-500/20 text-sky-400' : 'bg-slate-500/15 text-slate-400',
            badge: hasPhoto ? 'Ada' : '',
            onClick: () => openCustomerPhotoModal(c.id)
        },
        {
            label: 'Salin Data Pelanggan',
            icon: 'fa-solid fa-copy',
            icoBg: 'bg-teal-500/15 text-teal-400',
            onClick: () => copyCustomerData(c.id)
        }
    );
    if (isSuper() && c.status === 'Putus') {
        items.push({
            label: 'Aktifkan Kembali Pelanggan',
            icon: 'fa-solid fa-rotate-right',
            icoBg: 'bg-emerald-500/15 text-emerald-500',
            onClick: () => aktifkanKembaliPelanggan(c.id)
        });
    }
    if (isSuper()) {
        items.push({
            label: 'Edit Data Pelanggan',
            icon: 'fa-solid fa-pen',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => openCustomerModal(c.id)
        });
        if (source === 'customers') {
            items.push({
                label: 'Hapus Pelanggan',
                icon: 'fa-solid fa-trash',
                icoBg: 'bg-rose-500/15 text-rose-500',
                danger: true,
                onClick: () => deleteCustomer(c.id)
            });
        }
    }
    openRowActionSheet(
        c.nama_ktp,
        `${getProviderName(c.provider_id)} • ${getPackageLabel(c.paket_id)} • Tgl ${c.tanggal_penagihan || '-'}`,
        items
    );
}

async function aktifkanKembaliPelanggan(customerId) {
    if (!isSuper()) {
        showToast('Aksi Aktifkan Kembali hanya untuk Superadmin / Admin Kantor!', true);
        return;
    }
    const c = stateIndex.customers?.get(customerId) || state.customers.find(x => x.id === customerId);
    if (!c) { renderAll(); showToast('Data pelanggan tidak ditemukan.', true); return; }
    if (c.status !== 'Putus') {
        renderAll();
        showToast(`Pelanggan "${c.nama_ktp}" sudah berstatus aktif (${formatStatusLabel(c.status)}).`, true);
        return;
    }

    const todayISO = getWIBDateISO();
    const todayDay = Number(getWIBParts().day) || 1;
    askConfirm(
        'Aktifkan Kembali Pelanggan',
        `Aktifkan kembali "${c.nama_ktp}" mulai hari ini (${formatDateID(todayISO)})? Tanggal Pasang & Tanggal Tagih akan diperbarui ke hari ini (Tgl ${todayDay}), Tanggal Putus dikosongkan, dan bulan selama putus tidak akan menjadi tunggakan.`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshC = stateIndex.customers?.get(customerId) || state.customers.find(x => x.id === customerId);
            if (!freshC || freshC.status !== 'Putus') {
                renderAll();
                showToast('Status pelanggan sudah berubah oleh admin lain.', true);
                return;
            }

            const oldSnap = { ...freshC };
            const prevPutusStr = freshC.tanggal_putus ? ` (dari Putus ${formatDateID(freshC.tanggal_putus)})` : '';
            const reaktNote = `Reaktivasi ${formatDateID(todayISO)}${prevPutusStr}`;
            const oldCatatan = String(freshC.catatan || '').trim();
            const nextCatatan = oldCatatan ? `${oldCatatan} | ${reaktNote}` : reaktNote;

            try {
                await dbUpdate('pelanggan', freshC.id, {
                    status: 'Pelanggan Baru',
                    tanggal_pasang: todayISO,
                    tanggal_penagihan: todayDay,
                    tanggal_putus: null,
                    catatan: nextCatatan
                });

                await reloadSupabaseTables(['pelanggan']);
                if (typeof reconcileCustomerStateInDB === 'function') {
                    await reconcileCustomerStateInDB(freshC.id);
                }

                await logAudit('REAKTIVASI', 'PELANGGAN', `Aktifkan kembali pelanggan ${freshC.nama_ktp} mulai ${formatDateID(todayISO)}${prevPutusStr}`, {
                    ops: [{ action: 'upsert', table: 'pelanggan', row: oldSnap }],
                    reconcileCustomers: [freshC.id]
                });

                renderAll();
                showToast(`"${freshC.nama_ktp}" berhasil diaktifkan kembali dan siap ditagih bulan ini!`);
            } catch (e) {
                console.error('aktifkanKembaliPelanggan Error:', e);
                showToast('Gagal mengaktifkan kembali pelanggan: ' + (e.message || e), true);
            }
        }
    );
}

async function copyCustomerData(customerId) {
    const c = stateIndex.customers?.get(customerId) || state.customers.find(x => x.id === customerId);
    if (!c) { showToast('Data pelanggan tidak ditemukan.', true); return; }

    const linkedProsp = stateIndex.prospekByPelangganId?.get(c.id) || (state.prospek || []).find(p => p.pelanggan_id === c.id) || null;
    const isFu = linkedProsp && linkedProsp.status_psb === 'Follow Up';
    const biayaPasangVal = linkedProsp
        ? (isFu ? 0 : Number(linkedProsp.biaya_pasang || 0))
        : Number(c.biaya_pasang || 0);

    const text = [
        `Nama KTP: ${c.nama_ktp || '-'}`,
        `Nomor HP: ${c.nomor_wa || '-'}`,
        `Paket: ${getPackageLabel(c.paket_id)}`,
        `Biaya Pasang: ${formatRupiah(biayaPasangVal)}`,
        `Alamat: ${c.alamat || '-'}`,
        `Sharelok: ${c.sharelok || '-'}`,
        `Catatan: ${c.catatan || '-'}`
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
        showToast(`Data pelanggan "${c.nama_ktp}" berhasil disalin!`);
    } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        showToast(`Data pelanggan "${c.nama_ktp}" berhasil disalin!`);
    }
}

async function openCustomerModal(editId = null, skipSync = false) {
    if (!isSuper()) return;
    if (editId && !skipSync) {
        if (!(await syncBeforeWrite())) return;
    }

    document.getElementById('cProvider').innerHTML = state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
    document.getElementById('cAdmin').innerHTML = state.admins.filter(a => a.role !== 'marketing')
        .map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)}</option>`).join('');

    const latEl = document.getElementById('cLat');
    const lngEl = document.getElementById('cLng');
    const coordStEl = document.getElementById('cCoordStatus');
    const catEl = document.getElementById('cCatatan');
    const bpEl = document.getElementById('cBiayaPasang');
    const bpHintEl = document.getElementById('cBiayaPasangHint');

    if (editId) {
        const c = stateIndex.customers?.get(editId) || state.customers.find(x => x.id === editId);
        if (!c) { renderAll(); showToast('Data pelanggan sudah dihapus oleh admin lain.', true); return; }
        document.getElementById('custModalTitle').textContent = 'Edit Data Pelanggan';
        document.getElementById('cId').value = c.id;
        document.getElementById('cNama').value = c.nama_ktp;
        document.getElementById('cWa').value = c.nomor_wa || '';
        document.getElementById('cAlamat').value = c.alamat || '';
        document.getElementById('cSharelok').value = c.sharelok || '';

        const existingCoord = typeof extractLatLng === 'function' ? extractLatLng(c) : null;
        if (latEl) latEl.value = existingCoord ? existingCoord.lat : '';
        if (lngEl) lngEl.value = existingCoord ? existingCoord.lng : '';
        if (coordStEl) {
            coordStEl.innerHTML = existingCoord
                ? `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-circle-check mr-1"></i>Koordinat tersimpan: ${existingCoord.lat.toFixed(6)}, ${existingCoord.lng.toFixed(6)}</span>`
                : '';
        }

        document.getElementById('cTglPasang').value = c.tanggal_pasang || getWIBDateISO();
        document.getElementById('cTglTagih').value = c.tanggal_penagihan || 1;
        document.getElementById('cProvider').value = c.provider_id || '';
        syncPaketDropdown('cProvider', 'cPaket', c.paket_id);
        document.getElementById('cAdmin').value = c.admin_id || '';
        document.getElementById('cStatus').value = c.status || 'Pelanggan Baru';
        const tglPutusEl = document.getElementById('cTglPutus');
        if (tglPutusEl) tglPutusEl.value = c.tanggal_putus || '';
        if (catEl) catEl.value = c.catatan || '';
        if (typeof setFormPhotoPreview === 'function') setFormPhotoPreview('c', c.foto_rumah || '');

        const linkedProsp = stateIndex.prospekByPelangganId?.get(editId) || (state.prospek || []).find(p => p.pelanggan_id === editId) || null;
        if (bpEl) {
            const isFu = linkedProsp && linkedProsp.status_psb === 'Follow Up';
            bpEl.value = linkedProsp ? (isFu ? 0 : Number(linkedProsp.biaya_pasang || 0)) : 0;
            bpEl.readOnly = Boolean(isFu);
        }
        if (bpHintEl) {
            if (linkedProsp) {
                const bpTrx = stateIndex.transactions?.get(`TRX-BP-${linkedProsp.id}`) || state.transactions.find(t => t.id === `TRX-BP-${linkedProsp.id}`);
                bpHintEl.textContent = linkedProsp.status_psb === 'Follow Up'
                    ? 'Status PSB Follow Up (Rp 0)'
                    : bpTrx
                    ? 'Sinkron PSB & Pembukuan (Sudah masuk kas)'
                    : 'Sinkron PSB (Masuk kas saat Reg/Bayar pertama)';
            } else {
                bpHintEl.textContent = 'Opsional. Jika > 0, otomatis tercatat di Biaya Pasang & Invoice.';
            }
        }
    } else {
        document.getElementById('custModalTitle').textContent = 'Tambah Pelanggan Baru';
        document.getElementById('cId').value = '';
        document.getElementById('cNama').value = '';
        document.getElementById('cWa').value = '';
        document.getElementById('cAlamat').value = '';
        document.getElementById('cSharelok').value = '';
        if (latEl) latEl.value = '';
        if (lngEl) lngEl.value = '';
        if (coordStEl) coordStEl.innerHTML = '';
        document.getElementById('cTglPasang').value = getWIBDateISO();
        document.getElementById('cTglTagih').value = Number(getWIBParts().day);
        syncPaketDropdown('cProvider', 'cPaket');
        document.getElementById('cStatus').value = 'Pelanggan Baru';
        const tglPutusEl = document.getElementById('cTglPutus');
        if (tglPutusEl) tglPutusEl.value = '';
        if (catEl) catEl.value = '';
        if (bpEl) { bpEl.value = 0; bpEl.readOnly = false; }
        if (bpHintEl) bpHintEl.textContent = 'Opsional. Jika > 0, masuk Invoice pertama & kas saat Reg/Bayar.';
        if (typeof setFormPhotoPreview === 'function') setFormPhotoPreview('c', '');
    }
    toggleTanggalPutusField();
    openModal('customerModal');
}

function toggleTanggalPutusField() {
    const stEl = document.getElementById('cStatus');
    const wrap = document.getElementById('cTglPutusWrap');
    const input = document.getElementById('cTglPutus');
    if (!stEl || !wrap) return;
    if (stEl.value === 'Putus') {
        wrap.classList.remove('hidden');
        if (input && !input.value) input.value = getWIBDateISO();
    } else {
        wrap.classList.add('hidden');
    }
}

async function saveCustomer() {
    if (!isSuper()) return;
    const id = document.getElementById('cId').value;
    const namaKtp = toUpperText(document.getElementById('cNama').value.trim());
    const waVal = document.getElementById('cWa').value.trim();
    if (!namaKtp) { showToast('Nama KTP wajib diisi!', true); return; }

    const selectedPhotoFile = document.getElementById('cFotoFile')?.files?.[0] || null;
    const keepPhotoUrl = (document.getElementById('cFotoUrl')?.value || '').trim();

    const doSave = async () => {
        if (!(await syncBeforeWrite())) return;
        const oldCust = id ? (stateIndex.customers?.get(id) || state.customers.find(x => x.id === id)) : null;
        if (id && !oldCust) {
            closeModal('customerModal', true);
            renderAll();
            showToast('Pelanggan tersebut sudah dihapus oleh admin lain.', true);
            return;
        }

        let sharelokVal = document.getElementById('cSharelok').value.trim();
        let coord = typeof parseCoordsFromText === 'function' ? parseCoordsFromText(sharelokVal) : null;

        if (!coord && typeof isShortMapsUrl === 'function' && isShortMapsUrl(sharelokVal) && typeof resolveShortMapsUrl === 'function') {
            coord = await resolveShortMapsUrl(sharelokVal);
        }

        let finalLat = coord ? coord.lat : (parseFloat(document.getElementById('cLat')?.value) || null);
        let finalLng = coord ? coord.lng : (parseFloat(document.getElementById('cLng')?.value) || null);
        if ((finalLat === null || finalLng === null) && oldCust && oldCust.sharelok === sharelokVal && typeof extractLatLng === 'function') {
            const oldCoord = extractLatLng(oldCust);
            if (oldCoord) { finalLat = oldCoord.lat; finalLng = oldCoord.lng; }
        }

        const targetId = id || genId('CST');
        let finalFotoUrl = keepPhotoUrl;
        if (selectedPhotoFile) {
            finalFotoUrl = await uploadHousePhoto(selectedPhotoFile, targetId);
        }

        const nextStatus = document.getElementById('cStatus').value;
        const inputTglPutus = (document.getElementById('cTglPutus')?.value || '').trim();
        const tanggalPutusVal = nextStatus === 'Putus'
            ? (inputTglPutus || ((oldCust && oldCust.status === 'Putus' && oldCust.tanggal_putus) ? oldCust.tanggal_putus : getWIBDateISO()))
            : null;

        const payload = {
            nama_ktp: namaKtp,
            nomor_wa: waVal,
            alamat: toTitleCaseText(document.getElementById('cAlamat').value.trim()),
            sharelok: sharelokVal,
            foto_rumah: finalFotoUrl,
            latitude: finalLat,
            longitude: finalLng,
            tanggal_pasang: document.getElementById('cTglPasang').value || getWIBDateISO(),
            tanggal_penagihan: Math.min(31, Math.max(1, parseInt(document.getElementById('cTglTagih').value) || 1)),
            tanggal_putus: tanggalPutusVal,
            provider_id: document.getElementById('cProvider').value || null,
            paket_id: document.getElementById('cPaket').value || null,
            admin_id: document.getElementById('cAdmin').value || null,
            status: nextStatus,
            catatan: (document.getElementById('cCatatan')?.value || '').trim()
        };

        const biayaPasangVal = Math.max(0, Number(document.getElementById('cBiayaPasang')?.value || 0));

        try {
            if (id) {
                await dbUpdate('pelanggan', id, payload);

                const undoOps = oldCust ? [{ action: 'upsert', table: 'pelanggan', row: { ...oldCust } }] : [];
                const linkedProspeks = state.prospek.filter(p => p.pelanggan_id === id);

                if (linkedProspeks.length > 0) {
                    // Sinkronisasi penuh dua arah ke Prospek PSB yang terhubung (termasuk Biaya Pasang, Fee & Komisi)
                    for (const pr of linkedProspeks) {
                        undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...pr } });
                        const prPatch = {
                            nama_calon: payload.nama_ktp,
                            nomor_wa: payload.nomor_wa,
                            alamat: payload.alamat,
                            sharelok: payload.sharelok,
                            provider_id: payload.provider_id,
                            paket_id: payload.paket_id,
                            catatan: payload.catatan,
                            foto_rumah: finalFotoUrl
                        };

                        if (pr.status_psb !== 'Follow Up') {
                            const paketChanged = payload.paket_id !== pr.paket_id;
                            const bpChanged = biayaPasangVal !== Number(pr.biaya_pasang || 0);
                            prPatch.biaya_pasang = biayaPasangVal;

                            if (paketChanged || bpChanged) {
                                const noFee = typeof isNoFeeRole === 'function' ? isNoFeeRole(pr.marketing_id) : false;
                                if (noFee) {
                                    prPatch.fee_marketing = 0;
                                    prPatch.status_fee = 'Tanpa Fee';
                                } else if (typeof computePsbFeeAmount === 'function') {
                                    const feeCalc = computePsbFeeAmount(pr.marketing_id, payload.paket_id, biayaPasangVal);
                                    prPatch.fee_marketing = feeCalc.totalFee;
                                    if (pr.status_fee === 'Sudah Cair' && pr.transaksi_fee_id && feeCalc.totalFee !== Number(pr.fee_marketing || 0)) {
                                        const feeTrx = stateIndex.transactions?.get(pr.transaksi_fee_id) || state.transactions.find(t => t.id === pr.transaksi_fee_id);
                                        if (feeTrx) {
                                            undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...feeTrx } });
                                            const siblings = state.prospek.filter(x => x.transaksi_fee_id === feeTrx.id);
                                            const newTotal = siblings.reduce((s, x) => s + (x.id === pr.id ? feeCalc.totalFee : Number(x.fee_marketing || 0)), 0);
                                            if (newTotal > 0) {
                                                const ket = siblings.length > 1
                                                    ? `Fee PSB ${getAdminName(pr.marketing_id)} (${siblings.length} PSB: ${siblings.map(x => x.id === pr.id ? payload.nama_ktp : x.nama_calon).join(', ')})`
                                                    : `Fee PSB ${getAdminName(pr.marketing_id)} - Pelanggan ${payload.nama_ktp}`;
                                                await dbUpdate('transaksi', feeTrx.id, { nominal: newTotal, keterangan: ket });
                                            } else {
                                                await dbDelete('transaksi', feeTrx.id);
                                                prPatch.transaksi_fee_id = null;
                                                prPatch.status_fee = 'Tanpa Fee';
                                            }
                                        }
                                    }
                                }
                            }

                            if (paketChanged && pr.status_psb === 'Terpasang' && pr.status_komisi_provider !== 'Sudah Masuk') {
                                const newProvKom = typeof getPackageKomisiPsb === 'function' ? getPackageKomisiPsb(payload.paket_id) : 0;
                                prPatch.komisi_provider = newProvKom;
                                prPatch.status_komisi_provider = newProvKom > 0 ? 'Belum Masuk' : 'Tanpa Komisi';
                            }

                            const bpTrxId = `TRX-BP-${pr.id}`;
                            const oldBpTrx = stateIndex.transactions?.get(bpTrxId) || state.transactions.find(t => t.id === bpTrxId) || null;
                            if (oldBpTrx) {
                                if (bpChanged || payload.nama_ktp !== pr.nama_calon) {
                                    undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldBpTrx } });
                                    if (biayaPasangVal > 0) {
                                        await dbUpdate('transaksi', bpTrxId, {
                                            nominal: biayaPasangVal,
                                            keterangan: `Biaya Pasang PSB - ${payload.nama_ktp} (Sales: ${getAdminName(pr.marketing_id)})`
                                        });
                                    } else {
                                        await dbDelete('transaksi', bpTrxId);
                                    }
                                }
                            } else if (biayaPasangVal > 0 && typeof getCustomerPayments === 'function' && getCustomerPayments(id).length > 0) {
                                await dbInsert('transaksi', {
                                    id: bpTrxId,
                                    tanggal: getWIBDateISO(),
                                    jenis: 'Pemasukan',
                                    kategori: 'Komisi PSB',
                                    nominal: biayaPasangVal,
                                    keterangan: `Biaya Pasang PSB - ${payload.nama_ktp} (Sales: ${getAdminName(pr.marketing_id)})`,
                                    admin_id: state.user.id
                                });
                                undoOps.unshift({ action: 'delete', table: 'transaksi', id: bpTrxId });
                            }
                        }

                        await dbUpdate('prospek_psb', pr.id, prPatch);
                    }
                } else if (biayaPasangVal > 0) {
                    // Pelanggan lama belum punya record PSB -> buatkan record terhubung agar Biaya Pasang sinkron dengan Invoice & Pembukuan
                    const psbId = genId('PSB');
                    const mktId = oldCust?.marketing_id || payload.admin_id || state.user.id;
                    const noFee = typeof isNoFeeRole === 'function' ? isNoFeeRole(mktId) : false;
                    const feeCalc = (!noFee && typeof computePsbFeeAmount === 'function')
                        ? computePsbFeeAmount(mktId, payload.paket_id, biayaPasangVal)
                        : { totalFee: 0 };
                    const provKom = typeof getPackageKomisiPsb === 'function' ? getPackageKomisiPsb(payload.paket_id) : 0;
                    await dbInsert('prospek_psb', {
                        id: psbId,
                        pelanggan_id: id,
                        marketing_id: mktId,
                        nama_calon: payload.nama_ktp,
                        nomor_wa: payload.nomor_wa,
                        alamat: payload.alamat,
                        sharelok: payload.sharelok,
                        provider_id: payload.provider_id,
                        paket_id: payload.paket_id,
                        biaya_pasang: biayaPasangVal,
                        status_psb: 'Terpasang',
                        fee_marketing: noFee ? 0 : feeCalc.totalFee,
                        status_fee: noFee ? 'Tanpa Fee' : 'Belum Cair',
                        komisi_provider: provKom,
                        status_komisi_provider: provKom > 0 ? 'Belum Masuk' : 'Tanpa Komisi',
                        catatan: payload.catatan,
                        foto_rumah: finalFotoUrl
                    });
                    undoOps.unshift({ action: 'delete', table: 'prospek_psb', id: psbId });

                    if (typeof getCustomerPayments === 'function' && getCustomerPayments(id).length > 0) {
                        const bpTrxId = `TRX-BP-${psbId}`;
                        await dbInsert('transaksi', {
                            id: bpTrxId,
                            tanggal: getWIBDateISO(),
                            jenis: 'Pemasukan',
                            kategori: 'Komisi PSB',
                            nominal: biayaPasangVal,
                            keterangan: `Biaya Pasang PSB - ${payload.nama_ktp} (Sales: ${getAdminName(mktId)})`,
                            admin_id: state.user.id
                        });
                        undoOps.unshift({ action: 'delete', table: 'transaksi', id: bpTrxId });
                    }
                }

                const deferredPhotoDeletes = (finalFotoUrl !== (oldCust?.foto_rumah || '') && oldCust?.foto_rumah)
                    ? [oldCust.foto_rumah]
                    : [];

                await logAudit('PELANGGAN', 'PELANGGAN', `Edit pelanggan ${payload.nama_ktp}`, undoOps.length ? { ops: undoOps, deferredPhotoDeletes } : null);
            } else {
                const insertPayload = { id: targetId, ...payload };
                if (biayaPasangVal > 0 && !insertPayload.marketing_id) {
                    insertPayload.marketing_id = payload.admin_id || state.user.id;
                }
                await dbInsert('pelanggan', insertPayload);
                const undoOps = [{ action: 'delete', table: 'pelanggan', id: targetId }];

                if (biayaPasangVal > 0) {
                    const psbId = genId('PSB');
                    const mktId = payload.admin_id || state.user.id;
                    const noFee = typeof isNoFeeRole === 'function' ? isNoFeeRole(mktId) : false;
                    const feeCalc = (!noFee && typeof computePsbFeeAmount === 'function')
                        ? computePsbFeeAmount(mktId, payload.paket_id, biayaPasangVal)
                        : { totalFee: 0 };
                    const provKom = typeof getPackageKomisiPsb === 'function' ? getPackageKomisiPsb(payload.paket_id) : 0;
                    await dbInsert('prospek_psb', {
                        id: psbId,
                        pelanggan_id: targetId,
                        marketing_id: mktId,
                        nama_calon: payload.nama_ktp,
                        nomor_wa: payload.nomor_wa,
                        alamat: payload.alamat,
                        sharelok: payload.sharelok,
                        provider_id: payload.provider_id,
                        paket_id: payload.paket_id,
                        biaya_pasang: biayaPasangVal,
                        status_psb: 'Terpasang',
                        fee_marketing: noFee ? 0 : feeCalc.totalFee,
                        status_fee: noFee ? 'Tanpa Fee' : 'Belum Cair',
                        komisi_provider: provKom,
                        status_komisi_provider: provKom > 0 ? 'Belum Masuk' : 'Tanpa Komisi',
                        catatan: payload.catatan,
                        foto_rumah: finalFotoUrl
                    });
                    undoOps.unshift({ action: 'delete', table: 'prospek_psb', id: psbId });
                }

                await logAudit('PELANGGAN', 'PELANGGAN', `Tambah pelanggan ${payload.nama_ktp}${biayaPasangVal > 0 ? ` (Biaya Pasang: ${formatRupiah(biayaPasangVal)})` : ''}`, {
                    ops: undoOps
                });
            }
            closeModal('customerModal', true);
            await reloadSupabaseTables(['pelanggan', 'prospek_psb', 'transaksi']);
            renderAll();
            showToast('Data pelanggan tersimpan di Supabase!');
        } catch (e) {
            console.error('saveCustomer Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan data pelanggan.');
        }
    };

    const dupWarnings = typeof findDuplicateCustomerOrProspek === 'function'
        ? findDuplicateCustomerOrProspek({ nama: namaKtp, wa: waVal, excludeCustId: id || null })
        : [];

    if (dupWarnings.length > 0) {
        showToast('Peringatan: Ditemukan Nama atau Nomor WA yang sama!', true);
        askConfirm(
            'Peringatan Data Duplikat',
            `${dupWarnings.join(' | ')}. Apakah Anda tetap ingin menyimpan data pelanggan ini?`,
            doSave
        );
        return;
    }

    await withWriteLock(doSave);
}

async function deleteCustomer(id) {
    if (!isSuper()) return;
    const c = stateIndex.customers?.get(id) || state.customers.find(x => x.id === id);
    if (!c) { renderAll(); showToast('Pelanggan sudah dihapus sebelumnya.', true); return; }

    askConfirm('Hapus Pelanggan (Sinkron Penuh)', `Yakin menghapus "${c.nama_ktp}" dari database? Data Mitra / Agen (PSB) terkait, Riwayat Bayar, dan catatan Pembukuan (Tagihan, Biaya Pasang, Komisi PSB Provider & Fee) juga akan OTOMATIS ikut terhapus.`, async () => {
        if (!(await syncBeforeWrite())) return;
        const freshC = stateIndex.customers?.get(id);
        if (!freshC) { renderAll(); return; }

        const oldPays = getCustomerPayments(id);
        const linkedProspeks = state.prospek.filter(p => p.pelanggan_id === id);
        const removedProspIds = new Set(linkedProspeks.map(p => p.id));

        const linkedPayTrxIds = Array.from(new Set([
            ...oldPays.map(p => p.transaksi_id).filter(Boolean),
            ...oldPays.map(p => `TRX-SK-${p.id}`).filter(tid => stateIndex.transactions?.has(tid))
        ]));
        const oldPayTrxs = linkedPayTrxIds
            .map(tid => stateIndex.transactions?.get(tid))
            .filter(Boolean);

        const oldBpTrxs = [];
        const oldFeeTrxs = [];
        const oldProvKomTrxs = [];
        const undoOps = [{ action: 'upsert', table: 'pelanggan', row: { ...freshC } }];

        try {
            for (const pr of linkedProspeks) {
                const bpTrx = stateIndex.transactions?.get(`TRX-BP-${pr.id}`) || null;
                if (bpTrx) {
                    oldBpTrxs.push({ ...bpTrx });
                    await dbDelete('transaksi', bpTrx.id);
                }

                const feeTrx = pr.transaksi_fee_id ? stateIndex.transactions?.get(pr.transaksi_fee_id) : null;
                if (feeTrx) {
                    oldFeeTrxs.push({ ...feeTrx });
                    const remainingFeeProspeks = state.prospek.filter(x => !removedProspIds.has(x.id) && x.transaksi_fee_id === feeTrx.id);
                    const remainingFeeNominal = Math.max(0, Number(feeTrx.nominal || 0) - Number(pr.fee_marketing || 0));
                    if (remainingFeeProspeks.length > 0 && remainingFeeNominal > 0) {
                        const remNames = remainingFeeProspeks.map(x => x.nama_calon).join(', ');
                        const salesName = getAdminName(remainingFeeProspeks[0].marketing_id);
                        await dbUpdate('transaksi', feeTrx.id, {
                            nominal: remainingFeeNominal,
                            keterangan: `Fee PSB ${salesName} (${remainingFeeProspeks.length} PSB: ${remNames})`
                        });
                    } else {
                        await dbDelete('transaksi', feeTrx.id);
                    }
                }

                const provKomTrx = pr.transaksi_komisi_provider_id ? stateIndex.transactions?.get(pr.transaksi_komisi_provider_id) : null;
                if (provKomTrx) {
                    oldProvKomTrxs.push({ ...provKomTrx });
                    const remainingProvProspeks = state.prospek.filter(x => !removedProspIds.has(x.id) && x.transaksi_komisi_provider_id === provKomTrx.id);
                    const remainingProvNominal = Math.max(0, Number(provKomTrx.nominal || 0) - Number(pr.komisi_provider || 0));
                    if (remainingProvProspeks.length > 0 && remainingProvNominal > 0) {
                        const remNames = remainingProvProspeks.map(x => x.nama_calon).join(', ');
                        const provName = getProviderName(remainingProvProspeks[0].provider_id);
                        await dbUpdate('transaksi', provKomTrx.id, {
                            nominal: remainingProvNominal,
                            keterangan: `Pemasukan Komisi PSB Provider ${provName} (${remainingProvProspeks.length} PSB: ${remNames})`
                        });
                    } else {
                        await dbDelete('transaksi', provKomTrx.id);
                    }
                }
                await dbDelete('prospek_psb', pr.id);
            }

            if (linkedPayTrxIds.length > 0) {
                const { error } = await supabaseClient.from('transaksi').delete().in('id', linkedPayTrxIds);
                if (error) throw error;
            }
            await dbDelete('pelanggan', id);
            // Tunda hapus foto di Storage sampai entry Undo keluar dari antrean agar Undo tidak menghasilkan link foto rusak
            const deferredPhotoDeletes = [];
            if (freshC.foto_rumah) deferredPhotoDeletes.push(freshC.foto_rumah);
            linkedProspeks.forEach(pr => { if (pr.foto_rumah) deferredPhotoDeletes.push(pr.foto_rumah); });

            await reloadSupabaseTables(['pelanggan', 'prospek_psb', 'riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
            await reconcileAllAdminBalancesInDB(false);

            oldBpTrxs.forEach(t => undoOps.push({ action: 'upsert', table: 'transaksi', row: t }));
            oldFeeTrxs.forEach(t => undoOps.push({ action: 'upsert', table: 'transaksi', row: t }));
            oldProvKomTrxs.forEach(t => undoOps.push({ action: 'upsert', table: 'transaksi', row: t }));
            oldPayTrxs.forEach(t => undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...t } }));
            oldPays.forEach(p => undoOps.push({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: { ...p } }));
            linkedProspeks.forEach(pr => undoOps.push({ action: 'upsert', table: 'prospek_psb', row: { ...pr } }));

            await logAudit('PELANGGAN', 'PELANGGAN, PSB & TRANSAKSI', `Hapus pelanggan ${freshC.nama_ktp} (${oldPays.length} riwayat bayar, ${linkedProspeks.length} data PSB)`, {
                ops: undoOps,
                reconcileBalances: true,
                deferredPhotoDeletes
            });

            renderAll();
            showToast('Pelanggan, data Mitra / Agen PSB, riwayat bayar & pembukuan terkait berhasil dihapus.');
        } catch (e) {
            console.error('deleteCustomer Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menghapus pelanggan.');
        }
    });
}

// ================= MODAL RIWAYAT BAYAR 12 BULAN + DAFTAR RINCIAN LOG PEMBAYARAN =================
function openPaymentModal(customerId, yearOverride = null) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) return;
    const logs = getCustomerPayments(customerId);
    const bill = getEffectiveBillInfo(cust);
    const inst = getInstallYearMonth(cust);

    const nowYear = Number(getWIBParts().year) || new Date().getFullYear();
    const yearsSet = new Set([nowYear - 1, nowYear, nowYear + 1]);
    if (inst) yearsSet.add(inst.year);
    logs.forEach(p => {
        const m = String(p.periode_bulan || '').match(/(\d{4})/);
        if (m) yearsSet.add(Number(m[1]));
    });
    const sortedYears = Array.from(yearsSet).sort((a, b) => b - a);
    const selectedYear = Number(yearOverride) || nowYear;

    const isPutus = cust.status === 'Putus';
    let putusYm = null;
    if (isPutus && cust.tanggal_putus && /^\d{4}-\d{2}/.test(String(cust.tanggal_putus))) {
        const [py, pm] = String(cust.tanggal_putus).slice(0, 7).split('-').map(Number);
        if (py && pm) putusYm = { year: py, month: pm - 1 };
    }

    document.getElementById('payModalTitle').textContent = `Riwayat Bayar: ${cust.nama_ktp}`;
    document.getElementById('payModalSub').textContent = `${getPackageLabel(cust.paket_id)} • ${formatRupiah(bill.basePrice)}/bln • Pasang: ${formatDateID(cust.tanggal_pasang)}${isPutus ? ` • Putus: ${formatDateID(cust.tanggal_putus)}` : ` • Tagih Tgl ${cust.tanggal_penagihan}`}`;

    const matrixRows = MONTHS_FULL.map((mFull, mIdx) => {
        const mShort = MONTHS_SHORT[mIdx];
        const periodLabel = `${mShort} ${selectedYear}`;
        const matchedPay = logs.find(p => {
            const pb = String(p.periode_bulan || '').toLowerCase().trim();
            return pb === `${mShort.toLowerCase()} ${selectedYear}` || pb === `${mFull.toLowerCase()} ${selectedYear}`;
        });

        const isBeforeInstall = inst && (selectedYear < inst.year || (selectedYear === inst.year && mIdx < inst.month));

        if (matchedPay) {
            const adj = Number(matchedPay.nominal_plus_minus || 0);
            const noteTxt = String(matchedPay.catatan_plus_minus || '').trim();
            let adjHtml = '';
            if (adj > 0) adjHtml = `<div class="mt-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[9px] font-bold">+ Titip: ${formatRupiah(adj)}${noteTxt ? ` (${escapeHtml(noteTxt)})` : ''}</div>`;
            else if (adj < 0) adjHtml = `<div class="mt-0.5 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 text-[9px] font-bold">- Kurang: ${formatRupiah(Math.abs(adj))}${noteTxt ? ` (${escapeHtml(noteTxt)})` : ''}</div>`;
            else if (noteTxt) adjHtml = `<div class="mt-0.5 text-[9px] text-slate-400 italic">Note: ${escapeHtml(noteTxt)}</div>`;

            const isReg = Number(matchedPay.nominal) === 0 || String(matchedPay.status_setor).toLowerCase().includes('gratis');

            return `
            <tr class="border-b border-slate-200 dark:border-slate-800 bg-emerald-500/[0.04]">
                <td class="p-2 font-bold">${mFull} ${selectedYear}<div class="text-[10px] font-normal text-slate-400">${formatDateID(matchedPay.tanggal_bayar)}</div></td>
                <td class="p-2">
                    <span class="px-1.5 py-0.5 rounded text-[9px] font-bold ${isReg ? 'bg-sky-500/15 text-sky-500' : 'bg-emerald-500/15 text-emerald-500'}">${isReg ? 'Registrasi (Rp 0)' : 'Lunas'}</span>
                    <div class="font-extrabold text-emerald-500 mt-0.5">${formatRupiah(matchedPay.nominal)}</div>
                    ${adjHtml}
                </td>
                <td class="p-2 text-[10px]">${escapeHtml(matchedPay.nama_admin_klik_bayar || '-')}<div class="text-amber-500">${escapeHtml(matchedPay.status_setor)}</div></td>
                <td class="p-2 text-center">
                    <div class="flex flex-wrap justify-center gap-1">
                        <button onclick="openPaymentNoteModal('${cust.id}', '${matchedPay.id}', ${selectedYear})" class="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-600 dark:text-amber-300 font-extrabold text-[10px]" title="Note +/-">
                            <i class="fa-solid fa-note-sticky"></i> Note
                        </button>
                        <button onclick="openInvoiceSlipModal('${cust.id}', '${matchedPay.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Struk">
                            <i class="fa-solid fa-print"></i>
                        </button>
                        <a href="${buildWaLink(cust, 'PAID', matchedPay)}" target="_blank" class="px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold text-[10px]" title="Kirim WA">
                            <i class="fa-brands fa-whatsapp"></i>
                        </a>
                        ${isSuper() ? `
                            <button onclick="hapusRiwayatBayar('${cust.id}', '${matchedPay.id}', ${selectedYear})" class="px-2 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500 font-bold text-[10px]" title="Hapus">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        ` : ''}
                    </div>
                </td>
            </tr>`;
        }

        if (isBeforeInstall) {
            return `
            <tr class="border-b border-slate-200 dark:border-slate-800 opacity-50 bg-slate-100/50 dark:bg-slate-900/60">
                <td class="p-2 font-semibold text-slate-400">${mFull} ${selectedYear}</td>
                <td class="p-2"><span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-400 text-[9px] font-bold"><i class="fa-solid fa-lock mr-1"></i>Sebelum Pasang</span></td>
                <td class="p-2 text-[10px] text-slate-400">-</td>
                <td class="p-2 text-center"><span class="text-[10px] text-slate-400 italic"><i class="fa-solid fa-lock"></i> Terkunci</span></td>
            </tr>`;
        }

        const isAfterPutus = isPutus && (!putusYm || selectedYear > putusYm.year || (selectedYear === putusYm.year && mIdx > putusYm.month));
        if (isAfterPutus) {
            return `
            <tr class="border-b border-slate-200 dark:border-slate-800 opacity-50 bg-slate-100/50 dark:bg-slate-900/60">
                <td class="p-2 font-semibold text-slate-400">${mFull} ${selectedYear}</td>
                <td class="p-2"><span class="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-400 text-[9px] font-bold"><i class="fa-solid fa-ban mr-1"></i>Putus Langganan</span></td>
                <td class="p-2 text-[10px] text-slate-400">-</td>
                <td class="p-2 text-center"><span class="text-[10px] text-slate-400 italic"><i class="fa-solid fa-lock"></i> Terkunci</span></td>
            </tr>`;
        }

        const unpaidUpTo = getUnpaidMonthsUpTo(cust, selectedYear, mIdx);
        const accumCount = unpaidUpTo.length;
        const isLockedByPrevMonth = accumCount > 1;

        if (isLockedByPrevMonth) {
            const firstUnpaidLabel = unpaidUpTo[0]?.fullLabel || 'bulan sebelumnya';
            return `
            <tr class="border-b border-slate-200 dark:border-slate-800 opacity-65 bg-slate-100/40 dark:bg-slate-900/50">
                <td class="p-2 font-bold text-slate-500 dark:text-slate-400">
                    ${mFull} ${selectedYear}
                    ${inst && inst.year === selectedYear && inst.month === mIdx ? `<div class="text-[9px] text-amber-500 font-bold">Bulan Pemasangan</div>` : ''}
                </td>
                <td class="p-2">
                    <span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[9px] font-bold"><i class="fa-solid fa-lock mr-1"></i>Terkunci</span>
                    <div class="text-[9px] text-amber-500 font-semibold mt-0.5">Lunasi ${escapeHtml(firstUnpaidLabel)} dulu</div>
                </td>
                <td class="p-2 text-[10px] text-slate-400">-</td>
                <td class="p-2 text-center"><span class="text-[10px] text-slate-400 italic"><i class="fa-solid fa-lock"></i> Terkunci</span></td>
            </tr>`;
        }

        const accumItems = typeof buildAccumulatedBillItems === 'function'
            ? buildAccumulatedBillItems(unpaidUpTo, bill)
            : [];
        const accumNominal = accumItems.length > 0
            ? accumItems.reduce((s, it) => s + Number(it.nominal || 0), 0)
            : bill.effectiveBill;

        return `
        <tr class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2 font-bold text-slate-700 dark:text-slate-200">
                ${mFull} ${selectedYear}
                ${inst && inst.year === selectedYear && inst.month === mIdx ? `<div class="text-[9px] text-amber-500 font-bold">Bulan Pemasangan</div>` : ''}
            </td>
            <td class="p-2">
                <span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[9px] font-bold">Belum Bayar</span>
                <div class="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mt-0.5">${formatRupiah(accumNominal)}</div>
            </td>
            <td class="p-2 text-[10px] text-slate-400">-</td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    ${(() => {
                        const tagged = typeof getCustomerTaggedInfo === 'function' ? getCustomerTaggedInfo(cust.id) : null;
                        return `<button onclick="triggerTagihWa('${cust.id}', '${periodLabel}')" class="px-2 py-1 rounded-lg ${tagged ? 'bg-teal-500/20 text-teal-400 border border-teal-500/40' : 'bg-emerald-500/15 text-emerald-500'} font-bold text-[10px]" title="${tagged ? `Sudah ditagih (${escapeHtml(tagged.at)})` : 'Kirim WA Tagihan'}">
                            <i class="${tagged ? 'fa-solid fa-check-double' : 'fa-brands fa-whatsapp'}"></i> ${tagged ? 'Ditagih' : 'Tagih'}
                        </button>`;
                    })()}
                    <button onclick="openInvoiceSlipModal('${cust.id}', null, null, null, '${periodLabel}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Preview &amp; Cetak E-Invoice Tagihan">
                        <i class="fa-solid fa-file-invoice"></i> Invoice
                    </button>
                    ${isSuper() ? `
                        <button onclick="prosesRegistrasiGratis('${cust.id}', '${periodLabel}', ${selectedYear})" class="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold text-[10px]" title="Registrasi Gratis">
                            Reg
                        </button>
                    ` : ''}
                    <button onclick="prosesBayarAkumulasi('${cust.id}', ${selectedYear}, ${mIdx}, ${selectedYear})" class="px-2.5 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px] shadow">
                        <i class="fa-solid fa-check"></i> Bayar
                    </button>
                </div>
            </td>
        </tr>`;
    }).join('');

    const nextBillHint = bill.carryOver > 0
        ? `<span class="text-emerald-500 font-bold">Tagihan aktif: ${formatRupiah(bill.effectiveBill)} (dipotong Titip Bayar ${formatRupiah(bill.carryOver)})</span>`
        : bill.carryOver < 0
        ? `<span class="text-rose-500 font-bold">Tagihan aktif: ${formatRupiah(bill.effectiveBill)} (ditambah Kurangan ${formatRupiah(Math.abs(bill.carryOver))})</span>`
        : `<span class="text-slate-400">Tagihan normal: ${formatRupiah(bill.basePrice)}/bln • Bulan sebelum pasang terkunci otomatis</span>`;

    const logDetailRows = logs.length ? logs.map(p => {
        const adj = Number(p.nominal_plus_minus || 0);
        const noteTxt = String(p.catatan_plus_minus || '').trim();
        const isReg = Number(p.nominal) === 0 || String(p.status_setor || '').toLowerCase().includes('gratis');
        const settled = isPaymentSettledStatus(p.status_setor);
        let noteHtml = '';
        if (adj > 0) noteHtml = `<div class="text-[9px] text-emerald-500 font-semibold">+ Titip ${formatRupiah(adj)}${noteTxt ? ` (${escapeHtml(noteTxt)})` : ''}</div>`;
        else if (adj < 0) noteHtml = `<div class="text-[9px] text-rose-400 font-semibold">- Kurang ${formatRupiah(Math.abs(adj))}${noteTxt ? ` (${escapeHtml(noteTxt)})` : ''}</div>`;
        else if (noteTxt) noteHtml = `<div class="text-[9px] text-slate-400 italic">${escapeHtml(noteTxt)}</div>`;

        return `
        <tr class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2">
                <div class="font-bold">${formatDateID(p.tanggal_bayar)}</div>
                <div class="text-[9px] text-slate-400">${escapeHtml(p.waktu_wib || '-')}</div>
            </td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(p.periode_bulan || '-')}</div>
                <div class="text-[9px] text-slate-400">${escapeHtml(p.paket || '-')}</div>
            </td>
            <td class="p-2">
                <div class="font-extrabold ${isReg ? 'text-sky-400' : 'text-emerald-500'}">${formatRupiah(p.nominal)}</div>
                ${noteHtml}
            </td>
            <td class="p-2">
                <div class="font-semibold text-[10px]">${escapeHtml(p.nama_admin_klik_bayar || '-')}</div>
                <span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[9px] font-bold ${isReg ? 'bg-sky-500/15 text-sky-400' : settled ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'}">${escapeHtml(p.status_setor || '-')}</span>
            </td>
        </tr>`;
    }).join('') : `<tr><td colspan="4" class="p-4 text-center text-slate-400">Belum ada log pembayaran tercatat.</td></tr>`;

    document.getElementById('paymentModalBody').innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
            <div class="text-[11px]">
                <div class="font-bold text-xs">Matriks Pembayaran Bulanan (Januari – Desember)</div>
                ${nextBillHint}
            </div>
            <div class="flex items-center gap-2">
                <span class="text-[11px] font-bold">Tahun:</span>
                <select onchange="openPaymentModal('${cust.id}', this.value)" class="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-extrabold text-amber-500 text-xs">
                    ${sortedYears.map(y => `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}</option>`).join('')}
                </select>
            </div>
        </div>
        <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <table class="table-fit text-left">
                <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold">
                    <tr><th class="p-2 w-[22%]">Bulan</th><th class="p-2 w-[26%]">Status & Nominal</th><th class="p-2 w-[20%]">Admin & Setor</th><th class="p-2 w-[32%] text-center">Aksi</th></tr>
                </thead>
                <tbody>${matrixRows}</tbody>
            </table>
        </div>
        <div class="space-y-1.5 pt-2">
            <div class="font-bold text-[11px] uppercase text-amber-500 flex items-center justify-between">
                <span><i class="fa-solid fa-clock-rotate-left mr-1"></i>Daftar Rincian Log Pembayaran</span>
                <span class="text-[10px] text-slate-400">${logs.length} Riwayat</span>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold">
                        <tr>
                            <th class="p-2 w-[24%]">Tgl & Waktu WIB</th>
                            <th class="p-2 w-[24%]">Periode & Paket</th>
                            <th class="p-2 w-[24%]">Nominal & Note</th>
                            <th class="p-2 w-[28%]">Admin & Status Setor</th>
                        </tr>
                    </thead>
                    <tbody>${logDetailRows}</tbody>
                </table>
            </div>
        </div>
    `;
    openModal('paymentModal');
}

async function hapusRiwayatBayar(customerId, paymentId, selectedYear = null) {
    if (!isSuper()) return;

    const pay = state.payments.find(p => p.id === paymentId);
    if (!pay) {
        renderAll();
        openPaymentModal(customerId, selectedYear);
        showToast('Riwayat pembayaran tersebut sudah dihapus sebelumnya.', true);
        return;
    }

    askConfirm(
        'Hapus Riwayat Pembayaran',
        `Hapus pembayaran "${pay.nama_pelanggan}" periode ${pay.periode_bulan} (${formatRupiah(pay.nominal)})? Transaksi terkait di Pembukuan, status pelanggan, dan saldo setoran admin akan otomatis disinkronkan.`,
        () => deletePaymentUnified({ paymentId: pay.id, reopenCustomerId: customerId, reopenYear: selectedYear })
    );
}

async function openPaymentNoteModal(customerId, paymentId, selectedYear = null) {
    if (!(await syncBeforeWrite())) return;

    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    const pay = state.payments.find(p => p.id === paymentId);
    if (!cust || !pay) {
        renderAll();
        showToast('Data pembayaran tidak ditemukan atau sudah dihapus.', true);
        return;
    }

    const curAdj = Number(pay.nominal_plus_minus || 0);
    const defaultType = curAdj > 0 ? 'PLUS' : curAdj < 0 ? 'MINUS' : 'PLUS';

    document.getElementById('masterModalTitle').textContent = `Note Plus/Minus: ${cust.nama_ktp}`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] space-y-1">
            <div class="font-bold">Periode: ${escapeHtml(pay.periode_bulan)} • Terbayar saat ini: ${formatRupiah(pay.nominal)}</div>
            <div class="text-slate-500 dark:text-slate-300">
                &bull; <b class="text-emerald-500">+ Plus (Titip Bayar):</b> Menambah kas &amp; saldo admin sekarang, serta <b>mengurangi</b> tagihan bulan depan.<br>
                &bull; <b class="text-rose-500">- Minus (Kurangan Bayar):</b> Mengurangi kas &amp; saldo admin sekarang, serta <b>menambah</b> tagihan bulan depan.
            </div>
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Jenis Penyesuaian</label>
            <select id="noteAdjType" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                <option value="PLUS" ${defaultType === 'PLUS' ? 'selected' : ''}>+ Plus (Titip Bayar / Lebih Bayar)</option>
                <option value="MINUS" ${defaultType === 'MINUS' ? 'selected' : ''}>- Minus (Kurangan Bayar)</option>
                <option value="NONE">Normal / Reset ke Rp 0</option>
            </select>
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nominal Plus / Minus (Rp)</label>
            <input id="noteAdjAmount" type="number" step="1000" value="${curAdj !== 0 ? Math.abs(curAdj) : ''}" placeholder="Contoh: 15000" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Catatan / Note</label>
            <input id="noteAdjText" type="text" value="${escapeHtml(pay.catatan_plus_minus || '')}" placeholder="Mis: Kurang bayar Rp 15.000 / Titip bulan depan" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
            <button onclick="savePaymentNoteSync('${cust.id}', '${pay.id}', ${selectedYear || 'null'})" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan & Sinkronkan</button>
        </div>
    `;
    openModal('masterModal');
}

async function savePaymentNoteSync(customerId, paymentId, selectedYear = null) {
    const adjType = document.getElementById('noteAdjType').value;
    const rawAmt = Math.abs(Number(document.getElementById('noteAdjAmount').value || 0));
    const rawNote = document.getElementById('noteAdjText').value.trim();

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const cust = stateIndex.customers?.get(customerId);
        const pay = state.payments.find(p => p.id === paymentId);
        if (!cust || !pay) {
            closeModal('masterModal', true);
            renderAll();
            showToast('Data pembayaran sudah dihapus oleh admin lain.', true);
            return;
        }

        let newAdj = 0;
        if (adjType === 'PLUS' && rawAmt > 0) newAdj = rawAmt;
        else if (adjType === 'MINUS' && rawAmt > 0) newAdj = -rawAmt;

        const oldNominal = Number(pay.nominal || 0);
        const oldAdj = Number(pay.nominal_plus_minus || 0);
        const basePaid = Math.max(0, oldNominal - oldAdj);
        const newNominal = Math.max(0, basePaid + newAdj);

        const finalNote = rawNote || (newAdj > 0
            ? `Titip Bayar +${formatRupiah(newAdj)}`
            : newAdj < 0
            ? `Kurangan Bayar -${formatRupiah(Math.abs(newAdj))}`
            : '');

        const oldPaySnap = { ...pay };
        const oldTrxSnap = pay.transaksi_id ? (stateIndex.transactions?.get(pay.transaksi_id) || state.transactions.find(t => t.id === pay.transaksi_id)) : null;
        const oldSetorTrxSnap = stateIndex.transactions?.get(`TRX-SK-${pay.id}`) || state.transactions.find(t => t.id === `TRX-SK-${pay.id}`) || null;

        try {
            await dbUpdate('riwayat_bayar_pelanggan', pay.id, {
                nominal: newNominal,
                nominal_plus_minus: newAdj,
                catatan_plus_minus: finalNote
            });

            if (oldTrxSnap) {
                const cleanKet = String(oldTrxSnap.keterangan || '').replace(/\s*\[Note:[^\]]*\]/g, '');
                const newKet = finalNote ? `${cleanKet} [Note: ${finalNote}]` : cleanKet;
                await dbUpdate('transaksi', oldTrxSnap.id, { nominal: newNominal, keterangan: newKet });
            }

            if (oldSetorTrxSnap) {
                const cleanKetSk = String(oldSetorTrxSnap.keterangan || '').replace(/\s*\[Note:[^\]]*\]/g, '');
                const newKetSk = finalNote ? `${cleanKetSk} [Note: ${finalNote}]` : cleanKetSk;
                await dbUpdate('transaksi', oldSetorTrxSnap.id, { nominal: newNominal, keterangan: newKetSk });
            }

            await reloadSupabaseTables(['riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
            await reconcileAllAdminBalancesInDB(false);
            const undoOps = [{ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: oldPaySnap }];
            if (oldTrxSnap) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldTrxSnap } });
            if (oldSetorTrxSnap) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...oldSetorTrxSnap } });
            await logAudit('NOTE_BAYAR', 'RIWAYAT_BAYAR_PELANGGAN', `Update Note +/- ${cust.nama_ktp} (${pay.periode_bulan}): ${formatRupiah(newAdj)} | ${finalNote}`, {
                ops: undoOps,
                reconcileBalances: true
            });
            closeModal('masterModal', true);

            renderAll();
            openPaymentModal(customerId, selectedYear);
            showToast('Note +/- disimpan! Kas, Saldo Belum/Sudah Setor & Tagihan otomatis tersinkron.');
        } catch (e) {
            console.error('savePaymentNoteSync Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan catatan pembayaran.');
        }
    });
}