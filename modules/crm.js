// ============================================================
// MODUL DATABASE CRM LEAD, LINK CEK JANGKAUAN & KONVERSI PSB (modules/crm.js)
// ============================================================

let activeMktSub = 'psb';

function switchMktSub(sub = 'psb') {
    activeMktSub = sub === 'crm' ? 'crm' : 'psb';
    const psbPanel = document.getElementById('mktPanel-psb');
    const crmPanel = document.getElementById('mktPanel-crm');
    const btnPsb = document.getElementById('mktSub-psb');
    const btnCrm = document.getElementById('mktSub-crm');

    const activeCls = 'py-2 px-2 rounded-lg gold-gradient text-slate-950 font-extrabold inline-flex items-center justify-center gap-1.5';
    const idleCls = 'py-2 px-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-500 font-bold inline-flex items-center justify-center gap-1.5';

    if (activeMktSub === 'crm') {
        if (psbPanel) psbPanel.classList.add('hidden');
        if (crmPanel) crmPanel.classList.remove('hidden');
        if (btnPsb) btnPsb.className = idleCls;
        if (btnCrm) btnCrm.className = activeCls;
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            window.scrollTo({ top: 0, behavior: 'auto' });
        }
        renderCrmLeads();
    } else {
        if (crmPanel) crmPanel.classList.add('hidden');
        if (psbPanel) psbPanel.classList.remove('hidden');
        if (btnPsb) btnPsb.className = activeCls;
        if (btnCrm) btnCrm.className = idleCls;
        if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
            window.scrollTo({ top: 0, behavior: 'auto' });
        }
        if (typeof renderMarketing === 'function') renderMarketing();
    }
}

function buildAdminCekUrl(adminObj) {
    try {
        const ref = (adminObj?.username || adminObj?.id || '').trim();
        const url = new URL('apps/cek.html', window.location.href);
        if (ref) url.searchParams.set('ref', ref);
        return url.toString();
    } catch (e) {
        return '';
    }
}

async function copyAdminCekLink(adminId = null) {
    const uid = adminId || state.user?.id;
    const adm = stateIndex.admins.get(uid) || state.admins.find(a => a.id === uid) || state.user;
    if (!adm) { showToast('Data admin tidak ditemukan.', true); return; }
    const url = buildAdminCekUrl(adm);
    if (!url) { showToast('Gagal membuat link cek jangkauan.', true); return; }

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(url);
        } else {
            const ta = document.createElement('textarea');
            ta.value = url;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            ta.remove();
        }
        showToast(`Link Cek Jangkauan "${adm.nama_lengkap}" disalin!`);
    } catch (e) {
        prompt('Salin Link Cek Jangkauan berikut:', url);
    }
}

function updatePromoLinkModalPreview(adminId) {
    const adm = stateIndex.admins.get(adminId) || state.admins.find(a => a.id === adminId) || state.user;
    if (!adm) return;
    const url = buildAdminCekUrl(adm);
    const inputEl = document.getElementById('promoCekUrlInput');
    const openEl = document.getElementById('promoCekOpenBtn');
    const waEl = document.getElementById('promoCekWaBtn');
    const captionEl = document.getElementById('promoCekCaption');

    if (inputEl) inputEl.value = url;
    if (openEl) openEl.href = url;
    const caption = [
        `📶 *CEK JANGKAUAN WIFI FIBER OPTIK*`,
        `Area Kediri & Sekitarnya (${state.settings?.invCompany || 'Artha Global Mandiri'})`,
        ``,
        `Mau pasang WiFi rumah atau usaha? Cek dulu apakah alamat Anda sudah tercover & lihat paket promo kami di link ini:`,
        url,
        ``,
        `Setelah cek lokasi, langsung bisa konsultasi & jadwalkan pemasangan dengan *${adm.nama_lengkap}*!`
    ].join('\n');
    if (captionEl) captionEl.value = caption;
    if (waEl) waEl.href = `https://wa.me/?text=${encodeURIComponent(caption)}`;
}

