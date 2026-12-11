// ============================================================
// MODUL MESIN BILLING, REKONSILIASI, WA/FONNTE & SETOR (modules/billing-engine.js)
// ============================================================

function isRpcMissingError(err) {
    if (!err) return false;
    const code = String(err.code || '').toUpperCase();
    const msg = String(err.message || '').toLowerCase();
    return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function') || (msg.includes('function') && msg.includes('does not exist'));
}

// ================= MESIN SINKRONISASI & REKONSILIASI SALDO =================
function isPaymentSettledStatus(statusStr) {
    const s = String(statusStr || '').toLowerCase();
    if (!s || /belum|menunggu|pending/i.test(s)) return false;
    return /sudah|langsung|setor\s*kantor|settled/i.test(s);
}

function getCurrentYearMonthWIB() {
    const p = getWIBParts();
    return `${p.year}-${p.month}`;
}

function isCurrentMonthDateISO(isoDateStr) {
    if (!isoDateStr) return false;
    return String(isoDateStr).slice(0, 7) === getCurrentYearMonthWIB();
}

function resolvePaymentHolderAdminId(pay) {
    if (!pay) return null;
    const trx = pay.transaksi_id
        ? (stateIndex.transactions?.get(pay.transaksi_id) || state.transactions.find(t => t.id === pay.transaksi_id))
        : null;
    const cust = stateIndex.customers?.get(pay.pelanggan_id) || state.customers.find(c => c.id === pay.pelanggan_id);
    const clickAdm = stateIndex.admins.get(pay.admin_id) || state.admins.find(a => a.id === pay.admin_id);

    if (clickAdm && clickAdm.role === 'superadmin') {
        if (trx && trx.admin_id && stateIndex.admins.has(trx.admin_id)) return trx.admin_id;
        if (cust && cust.admin_id && stateIndex.admins.has(cust.admin_id)) return cust.admin_id;
        return clickAdm.id;
    }
    if (clickAdm) return clickAdm.id;
    if (trx && trx.admin_id) return trx.admin_id;
    if (cust && cust.admin_id) return cust.admin_id;
    return null;
}

async function reconcileAllAdminBalancesInDB(showNotif = false) {
    if (showNotif) {
        if (!(await syncBeforeWrite(true))) return;
    }

    const belumMap = {};
    const sudahMap = {};
    state.admins.forEach(a => {
        belumMap[a.id] = 0;
        sudahMap[a.id] = 0;
    });

    state.payments.forEach(p => {
        const amt = Number(p.nominal || 0);
        if (amt <= 0 || String(p.status_setor || '').toLowerCase().includes('gratis')) return;
        const holderId = resolvePaymentHolderAdminId(p);
        if (!holderId || belumMap[holderId] === undefined) return;

        if (isPaymentSettledStatus(p.status_setor)) {
            // Sudah Setor dihitung khusus bulan berjalan (reset otomatis tiap tanggal 1)
            if (isCurrentMonthDateISO(p.tanggal_bayar)) {
                sudahMap[holderId] += amt;
            }
        } else {
            // Belum Setor tetap diakumulasi lintas bulan sampai disetor
            belumMap[holderId] += amt;
        }
    });

    const updatePromises = [];
    for (const adm of state.admins) {
        const newBelum = belumMap[adm.id] || 0;
        const newSudah = sudahMap[adm.id] || 0;
        if (Number(adm.saldo_belum_setor || 0) !== newBelum || Number(adm.saldo_sudah_setor || 0) !== newSudah) {
            adm.saldo_belum_setor = newBelum;
            adm.saldo_sudah_setor = newSudah;
            updatePromises.push(
                dbUpdate('user_admin', adm.id, {
                    saldo_belum_setor: newBelum,
                    saldo_sudah_setor: newSudah
                })
            );
        }
    }
    if (updatePromises.length > 0) await Promise.all(updatePromises);
    const updatedCount = updatePromises.length;

    if (showNotif) {
        renderAll();
        showToast(updatedCount > 0
            ? `Saldo ${updatedCount} admin berhasil disinkronkan ulang!`
            : 'Semua saldo admin sudah 100% sinkron.');
    }
}

function isClientBaruBulanIni(cust) {
    if (!cust || cust.status === 'Putus') return false;
    const curParts = getWIBParts();
    const curYear = Number(curParts.year);
    const curMonthIdx = Number(curParts.month) - 1;
    const inst = getInstallYearMonth(cust);
    if (inst) {
        return inst.year === curYear && inst.month === curMonthIdx;
    }
    return cust.status === 'Pelanggan Baru';
}

function computeExpectedCustomerStatus(cust, logs) {
    if (!cust || cust.status === 'Putus') return cust?.status || 'Putus';

    const curParts = getWIBParts();
    const curYear = Number(curParts.year);
    const curMonthIdx = Number(curParts.month) - 1;
    const todayDay = Number(curParts.day) || 1;
    const billDay = Number(cust.tanggal_penagihan || 1);

    const curShort = `${MONTHS_SHORT[curMonthIdx]} ${curYear}`.toLowerCase();
    const curFull = `${MONTHS_FULL[curMonthIdx]} ${curYear}`.toLowerCase();

    const paidThisMonth = logs.some(p => {
        const pb = String(p.periode_bulan || '').toLowerCase().trim();
        return pb === curShort || pb === curFull;
    });
    if (paidThisMonth) return 'Lunas';

    const inst = getInstallYearMonth(cust);
    if (inst && inst.year === curYear && inst.month === curMonthIdx) {
        return 'Pelanggan Baru';
    }

    // Cek tunggakan bulan sebelumnya: jika sudah aktif sebelum bulan ini dan bulan lalu belum dibayar,
    // status WAJIB menjadi "Nunggak" (tidak di-reset saat pergantian bulan)
    const prevYear = curMonthIdx === 0 ? curYear - 1 : curYear;
    const prevMonthIdx = curMonthIdx === 0 ? 11 : curMonthIdx - 1;
    const prevShort = `${MONTHS_SHORT[prevMonthIdx]} ${prevYear}`.toLowerCase();
    const prevFull = `${MONTHS_FULL[prevMonthIdx]} ${prevYear}`.toLowerCase();

    const installedOnOrBeforePrev = !inst || (inst.year < prevYear || (inst.year === prevYear && inst.month <= prevMonthIdx));
    if (installedOnOrBeforePrev) {
        const paidPrevMonth = logs.some(p => {
            const pb = String(p.periode_bulan || '').toLowerCase().trim();
            return pb === prevShort || pb === prevFull;
        });
        if (!paidPrevMonth) return 'Nunggak';
    }

    return todayDay > billDay ? 'Telat Bayar' : 'Belum Bayar';
}

async function autoSyncMonthlyCustomerStatuses() {
    if (!state.user || isMarketing()) return;

    const todayISO = getWIBDateISO();
    const syncKey = `AGM_LAST_STATUS_SYNC_V2_${state.user.id}`;
    if (localStorage.getItem(syncKey) === todayISO) return;

    const targetCustomers = isCollector()
        ? state.customers.filter(c => c.admin_id === state.user.id)
        : state.customers;

    const updatesByStatus = { 'Lunas': [], 'Nunggak': [], 'Belum Bayar': [], 'Telat Bayar': [], 'Pelanggan Baru': [] };

    targetCustomers.forEach(c => {
        if (c.status === 'Putus') return;
        const logs = getCustomerPayments(c.id);
        const expected = computeExpectedCustomerStatus(c, logs);
        if (expected !== c.status && updatesByStatus[expected]) {
            updatesByStatus[expected].push(c.id);
        }
    });

    let totalUpdated = 0;
    try {
        for (const [newStatus, ids] of Object.entries(updatesByStatus)) {
            if (ids.length === 0) continue;
            const { error } = await supabaseClient
                .from('pelanggan')
                .update({ status: newStatus })
                .in('id', ids);
            if (error) throw error;
            totalUpdated += ids.length;
        }

        if (isSuper()) {
            await reconcileAllAdminBalancesInDB(false);
        }

        localStorage.setItem(syncKey, todayISO);
        if (totalUpdated > 0) {
            await reloadSupabaseTables(['pelanggan', 'user_admin']);
            renderAll();
            showToast(`Auto-Sync Bulanan: ${totalUpdated} status tagihan pelanggan diperbarui.`);
        }
    } catch (e) {
        console.error('AutoSync Status Error:', e);
    }
}

function getAdminSetorSummary(adminId) {
    let sudahBulanIni = 0;
    let belumAkumulasi = 0;
    if (!adminId) return { sudahBulanIni, belumAkumulasi };

    state.payments.forEach(p => {
        const amt = Number(p.nominal || 0);
        if (amt <= 0 || String(p.status_setor || '').toLowerCase().includes('gratis')) return;
        if (resolvePaymentHolderAdminId(p) !== adminId) return;

        if (isPaymentSettledStatus(p.status_setor)) {
            if (isCurrentMonthDateISO(p.tanggal_bayar)) sudahBulanIni += amt;
        } else {
            belumAkumulasi += amt;
        }
    });
    return { sudahBulanIni, belumAkumulasi };
}