function openPromoLinkModal(targetAdminId = null) {
    if (!state.user) return;
    const selectedId = (canViewAllExecutive() && targetAdminId) ? targetAdminId : state.user.id;
    const titleEl = document.getElementById('masterModalTitle');
    const bodyEl = document.getElementById('masterModalBody');
    if (!titleEl || !bodyEl) return;

    titleEl.textContent = 'Link Cek Jangkauan & CRM Lead';
    const selectorHtml = canViewAllExecutive()
        ? `<div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Pilih Pemilik Link Admin / Mitra</label>
            <select id="promoAdminSelect" onchange="updatePromoLinkModalPreview(this.value)" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold text-xs">
                ${state.admins.map(a => `<option value="${a.id}" ${a.id === selectedId ? 'selected' : ''}>${escapeHtml(a.nama_lengkap)} (${escapeHtml(a.role.replace('_', ' '))})</option>`).join('')}
            </select>
           </div>`
        : `<div class="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] font-bold text-amber-600 dark:text-amber-300">
            <i class="fa-solid fa-user-check mr-1"></i>Pemilik Link: ${escapeHtml(state.user.nama_lengkap)}
           </div>`;

    bodyEl.innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                <i class="fa-solid fa-circle-info text-sky-400 mr-1"></i>
                Siapa saja yang mengecek lokasi melalui link Anda akan otomatis masuk ke daftar <b>CRM Lead</b> Anda. Jika nomor WA yang sama dicek di link admin lain, yang berhak adalah admin yang <b>paling cepat melengkapi data &amp; menginput Prospek PSB</b>.
            </div>
            ${selectorHtml}
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Link Khusus Anda</label>
                <div class="flex gap-1.5">
                    <input id="promoCekUrlInput" readonly class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px]">
                    <button type="button" onclick="copyAdminCekLink(document.getElementById('promoAdminSelect')?.value || state.user.id)" class="px-3 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shrink-0">
                        <i class="fa-solid fa-copy mr-1"></i>Salin
                    </button>
                </div>
            </div>
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Contoh Teks Promosi (FB / IG / TikTok / Status WA)</label>
                <textarea id="promoCekCaption" rows="6" class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] leading-relaxed"></textarea>
            </div>
            <div class="flex flex-wrap gap-2 pt-1">
                <button type="button" onclick="copyPromoCaptionText()" class="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs shadow">
                    <i class="fa-solid fa-copy mr-1"></i>Salin Caption
                </button>
                <a id="promoCekWaBtn" href="#" target="_blank" class="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs text-center shadow">
                    <i class="fa-brands fa-whatsapp mr-1"></i>Share WA
                </a>
                <a id="promoCekOpenBtn" href="#" target="_blank" class="py-2.5 px-3 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 font-bold text-xs">
                    <i class="fa-solid fa-up-right-from-square mr-1"></i>Buka
                </a>
            </div>
        </div>`;
    openModal('masterModal');
    updatePromoLinkModalPreview(selectedId);
}

async function copyPromoCaptionText() {
    const val = document.getElementById('promoCekCaption')?.value || '';
    if (!val) return;
    try {
        await navigator.clipboard.writeText(val);
        showToast('Teks promosi & link berhasil disalin!');
    } catch (e) {
        const el = document.getElementById('promoCekCaption');
        if (el) { el.select(); document.execCommand('copy'); }
        showToast('Teks promosi & link berhasil disalin!');
    }
}

function resetCrmFilters() {
    ['crmSearch', 'crmDateFrom', 'crmDateTo'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = '';
    });
    ['crmStatusFilter', 'crmCoverFilter'].forEach(id => {
        const el = document.getElementById(id); if (el) el.value = 'ALL';
    });
    const aEl = document.getElementById('crmAdminFilter');
    if (aEl && !isMarketing() && !isCollector()) aEl.value = 'ALL';
    if (typeof resetTableLimit === 'function') resetTableLimit('crm');
    renderCrmLeads();
    showToast('Filter CRM Lead direset.');
}

function getCrmLeadStatusBadge(st) {
    if (st === 'Lead Baru') return 'bg-amber-500/15 text-amber-500 border-amber-500/30';
    if (st === 'Dihubungi') return 'bg-sky-500/15 text-sky-400 border-sky-500/30';
    if (st === 'Survei / Minat') return 'bg-purple-500/15 text-purple-400 border-purple-500/30';
    if (st === 'Waiting List') return 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30';
    if (st === 'Konversi PSB') return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';
    if (st === 'Sudah Diambil') return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
}

function getCrmCoverBadge(st) {
    if (st === 'Tercover') return 'bg-emerald-500/15 text-emerald-500 border-emerald-500/30';
    if (st === 'Segera Hadir') return 'bg-amber-500/15 text-amber-500 border-amber-500/30';
    return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
}

function handleCrmCardClick(statusLead, statusCover) {
    const stEl = document.getElementById('crmStatusFilter');
    const cvEl = document.getElementById('crmCoverFilter');
    if (statusCover) {
        if (cvEl) cvEl.value = cvEl.value === statusCover ? 'ALL' : statusCover;
        if (stEl) stEl.value = 'ALL';
    } else if (statusLead) {
        if (stEl) stEl.value = stEl.value === statusLead ? 'ALL' : statusLead;
        if (cvEl) cvEl.value = 'ALL';
    } else {
        if (stEl) stEl.value = 'ALL';
        if (cvEl) cvEl.value = 'ALL';
    }
    if (typeof resetTableLimit === 'function') resetTableLimit('crm');
    renderCrmLeads();
}

function getCrmLeadAreaDisplay(lead) {
    if (!lead) return '-';
    if (lead.matched_area_names && String(lead.matched_area_names).trim()) {
        return String(lead.matched_area_names).trim();
    }
    const legacy = [lead.desa, lead.kecamatan ? `Kec. ${lead.kecamatan}` : ''].filter(Boolean).join(', ');
    if (legacy) return legacy;
    if (lead.latitude != null && lead.longitude != null) {
        return `${Number(lead.latitude).toFixed(5)}, ${Number(lead.longitude).toFixed(5)}`;
    }
    return lead.sharelok || '-';
}

function getCrmLeadCoords(lead) {
    if (!lead) return null;
    if (lead.latitude != null && lead.longitude != null) {
        const lat = Number(lead.latitude);
        const lng = Number(lead.longitude);
        if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
    }
    if (lead.sharelok && typeof parseCoordsFromText === 'function') {
        return parseCoordsFromText(lead.sharelok);
    }
    return null;
}

function buildCrmFollowUpWaUrl(lead) {
    const phone = cleanPhone62(lead.nomor_wa);
    const areaLbl = getCrmLeadAreaDisplay(lead);
    const coord = getCrmLeadCoords(lead);
    const mapTxt = coord ? `\nTitik Lokasi: https://www.google.com/maps?q=${coord.lat},${coord.lng}` : '';
    const admName = getAdminName(lead.admin_id) || state.user?.nama_lengkap || 'Admin';
    const msg = lead.status_cover === 'Tercover'
        ? [
            `Halo Kak *${lead.nama_calon || ''}*, perkenalkan saya *${admName}* dari *${state.settings?.invCompany || 'Artha Global Mandiri'}*.`,
            `Terima kasih sudah cek jangkauan untuk titik lokasi Anda (${areaLbl}) dengan status *Tercover*${lead.paket_minat_label ? ` • Minat: ${lead.paket_minat_label}` : ''}.${mapTxt}`,
            ``,
            `Apakah boleh saya bantu proses pendaftaran & penjadwalan pasang WiFi-nya?`
          ].join('\n')
        : [
            `Halo Kak *${lead.nama_calon || ''}*, saya *${admName}* dari *${state.settings?.invCompany || 'Artha Global Mandiri'}*.`,
            `Kami menerima data cek jangkauan Anda (${areaLbl}).${mapTxt} Tim teknis kami akan bantu cek jarak tiang ODP terdekat di sekitar rumah Anda.`
          ].join('\n');
    return `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
}

async function reloadCrmLeadsAndRender() {
    await reloadSupabaseTables(['crm_leads', 'prospek_psb']);
    renderAll();
    showToast('Data CRM Lead diperbarui.');
}

function renderCrmLeads() {
    const tbody = document.getElementById('crmTableBody');
    const mobileBox = document.getElementById('crmMobileCards');
    const tableWrap = document.getElementById('crmTableWrap');
    const setupBanner = document.getElementById('crmSetupWarningBanner');
    if (!tbody) return;

    if (setupBanner) {
        setupBanner.classList.toggle('hidden', state._crmTablesReady !== false);
    }

    const q = (document.getElementById('crmSearch')?.value || '').toLowerCase().trim();
    const admEl = document.getElementById('crmAdminFilter');
    let admF = admEl ? admEl.value : 'ALL';
    if (isMarketing() || isCollector()) {
        admF = state.user.id;
        if (admEl) admEl.value = state.user.id;
    }
    const stF = document.getElementById('crmStatusFilter')?.value || 'ALL';
    const cvF = document.getElementById('crmCoverFilter')?.value || 'ALL';
    const dFrom = document.getElementById('crmDateFrom')?.value || '';
    const dTo = document.getElementById('crmDateTo')?.value || '';

    const allLeads = state.crmLeads || [];

    // Hitung jumlah admin unik per nomor WA untuk deteksi Lead Ganda (aturan #4)
    const waAdminMap = new Map();
    allLeads.forEach(l => {
        const norm = l.nomor_wa_norm || cleanPhone62(l.nomor_wa);
        if (!norm) return;
        let set = waAdminMap.get(norm);
        if (!set) { set = new Set(); waAdminMap.set(norm, set); }
        if (l.admin_id) set.add(l.admin_id);
    });

    const baseScoped = allLeads.filter(l => {
        if ((isMarketing() || isCollector()) && l.admin_id !== state.user.id) return false;
        if (admF !== 'ALL' && l.admin_id !== admF) return false;
        if (q) {
            const hay = `${l.nama_calon || ''} ${l.nomor_wa || ''} ${l.matched_area_names || ''} ${l.kecamatan || ''} ${l.desa || ''} ${l.alamat_detail || ''} ${l.sharelok || ''} ${l.paket_minat_label || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        const dt = String(l.created_at || '').slice(0, 10);
        if (dFrom && dt && dt < dFrom) return false;
        if (dTo && dt && dt > dTo) return false;
        return true;
    });

    const filtered = baseScoped.filter(l => {
        if (stF !== 'ALL' && l.status_lead !== stF) return false;
        if (cvF !== 'ALL' && l.status_cover !== cvF) return false;
        return true;
    });

    filteredExportData.crm = filtered;

    const totalCnt = baseScoped.length;
    const baruCnt = baseScoped.filter(l => l.status_lead === 'Lead Baru').length;
    const tercoverCnt = baseScoped.filter(l => l.status_cover === 'Tercover').length;
    const waitCnt = baseScoped.filter(l => l.status_lead === 'Waiting List').length;
    const konvCnt = baseScoped.filter(l => l.status_lead === 'Konversi PSB').length;

    const cardsEl = document.getElementById('crmSummaryCards');
    if (cardsEl) {
        const crmCards = [
            { cid: 'crm_total', l: 'Total Lead', sub: 'Sesuai Filter', v: `${totalCnt} Lead`, dot: '#64748b', tint: 'kpi-tint-slate', st: null, cv: null },
            { cid: 'crm_baru', l: 'Lead Baru', sub: 'Belum Difollow-up', v: `${baruCnt} Lead`, dot: '#f59e0b', tint: 'kpi-tint-amber', st: 'Lead Baru', cv: null },
            { cid: 'crm_cover', l: 'Area Tercover', sub: 'Siap Penawaran', v: `${tercoverCnt} Lead`, dot: '#0ea5e9', tint: 'kpi-tint-sky', st: null, cv: 'Tercover' },
            { cid: 'crm_wait', l: 'Waiting List', sub: 'Belum Tercover', v: `${waitCnt} Lead`, dot: '#06b6d4', tint: 'kpi-tint-cyan', st: 'Waiting List', cv: null },
            { cid: 'crm_konv', l: 'Konversi PSB', sub: 'Sudah Masuk PSB', v: `${konvCnt} PSB`, dot: '#10b981', tint: 'kpi-tint-emerald', st: 'Konversi PSB', cv: null }
        ];
        cardsEl.innerHTML = crmCards.map(x => {
            const isActive = (x.st && stF === x.st) || (x.cv && cvF === x.cv);
            return `
            <div onclick="handleCrmCardClick(${x.st ? `'${x.st}'` : 'null'}, ${x.cv ? `'${x.cv}'` : 'null'})" class="kpi-card ${x.tint} ${isActive ? 'kpi-active' : ''}">
                <div class="kpi-head">
                    <span class="kpi-label-wrap"><span class="kpi-dot" style="background:${x.dot};"></span><span class="kpi-label">${escapeHtml(x.l)}</span></span>
                </div>
                <div class="kpi-val truncate">${x.v}</div>
                <div class="kpi-sub">${x.sub}</div>
            </div>`;
        }).join('');
    }

    const activeFilterSig = [admF, stF, cvF, q, dFrom, dTo].join('|');
    const limit = typeof getTableLimit === 'function' ? getTableLimit('crm', activeFilterSig) : filtered.length;
    const visibleList = filtered.slice(0, limit);
    const isMobile = typeof isMobileCardViewport === 'function' && isMobileCardViewport();

    const getProvChipsHtml = (lead) => {
        const provs = Array.isArray(lead.provider_tersedia) ? lead.provider_tersedia : [];
        if (!provs.length) return '<span class="text-[10px] text-slate-400">Tidak ada provider tersedia</span>';
        return provs.map(p => `<span class="inline-block px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px] font-bold">${escapeHtml(p.nama_provider || '-')}</span>`).join(' ');
    };

    const getDupBadgeHtml = (lead) => {
        const norm = lead.nomor_wa_norm || cleanPhone62(lead.nomor_wa);
        const cnt = waAdminMap.get(norm)?.size || 0;
        if (cnt <= 1) return '';
        return `<span class="inline-block px-1.5 py-0.5 rounded border bg-purple-500/15 text-purple-400 border-purple-500/30 text-[10px] font-bold" title="Nomor WA ini masuk lewat link ${cnt} admin berbeda — yang melengkapi PSB terlebih dahulu yang berhak"><i class="fa-solid fa-users mr-0.5"></i>Lead Ganda (${cnt})</span>`;
    };

    if (isMobile && mobileBox) {
        if (tableWrap) tableWrap.classList.add('hidden');
        tbody.innerHTML = '';
        mobileBox.classList.remove('hidden');

        mobileBox.innerHTML = visibleList.map(l => {
            const areaLbl = getCrmLeadAreaDisplay(l);
            const coord = getCrmLeadCoords(l);
            const isLocked = l.status_lead === 'Konversi PSB' || l.status_lead === 'Sudah Diambil';
            const primaryBtns = !isLocked
                ? `
                    <button type="button" onclick="openProspekFromLead('${l.id}')" class="m-btn-main gold-gradient text-slate-950 shadow"><i class="fa-solid fa-user-plus"></i> Jadikan PSB</button>
                    <a href="${buildCrmFollowUpWaUrl(l)}" target="_blank" class="m-btn-main bg-emerald-600 text-white"><i class="fa-brands fa-whatsapp"></i> Chat WA</a>
                  `
                : `
                    <a href="${buildCrmFollowUpWaUrl(l)}" target="_blank" class="m-btn-main bg-emerald-600 text-white"><i class="fa-brands fa-whatsapp"></i> Chat WA</a>
                    ${coord ? `<button type="button" onclick="focusCoordOnMap(${coord.lat}, ${coord.lng}, '${escapeHtml(l.nama_calon || 'Lead')}')" class="m-btn-main bg-purple-600 text-white"><i class="fa-solid fa-map-pin"></i> Maps</button>` : `<button type="button" onclick="openCrmLeadNoteModal('${l.id}')" class="m-btn-main bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-amber-500"><i class="fa-solid fa-note-sticky"></i> Catatan</button>`}
                  `;
            return `
            <div onclick="openCrmLeadQuickSheet('${l.id}')" class="m-card">
                <div class="m-card-top">
                    <div class="min-w-0 flex-1">
                        <div class="m-card-name truncate">${escapeHtml(l.nama_calon)}</div>
                        <div class="flex flex-wrap items-center gap-1 mt-1">
                            <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${getCrmLeadStatusBadge(l.status_lead)}">${escapeHtml(l.status_lead)}</span>
                            <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${getCrmCoverBadge(l.status_cover)}">${escapeHtml(l.status_cover)}</span>
                            ${getDupBadgeHtml(l)}
                        </div>
                    </div>
                    <div class="text-right shrink-0 text-[10px] text-slate-400">
                        <div class="font-bold text-slate-600 dark:text-slate-300">${escapeHtml(l.nomor_wa || '-')}</div>
                        <div>${escapeHtml((l.waktu_wib || '').slice(0, 16) || formatDateID(String(l.created_at || '').slice(0, 10)))}</div>
                    </div>
                </div>
                <div class="m-card-meta">
                    <div><i class="fa-solid fa-map-pin text-amber-500 mr-1"></i><b>${escapeHtml(areaLbl || '-')}</b>${l.alamat_detail ? ` • ${escapeHtml(l.alamat_detail)}` : ''}</div>
                    <div class="mt-0.5"><i class="fa-solid fa-user-tag text-sky-400 mr-1"></i>Admin Link: <b>${escapeHtml(getAdminName(l.admin_id))}</b></div>
                    <div class="mt-1 flex flex-wrap gap-1">${getProvChipsHtml(l)}</div>
                    ${l.paket_minat_label ? `<div class="mt-1 text-[10px] font-bold text-emerald-500">Minat: ${escapeHtml(l.paket_minat_label)}</div>` : ''}
                    ${l.status_lead === 'Sudah Diambil' && l.claimed_by_admin_name ? `<div class="mt-1 text-[10px] font-bold text-rose-400"><i class="fa-solid fa-lock mr-1"></i>Sudah masuk Prospek PSB oleh ${escapeHtml(l.claimed_by_admin_name)}</div>` : ''}
                    ${l.catatan ? `<div class="mt-1 text-[10px] text-amber-500 italic"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(l.catatan)}</div>` : ''}
                </div>
                <div class="m-card-actions" onclick="event.stopPropagation()">
                    ${primaryBtns}
                    <button type="button" onclick="openCrmLeadQuickSheet('${l.id}')" class="m-btn-more" title="Aksi lainnya"><i class="fa-solid fa-ellipsis"></i></button>
                </div>
            </div>`;
        }).join('') + (typeof buildLoadMoreCardHTML === 'function' ? buildLoadMoreCardHTML('crm', filtered.length, visibleList.length, 'renderCrmLeads') : '') ||
        '<div class="p-6 text-center text-slate-400 text-xs bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">Belum ada data CRM Lead sesuai filter.</div>';
        return;
    }

    if (mobileBox) { mobileBox.classList.add('hidden'); mobileBox.innerHTML = ''; }
    if (tableWrap) tableWrap.classList.remove('hidden');

    tbody.innerHTML = visibleList.map(l => {
        const areaLbl = getCrmLeadAreaDisplay(l);
        const isLocked = l.status_lead === 'Konversi PSB' || l.status_lead === 'Sudah Diambil';
        const coord = getCrmLeadCoords(l);
        const mapHref = coord
            ? `https://www.google.com/maps?q=${coord.lat},${coord.lng}`
            : (String(l.sharelok || '').startsWith('http') ? l.sharelok : '');

        return `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition">
            <td class="p-2.5 align-top">
                <div class="font-bold text-slate-900 dark:text-white">${escapeHtml(l.nama_calon || '-')}</div>
                <div class="text-xs font-semibold text-emerald-500">${escapeHtml(l.nomor_wa || '-')}</div>
                <div class="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5">${escapeHtml(areaLbl || '-')}</div>
                ${l.alamat_detail ? `<div class="text-[10px] text-slate-400">${escapeHtml(l.alamat_detail)}</div>` : ''}
                <div class="flex flex-wrap items-center gap-2 mt-0.5">
                    ${mapHref ? `<a href="${escapeHtml(mapHref)}" target="_blank" class="text-[10px] text-blue-400 hover:underline font-semibold"><i class="fa-solid fa-location-dot mr-0.5"></i>Google Maps</a>` : ''}
                    ${coord ? `<button type="button" onclick="focusCoordOnMap(${coord.lat}, ${coord.lng}, '${escapeHtml(l.nama_calon || 'Lead')}')" class="text-[10px] text-purple-400 hover:underline font-semibold"><i class="fa-solid fa-map-pin mr-0.5"></i>Maps ApkWeb</button>` : ''}
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(l.waktu_wib || formatDateID(String(l.created_at || '').slice(0, 10)))}</div>
            </td>
            <td class="p-2.5 align-top space-y-1">
                <div><span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${getCrmCoverBadge(l.status_cover)}">${escapeHtml(l.status_cover)}</span></div>
                <div class="flex flex-wrap gap-1">${getProvChipsHtml(l)}</div>
                ${l.paket_minat_label ? `<div class="text-[10px] font-bold text-emerald-500">Minat: ${escapeHtml(l.paket_minat_label)}</div>` : ''}
                <div class="text-[10px] text-slate-400">Admin: <b class="text-slate-700 dark:text-white">${escapeHtml(getAdminName(l.admin_id))}</b></div>
            </td>
            <td class="p-2.5 align-top space-y-1">
                <div class="flex flex-wrap items-center gap-1">
                    <span class="inline-block px-2 py-0.5 rounded border text-[10px] font-bold ${getCrmLeadStatusBadge(l.status_lead)}">${escapeHtml(l.status_lead)}</span>
                    ${getDupBadgeHtml(l)}
                </div>
                ${!isLocked ? `
                    <select onchange="updateCrmLeadStatus('${l.id}', this.value)" class="px-2 py-1 rounded bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-semibold">
                        ${['Lead Baru', 'Dihubungi', 'Survei / Minat', 'Waiting List', 'Batal'].map(s => `<option value="${s}" ${l.status_lead === s ? 'selected' : ''}>${s}</option>`).join('')}
                    </select>
                ` : ''}
                ${l.status_lead === 'Sudah Diambil' && l.claimed_by_admin_name ? `<div class="text-[10px] text-rose-400 font-bold"><i class="fa-solid fa-lock mr-1"></i>Diambil: ${escapeHtml(l.claimed_by_admin_name)}</div>` : ''}
                ${l.prospek_id ? `<div class="text-[10px] text-emerald-500 font-mono">PSB: ${escapeHtml(l.prospek_id)}</div>` : ''}
                ${l.catatan ? `<div class="text-[10px] text-amber-500 italic"><i class="fa-solid fa-note-sticky mr-1"></i>${escapeHtml(l.catatan)}</div>` : ''}
            </td>
            <td class="p-2.5 text-center align-top">
                <div class="flex flex-wrap justify-center gap-1">
                    ${!isLocked ? `
                        <button onclick="openProspekFromLead('${l.id}')" class="px-2.5 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px] shadow" title="Lengkapi data &amp; kirim ke Prospek PSB">
                            <i class="fa-solid fa-user-plus mr-0.5"></i> Jadikan PSB
                        </button>
                    ` : ''}
                    <a href="${buildCrmFollowUpWaUrl(l)}" target="_blank" class="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 font-bold text-[10px]" title="Chat Follow-up WA">
                        <i class="fa-brands fa-whatsapp"></i> WA
                    </a>
                    <button onclick="openCrmLeadNoteModal('${l.id}')" class="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 font-bold text-[10px]" title="Tambah / Edit Catatan">
                        <i class="fa-solid fa-note-sticky"></i> Note
                    </button>
                    ${isSuper() && !isLocked ? `
                        <button onclick="reassignCrmLeadAdmin('${l.id}')" class="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 font-bold text-[10px]" title="Pindah Admin">
                            <i class="fa-solid fa-right-left"></i>
                        </button>
                    ` : ''}
                    ${isSuper() ? `
                        <button onclick="deleteCrmLead('${l.id}')" class="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-500" title="Hapus Lead">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('crm', filtered.length, visibleList.length, 4, 'renderCrmLeads') : '') ||
    `<tr><td colspan="4" class="p-6 text-center text-slate-400 text-xs">Belum ada data CRM Lead sesuai filter.</td></tr>`;
}