async function reconcileCustomerStateInDB(customerId) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) return;

    const logs = getCustomerPayments(customerId);
    const latest = logs[0] || null;
    const newStatus = computeExpectedCustomerStatus(cust, logs);

    const patch = {
        status: newStatus,
        terakhir_bayar: latest ? latest.tanggal_bayar : null,
        admin_pembayar_terakhir: latest ? (latest.nama_admin_klik_bayar || '') : '',
        total_kali_bayar: logs.length
    };
    await dbUpdate('pelanggan', cust.id, patch);
    Object.assign(cust, patch);
    clearBillingMemoCache();
    if (typeof clearKomisiMemoCache === 'function') clearKomisiMemoCache();
}

// Catat Biaya Pasang PSB ke Pembukuan saat klik Reg / Bayar pertama kali
async function ensureBiayaPasangOnFirstPayment(cust, tanggalISO = null) {
    if (!cust) return null;
    const linkedProsp = stateIndex.prospekByPelangganId?.get(cust.id) || state.prospek.find(p => p.pelanggan_id === cust.id);
    if (!linkedProsp) return null;

    const nominal = Math.max(0, Number(linkedProsp.biaya_pasang || 0));
    if (nominal <= 0) return null;

    const bpTrxId = `TRX-BP-${linkedProsp.id}`;
    if (stateIndex.transactions?.has(bpTrxId) || state.transactions.some(t => t.id === bpTrxId)) return null;

    const ket = `Biaya Pasang PSB - ${linkedProsp.nama_calon || cust.nama_ktp} (Sales: ${getAdminName(linkedProsp.marketing_id)})`;
    await dbInsert('transaksi', {
        id: bpTrxId,
        tanggal: tanggalISO || getWIBDateISO(),
        jenis: 'Pemasukan',
        kategori: 'Komisi PSB',
        nominal: nominal,
        keterangan: ket,
        admin_id: state.user.id
    });

    return { bpTrxId, nominal };
}

async function deletePaymentUnified({ paymentId = null, transactionId = null, reopenCustomerId = null, reopenYear = null }) {
    if (!(await syncBeforeWrite())) return;

    const pay = state.payments.find(p =>
        (paymentId && p.id === paymentId) ||
        (transactionId && p.transaksi_id === transactionId)
    );
    const resolvedTrxId = transactionId || pay?.transaksi_id || null;
    const trx = resolvedTrxId ? (stateIndex.transactions?.get(resolvedTrxId) || state.transactions.find(t => t.id === resolvedTrxId)) : null;
    const setorTrx = pay ? (stateIndex.transactions?.get(`TRX-SK-${pay.id}`) || state.transactions.find(t => t.id === `TRX-SK-${pay.id}`)) : null;
    const affectedCustId = pay?.pelanggan_id || null;

    if (!pay && !trx) {
        renderAll();
        if (reopenCustomerId) openPaymentModal(reopenCustomerId, reopenYear);
        showToast('Data pembayaran tersebut sudah dihapus sebelumnya oleh admin lain.', true);
        return;
    }

    // Jika ini satu-satunya pembayaran pelanggan, ikut hapus transaksi Biaya Pasang PSB (TRX-BP-...)
    let bpTrxToRemove = null;
    if (affectedCustId && pay && getCustomerPayments(affectedCustId).length <= 1) {
        const linkedProsp = state.prospek.find(p => p.pelanggan_id === affectedCustId);
        if (linkedProsp) {
            bpTrxToRemove = stateIndex.transactions?.get(`TRX-BP-${linkedProsp.id}`) || state.transactions.find(t => t.id === `TRX-BP-${linkedProsp.id}`) || null;
        }
    }

    const undoOps = [];
    if (trx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...trx } });
    if (setorTrx) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...setorTrx } });
    if (bpTrxToRemove) undoOps.push({ action: 'upsert', table: 'transaksi', row: { ...bpTrxToRemove } });
    if (pay) undoOps.push({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: { ...pay } });

    try {
        if (pay) await dbDelete('riwayat_bayar_pelanggan', pay.id);
        if (trx) await dbDelete('transaksi', trx.id);
        if (setorTrx) await dbDelete('transaksi', setorTrx.id);
        if (bpTrxToRemove) await dbDelete('transaksi', bpTrxToRemove.id);

        await reloadSupabaseTables(['riwayat_bayar_pelanggan', 'transaksi', 'pelanggan', 'user_admin']);
        if (affectedCustId) await reconcileCustomerStateInDB(affectedCustId);
        await reconcileAllAdminBalancesInDB(false);

        await logAudit(
            'HAPUS_BAYAR',
            'RIWAYAT_BAYAR & TRANSAKSI',
            `Hapus pembayaran ${pay ? `${pay.nama_pelanggan} (${pay.periode_bulan}) ${formatRupiah(pay.nominal)}` : (trx?.keterangan || resolvedTrxId)}`,
            undoOps.length ? {
                ops: undoOps,
                reconcileCustomers: affectedCustId ? [affectedCustId] : [],
                reconcileBalances: true
            } : null
        );

        renderAll();
        if (reopenCustomerId) openPaymentModal(reopenCustomerId, reopenYear);
        showToast('Riwayat bayar, pembukuan & saldo admin berhasil disinkronkan!');
    } catch (e) {
        console.error('deletePaymentUnified Error:', e);
        if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menghapus riwayat pembayaran.');
    }
}

// ================= PERHITUNGAN TAGIHAN EFEKTIF & HELPER WA / FONNTE =================
function parsePeriodOrderKey(periodeStr) {
    const s = String(periodeStr || '').trim().toLowerCase();
    const parts = s.split(/\s+/);
    if (parts.length < 2) return 0;
    const year = Number(parts[1]) || 0;
    let mIdx = MONTHS_SHORT.findIndex(m => m.toLowerCase() === parts[0]);
    if (mIdx < 0) mIdx = MONTHS_FULL.findIndex(m => m.toLowerCase() === parts[0]);
    if (mIdx < 0 || year < 2000) return 0;
    return (year * 100) + (mIdx + 1);
}

const _billingMemo = {
    effBill: new Map(),
    unpaid: new Map()
};

function clearBillingMemoCache() {
    _billingMemo.effBill.clear();
    _billingMemo.unpaid.clear();
}

function getEffectiveBillInfo(cust) {
    const basePrice = getPackagePrice(cust?.paket_id);
    if (!cust) return { basePrice, carryOver: 0, carryNote: '', effectiveBill: basePrice };

    const cacheKey = `${cust.id}|${cust.paket_id || ''}`;
    const cached = _billingMemo.effBill.get(cacheKey);
    if (cached) return cached;

    const logs = [...getCustomerPayments(cust.id)]
        .sort((a, b) => {
            const diff = parsePeriodOrderKey(b.periode_bulan) - parsePeriodOrderKey(a.periode_bulan);
            if (diff !== 0) return diff;
            return String(b.tanggal_bayar || '').localeCompare(String(a.tanggal_bayar || ''));
        });

    const latest = logs[0] || null;
    const carryOver = latest ? Number(latest.nominal_plus_minus || 0) : 0;
    const carryNote = latest ? String(latest.catatan_plus_minus || '').trim() : '';

    let effectiveBill = basePrice;
    if (carryOver > 0) effectiveBill = Math.max(0, basePrice - carryOver);
    else if (carryOver < 0) effectiveBill = basePrice + Math.abs(carryOver);

    const result = { basePrice, carryOver, carryNote, effectiveBill };
    _billingMemo.effBill.set(cacheKey, result);
    return result;
}

// Meneruskan sisa Titip Bayar (> harga 1 bulan) ke bulan berikutnya secara akurat
function buildAccumulatedBillItems(unpaidMonths, bill) {
    let remainingCredit = Number(bill?.carryOver || 0); // >0 = titip bayar, <0 = kurangan
    const basePrice = Number(bill?.basePrice || 0);

    const items = unpaidMonths.map((m) => {
        let nominal = basePrice;
        if (remainingCredit > 0) {
            const used = Math.min(basePrice, remainingCredit);
            nominal = basePrice - used;
            remainingCredit -= used;
        } else if (remainingCredit < 0) {
            nominal = basePrice + Math.abs(remainingCredit);
            remainingCredit = 0;
        }
        return { ...m, nominal, carryOut: 0, carryOutNote: '' };
    });

    if (remainingCredit > 0 && items.length > 0) {
        const last = items[items.length - 1];
        last.carryOut = remainingCredit;
        last.carryOutNote = `Sisa Titip Bayar ${formatRupiah(remainingCredit)}`;
    }
    return items;
}

function getInstallYearMonth(cust) {
    if (!cust || !cust.tanggal_pasang) return null;
    const parts = String(cust.tanggal_pasang).split('-');
    if (parts.length < 2) return null;
    const y = Number(parts[0]);
    const m = Number(parts[1]) - 1;
    if (isNaN(y) || isNaN(m) || y < 2000) return null;
    return { year: y, month: m };
}

function isMonthPaidForCustomer(customerId, year, monthIdx) {
    const mShort = MONTHS_SHORT[monthIdx].toLowerCase();
    const mFull = MONTHS_FULL[monthIdx].toLowerCase();
    return getCustomerPayments(customerId).some(p => {
        const pb = String(p.periode_bulan || '').toLowerCase().trim();
        return pb === `${mShort} ${year}` || pb === `${mFull} ${year}`;
    });
}

function getUnpaidMonthsUpTo(cust, targetYear, targetMonthIdx) {
    if (!cust) return [];
    const memoKey = `${cust.id}|${cust.tanggal_pasang || ''}|${targetYear}|${targetMonthIdx}`;
    const cached = _billingMemo.unpaid.get(memoKey);
    if (cached) return cached;

    const inst = getInstallYearMonth(cust);
    let startY = inst ? inst.year : targetYear;
    let startM = inst ? inst.month : targetMonthIdx;

    if (targetYear < startY || (targetYear === startY && targetMonthIdx < startM)) {
        _billingMemo.unpaid.set(memoKey, []);
        return [];
    }

    const unpaid = [];
    let y = startY;
    let m = startM;
    let guard = 0;

    while ((y < targetYear || (y === targetYear && m <= targetMonthIdx)) && guard < 120) {
        if (!isMonthPaidForCustomer(cust.id, y, m)) {
            unpaid.push({
                year: y,
                monthIdx: m,
                label: `${MONTHS_SHORT[m]} ${y}`,
                fullLabel: `${MONTHS_FULL[m]} ${y}`
            });
        }
        m++;
        if (m > 11) { m = 0; y++; }
        guard++;
    }
    _billingMemo.unpaid.set(memoKey, unpaid);
    return unpaid;
}

function statusBadge(st) {
    if (st === 'Lunas') return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';
    if (st === 'Nunggak') return 'bg-red-600/20 text-red-500 border-red-500/40 font-extrabold';
    if (st === 'Telat Bayar') return 'bg-rose-500/15 text-rose-500 border-rose-500/30';
    if (st === 'Belum Bayar') return 'bg-amber-500/15 text-amber-500 border-amber-500/30';
    if (st === 'Pelanggan Baru') return 'bg-cyan-500/15 text-cyan-500 border-cyan-500/30';
    return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
}

function formatStatusLabel(st) {
    return st === 'Pelanggan Baru' ? 'Client Baru' : (st || '-');
}

function buildInvoiceNo(cust, payRecord = null, cfgOverride = null) {
    const cfg = cfgOverride || state.settings;
    const prefix = (cfg.invPrefix || 'INV-AGM').trim();
    const period = String(payRecord?.periode_bulan || getCurrentPeriodLabel()).replace(/\s+/g, '').toUpperCase();
    const tail = String(payRecord?.id || cust?.id || '001').replace(/[^A-Z0-9]/gi, '').slice(-5).toUpperCase();
    return `${prefix}/${period}/${tail}`;
}

function getBiayaPasangForInvoice(cust, payRecord = null, isPaid = true) {
    if (!cust || !cust.id || cust.id === 'CST-DEMO') return 0;
    const linkedProsp = (state.prospek || []).find(p => p.pelanggan_id === cust.id);
    if (!linkedProsp || linkedProsp.status_psb === 'Follow Up') return 0;
    const bp = Math.max(0, Number(linkedProsp.biaya_pasang || 0));
    if (bp <= 0) return 0;

    const logs = getCustomerPayments(cust.id);
    if (!isPaid) {
        return (logs.length === 0 && Number(cust.total_kali_bayar || 0) === 0) ? bp : 0;
    }

    if (!payRecord || !payRecord.id || String(payRecord.id).startsWith('PAY-DEMO')) return 0;
    if (!logs.length) return bp;

    // Urutkan kronologis dari pembayaran/registrasi paling pertama
    const sorted = [...logs].sort((a, b) => {
        const dA = String(a.tanggal_bayar || '');
        const dB = String(b.tanggal_bayar || '');
        if (dA !== dB) return dA.localeCompare(dB);
        const wA = String(a.waktu_wib || '');
        const wB = String(b.waktu_wib || '');
        if (wA !== wB) return wA.localeCompare(wB);
        return String(a.id || '').localeCompare(String(b.id || ''));
    });
    return sorted[0]?.id === payRecord.id ? bp : 0;
}

function buildPublicInvoiceUrl(cust, type = 'BILL', payRecord = null) {
    try {
        const base = new URL('invoice.html', window.location.href);
        if (type === 'PAID' && payRecord?.id && !String(payRecord.id).startsWith('PAY-DEMO')) {
            base.searchParams.set('pay', payRecord.id);
            const bpAmt = getBiayaPasangForInvoice(cust, payRecord, true);
            if (bpAmt > 0) base.searchParams.set('bp', String(bpAmt));
            return base.toString();
        }
        if (cust?.id && cust.id !== 'CST-DEMO') {
            base.searchParams.set('bill', cust.id);
            const bpAmt = getBiayaPasangForInvoice(cust, null, false);
            if (bpAmt > 0) base.searchParams.set('bp', String(bpAmt));
            if (type === 'BILL_NEW' || isCustomerNewFirstBill(cust)) base.searchParams.set('first', '1');
            if (payRecord?.periode_bulan) base.searchParams.set('period', String(payRecord.periode_bulan).trim());
            return base.toString();
        }
    } catch (e) {
        console.warn('buildPublicInvoiceUrl error:', e);
    }
    return '';
}

async function copyPublicInvoiceLink(url) {
    if (!url) { showToast('Link E-Invoice tidak tersedia.', true); return; }
    try {
        await navigator.clipboard.writeText(url);
        showToast('Link E-Invoice berhasil disalin!');
    } catch (e) {
        prompt('Salin link E-Invoice berikut:', url);
    }
}

function formatInvoiceAdminDisplay(cust, payRecord = null, includePhone = false) {
    const ownerAdm = cust?.admin_id
        ? (stateIndex.admins.get(cust.admin_id) || state.admins.find(a => a.id === cust.admin_id))
        : null;
    const ownerName = (ownerAdm?.nama_lengkap || (cust?.admin_id ? getAdminName(cust.admin_id) : '') || '').trim();
    const ownerPhone = (ownerAdm?.nomor_wa || '').trim();
    const clickerName = (payRecord?.nama_admin_klik_bayar || '').trim();

    const withPhone = (name, phone) => (includePhone && phone) ? `${name} ( ${phone} )` : name;

    if (ownerName && ownerName !== '-') {
        const base = withPhone(ownerName, ownerPhone);
        if (clickerName && clickerName.toLowerCase() !== ownerName.toLowerCase()) {
            return `${base} (via ${clickerName})`;
        }
        return base;
    }
    return clickerName || '-';
}

// ================= PENANDA SUDAH DITAGIH (PER BULAN BERJALAN) =================
function _getTagihLogKey() {
    const p = getWIBParts();
    return `AGM_TAGIH_LOG_${p.year}-${p.month}`;
}

function getTagihLogMap() {
    try {
        return JSON.parse(localStorage.getItem(_getTagihLogKey()) || '{}') || {};
    } catch (e) {
        return {};
    }
}

function getCustomerTaggedInfo(customerId) {
    if (!customerId) return null;
    const map = getTagihLogMap();
    return map[customerId] || null;
}

function markCustomerAsTagged(customerId) {
    if (!customerId) return;
    try {
        const map = getTagihLogMap();
        map[customerId] = {
            at: getWIBTimestamp(),
            by: state.user?.nama_lengkap || ''
        };
        localStorage.setItem(_getTagihLogKey(), JSON.stringify(map));
    } catch (e) {
        console.warn('Gagal simpan penanda sudah ditagih:', e);
    }
}

function isCustomerNewFirstBill(cust) {
    if (!cust) return false;
    if (cust.status === 'Pelanggan Baru') return true;
    const logs = getCustomerPayments(cust.id);
    return logs.length === 0 && Number(cust.total_kali_bayar || 0) === 0;
}

function getNextMonthAfterInstallLabel(cust) {
    const inst = getInstallYearMonth(cust);
    let y, m;
    if (inst) {
        y = inst.year;
        m = inst.month + 1;
    } else {
        const p = getWIBParts();
        y = Number(p.year);
        m = Number(p.month); // already +1 from 0-indexed
    }
    if (m > 11) { m = 0; y++; }
    return `${MONTHS_FULL[m]} ${y}`;
}

function triggerTagihWa(customerId, customPeriod = null) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) { showToast('Data pelanggan tidak ditemukan.', true); return; }
    if (!cust.nomor_wa) { showToast(`Nomor WA "${cust.nama_ktp}" belum diisi!`, true); return; }

    markCustomerAsTagged(cust.id);
    const waType = isCustomerNewFirstBill(cust) ? 'BILL_NEW' : 'BILL';
    const fakePay = customPeriod ? { periode_bulan: customPeriod } : null;
    const url = buildWaLink(cust, waType, fakePay);
    window.open(url, '_blank');
    if (typeof renderAll === 'function') renderAll();
    showToast(`Membuka WA Tagih (${waType === 'BILL_NEW' ? 'Client Baru' : 'Tagihan Bulanan'}) • Ditandai Sudah Ditagih`);
}