function openCrmLeadQuickSheet(leadId) {
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l || typeof openRowActionSheet !== 'function') return;
    const isLocked = l.status_lead === 'Konversi PSB' || l.status_lead === 'Sudah Diambil';
    const items = [];
    if (!isLocked) {
        items.push({
            label: 'Jadikan Prospek PSB',
            icon: 'fa-solid fa-user-plus',
            icoBg: 'bg-amber-500/15 text-amber-500',
            onClick: () => openProspekFromLead(l.id)
        });
    }
    items.push({
        label: 'Chat WA Follow-Up',
        icon: 'fa-brands fa-whatsapp',
        icoBg: 'bg-emerald-500/15 text-emerald-500',
        onClick: () => window.open(buildCrmFollowUpWaUrl(l), '_blank')
    });
    if (!isLocked) {
        items.push({
            label: 'Tandai Dihubungi',
            icon: 'fa-solid fa-phone-volume',
            icoBg: 'bg-sky-500/15 text-sky-400',
            onClick: () => updateCrmLeadStatus(l.id, 'Dihubungi')
        });
        items.push({
            label: 'Tandai Survei / Minat',
            icon: 'fa-solid fa-thumbs-up',
            icoBg: 'bg-purple-500/15 text-purple-400',
            onClick: () => updateCrmLeadStatus(l.id, 'Survei / Minat')
        });
    }
    items.push({
        label: 'Lihat / Edit Catatan Lead',
        icon: 'fa-solid fa-note-sticky',
        icoBg: 'bg-amber-500/15 text-amber-500',
        onClick: () => openCrmLeadNoteModal(l.id)
    });
    if (isSuper() && !isLocked) {
        items.push({
            label: 'Pindah Kepemilikan Admin',
            icon: 'fa-solid fa-right-left',
            icoBg: 'bg-sky-500/15 text-sky-400',
            onClick: () => reassignCrmLeadAdmin(l.id)
        });
    }
    if (isSuper()) {
        items.push({
            label: 'Hapus Lead',
            icon: 'fa-solid fa-trash',
            icoBg: 'bg-rose-500/15 text-rose-500',
            danger: true,
            onClick: () => deleteCrmLead(l.id)
        });
    }
    const coord = getCrmLeadCoords(l);
    if (coord) {
        items.push({
            label: 'Lihat Titik di Maps ApkWeb',
            icon: 'fa-solid fa-map-pin',
            icoBg: 'bg-purple-500/15 text-purple-400',
            onClick: () => focusCoordOnMap(coord.lat, coord.lng, l.nama_calon || 'Lead')
        });
    }
    const areaLbl = getCrmLeadAreaDisplay(l);
    openRowActionSheet(l.nama_calon || 'CRM Lead', `${l.nomor_wa || '-'} • ${areaLbl || '-'}`, items);
}