function buildWaMessageText(cust, type = 'BILL', payRecord = null, cfgOverride = null) {
    const cfg = cfgOverride || state.settings;
    // Hapus awalan "Rp." / "Rp" sebelum {nominal} dari template lama agar tidak dobel "Rp. Rp 150.000"
    const rawTpl = String((
        type === 'PAID'
            ? cfg.tplPaidChat
            : type === 'BILL_NEW'
            ? (cfg.tplNewCustChat || DEFAULT_WA_CONFIG.tplNewCustChat)
            : cfg.tplBillChat
    ) || '');
    const tpl = rawTpl.replace(/Rp\.?\s*(\*?\{nominal(?:_awal|_bulanan)?\}\*?)/gi, '$1');

    const billInfo = getEffectiveBillInfo(cust);
    const linkedProsp = state.prospek.find(p => p.pelanggan_id === cust.id);
    const biayaPasang = (linkedProsp && linkedProsp.status_psb !== 'Follow Up') ? Math.max(0, Number(linkedProsp.biaya_pasang || 0)) : 0;
    const nominalBulanan = billInfo.basePrice;
    const nominalAwal = nominalBulanan + biayaPasang;

    const bpInPaid = (type === 'PAID' && payRecord) ? getBiayaPasangForInvoice(cust, payRecord, true) : 0;
    const nominal = (type === 'PAID' && payRecord && payRecord.nominal !== undefined)
        ? (Number(payRecord.nominal) + bpInPaid)
        : (type === 'BILL_NEW' ? nominalAwal : billInfo.effectiveBill);
    const invoiceUrl = buildPublicInvoiceUrl(cust, type, payRecord);
    const bulanDepanLabel = getNextMonthAfterInstallLabel(cust);

    let extraNote = '';
    if (type === 'BILL' && billInfo.carryOver !== 0) {
        extraNote = billInfo.carryOver > 0
            ? ` (Harga ${formatRupiah(billInfo.basePrice)} dikurangi Titip Bayar ${formatRupiah(billInfo.carryOver)})`
            : ` (Harga ${formatRupiah(billInfo.basePrice)} ditambah Kurangan Bayar ${formatRupiah(Math.abs(billInfo.carryOver))})`;
    } else if (type === 'PAID' && payRecord) {
        const parts = [];
        if (bpInPaid > 0) {
            parts.push(`Paket ${formatRupiah(payRecord.nominal)} + Biaya Pasang ${formatRupiah(bpInPaid)}`);
        }
        if (Number(payRecord.nominal_plus_minus || 0) !== 0) {
            const adj = Number(payRecord.nominal_plus_minus);
            const noteStr = payRecord.catatan_plus_minus ? ` - ${payRecord.catatan_plus_minus}` : '';
            parts.push(adj > 0
                ? `Termasuk Titip Bayar +${formatRupiah(adj)}${noteStr}`
                : `Kurangan Bayar -${formatRupiah(Math.abs(adj))}${noteStr}`);
        }
        if (parts.length > 0) extraNote = ` (${parts.join('; ')})`;
    }

    const hasLinkPlaceholder = tpl.includes('{link_invoice}');
    let text = tpl
        .replaceAll('{nama}', cust.nama_ktp || '-')
        .replaceAll('{alamat}', cust.alamat || '-')
        .replaceAll('{provider}', getProviderName(cust.provider_id))
        .replaceAll('{paket}', payRecord?.paket || getPackageLabel(cust.paket_id))
        .replaceAll('{tgl_tagih}', String(cust.tanggal_penagihan || 1))
        .replaceAll('{nominal_awal}', formatRupiah(nominalAwal))
        .replaceAll('{nominal_bulanan}', formatRupiah(nominalBulanan))
        .replaceAll('{bulan_depan}', bulanDepanLabel)
        .replaceAll('{nominal}', formatRupiah(nominal) + extraNote)
        .replaceAll('{periode}', payRecord?.periode_bulan || getCurrentPeriodLabel())
        .replaceAll('{tgl_bayar}', formatDateID(payRecord?.tanggal_bayar || getWIBDateISO()))
        .replaceAll('{admin}', formatInvoiceAdminDisplay(cust, type === 'PAID' ? payRecord : null, true))
        .replaceAll('{perusahaan}', cfg.invCompany || 'ARTHA GLOBAL MANDIRI')
        .replaceAll('{rekening}', cfg.invBank || '-')
        .replaceAll('{footer}', cfg.invFooter || '')
        .replaceAll('{no_invoice}', buildInvoiceNo(cust, payRecord, cfg))
        .replaceAll('{link_invoice}', invoiceUrl || '-');

    if (!hasLinkPlaceholder && invoiceUrl) {
        text += type === 'PAID'
            ? `\n\nLihat Struk / E-Invoice:\n${invoiceUrl}`
            : type === 'BILL_NEW'
            ? `\n\nLihat E-Invoice Tagihan Pertama:\n${invoiceUrl}`
            : `\n\nLihat E-Invoice Tagihan:\n${invoiceUrl}`;
    }

    return text;
}

function buildWaLink(cust, type = 'BILL', payRecord = null, cfgOverride = null) {
    const phone = cleanPhone62(cust.nomor_wa);
    const msg = buildWaMessageText(cust, type, payRecord, cfgOverride);
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

async function sendAutoWaFonnte(phoneRaw, message) {
    if (!isSuper()) return { ok: false, reason: 'Auto-WA Gateway hanya aktif untuk Superadmin.' };

    const cfg = state.settings || {};
    const token = String(cfg.waToken || '').trim();
    const endpoint = String(cfg.waEndpoint || 'https://api.fonnte.com/send').trim();
    const target = cleanPhone62(phoneRaw);

    if (!token || !target) return { ok: false, reason: 'Token Fonnte atau nomor WA kosong.' };

    try {
        const fd = new FormData();
        fd.append('target', target);
        fd.append('message', message);
        fd.append('countryCode', '62');

        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Authorization': token },
            body: fd
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.status === false) {
            return { ok: false, reason: data.reason || `HTTP ${res.status}` };
        }
        return { ok: true, data };
    } catch (err) {
        console.error('Fonnte Auto-WA Error:', err);
        return { ok: false, reason: err.message || String(err) };
    }
}

async function testSendFonnteFromSettings() {
    if (!isSuper()) return;
    const token = (document.getElementById('setWaToken')?.value || '').trim();
    const endpoint = (document.getElementById('setWaEndpoint')?.value || 'https://api.fonnte.com/send').trim();
    const target = cleanPhone62(state.user?.nomor_wa || '');

    if (!token) { showToast('Isi Token API Fonnte terlebih dahulu!', true); return; }
    if (!target) { showToast('Nomor WA akun Superadmin Anda belum diisi di Master User.', true); return; }

    showToast('Mengirim pesan tes ke WA Anda...');
    const prevToken = state.settings.waToken;
    const prevEndpoint = state.settings.waEndpoint;
    state.settings.waToken = token;
    state.settings.waEndpoint = endpoint;

    const res = await sendAutoWaFonnte(target, `✅ Tes Auto-WA *${state.settings.invCompany}* berhasil terkirim pada ${getWIBTimestamp()}.`);
    state.settings.waToken = prevToken;
    state.settings.waEndpoint = prevEndpoint;

    if (res.ok) showToast(`Pesan tes berhasil dikirim ke ${target}!`);
    else showToast(`Gagal kirim tes Fonnte: ${res.reason}`, true);
}

// ================= CETAK & PREVIEW STRUK INVOICE (IDENTIK DENGAN invoice.html) =================
function openInvoiceSlipModal(customerId, paymentId = null, modeOverride = null, cfgOverride = null, periodOverride = null) {
    const pay = paymentId ? state.payments.find(p => p.id === paymentId) : null;
    const resolvedCustId = customerId || pay?.pelanggan_id || '';
    const cust = stateIndex.customers?.get(resolvedCustId) || state.customers.find(c => c.id === resolvedCustId) || {
        id: 'CST-DEMO', nama_ktp: 'CONTOH PELANGGAN', nomor_wa: '6281234567890', alamat: 'Kediri, Jawa Timur',
        tanggal_penagihan: 10, status: modeOverride === 'BILL_NEW' ? 'Pelanggan Baru' : 'Belum Bayar',
        provider_id: state.providers[0]?.id || '', paket_id: state.packages[0]?.id || '', admin_id: state.user?.id || ''
    };

    const cfg = cfgOverride || state.settings;
    const isPaid = (modeOverride === 'BILL' || modeOverride === 'BILL_NEW') ? false : (modeOverride === 'PAID' ? true : Boolean(pay));
    const isFirstBill = !isPaid && (modeOverride === 'BILL_NEW' || (modeOverride !== 'BILL' && isCustomerNewFirstBill(cust)));
    const effectivePay = isPaid ? (pay || {
        id: 'PAY-DEMO',
        tanggal_bayar: getWIBDateISO(),
        periode_bulan: getCurrentPeriodLabel(),
        nominal: getPackagePrice(cust.paket_id),
        paket: getPackageLabel(cust.paket_id),
        nama_admin_klik_bayar: state.user?.nama_lengkap || getAdminName(cust.admin_id),
        status_setor: 'Sudah Setor Kantor',
        nominal_plus_minus: 0,
        catatan_plus_minus: ''
    }) : null;

    const waType = isPaid ? 'PAID' : (isFirstBill ? 'BILL_NEW' : 'BILL');
    const periodRefPay = (!isPaid && periodOverride) ? { periode_bulan: periodOverride } : effectivePay;
    const invNo = buildInvoiceNo(cust, periodRefPay, cfg);
    const publicUrl = buildPublicInvoiceUrl(cust, waType, periodRefPay);
    const providerName = getProviderName(cust.provider_id);
    const providerLabel = (cfg.invProviderLabel || 'Provider').trim();

    let docTypeText = '';
    let docTypeCls = '';
    let dateLabel = '';
    let dateVal = '';
    let paketText = '';
    let periodeText = '';
    let adminText = '';
    let extraRowsHtml = '';
    let totalBoxCls = '';
    let totalLabelCls = '';
    let totalLabelText = '';
    let totalAmtCls = '';
    let totalAmtVal = 0;
    let statusBadgeCls = '';
    let statusBadgeText = '';

    if (isPaid) {
        const isReg = String(effectivePay.status_setor || '').toLowerCase().includes('gratis') || (Number(effectivePay.nominal || 0) === 0 && Number(effectivePay.nominal_plus_minus || 0) === 0);
        docTypeText = isReg ? 'BUKTI REGISTRASI PELANGGAN' : 'STRUK PEMBAYARAN LUNAS';
        docTypeCls = 'bg-emerald-100 text-emerald-700';
        dateLabel = 'Tgl Bayar:';
        dateVal = formatDateID(effectivePay.tanggal_bayar);
        paketText = effectivePay.paket || getPackageLabel(cust.paket_id);
        periodeText = effectivePay.periode_bulan || getCurrentPeriodLabel();
        adminText = formatInvoiceAdminDisplay(cust, effectivePay, false);

        const bpAmt = getBiayaPasangForInvoice(cust, effectivePay, true);
        if (bpAmt > 0) {
            extraRowsHtml += `<div class="flex justify-between text-slate-600"><span>${isReg ? 'Registrasi Gratis:' : 'Tagihan Paket:'}</span><b>${formatRupiah(effectivePay.nominal || 0)}</b></div>`;
            extraRowsHtml += `<div class="flex justify-between text-blue-700 font-semibold"><span>Biaya Pasang (PSB):</span><span>+${formatRupiah(bpAmt)}</span></div>`;
        }

        const adj = Number(effectivePay.nominal_plus_minus || 0);
        const adjNote = String(effectivePay.catatan_plus_minus || '').trim();
        if (adj > 0) extraRowsHtml += `<div class="flex justify-between text-emerald-700 font-semibold"><span>Titip Bayar (+):</span><span>+${formatRupiah(adj)}</span></div>`;
        else if (adj < 0) extraRowsHtml += `<div class="flex justify-between text-rose-700 font-semibold"><span>Kurangan Bayar (-):</span><span>-${formatRupiah(Math.abs(adj))}</span></div>`;
        if (adjNote) extraRowsHtml += `<div class="text-[10px] text-slate-500 italic text-right">Catatan: ${escapeHtml(adjNote)}</div>`;

        totalBoxCls = 'bg-emerald-50 border-emerald-300';
        totalLabelCls = 'text-emerald-700';
        totalLabelText = 'Total Dibayar';
        totalAmtCls = 'text-emerald-700';
        totalAmtVal = Number(effectivePay.nominal || 0) + bpAmt;
        statusBadgeCls = 'bg-emerald-600 text-white';
        statusBadgeText = (isReg && bpAmt <= 0) ? 'REGISTRASI' : 'LUNAS';
    } else {
        const bill = getEffectiveBillInfo(cust);
        const bpAmt = modeOverride === 'BILL' ? 0 : getBiayaPasangForInvoice(cust, null, false);
        const isTelat = cust.status === 'Telat Bayar' || cust.status === 'Nunggak';
        docTypeText = bpAmt > 0 ? 'E-INVOICE TAGIHAN AWAL (PSB)' : (isFirstBill ? 'E-INVOICE TAGIHAN PERTAMA' : 'E-INVOICE TAGIHAN BULANAN');
        docTypeCls = isTelat ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-800';
        dateLabel = 'Jatuh Tempo:';
        dateVal = `Setiap Tanggal ${cust.tanggal_penagihan || 1}`;
        paketText = getPackageLabel(cust.paket_id);
        periodeText = periodOverride || getCurrentPeriodLabel();
        adminText = getAdminName(cust.admin_id);

        extraRowsHtml += `<div class="flex justify-between text-slate-600"><span>Harga Paket:</span><b>${formatRupiah(bill.basePrice)}</b></div>`;
        if (bpAmt > 0) extraRowsHtml += `<div class="flex justify-between text-blue-700 font-semibold"><span>Biaya Pasang (PSB):</span><span>+${formatRupiah(bpAmt)}</span></div>`;
        if (bill.carryOver > 0) extraRowsHtml += `<div class="flex justify-between text-emerald-700 font-semibold"><span>Potongan Titip Bayar:</span><span>-${formatRupiah(bill.carryOver)}</span></div>`;
        else if (bill.carryOver < 0) extraRowsHtml += `<div class="flex justify-between text-rose-700 font-semibold"><span>Tambahan Kurangan Bayar:</span><span>+${formatRupiah(Math.abs(bill.carryOver))}</span></div>`;
        if (bill.carryNote) extraRowsHtml += `<div class="text-[10px] text-slate-500 italic text-right">Catatan: ${escapeHtml(bill.carryNote)}</div>`;

        totalBoxCls = isTelat ? 'bg-rose-50 border-rose-300' : 'bg-amber-50 border-amber-300';
        totalLabelCls = isTelat ? 'text-rose-700' : 'text-amber-700';
        totalLabelText = 'Total Tagihan';
        totalAmtCls = isTelat ? 'text-rose-700' : 'text-amber-700';
        totalAmtVal = bill.effectiveBill + bpAmt;
        statusBadgeCls = isTelat ? 'bg-rose-600 text-white' : 'bg-amber-500 text-slate-950';
        statusBadgeText = isTelat ? formatStatusLabel(cust.status).toUpperCase() : (isFirstBill ? 'CLIENT BARU' : formatStatusLabel(cust.status || 'Belum Bayar').toUpperCase());
    }

    const slipHtml = `
        <div id="printableInvoiceBox" class="bg-white text-slate-900 border-2 border-slate-800 rounded-xl p-4 space-y-2.5 text-xs font-sans">
            <div class="text-center border-b-2 border-dashed border-slate-300 pb-2.5">
                <img src="assets/logo.png" alt="Logo" class="h-10 mx-auto mb-1 object-contain" onerror="this.style.display='none'">
                <div class="font-black text-sm uppercase tracking-wide">${escapeHtml(cfg.invCompany)}</div>
                <div class="text-[11px] font-semibold text-slate-600">${escapeHtml(cfg.invTagline)}</div>
                <div class="text-[10px] text-slate-500">${escapeHtml(cfg.invAddress)}</div>
            </div>
            <div class="text-center">
                <span class="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider ${docTypeCls}">${docTypeText}</span>
            </div>
            <div class="space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">No. Invoice:</span><b class="font-mono text-right">${escapeHtml(invNo)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">${dateLabel}</span><b class="text-right">${escapeHtml(dateVal)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Pelanggan:</span><b class="text-right">${escapeHtml(cust.nama_ktp)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Alamat:</span><b class="text-right max-w-[60%]">${escapeHtml(cust.alamat || '-')}</b></div>
            </div>
            <div class="border-t border-b border-dashed border-slate-300 py-2 space-y-1 text-[11px]">
                <div class="flex justify-between gap-2"><span class="text-slate-500">${escapeHtml(providerLabel)}:</span><b class="text-right">${escapeHtml(providerName)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Paket WiFi:</span><b class="text-right">${escapeHtml(paketText)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Periode:</span><b class="text-amber-700 text-right">${escapeHtml(periodeText)}</b></div>
                <div class="flex justify-between gap-2"><span class="text-slate-500">Admin:</span><b class="text-right">${escapeHtml(adminText)}</b></div>
                ${extraRowsHtml}
            </div>
            <div class="flex items-center justify-between border rounded-lg p-2.5 ${totalBoxCls}">
                <div>
                    <div class="text-[10px] uppercase font-bold ${totalLabelCls}">${totalLabelText}</div>
                    <div class="text-base font-black ${totalAmtCls}">${formatRupiah(totalAmtVal)}</div>
                </div>
                <span class="px-2.5 py-1 rounded font-black text-xs uppercase ${statusBadgeCls}">${escapeHtml(statusBadgeText)}</span>
            </div>
            <div class="text-center text-[10px] text-slate-600 pt-1 space-y-1">
                <div class="p-1.5 rounded bg-slate-50 border border-slate-200">
                    <div class="text-[9px] uppercase font-bold text-slate-400">Info Pembayaran / Rekening</div>
                    <div class="font-bold text-slate-800">${escapeHtml(cfg.invBank)}</div>
                </div>
                <div class="italic text-slate-500">${escapeHtml(cfg.invFooter)}</div>
            </div>
        </div>
    `;

    document.getElementById('masterModalTitle').textContent = isPaid ? 'Struk / E-Invoice Pembayaran' : (isFirstBill ? 'E-Invoice Tagihan Pertama' : 'Preview E-Invoice Tagihan');
    document.getElementById('masterModalBody').innerHTML = `
        ${slipHtml}
        <div class="flex flex-wrap gap-2 pt-2">
            ${cust.id !== 'CST-DEMO' ? `
                <a href="${buildWaLink(cust, waType, periodRefPay, cfg)}" ${!isPaid ? `onclick="markCustomerAsTagged('${cust.id}')"` : ''} target="_blank" class="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs text-center shadow">
                    <i class="fa-brands fa-whatsapp mr-1"></i> ${isPaid ? 'Kirim Bukti WA' : 'Kirim Tagihan WA'}
                </a>
                ${publicUrl ? `
                    <a href="${publicUrl}" target="_blank" class="py-2.5 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold text-xs shadow" title="Buka halaman E-Invoice publik">
                        <i class="fa-solid fa-up-right-from-square mr-1"></i> Buka
                    </a>
                    <button onclick="copyPublicInvoiceLink('${publicUrl.replace(/'/g, "\\'")}')" class="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-extrabold text-xs shadow" title="Salin link publik E-Invoice">
                        <i class="fa-solid fa-link mr-1"></i> Salin Link
                    </button>
                ` : ''}
            ` : ''}
            <button onclick="printInvoiceBox()" class="flex-1 py-2.5 px-3 rounded-xl gold-gradient text-slate-950 font-extrabold text-xs shadow">
                <i class="fa-solid fa-print mr-1"></i> Cetak Struk
            </button>
        </div>
    `;
    openModal('masterModal');
}