async function updateCrmLeadStatus(leadId, newStatus) {
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l) return;
    if (l.status_lead === 'Konversi PSB' || l.status_lead === 'Sudah Diambil') {
        showToast('Lead yang sudah dikonversi ke PSB tidak dapat diubah statusnya.', true);
        renderCrmLeads();
        return;
    }
    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        try {
            await dbUpdate('crm_leads', leadId, { status_lead: newStatus, updated_at: new Date().toISOString() });
            await reloadSupabaseTables(['crm_leads']);
            renderAll();
            showToast(`Status lead "${l.nama_calon}" diubah ke ${newStatus}.`);
        } catch (e) {
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal mengubah status lead.');
        }
    });
}

function openCrmLeadNoteModal(leadId) {
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l) return;
    document.getElementById('masterModalTitle').textContent = `Catatan CRM Lead: ${l.nama_calon}`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]">
                <div><b>WA:</b> ${escapeHtml(l.nomor_wa || '-')} • <b>Area:</b> ${escapeHtml(getCrmLeadAreaDisplay(l))}</div>
                <div><b>Status Cover:</b> ${escapeHtml(l.status_cover || '-')}</div>
            </div>
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Catatan Follow-Up / Kendala</label>
                <textarea id="crmLeadNoteInput" rows="4" placeholder="Tulis hasil chat / survei / alasan tunggu..." class="w-full p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">${escapeHtml(l.catatan || '')}</textarea>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                <button type="button" onclick="saveCrmLeadNote('${l.id}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan Catatan</button>
            </div>
        </div>`;
    openModal('masterModal');
}

async function saveCrmLeadNote(leadId) {
    const note = (document.getElementById('crmLeadNoteInput')?.value || '').trim();
    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        try {
            await dbUpdate('crm_leads', leadId, { catatan: note, updated_at: new Date().toISOString() });
            closeModal('masterModal', true);
            await reloadSupabaseTables(['crm_leads']);
            renderAll();
            showToast('Catatan CRM Lead disimpan.');
        } catch (e) {
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan catatan lead.');
        }
    });
}

function reassignCrmLeadAdmin(leadId) {
    if (!isSuper()) return;
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l) return;
    document.getElementById('masterModalTitle').textContent = `Pindah Admin Lead: ${l.nama_calon}`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-3 text-xs">
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Admin / Mitra Tujuan</label>
                <select id="crmReassignSelect" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                    ${state.admins.map(a => `<option value="${a.id}" ${a.id === l.admin_id ? 'selected' : ''}>${escapeHtml(a.nama_lengkap)} (${escapeHtml(a.role.replace('_', ' '))})</option>`).join('')}
                </select>
            </div>
            <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
                <button type="button" onclick="saveReassignCrmLead('${l.id}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold shadow">Simpan</button>
            </div>
        </div>`;
    openModal('masterModal');
}

async function saveReassignCrmLead(leadId) {
    if (!isSuper()) return;
    const newAdmId = document.getElementById('crmReassignSelect')?.value || '';
    if (!newAdmId) return;
    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        try {
            await dbUpdate('crm_leads', leadId, { admin_id: newAdmId, updated_at: new Date().toISOString() });
            closeModal('masterModal', true);
            await reloadSupabaseTables(['crm_leads']);
            renderAll();
            showToast(`Lead berhasil dipindah ke ${getAdminName(newAdmId)}.`);
        } catch (e) {
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal memindahkan admin lead.');
        }
    });
}

function deleteCrmLead(leadId) {
    if (!isSuper()) return;
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l) return;
    askConfirm('Hapus CRM Lead', `Yakin ingin menghapus data lead "${l.nama_calon}" (${l.nomor_wa})?`, async () => {
        if (!(await syncBeforeWrite())) return;
        try {
            await dbDelete('crm_leads', leadId);
            await reloadSupabaseTables(['crm_leads']);
            renderAll();
            showToast('Data CRM Lead berhasil dihapus.');
        } catch (e) {
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menghapus CRM Lead.');
        }
    });
}

async function openProspekFromLead(leadId) {
    const l = stateIndex.crmLeads?.get(leadId) || (state.crmLeads || []).find(x => x.id === leadId);
    if (!l) { showToast('Data lead tidak ditemukan.', true); return; }
    if (l.status_lead === 'Konversi PSB' || l.status_lead === 'Sudah Diambil') {
        showToast(l.claimed_by_admin_name
            ? `Lead ini sudah masuk Prospek PSB oleh ${l.claimed_by_admin_name}.`
            : 'Lead ini sudah dikonversi menjadi Prospek PSB.', true);
        return;
    }

    const norm = l.nomor_wa_norm || cleanPhone62(l.nomor_wa);
    const activeOtherPsb = norm
        ? (state.prospek || []).find(p =>
            ['Prospek', 'Pending', 'Terpasang'].includes(p.status_psb) &&
            p.marketing_id !== l.admin_id &&
            cleanPhone62(p.nomor_wa) === norm
        )
        : null;

    if (activeOtherPsb && !isSuper()) {
        showToast(`Nomor WA ini sudah lebih dulu diinput ke Prospek PSB oleh ${getAdminName(activeOtherPsb.marketing_id)}!`, true);
        return;
    }

    const proceedOpen = async () => {
        if (typeof clearModalFormDraft === 'function') clearModalFormDraft('prospekModal');
        await openProspekModal(null, true);
        const setV = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };

        setV('pFromLeadId', l.id);
        if (isSuper()) setV('pMarketingId', l.admin_id || state.user.id);
        setV('pNama', String(l.nama_calon || '').toUpperCase());
        setV('pWa', l.nomor_wa || '');

        const addrParts = [
            l.alamat_detail || '',
            l.matched_area_names ? `(${l.matched_area_names})` : [l.desa, l.kecamatan ? `Kec. ${l.kecamatan}` : ''].filter(Boolean).join(', ')
        ].filter(Boolean);
        setV('pAlamat', typeof toTitleCaseText === 'function' ? toTitleCaseText(addrParts.join(' ')) : addrParts.join(' '));
        const coord = getCrmLeadCoords(l);
        const sharelokStr = l.sharelok || (coord ? `${coord.lat.toFixed(6)}, ${coord.lng.toFixed(6)}` : '');
        setV('pSharelok', sharelokStr);
        if (sharelokStr && typeof handleSharelokInput === 'function') {
            handleSharelokInput('pSharelok', 'pCoordStatus', null, null, true);
        }

        const firstProvId = l.provider_minat_id || (Array.isArray(l.provider_tersedia) && l.provider_tersedia[0]?.provider_id) || '';
        if (firstProvId) {
            setV('pProvider', firstProvId);
            if (typeof syncPaketDropdown === 'function') syncPaketDropdown('pProvider', 'pPaket', l.paket_minat_id || '');
        }
        const notes = [l.catatan || '', l.paket_minat_label ? `Minat Awal (Cek Jangkauan): ${l.paket_minat_label}` : ''].filter(Boolean).join(' • ');
        setV('pCatatan', notes);
        if (typeof calcAutoFeeMarketing === 'function') calcAutoFeeMarketing();
    };

    if (activeOtherPsb && isSuper()) {
        askConfirm(
            'WA Sudah Masuk PSB Admin Lain',
            `Nomor WA ${l.nomor_wa} sudah tercatat di Prospek PSB aktif milik ${getAdminName(activeOtherPsb.marketing_id)}. Tetap lanjutkan?`,
            proceedOpen
        );
        return;
    }

    await proceedOpen();
}