function printInvoiceBox() {
    const box = document.getElementById('printableInvoiceBox');
    if (!box) return;
    const w = window.open('', '_blank', 'width=420,height=650');
    if (!w) { showToast('Izinkan pop-up browser untuk mencetak struk.', true); return; }
    w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Cetak Struk</title><script src="https://cdn.tailwindcss.com"><\/script><style>body{font-family:system-ui,sans-serif;} @media print{body{margin:0;padding:8px;}}</style></head><body class="p-3 bg-white">${box.outerHTML}<script>window.addEventListener('load',()=>{const go=()=>setTimeout(()=>window.print(),250);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(go);else go();});<\/script></body></html>`);
    w.document.close();
}

function parsePeriodLabelToYearMonth(label) {
    const parts = String(label || '').trim().split(/\s+/);
    if (parts.length < 2) return null;
    const mStr = parts[0].toLowerCase();
    const year = Number(parts[1]);
    if (isNaN(year) || year < 2000) return null;
    let mIdx = MONTHS_SHORT.findIndex(m => m.toLowerCase() === mStr);
    if (mIdx < 0) mIdx = MONTHS_FULL.findIndex(m => m.toLowerCase() === mStr);
    if (mIdx < 0) return null;
    return { year, monthIdx: mIdx };
}

// ================= PROSES BAYAR, REGISTRASI GRATIS & SETOR KANTOR =================
async function prosesRegistrasiGratis(customerId, customPeriod = null, reopenYear = null) {
    if (!isSuper()) { showToast('Fitur Registrasi (Gratis Rp 0) hanya untuk Superadmin!', true); return; }

    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) { renderAll(); showToast('Data pelanggan tidak ditemukan.', true); return; }

    const nowParts = getWIBParts();
    const curYear = Number(nowParts.year);
    const curMonthIdx = Number(nowParts.month) - 1;

    let targetYear = curYear;
    let targetMonthIdx = curMonthIdx;
    if (customPeriod) {
        const parsed = parsePeriodLabelToYearMonth(customPeriod);
        if (parsed) {
            targetYear = parsed.year;
            targetMonthIdx = parsed.monthIdx;
        }
    } else {
        const unpaidToNow = getUnpaidMonthsUpTo(cust, curYear, curMonthIdx);
        if (unpaidToNow.length > 0) {
            targetYear = unpaidToNow[0].year;
            targetMonthIdx = unpaidToNow[0].monthIdx;
        }
    }

    const periode = `${MONTHS_SHORT[targetMonthIdx]} ${targetYear}`;
    const unpaidMonths = getUnpaidMonthsUpTo(cust, targetYear, targetMonthIdx);
    if (unpaidMonths.length === 0) {
        renderAll();
        if (reopenYear) openPaymentModal(cust.id, reopenYear);
        showToast(`Periode ${periode} sudah tercatat lunas/registrasi atau sebelum bulan pemasangan!`, true);
        return;
    }
    if (unpaidMonths.length > 1) {
        if (reopenYear) openPaymentModal(cust.id, reopenYear);
        showToast(`Terkunci! Harap lunasi/registrasi bulan ${unpaidMonths[0].fullLabel} terlebih dahulu.`, true);
        return;
    }

    const linkedProsp = state.prospek.find(p => p.pelanggan_id === cust.id);
    const pendingBp = (linkedProsp && Number(linkedProsp.biaya_pasang || 0) > 0 && !stateIndex.transactions?.has(`TRX-BP-${linkedProsp.id}`))
        ? Number(linkedProsp.biaya_pasang) : 0;

    const confirmText = pendingBp > 0
        ? `Catat Registrasi Gratis (Rp 0) untuk "${cust.nama_ktp}" periode ${periode}? Biaya Pasang PSB sebesar ${formatRupiah(pendingBp)} juga akan otomatis masuk ke Pemasukan Pembukuan.`
        : `Catat Registrasi Gratis (Rp 0) untuk "${cust.nama_ktp}" periode ${periode}? Status pelanggan menjadi Lunas tanpa menambah kas pembukuan.`;

    askConfirm(
        'Konfirmasi Registrasi Gratis (Rp 0)',
        confirmText,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshCust = stateIndex.customers?.get(customerId);
            const freshUnpaid = freshCust ? getUnpaidMonthsUpTo(freshCust, targetYear, targetMonthIdx) : [];
            if (!freshCust || freshUnpaid.length === 0) {
                renderAll();
                if (reopenYear && freshCust) openPaymentModal(freshCust.id, reopenYear);
                showToast(`Aksi dibatalkan: periode ${periode} sudah tercatat oleh admin lain.`, true);
                return;
            }
            if (freshUnpaid.length > 1) {
                renderAll();
                if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
                showToast(`Terkunci! Harap lunasi/registrasi bulan ${freshUnpaid[0].fullLabel} terlebih dahulu.`, true);
                return;
            }

            const nowISO = getWIBDateISO();
            const payId = genId('PAY');
            try {
                await dbInsert('riwayat_bayar_pelanggan', {
                    id: payId,
                    pelanggan_id: freshCust.id,
                    nama_pelanggan: freshCust.nama_ktp,
                    tanggal_bayar: nowISO,
                    periode_bulan: periode,
                    nominal: 0,
                    paket: getPackageLabel(freshCust.paket_id),
                    admin_id: state.user.id,
                    nama_admin_klik_bayar: state.user.nama_lengkap,
                    status_setor: 'Registrasi Gratis',
                    waktu_wib: getWIBTimestamp(),
                    transaksi_id: null,
                    nominal_plus_minus: 0,
                    catatan_plus_minus: 'Registrasi Gratis (Rp 0)'
                });

                const bpCreated = await ensureBiayaPasangOnFirstPayment(freshCust, nowISO);
                const undoOps = [{ action: 'delete', table: 'riwayat_bayar_pelanggan', id: payId }];
                if (bpCreated) undoOps.push({ action: 'delete', table: 'transaksi', id: bpCreated.bpTrxId });

                await reloadSupabaseTables(['riwayat_bayar_pelanggan', 'transaksi', 'pelanggan']);
                await reconcileCustomerStateInDB(freshCust.id);
                await logAudit(
                    'REGISTRASI',
                    bpCreated ? 'PELANGGAN & TRANSAKSI' : 'PELANGGAN',
                    `Registrasi Gratis (Rp 0) ${freshCust.nama_ktp} periode ${periode}${bpCreated ? ` + Biaya Pasang ${formatRupiah(bpCreated.nominal)}` : ''}`,
                    {
                        ops: undoOps,
                        reconcileCustomers: [freshCust.id],
                        reconcileBalances: false
                    }
                );

                renderAll();
                if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
                showToast(bpCreated
                    ? `Registrasi Gratis dicatat & Biaya Pasang (${formatRupiah(bpCreated.nominal)}) masuk Pembukuan!`
                    : `Registrasi Gratis (Rp 0) untuk ${freshCust.nama_ktp} berhasil dicatat!`);
            } catch (e) {
                console.error('prosesRegistrasiGratis Error:', e);
                if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal mencatat registrasi gratis.');
            }
        }
    );
}

async function prosesBayarAkumulasi(customerId, targetYear, targetMonthIdx, reopenYear = null) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) { renderAll(); showToast('Data pelanggan tidak ditemukan.', true); return; }

    const unpaidMonths = getUnpaidMonthsUpTo(cust, targetYear, targetMonthIdx);
    if (unpaidMonths.length === 0) {
        renderAll();
        if (reopenYear) openPaymentModal(cust.id, reopenYear);
        showToast('Bulan tersebut sudah lunas atau sebelum bulan pemasangan!', true);
        return;
    }
    if (unpaidMonths.length > 1) {
        if (reopenYear) openPaymentModal(cust.id, reopenYear);
        showToast(`Terkunci! Harap lunasi bulan ${unpaidMonths[0].fullLabel} terlebih dahulu.`, true);
        return;
    }

    const bill = getEffectiveBillInfo(cust);
    const isDirect = isSuper();
    const holderId = isDirect ? (cust.admin_id || state.user.id) : state.user.id;
    const needAutoSetorTrx = isDirect && holderId && !isSuperRole(holderId);

    const items = buildAccumulatedBillItems(unpaidMonths, bill);
    const totalAkumulasi = items.reduce((s, it) => s + it.nominal, 0);
    const lastCarryOut = items.length ? Number(items[items.length - 1].carryOut || 0) : 0;
    const periodNames = items.map(it => it.label).join(', ');
    const expectedKey = `${periodNames}|${totalAkumulasi}|${lastCarryOut}`;

    const linkedProsp = state.prospek.find(p => p.pelanggan_id === cust.id);
    const pendingBp = (linkedProsp && Number(linkedProsp.biaya_pasang || 0) > 0 && !stateIndex.transactions?.has(`TRX-BP-${linkedProsp.id}`))
        ? Number(linkedProsp.biaya_pasang) : 0;
    const bpNote = pendingBp > 0 ? ` (+ Biaya Pasang PSB ${formatRupiah(pendingBp)} masuk Pembukuan)` : '';
    const carryOutInfo = lastCarryOut > 0 ? ` (Sisa Titip Bayar ${formatRupiah(lastCarryOut)} diteruskan ke bulan berikutnya)` : '';

    const confirmMsg = items.length > 1
        ? `Anda melewati ${items.length - 1} bulan sebelumnya! Sistem otomatis mengakumulasi ${items.length} bulan (${periodNames}) untuk "${cust.nama_ktp}" dengan TOTAL ${formatRupiah(totalAkumulasi)}${bpNote}${carryOutInfo}. Lanjutkan bayar semua?`
        : `Catat pembayaran WiFi "${cust.nama_ktp}" periode ${items[0].fullLabel} sebesar ${formatRupiah(totalAkumulasi)}${bpNote}${carryOutInfo}?`;

    askConfirm('Konfirmasi Pembayaran Tagihan', confirmMsg, async () => {
        if (!(await syncBeforeWrite())) return;

        const freshCust = stateIndex.customers?.get(customerId);
        if (!freshCust) {
            renderAll();
            showToast('Data pelanggan sudah dihapus oleh admin lain.', true);
            return;
        }

        const freshUnpaid = getUnpaidMonthsUpTo(freshCust, targetYear, targetMonthIdx);
        if (freshUnpaid.length > 1) {
            renderAll();
            if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
            showToast(`Terkunci! Harap lunasi bulan ${freshUnpaid[0].fullLabel} terlebih dahulu.`, true);
            return;
        }
        const freshBill = getEffectiveBillInfo(freshCust);
        const freshItems = buildAccumulatedBillItems(freshUnpaid, freshBill);
        const freshTotal = freshItems.reduce((s, it) => s + it.nominal, 0);
        const freshCarryOut = freshItems.length ? Number(freshItems[freshItems.length - 1].carryOut || 0) : 0;
        const freshKey = `${freshItems.map(it => it.label).join(', ')}|${freshTotal}|${freshCarryOut}`;

        if (freshItems.length === 0 || freshKey !== expectedKey) {
            renderAll();
            if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
            showToast('Status/nominal tagihan baru saja berubah oleh admin lain. Silakan cek ulang.', true);
            return;
        }

        const nowISO = getWIBDateISO();
        const nowWib = getWIBTimestamp();
        const trxRows = [];
        const payRows = [];
        const createdPayIds = [];
        const createdTrxIds = [];

        freshItems.forEach((it, i) => {
            const payId = genId('PAY') + i;
            const hasCash = Number(it.nominal || 0) > 0;
            const trxId = hasCash ? (genId('TRX') + i) : null;
            createdPayIds.push(payId);

            if (hasCash) {
                createdTrxIds.push(trxId);
                trxRows.push({
                    id: trxId,
                    tanggal: nowISO,
                    jenis: 'Pemasukan',
                    kategori: 'Pembayaran Tagihan WiFi',
                    nominal: it.nominal,
                    keterangan: `Pembayaran WiFi ${getProviderName(freshCust.provider_id)} ${freshCust.nama_ktp} Periode ${it.fullLabel} (Oleh ${state.user.nama_lengkap}${isDirect ? ' - Sudah Setor Kantor' : ''})`,
                    admin_id: holderId
                });

                if (needAutoSetorTrx) {
                    const setorTrxId = `TRX-SK-${payId}`;
                    createdTrxIds.push(setorTrxId);
                    trxRows.push({
                        id: setorTrxId,
                        tanggal: nowISO,
                        jenis: 'Pengeluaran',
                        kategori: 'Setor Kantor',
                        nominal: it.nominal,
                        keterangan: `Setor Kantor Otomatis - Pembayaran WiFi ${freshCust.nama_ktp} Periode ${it.fullLabel} (Klik Bayar oleh ${state.user.nama_lengkap})`,
                        admin_id: holderId
                    });
                }
            }

            payRows.push({
                id: payId,
                pelanggan_id: freshCust.id,
                nama_pelanggan: freshCust.nama_ktp,
                tanggal_bayar: nowISO,
                periode_bulan: it.label,
                nominal: it.nominal,
                paket: getPackageLabel(freshCust.paket_id),
                admin_id: state.user.id,
                nama_admin_klik_bayar: state.user.nama_lengkap,
                status_setor: (!hasCash || isDirect) ? 'Sudah Setor Kantor' : 'Belum Setor Kantor',
                waktu_wib: nowWib,
                transaksi_id: trxId,
                nominal_plus_minus: it.carryOut || 0,
                catatan_plus_minus: it.carryOutNote || (!hasCash ? 'Lunas dari Titip Bayar' : '')
            });
        });

        try {
            const { data: rpcRes, error: rpcErr } = await supabaseClient.rpc('agm_proses_bayar_akumulasi', {
                p_customer_id: freshCust.id,
                p_pay_rows: payRows,
                p_trx_rows: trxRows
            });

            if (rpcErr) {
                if (isRpcMissingError(rpcErr)) {
                    // Fallback jika RPC atomik belum dijalankan di Supabase SQL Editor
                    if (trxRows.length > 0) await dbInsert('transaksi', trxRows);
                    await dbInsert('riwayat_bayar_pelanggan', payRows);
                } else {
                    throw rpcErr;
                }
            } else if (rpcRes && rpcRes.ok === false) {
                await reloadSupabaseTables(['pelanggan', 'riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
                renderAll();
                if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
                showToast(rpcRes.message || 'Pembayaran dibatalkan karena data berubah oleh admin lain.', true);
                return;
            }

            const bpCreated = await ensureBiayaPasangOnFirstPayment(freshCust, nowISO);
            if (bpCreated) createdTrxIds.push(bpCreated.bpTrxId);

            await reloadSupabaseTables(['pelanggan', 'riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
            await reconcileCustomerStateInDB(freshCust.id);
            await reconcileAllAdminBalancesInDB(false);

            const undoOps = [
                ...createdPayIds.map(id => ({ action: 'delete', table: 'riwayat_bayar_pelanggan', id })),
                ...createdTrxIds.map(id => ({ action: 'delete', table: 'transaksi', id }))
            ];
            await logAudit(
                'PAYMENT',
                'PELANGGAN & TRANSAKSI',
                `Bayar ${freshCust.nama_ktp} (${periodNames}) Total ${formatRupiah(freshTotal)}${bpCreated ? ` + Biaya Pasang ${formatRupiah(bpCreated.nominal)}` : ''}`,
                {
                    ops: undoOps,
                    reconcileCustomers: [freshCust.id],
                    reconcileBalances: true
                }
            );

            let waStatusMsg = '';
            const lastItem = freshItems[freshItems.length - 1];
            const summaryPayRecord = {
                id: createdPayIds[createdPayIds.length - 1],
                periode_bulan: periodNames,
                tanggal_bayar: nowISO,
                nominal: freshTotal,
                nama_admin_klik_bayar: state.user.nama_lengkap,
                nominal_plus_minus: lastItem?.carryOut || 0,
                catatan_plus_minus: lastItem?.carryOutNote || ''
            };

            let sentViaGateway = false;
            if (isSuper() && state.settings?.autoSendReceiptOnPay && state.settings?.waToken && freshCust.nomor_wa) {
                const waText = buildWaMessageText(freshCust, 'PAID', summaryPayRecord);
                const waRes = await sendAutoWaFonnte(freshCust.nomor_wa, waText);
                sentViaGateway = waRes.ok;
                waStatusMsg = waRes.ok ? ' + Struk WA terkirim!' : ' (WA gagal: cek token Fonnte)';
            }

            if (!sentViaGateway && freshCust.nomor_wa) {
                const waHref = buildWaLink(freshCust, 'PAID', summaryPayRecord);
                const opened = window.open(waHref, '_blank');
                waStatusMsg += opened
                    ? ' + Membuka WA Struk Lunas...'
                    : ' (Popup WA diblokir browser, klik tombol WA di modal)';
            }

            renderAll();
            if (reopenYear) openPaymentModal(freshCust.id, reopenYear);
            showToast(`Berhasil mencatat ${freshItems.length} bulan (${formatRupiah(freshTotal)})${bpCreated ? ` + Biaya Pasang ${formatRupiah(bpCreated.nominal)}` : ''} untuk ${freshCust.nama_ktp}!${waStatusMsg}`);
        } catch (e) {
            console.error('prosesBayarAkumulasi Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal memproses pembayaran tagihan.');
        }
    });
}

function prosesBayarTagihan(customerId) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    const p = getWIBParts();
    const curYear = Number(p.year);
    const curMonthIdx = Number(p.month) - 1;
    if (cust) {
        const unpaid = getUnpaidMonthsUpTo(cust, curYear, curMonthIdx);
        if (unpaid.length > 0) {
            prosesBayarAkumulasi(customerId, unpaid[0].year, unpaid[0].monthIdx, null);
            return;
        }
    }
    prosesBayarAkumulasi(customerId, curYear, curMonthIdx, null);
}

async function openSetorKantorQuick(specificAdminId = null) {
    if (!isSuper()) return;

    const filterId = specificAdminId || document.getElementById('dashAdminFilter')?.value || 'ALL';
    const targets = state.admins.filter(a =>
        Number(a.saldo_belum_setor || 0) > 0 && (filterId === 'ALL' || a.id === filterId)
    );
    if (!targets.length) { renderAll(); showToast('Tidak ada saldo belum setor.'); return; }

    const targetIds = new Set(targets.map(a => a.id));
    const unsettledPays = state.payments
        .filter(p => !isPaymentSettledStatus(p.status_setor) && Number(p.nominal || 0) > 0 && targetIds.has(resolvePaymentHolderAdminId(p)))
        .sort((a, b) => String(b.tanggal_bayar || '').localeCompare(String(a.tanggal_bayar || '')));

    if (!unsettledPays.length) { renderAll(); showToast('Tidak ada rincian tagihan belum setor.'); return; }

    const total = unsettledPays.reduce((s, p) => s + Number(p.nominal || 0), 0);
    const titleSuffix = targets.length === 1 ? `: ${targets[0].nama_lengkap}` : ` (${targets.length} Admin)`;

    document.getElementById('payModalTitle').textContent = `Konfirmasi Setor Kantor${titleSuffix}`;
    document.getElementById('payModalSub').textContent = `${unsettledPays.length} Transaksi Tagihan • Total ${formatRupiah(total)}`;

    const rowsHtml = unsettledPays.map(p => `
        <tr class="border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="p-2 text-center">
                <input type="checkbox" class="setor-pay-chk w-4 h-4 cursor-pointer" style="accent-color:#10b981;" value="${p.id}" data-nom="${Number(p.nominal || 0)}" checked onchange="recalcSetorModalTotal()">
            </td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(p.nama_pelanggan || '-')}</div>
                <div class="text-[10px] text-slate-400">${escapeHtml(p.paket || '-')}</div>
            </td>
            <td class="p-2">
                <div class="font-semibold">${escapeHtml(p.periode_bulan || '-')}</div>
                <div class="text-[10px] text-slate-400">${formatDateID(p.tanggal_bayar)} • ${escapeHtml(getAdminName(resolvePaymentHolderAdminId(p)))}</div>
            </td>
            <td class="p-2 text-right font-extrabold text-emerald-500">${formatRupiah(p.nominal)}</td>
        </tr>
    `).join('');

    document.getElementById('paymentModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] flex items-center justify-between gap-2">
                <span>Centang tagihan yang uangnya sudah diterima di kantor:</span>
                <label class="inline-flex items-center gap-1.5 font-bold cursor-pointer shrink-0">
                    <input id="setorCheckAll" type="checkbox" checked onchange="toggleAllSetorChk(this.checked)" class="w-4 h-4 cursor-pointer" style="accent-color:#10b981;">
                    <span>Pilih Semua</span>
                </label>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%] text-center">✓</th>
                            <th class="p-2 w-[34%]">Pelanggan</th>
                            <th class="p-2 w-[32%]">Periode &amp; Admin</th>
                            <th class="p-2 w-[24%] text-right">Nominal</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <div>
                    <div class="text-[10px] font-bold uppercase text-slate-400">Total Setoran Terpilih</div>
                    <div id="setorModalCount" class="text-[11px] font-bold text-emerald-500">${unsettledPays.length} transaksi dipilih</div>
                </div>
                <div id="setorModalTotal" class="text-base sm:text-lg font-black text-emerald-500">${formatRupiah(total)}</div>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('paymentModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                <button id="btnConfirmSetorModal" onclick="confirmSetorKantorSelected()" class="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold shadow">
                    <i class="fa-solid fa-check-double mr-1"></i> Konfirmasi Setor Kantor
                </button>
            </div>
        </div>
    `;
    openModal('paymentModal');
}

function toggleAllSetorChk(checked) {
    document.querySelectorAll('.setor-pay-chk').forEach(cb => { cb.checked = checked; });
    recalcSetorModalTotal();
}

function recalcSetorModalTotal() {
    const cbs = Array.from(document.querySelectorAll('.setor-pay-chk'));
    const checked = cbs.filter(c => c.checked);
    const total = checked.reduce((s, c) => s + Number(c.dataset.nom || 0), 0);
    const cntEl = document.getElementById('setorModalCount');
    const totEl = document.getElementById('setorModalTotal');
    const allEl = document.getElementById('setorCheckAll');
    const btnEl = document.getElementById('btnConfirmSetorModal');
    if (cntEl) cntEl.textContent = `${checked.length} transaksi dipilih`;
    if (totEl) totEl.textContent = formatRupiah(total);
    if (allEl) allEl.checked = cbs.length > 0 && checked.length === cbs.length;
    if (btnEl) btnEl.disabled = checked.length === 0;
}

async function confirmSetorKantorSelected() {
    if (!isSuper()) return;
    const selectedIds = Array.from(document.querySelectorAll('.setor-pay-chk:checked')).map(c => c.value);
    if (!selectedIds.length) {
        showToast('Pilih minimal 1 tagihan untuk disetor!', true);
        return;
    }
    const idSet = new Set(selectedIds);

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const unsettledPays = state.payments.filter(p =>
            idSet.has(p.id) && !isPaymentSettledStatus(p.status_setor) && Number(p.nominal || 0) > 0
        );
        if (!unsettledPays.length) {
            closeModal('paymentModal');
            renderAll();
            showToast('Tagihan terpilih sudah disetor sebelumnya oleh admin lain.', true);
            return;
        }

        const unsettledPayIds = unsettledPays.map(p => p.id);
        const byAdmin = new Map();
        unsettledPays.forEach(p => {
            const aid = resolvePaymentHolderAdminId(p);
            if (!aid) return;
            if (!byAdmin.has(aid)) byAdmin.set(aid, []);
            byAdmin.get(aid).push(p);
        });

        try {
            const nowISO = getWIBDateISO();
            const setorTrxRows = [];
            let idx = 0;
            const adminNames = [];
            let freshTotal = 0;

            byAdmin.forEach((admPays, aid) => {
                const adm = stateIndex.admins.get(aid) || state.admins.find(a => a.id === aid);
                const nomSum = admPays.reduce((s, p) => s + Number(p.nominal || 0), 0);
                freshTotal += nomSum;
                adminNames.push(`${adm?.nama_lengkap || aid} (${formatRupiah(nomSum)})`);
                if (adm && !isSuperRole(adm.id) && nomSum > 0) {
                    const custSummary = ` | Atas nama: ${admPays.map(p => `${p.nama_pelanggan || '-'} (${p.periode_bulan || '-'})`).join(', ')}`;
                    setorTrxRows.push({
                        id: genId('TRX') + (idx++),
                        tanggal: nowISO,
                        jenis: 'Pengeluaran',
                        kategori: 'Setor Kantor',
                        nominal: nomSum,
                        keterangan: `Setor Kantor ${adm.nama_lengkap} (${admPays.length} transaksi tagihan • Diterima ${state.user.nama_lengkap})${custSummary}`,
                        admin_id: adm.id
                    });
                }
            });

            const { data: rpcSetorRes, error: rpcSetorErr } = await supabaseClient.rpc('agm_proses_setor_kantor', {
                p_pay_ids: unsettledPayIds,
                p_trx_rows: setorTrxRows
            });

            if (rpcSetorErr) {
                if (isRpcMissingError(rpcSetorErr)) {
                    if (unsettledPayIds.length > 0) {
                        const { error } = await supabaseClient
                            .from('riwayat_bayar_pelanggan')
                            .update({ status_setor: 'Sudah Setor Kantor' })
                            .in('id', unsettledPayIds);
                        if (error) throw error;
                    }
                    if (setorTrxRows.length > 0) {
                        await dbInsert('transaksi', setorTrxRows);
                    }
                } else {
                    throw rpcSetorErr;
                }
            } else if (rpcSetorRes && rpcSetorRes.ok === false) {
                closeModal('paymentModal');
                await reloadSupabaseTables(['riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
                renderAll();
                showToast(rpcSetorRes.message || 'Setor kantor dibatalkan karena data berubah oleh admin lain.', true);
                return;
            }

            await reloadSupabaseTables(['riwayat_bayar_pelanggan', 'transaksi', 'user_admin']);
            await reconcileAllAdminBalancesInDB(false);

            const undoOps = [
                ...unsettledPays.map(p => ({ action: 'upsert', table: 'riwayat_bayar_pelanggan', row: { ...p } })),
                ...setorTrxRows.map(t => ({ action: 'delete', table: 'transaksi', id: t.id }))
            ];
            await logAudit('SETOR_KANTOR', 'USER_ADMIN & TRANSAKSI', `Konfirmasi setor ${formatRupiah(freshTotal)} (${adminNames.join(', ')})`, undoOps.length ? {
                ops: undoOps,
                reconcileBalances: true
            } : null);

            closeModal('paymentModal');
            renderAll();
            showToast(`Setoran ${formatRupiah(freshTotal)} dikonfirmasi & tersinkron ke Pembukuan!`);
        } catch (e) {
            console.error('confirmSetorKantorSelected Error:', e);
            showToast('Gagal konfirmasi setor: ' + (e.message || e), true);
        }
    });
}

