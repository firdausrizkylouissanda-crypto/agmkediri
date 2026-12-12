// ============================================================
// MODUL MAPS AREA COVERAGE, PARSER KOORDINAT, FOTO & RESOLVER (modules/maps.js)
// ============================================================

let leafletMap = null;
let gmapLayers = {};
let activeMapMode = 'STREETS';
let mapMainGroup = null;
let mapTempGroup = null;
let mapGpsGroup = null;
let isDrawingArea = false;
let drawnPts = [];
let myGpsPos = null;
let hasFittedMap = false;
let customerMarkersMap = {};
let psbMarkersMap = {};
let _lastPlottedCustomers = [];
let _lastNoCoordCustomers = [];
let _lastPlottedPsb = [];
let _lastPlottedAreas = [];
let _mapQuickCollapsed = true;

function applyMapQuickCollapseUI() {
    const chipsEl = document.getElementById('mapStatusQuickChips');
    const btn = document.getElementById('btnToggleMapQuick');
    if (chipsEl) chipsEl.classList.toggle('hidden', _mapQuickCollapsed);
    if (btn) {
        btn.innerHTML = _mapQuickCollapsed
            ? '<i class="fa-solid fa-chevron-down"></i><span>Buka</span>'
            : '<i class="fa-solid fa-chevron-up"></i><span>Tutup</span>';
    }
}

function syncMapQuickCollapseFromUser() {
    _mapQuickCollapsed = typeof getUserTogglePref === 'function'
        ? getUserTogglePref('panel_mapQuick', true)
        : true;
    applyMapQuickCollapseUI();
}

function toggleMapQuickFilter() {
    _mapQuickCollapsed = !_mapQuickCollapsed;
    if (typeof setUserTogglePref === 'function') {
        setUserTogglePref('panel_mapQuick', _mapQuickCollapsed);
    }
    applyMapQuickCollapseUI();
    if (leafletMap) {
        setTimeout(() => leafletMap.invalidateSize(true), 120);
    }
}

function onMapLayerFilterChange() {
    hasFittedMap = false;
    renderMapLayers();
}

// ================= PARSER & RESOLVER KOORDINAT GOOGLE MAPS =================
// Helper inti (parseCoordsFromText, isShortMapsUrl, extractLatLng, resolveShortMapsUrl)
// dimuat di cores/supabase-db.js agar tersedia sinkron sebelum modules/maps.js dimuat lazy.

async function handleSharelokInput(inputId, statusId, latId = null, lngId = null, forceResolve = false) {
    const inputEl = document.getElementById(inputId);
    const statusEl = document.getElementById(statusId);
    const latEl = latId ? document.getElementById(latId) : null;
    const lngEl = lngId ? document.getElementById(lngId) : null;
    if (!inputEl) return null;

    const val = inputEl.value.trim();
    if (!val) {
        if (latEl) latEl.value = '';
        if (lngEl) lngEl.value = '';
        if (statusEl) statusEl.innerHTML = '';
        return null;
    }

    let coord = parseCoordsFromText(val);
    if (!coord && forceResolve && isShortMapsUrl(val)) {
        if (statusEl) {
            statusEl.innerHTML = `<span class="text-blue-400 font-semibold"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengekstrak koordinat via Supabase...</span>`;
        }
        coord = await resolveShortMapsUrl(val);
        if (coord) {
            inputEl.value = `https://www.google.com/maps?q=${coord.lat},${coord.lng}`;
        }
    }

    if (coord) {
        if (latEl) latEl.value = coord.lat;
        if (lngEl) lngEl.value = coord.lng;
        if (statusEl) {
            statusEl.innerHTML = `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-circle-check mr-1"></i>Koordinat siap: ${coord.lat.toFixed(6)}, ${coord.lng.toFixed(6)}</span>`;
        }
        const parentModal = inputEl?.closest?.('#customerModal, #prospekModal');
        if (parentModal && !parentModal.classList.contains('hidden')) {
            parentModal.dataset.dirty = '1';
            if (typeof scheduleSaveModalFormDraft === 'function') scheduleSaveModalFormDraft(parentModal.id);
        }
        return coord;
    }

    if (statusEl) {
        statusEl.innerHTML = `<span class="text-rose-400 font-semibold"><i class="fa-solid fa-triangle-exclamation mr-1"></i>Koordinat belum terbaca. Gunakan tombol GPS atau tempel link Google Maps lengkap.</span>`;
    }
    return null;
}

function fillGpsToInput(inputId, statusId, latId = null, lngId = null) {
    if (!navigator.geolocation) {
        showToast('Browser ini tidak mendukung GPS.', true);
        return;
    }
    const statusEl = document.getElementById(statusId);
    if (statusEl) {
        statusEl.innerHTML = `<span class="text-blue-400 font-semibold"><i class="fa-solid fa-spinner fa-spin mr-1"></i>Mengambil titik GPS Anda...</span>`;
    }

    navigator.geolocation.getCurrentPosition(
        pos => {
            const lat = Number(pos.coords.latitude.toFixed(6));
            const lng = Number(pos.coords.longitude.toFixed(6));
            const inputEl = document.getElementById(inputId);
            if (inputEl) inputEl.value = `${lat}, ${lng}`;
            if (latId) { const el = document.getElementById(latId); if (el) el.value = lat; }
            if (lngId) { const el = document.getElementById(lngId); if (el) el.value = lng; }
            if (statusEl) {
                statusEl.innerHTML = `<span class="text-emerald-500 font-bold"><i class="fa-solid fa-location-dot mr-1"></i>GPS tertangkap: ${lat}, ${lng}</span>`;
            }
            const parentModal = inputEl?.closest?.('#customerModal, #prospekModal');
            if (parentModal && !parentModal.classList.contains('hidden')) {
                parentModal.dataset.dirty = '1';
                if (typeof scheduleSaveModalFormDraft === 'function') scheduleSaveModalFormDraft(parentModal.id);
            }
            showToast('Koordinat GPS berhasil dimasukkan!');
        },
        () => {
            if (statusEl) {
                statusEl.innerHTML = `<span class="text-rose-400 font-semibold">Gagal mengambil GPS. Izinkan akses lokasi di browser.</span>`;
            }
            showToast('Izinkan akses GPS di browser Anda.', true);
        },
        { enableHighAccuracy: true, timeout: 8000 }
    );
}

async function batchResolveShortLinks() {
    if (!isSuper()) return;

    const targets = state.customers.filter(c => !extractLatLng(c) && isShortMapsUrl(c.sharelok));
    if (!targets.length) {
        showToast('Semua pelanggan sudah memiliki titik koordinat valid!');
        return;
    }

    askConfirm(
        'Ekstrak Link Pendek Pelanggan',
        `Ditemukan ${targets.length} pelanggan dengan link pendek Google Maps tanpa koordinat. Sinkron sekarang?`,
        async () => {
            if (!(await syncBeforeWrite())) return;
            const freshTargets = state.customers.filter(c => !extractLatLng(c) && isShortMapsUrl(c.sharelok));
            if (!freshTargets.length) {
                renderMapLayers();
                showToast('Semua pelanggan sudah memiliki titik koordinat valid!');
                return;
            }

            let success = 0;
            for (const c of freshTargets) {
                const coord = await resolveShortMapsUrl(c.sharelok);
                if (coord) {
                    try {
                        await dbUpdate('pelanggan', c.id, {
                            latitude: coord.lat,
                            longitude: coord.lng
                        });
                        success++;
                    } catch (e) {
                        console.error('batchResolve update error:', c.id, e);
                    }
                }
            }
            await reloadSupabaseTables(['pelanggan']);
            hasFittedMap = false;
            renderMapLayers();
            showToast(`Berhasil mengekstrak ${success} dari ${freshTargets.length} titik pelanggan ke Peta!`);
        }
    );
}

// ================= INISIALISASI PETA LEAFLET =================
async function initMapsArea() {
    try {
        await Promise.all([
            typeof ensureLeafletLoaded === 'function' ? ensureLeafletLoaded() : Promise.resolve(),
            typeof ensureMapsAreaLoaded === 'function' ? ensureMapsAreaLoaded() : Promise.resolve()
        ]);
    } catch (e) {}
    if (typeof L === 'undefined') {
        showToast('Library Peta (Leaflet) gagal dimuat. Cek koneksi internet lalu Refresh (Ctrl+F5).', true);
        return;
    }

    populateMapFilters();

    if (!leafletMap) {
        leafletMap = L.map('mapContainer', { maxZoom: 22, preferCanvas: true }).setView([-7.825, 112.185], 13);

        gmapLayers = {
            STREETS: L.tileLayer('https://{s}.google.com/vt/lyrs=m&hl=id&x={x}&y={y}&z={z}', {
                maxZoom: 22, maxNativeZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
            }),
            HYBRID: L.tileLayer('https://{s}.google.com/vt/lyrs=y&hl=id&x={x}&y={y}&z={z}', {
                maxZoom: 22, maxNativeZoom: 20, subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
            })
        };

        let osmFallbackAdded = false;
        Object.values(gmapLayers).forEach(layer => {
            layer.on('tileerror', () => {
                if (!osmFallbackAdded) {
                    osmFallbackAdded = true;
                    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
                        maxZoom: 19, attribution: '&copy; OpenStreetMap'
                    }).addTo(leafletMap);
                }
            });
        });

        gmapLayers[activeMapMode].addTo(leafletMap);
        mapMainGroup = L.layerGroup().addTo(leafletMap);
        mapTempGroup = L.layerGroup().addTo(leafletMap);
        mapGpsGroup = L.layerGroup().addTo(leafletMap);

        leafletMap.on('click', (e) => {
            if (!isSuper() || !isDrawingArea) return;
            drawnPts.push([e.latlng.lat, e.latlng.lng]);
            renderTempDraw();
            const gType = document.getElementById('drawGeoType').value;
            if (gType === 'CIRCLE' && drawnPts.length === 1) {
                openSaveCoverageModal();
            }
        });

        window.addEventListener('resize', () => {
            if (leafletMap && activeTab === 'maps') {
                setTimeout(() => leafletMap.invalidateSize(true), 120);
            }
        });
    }

    const btnDraw = document.getElementById('btnToggleDrawMap');
    if (btnDraw) {
        btnDraw.style.display = isSuper() ? 'inline-flex' : 'none';
        if (typeof L !== 'undefined' && !btnDraw._lPropDisabled) {
            L.DomEvent.disableClickPropagation(btnDraw);
            L.DomEvent.disableScrollPropagation(btnDraw);
            btnDraw._lPropDisabled = true;
        }
    }
    const drawToolbar = document.getElementById('mapDrawToolbar');
    if (drawToolbar && typeof L !== 'undefined' && !drawToolbar._lPropDisabled) {
        L.DomEvent.disableClickPropagation(drawToolbar);
        L.DomEvent.disableScrollPropagation(drawToolbar);
        drawToolbar._lPropDisabled = true;
    }

    const btnBatch = document.getElementById('btnBatchResolveMaps');
    if (btnBatch) btnBatch.style.display = isSuper() ? 'inline-flex' : 'none';

    syncMapQuickCollapseFromUser();

    setTimeout(() => {
        leafletMap.invalidateSize(true);
        renderMapLayers();
    }, 250);
}

function populateMapFilters() {
    const provSel = document.getElementById('mapProvFilter');
    if (provSel) {
        const prev = provSel.value || 'ALL';
        provSel.innerHTML = '<option value="ALL">Semua Provider</option>' +
            state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('');
        if ([...provSel.options].some(o => o.value === prev)) provSel.value = prev;
    }

    const admSel = document.getElementById('mapAdminFilter');
    if (admSel && state.user) {
        const prevA = admSel.value || 'ALL';
        admSel.disabled = false;
        admSel.innerHTML = '<option value="ALL">Semua Admin</option>' +
            state.admins.filter(a => a.role !== 'marketing')
                .map(a => `<option value="${a.id}">${escapeHtml(a.nama_lengkap)}</option>`).join('');
        if ([...admSel.options].some(o => o.value === prevA)) admSel.value = prevA;
    }
}

function resetMapFilters() {
    const s = document.getElementById('mapSearch');
    const a = document.getElementById('mapAdminFilter');
    const p = document.getElementById('mapProvFilter');
    const st = document.getElementById('mapStatusFilter');
    const l = document.getElementById('mapLayerFilter');
    if (s) s.value = '';
    if (a) a.value = 'ALL';
    if (p) p.value = 'ALL';
    if (st) st.value = 'OVERVIEW';
    if (l) l.value = 'ALL';
    if (typeof resetTableLimit === 'function') resetTableLimit('maps_cov');
    hasFittedMap = false;
    renderMapLayers();
    showToast('Filter Maps direset.');
}

function switchMapTile(mode) {
    if (!leafletMap || !gmapLayers[mode]) return;
    Object.values(gmapLayers).forEach(l => { if (leafletMap.hasLayer(l)) leafletMap.removeLayer(l); });
    gmapLayers[mode].addTo(leafletMap);
    activeMapMode = mode;

    ['STREETS', 'HYBRID'].forEach(k => {
        const b = document.getElementById(`btnTile-${k}`);
        if (!b) return;
        b.className = k === mode
            ? 'px-2.5 py-1 rounded-md gold-gradient text-slate-950 font-extrabold text-xs shadow'
            : 'px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-900 font-semibold text-xs text-slate-600 dark:text-slate-300';
    });
}

function applyMapQuickStatus(statusKey, layerKey = null) {
    const stEl = document.getElementById('mapStatusFilter');
    const lEl = document.getElementById('mapLayerFilter');
    if (layerKey === 'PSB') {
        if (lEl) {
            const nextLayer = lEl.value === 'PSB' ? 'ALL' : 'PSB';
            lEl.value = nextLayer;
            if (nextLayer === 'ALL' && stEl) stEl.value = 'OVERVIEW';
        }
    } else {
        const wasNonCustLayer = Boolean(lEl && (lEl.value === 'AREA' || lEl.value === 'PSB'));
        if (wasNonCustLayer) lEl.value = 'ALL';
        if (stEl) {
            stEl.value = (!wasNonCustLayer && stEl.value === statusKey) ? 'OVERVIEW' : statusKey;
        }
    }
    hasFittedMap = false;
    renderMapLayers();
}

function renderMapLayers() {
    if (!leafletMap || !mapMainGroup) return;
    mapMainGroup.clearLayers();
    customerMarkersMap = {};
    psbMarkersMap = {};

    const admF = document.getElementById('mapAdminFilter')?.value || 'ALL';
    const provF = document.getElementById('mapProvFilter')?.value || 'ALL';
    const statusF = document.getElementById('mapStatusFilter')?.value || 'OVERVIEW';
    const layerF = document.getElementById('mapLayerFilter')?.value || 'ALL';
    const q = (document.getElementById('mapSearch')?.value || '').toLowerCase();
    const shouldPlotPsb = (layerF === 'PSB') || (layerF === 'ALL' && statusF === 'OVERVIEW');
    const bounds = [];

    let plottedCustCount = 0;
    let noCoordCustCount = 0;
    let plottedPsbCount = 0;
    _lastPlottedCustomers = [];
    _lastNoCoordCustomers = [];
    _lastPlottedPsb = [];

    // Scope pelanggan tanpa potongan status untuk hitung chip quick-filter status
    const scopedCustAllStatus = state.customers.filter(c => {
        if (admF !== 'ALL' && c.admin_id !== admF) return false;
        if (provF !== 'ALL' && c.provider_id !== provF) return false;
        if (q && !(
            (c.nama_ktp || '').toLowerCase().includes(q) ||
            (c.nomor_wa || '').includes(q) ||
            (c.alamat || '').toLowerCase().includes(q)
        )) return false;
        return true;
    });

    const areas = (state.mapsArea || []).filter(a => {
        if (admF !== 'ALL' && a.admin_id && a.admin_id !== admF) return false;
        if (provF !== 'ALL' && a.provider_id !== provF) return false;
        if (q && !a.name.toLowerCase().includes(q)) return false;
        return true;
    });
    _lastPlottedAreas = areas;

    const psbAllScoped = (state.prospek || []).filter(p => {
        if (p.status_psb !== 'Prospek' && p.status_psb !== 'Pending') return false;
        if (admF !== 'ALL' && p.marketing_id !== admF) return false;
        if (provF !== 'ALL' && p.provider_id !== provF) return false;
        if (q && !(
            (p.nama_calon || '').toLowerCase().includes(q) ||
            (p.nomor_wa || '').includes(q) ||
            (p.alamat || '').toLowerCase().includes(q)
        )) return false;
        return Boolean(parseCoordsFromText(p.sharelok));
    });

    // Render tombol klik cepat status (sekaligus legenda warna interaktif)
    const quickEl = document.getElementById('mapStatusQuickChips');
    if (quickEl) {
        const cntAktif = scopedCustAllStatus.filter(c => c.status !== 'Putus').length;
        const cntUnpaid = scopedCustAllStatus.filter(c => c.status !== 'Lunas' && c.status !== 'Putus').length;
        const cntLunas = scopedCustAllStatus.filter(c => c.status === 'Lunas').length;
        const cntBelum = scopedCustAllStatus.filter(c => c.status === 'Belum Bayar').length;
        const cntTelat = scopedCustAllStatus.filter(c => c.status === 'Telat Bayar' || c.status === 'Nunggak').length;
        const cntBaru = scopedCustAllStatus.filter(c => typeof isClientBaruBulanIni === 'function' ? isClientBaruBulanIni(c) : c.status === 'Pelanggan Baru').length;
        const cntPutus = scopedCustAllStatus.filter(c => c.status === 'Putus').length;
        const cntPsb = psbAllScoped.length;

        const isCustLayer = layerF !== 'PSB' && layerF !== 'AREA';
        const chips = [
            { k: 'AKTIF', lbl: 'Aktif', cnt: cntAktif, dot: '#3b82f6', clr: 'mq-blue', active: statusF === 'AKTIF' && isCustLayer },
            { k: 'UNPAID', lbl: 'Belum Lunas', cnt: cntUnpaid, dot: '#f97316', clr: 'mq-orange', active: statusF === 'UNPAID' && isCustLayer },
            { k: 'Lunas', lbl: 'Lunas', cnt: cntLunas, dot: '#10b981', clr: 'mq-emerald', active: statusF === 'Lunas' && isCustLayer },
            { k: 'Belum Bayar', lbl: 'Belum Bayar', cnt: cntBelum, dot: '#f59e0b', clr: 'mq-amber', active: statusF === 'Belum Bayar' && isCustLayer },
            { k: 'Nunggak', lbl: 'Telat/Nunggak', cnt: cntTelat, dot: '#f43f5e', clr: 'mq-rose', active: statusF === 'Nunggak' && isCustLayer },
            { k: 'Pelanggan Baru', lbl: 'Client Baru', cnt: cntBaru, dot: '#06b6d4', clr: 'mq-cyan', active: statusF === 'Pelanggan Baru' && isCustLayer },
            { k: 'PSB_LAYER', lbl: 'Prospek PSB', cnt: cntPsb, dot: '#a855f7', clr: 'mq-purple', active: layerF === 'PSB' },
            { k: 'Putus', lbl: 'Putus', cnt: cntPutus, dot: '#94a3b8', clr: 'mq-slate', active: statusF === 'Putus' && isCustLayer }
        ];
        quickEl.innerHTML = chips.map(ch => {
            const onClick = ch.k === 'PSB_LAYER' ? `applyMapQuickStatus('AKTIF', 'PSB')` : `applyMapQuickStatus('${ch.k}')`;
            return `<button type="button" onclick="${onClick}" class="map-quick-chip ${ch.clr} ${ch.active ? 'is-active' : ''}">
                <span class="inline-flex items-center gap-1.5 min-w-0 truncate">
                    <span style="width:7px;height:7px;border-radius:9999px;background:${ch.dot};flex-shrink:0;"></span>
                    <span class="truncate">${ch.lbl}</span>
                </span>
                <span class="map-quick-cnt">${ch.cnt}</span>
            </button>`;
        }).join('');

        const badgeEl = document.getElementById('mapQuickActiveBadge');
        if (badgeEl) {
            const activeChip = chips.find(ch => ch.active);
            if (activeChip) {
                badgeEl.className = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-600 dark:text-amber-300 shrink-0';
                badgeEl.innerHTML = `<span style="width:6px;height:6px;border-radius:9999px;background:${activeChip.dot};flex-shrink:0;"></span><span>${activeChip.lbl}</span>`;
            } else if (layerF === 'AREA') {
                badgeEl.className = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-bold text-amber-600 dark:text-amber-300 shrink-0';
                badgeEl.textContent = 'Area Cover';
            } else if (layerF === 'CUST') {
                badgeEl.className = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-[10px] font-bold text-blue-600 dark:text-blue-300 shrink-0';
                badgeEl.textContent = 'Pelanggan';
            } else if (statusF === 'ALL') {
                badgeEl.className = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0';
                badgeEl.textContent = 'Semua Pelanggan';
            } else {
                badgeEl.className = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0';
                badgeEl.textContent = 'Semua';
            }
        }
    }

    if (layerF === 'ALL' || layerF === 'AREA') {
        areas.forEach(a => {
            const pts = Array.isArray(a.points) ? a.points : [];
            const color = a.color || '#d4af37';
            const gType = (a.geometry_type || 'CIRCLE').toUpperCase();
            let shape = null;

            if (gType === 'POLYGON' && pts.length >= 3) {
                shape = L.polygon(pts, { color, fillColor: color, fillOpacity: 0.22, weight: 3 }).addTo(mapMainGroup);
                pts.forEach(p => bounds.push(p));
            } else if (gType === 'POLYLINE' && pts.length >= 2) {
                shape = L.polyline(pts, { color, weight: 4, dashArray: '8,6' }).addTo(mapMainGroup);
                pts.forEach(p => bounds.push(p));
            } else if (a.lat && a.lng) {
                shape = L.circle([a.lat, a.lng], { color, fillColor: color, fillOpacity: 0.22, weight: 2.5, radius: Number(a.radius || 300) }).addTo(mapMainGroup);
                bounds.push([a.lat, a.lng]);
            }

            if (shape) {
                shape.bindPopup(() => `
                    <div style="font-size:12px;">
                        <b>${escapeHtml(a.name)}</b><br>
                        Provider: <b>${escapeHtml(getProviderName(a.provider_id))}</b><br>
                        Admin: <b>${escapeHtml(getAdminName(a.admin_id))}</b><br>
                        Status: <b>${escapeHtml(a.status || 'Aktif')}</b>
                        ${a.keterangan ? `<br><span style="color:#64748b;">Ket: ${escapeHtml(a.keterangan)}</span>` : ''}
                    </div>
                `);
            }
        });
    }

    if (layerF === 'ALL' || layerF === 'CUST') {
        const custs = scopedCustAllStatus.filter(c => {
            if ((statusF === 'OVERVIEW' || statusF === 'AKTIF') && c.status === 'Putus') return false;
            else if (statusF === 'UNPAID' && (c.status === 'Lunas' || c.status === 'Putus')) return false;
            else if (statusF === 'Nunggak' && !(c.status === 'Nunggak' || c.status === 'Telat Bayar')) return false;
            else if (statusF === 'Belum Bayar' && c.status !== 'Belum Bayar') return false;
            else if (statusF === 'Pelanggan Baru' && !(typeof isClientBaruBulanIni === 'function' ? isClientBaruBulanIni(c) : c.status === 'Pelanggan Baru')) return false;
            else if (statusF === 'Lunas' && c.status !== 'Lunas') return false;
            else if (statusF === 'Putus' && c.status !== 'Putus') return false;
            return true;
        });

        custs.forEach(c => {
            const coord = extractLatLng(c);
            if (!coord) {
                noCoordCustCount++;
                _lastNoCoordCustomers.push(c);
                return;
            }
            plottedCustCount++;
            _lastPlottedCustomers.push({ ...c, _coord: coord });
            bounds.push([coord.lat, coord.lng]);

            const dotColor = c.status === 'Lunas'
                ? '#10b981'
                : (c.status === 'Telat Bayar' || c.status === 'Nunggak')
                ? '#f43f5e'
                : c.status === 'Pelanggan Baru'
                ? '#06b6d4'
                : c.status === 'Putus'
                ? '#94a3b8'
                : '#f59e0b';
            const marker = L.circleMarker([coord.lat, coord.lng], {
                radius: 7, fillColor: dotColor, color: '#ffffff', weight: 2, fillOpacity: 0.95
            }).bindPopup(() => {
                const statusLabel = typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status;
                const isUnpaid = c.status !== 'Lunas' && c.status !== 'Putus';
                const photoThumbHtml = c.foto_rumah ? `
                    <img src="${escapeHtml(c.foto_rumah)}" alt="Foto Rumah" onclick="openCustomerPhotoModal('${c.id}')" style="width:100%; height:115px; object-fit:cover; border-radius:8px; margin-bottom:6px; cursor:pointer; border:1px solid #cbd5e1;" />
                ` : '';
                return `
                <div style="font-size:12px; line-height:1.45; min-width:205px; max-width:250px;">
                    ${photoThumbHtml}
                    <b>${escapeHtml(c.nama_ktp)}</b> <span style="color:${dotColor};font-weight:bold;">(${escapeHtml(statusLabel)})</span><br>
                    ${escapeHtml(c.alamat || '-')}<br>
                    Admin: <b>${escapeHtml(getAdminName(c.admin_id))}</b><br>
                    Paket: <b>${escapeHtml(getPackageLabel(c.paket_id))}</b>
                    <div style="display:flex; flex-wrap:wrap; gap:5px; margin-top:6px;">
                        <button onclick="openRouteToCustomer('${c.id}')" style="flex:1; padding:5px 8px; background:#2563eb; color:#fff; border-radius:6px; border:none; font-weight:bold; cursor:pointer; font-size:11px;">
                            Rute &rarr;
                        </button>
                        <button onclick="openCustomerPhotoModal('${c.id}')" style="padding:5px 8px; background:${c.foto_rumah ? '#0284c7' : '#475569'}; color:#fff; border-radius:6px; border:none; font-weight:bold; cursor:pointer; font-size:11px;">
                            ${c.foto_rumah ? 'Foto' : '+ Foto'}
                        </button>
                        <button onclick="openPaymentModal('${c.id}')" style="flex:1; padding:5px 8px; background:#b59247; color:#0f172a; border-radius:6px; border:none; font-weight:800; cursor:pointer; font-size:11px;">
                            ${isUnpaid ? 'Bayar' : 'Riwayat'}
                        </button>
                        ${isUnpaid && c.nomor_wa ? `
                            <button onclick="triggerTagihWa('${c.id}')" style="padding:5px 8px; background:#16a34a; color:#fff; border-radius:6px; border:none; font-weight:bold; cursor:pointer; font-size:11px;">
                                WA Tagih
                            </button>
                        ` : ''}
                    </div>
                </div>`;
            }).addTo(mapMainGroup);

            customerMarkersMap[c.id] = marker;
        });
    }

    if (shouldPlotPsb) {
        psbAllScoped.forEach(p => {
            const coord = parseCoordsFromText(p.sharelok);
            if (!coord) return;
            plottedPsbCount++;
            _lastPlottedPsb.push({ ...p, _coord: coord });
            bounds.push([coord.lat, coord.lng]);

            const psbMarker = L.circleMarker([coord.lat, coord.lng], {
                radius: 7, fillColor: '#a855f7', color: '#ffffff', weight: 2, fillOpacity: 0.95
            }).bindPopup(() => {
                const psbLbl = p.status_psb === 'Pending' ? 'Proses PSB (Pending)' : 'Prospek PSB';
                const photoHtml = p.foto_rumah ? `
                    <img src="${escapeHtml(p.foto_rumah)}" alt="Foto Lokasi PSB" onclick="openProspekPhotoModal('${p.id}')" style="width:100%; height:110px; object-fit:cover; border-radius:8px; margin-bottom:6px; cursor:pointer; border:1px solid #cbd5e1;" />
                ` : '';
                return `
                <div style="font-size:12px; line-height:1.45; min-width:195px; max-width:240px;">
                    ${photoHtml}
                    <b>${escapeHtml(p.nama_calon)}</b> <span style="color:#9333ea;font-weight:bold;">(${psbLbl})</span><br>
                    ${escapeHtml(p.alamat || '-')}<br>
                    Sales: <b>${escapeHtml(getAdminName(p.marketing_id))}</b><br>
                    Paket: <b>${escapeHtml(getProviderName(p.provider_id))} • ${escapeHtml(getPackageLabel(p.paket_id))}</b>
                    <div style="display:flex; gap:5px; margin-top:6px;">
                        <button onclick="openRouteToProspek('${p.id}')" style="flex:1; padding:5px 8px; background:#2563eb; color:#fff; border-radius:6px; border:none; font-weight:bold; cursor:pointer; font-size:11px;">
                            Rute &rarr;
                        </button>
                        <button onclick="openProspekPhotoModal('${p.id}')" style="padding:5px 8px; background:${p.foto_rumah ? '#0284c7' : '#475569'}; color:#fff; border-radius:6px; border:none; font-weight:bold; cursor:pointer; font-size:11px;">
                            ${p.foto_rumah ? 'Foto' : '+ Foto'}
                        </button>
                    </div>
                </div>`;
            }).addTo(mapMainGroup);

            psbMarkersMap[p.id] = psbMarker;
        });
    }

    const statsEl = document.getElementById('mapStatsSummary');
    if (statsEl) {
        const parts = [];
        if (layerF === 'ALL' || layerF === 'CUST') {
            parts.push(`<button type="button" onclick="openMapCustomersListModal()" class="px-2 py-0.5 rounded-md bg-emerald-500/15 opacity-85 hover:opacity-100 border border-emerald-500/30 text-emerald-500 cursor-pointer transition" title="Klik untuk melihat daftar pelanggan di peta"><i class="fa-solid fa-location-dot mr-1"></i>${plottedCustCount} Titik Pelanggan</button>`);
            if (noCoordCustCount > 0) {
                parts.push(`<button type="button" onclick="openNoCoordCustomersModal()" class="px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-500 cursor-pointer transition" title="Klik untuk melihat daftar pelanggan yang belum memiliki titik koordinat"><i class="fa-solid fa-location-crosshairs mr-1"></i>${noCoordCustCount} Tanpa Koordinat</button>`);
            }
        }
        if ((shouldPlotPsb && plottedPsbCount > 0) || layerF === 'PSB') {
            parts.push(`<button type="button" onclick="openMapPsbListModal()" class="px-2 py-0.5 rounded-md bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/30 text-purple-400 cursor-pointer transition" title="Klik untuk melihat daftar Prospek PSB di peta"><i class="fa-solid fa-plug-circle-plus mr-1"></i>${plottedPsbCount} Prospek PSB</button>`);
        }
        if (layerF === 'ALL' || layerF === 'AREA') {
            parts.push(`<button type="button" onclick="openMapAreasListModal()" class="px-2 py-0.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-500 cursor-pointer transition" title="Klik untuk melihat daftar Area Cover di peta"><i class="fa-solid fa-draw-polygon mr-1"></i>${areas.length} Area Cover</button>`);
        }
        statsEl.innerHTML = parts.join('');
    }

    if (!hasFittedMap && bounds.length > 0) {
        hasFittedMap = true;
        leafletMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 });
    }

    const filterSig = [admF, provF, statusF, layerF, q].join('|');
    renderCoverageTable(areas, filterSig);
}

function zoomToCustomerOnCurrentMap(custId) {
    closeModal('masterModal');
    const item = (_lastPlottedCustomers || []).find(c => c.id === custId);
    const marker = customerMarkersMap[custId];
    if (leafletMap && item?._coord) {
        leafletMap.setView([item._coord.lat, item._coord.lng], 18);
        if (marker) marker.openPopup();
    }
}

function zoomToPsbOnCurrentMap(psbId) {
    closeModal('masterModal');
    const item = (_lastPlottedPsb || []).find(p => p.id === psbId);
    const marker = psbMarkersMap[psbId];
    if (leafletMap && item?._coord) {
        leafletMap.setView([item._coord.lat, item._coord.lng], 18);
        if (marker) marker.openPopup();
    }
}

function filterMapListModalRows(query) {
    const q = String(query || '').trim().toLowerCase();
    const rows = document.querySelectorAll('#masterModalBody tr.map-modal-row');
    let visible = 0;
    rows.forEach(tr => {
        const hay = tr.getAttribute('data-search') || '';
        const match = !q || hay.includes(q);
        tr.style.display = match ? '' : 'none';
        if (match) visible++;
    });
    const cntEl = document.getElementById('mapModalVisibleCount');
    if (cntEl) cntEl.textContent = `${visible} dari ${rows.length} data`;
}

function openMapCustomersListModal() {
    const list = Array.isArray(_lastPlottedCustomers) ? _lastPlottedCustomers : [];
    if (!list.length) { showToast('Tidak ada titik pelanggan pada filter ini.'); return; }

    const rowsHtml = list.map((c, idx) => {
        const stLbl = typeof formatStatusLabel === 'function' ? formatStatusLabel(c.status) : c.status;
        const badgeCls = typeof statusBadge === 'function' ? statusBadge(c.status) : 'bg-slate-500/15 text-slate-400';
        const admName = getAdminName(c.admin_id);
        const pktLbl = getPackageLabel(c.paket_id);
        const searchKey = escapeHtml(`${c.nama_ktp || ''} ${c.alamat || ''} ${c.nomor_wa || ''} ${admName} ${stLbl} ${pktLbl}`.toLowerCase());
        return `
        <tr class="map-modal-row border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40" data-search="${searchKey}">
            <td class="p-2 text-slate-400 font-bold">${idx + 1}</td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(c.nama_ktp)}</div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300">${escapeHtml(c.alamat || '-')}</div>
                <div class="text-[10px] text-slate-400">Admin: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(admName)}</span> • ${escapeHtml(pktLbl)}</div>
            </td>
            <td class="p-2"><span class="inline-block px-1.5 py-0.5 rounded border text-[10px] font-bold ${badgeCls}">${escapeHtml(stLbl)}</span></td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    <button onclick="zoomToCustomerOnCurrentMap('${c.id}')" class="px-2 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 font-bold text-[10px]" title="Sorot di Peta">
                        <i class="fa-solid fa-map-pin"></i> Peta
                    </button>
                    <button onclick="openRouteToCustomer('${c.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Buka Rute Google Maps">
                        <i class="fa-solid fa-route"></i>
                    </button>
                    <button onclick="closeModal('masterModal'); openPaymentModal('${c.id}')" class="px-2 py-1 rounded-lg gold-gradient text-slate-950 font-extrabold text-[10px]">
                        ${c.status !== 'Lunas' && c.status !== 'Putus' ? 'Bayar' : 'Riwayat'}
                    </button>
                </div>
            </td>
        </tr>`;
    }).join('');

    document.getElementById('masterModalTitle').textContent = `Daftar Titik Pelanggan di Peta (${list.length})`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-2.5 text-xs">
            <div class="flex items-center gap-2">
                <input type="text" oninput="filterMapListModalRows(this.value)" placeholder="Cari nama, alamat, status, atau admin..." class="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs">
                <span id="mapModalVisibleCount" class="text-[11px] font-bold text-slate-400 shrink-0">${list.length} dari ${list.length} data</span>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%]">#</th>
                            <th class="p-2 w-[44%]">Pelanggan &amp; Alamat</th>
                            <th class="p-2 w-[18%]">Status</th>
                            <th class="p-2 w-[28%] text-center">Aksi</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openMapPsbListModal() {
    const list = Array.isArray(_lastPlottedPsb) ? _lastPlottedPsb : [];
    if (!list.length) { showToast('Tidak ada titik Prospek PSB pada filter ini.'); return; }

    const rowsHtml = list.map((p, idx) => {
        const isPending = p.status_psb === 'Pending';
        const stCls = isPending ? 'bg-sky-500/15 text-sky-400' : 'bg-amber-500/15 text-amber-500';
        const stTxt = isPending ? 'Proses PSB (Pending)' : 'Prospek';
        const salesName = getAdminName(p.marketing_id);
        const provName = getProviderName(p.provider_id);
        const searchKey = escapeHtml(`${p.nama_calon || ''} ${p.alamat || ''} ${salesName} ${provName} ${stTxt}`.toLowerCase());
        return `
        <tr class="map-modal-row border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40" data-search="${searchKey}">
            <td class="p-2 text-slate-400 font-bold">${idx + 1}</td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(p.nama_calon)}</div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300">${escapeHtml(p.alamat || '-')}</div>
                <div class="text-[10px] text-slate-400">Sales: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(salesName)}</span> • <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(provName)}</span> • ${escapeHtml(getPackageLabel(p.paket_id))}</div>
            </td>
            <td class="p-2"><span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${stCls}">${stTxt}</span></td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    <button onclick="zoomToPsbOnCurrentMap('${p.id}')" class="px-2 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 font-bold text-[10px]" title="Sorot di Peta">
                        <i class="fa-solid fa-map-pin"></i> Peta
                    </button>
                    <button onclick="openRouteToProspek('${p.id}')" class="px-2 py-1 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-400 font-bold text-[10px]" title="Buka Rute Google Maps">
                        <i class="fa-solid fa-route"></i> Rute
                    </button>
                </div>
            </td>
        </tr>`;
    }).join('');

    document.getElementById('masterModalTitle').textContent = `Daftar Prospek PSB di Peta (${list.length})`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-2.5 text-xs">
            <div class="flex items-center gap-2">
                <input type="text" oninput="filterMapListModalRows(this.value)" placeholder="Cari nama calon, alamat, atau sales..." class="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs">
                <span id="mapModalVisibleCount" class="text-[11px] font-bold text-slate-400 shrink-0">${list.length} dari ${list.length} data</span>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%]">#</th>
                            <th class="p-2 w-[44%]">Calon Pelanggan &amp; Alamat</th>
                            <th class="p-2 w-[20%]">Status</th>
                            <th class="p-2 w-[26%] text-center">Aksi</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openMapAreasListModal() {
    const list = Array.isArray(_lastPlottedAreas) ? _lastPlottedAreas : [];
    if (!list.length) { showToast('Belum ada Area Cover pada filter ini.'); return; }

    const rowsHtml = list.map((a, idx) => {
        const provName = getProviderName(a.provider_id);
        const admName = getAdminName(a.admin_id);
        const searchKey = escapeHtml(`${a.name || ''} ${a.geometry_type || ''} ${provName} ${admName} ${a.status || ''}`.toLowerCase());
        return `
        <tr class="map-modal-row border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40" data-search="${searchKey}">
            <td class="p-2 text-slate-400 font-bold">${idx + 1}</td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(a.name)}</div>
                <div class="text-[10px] text-slate-400">${escapeHtml(a.geometry_type || 'AREA')} • <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(provName)}</span> • Admin: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(admName)}</span></div>
            </td>
            <td class="p-2 text-emerald-500 font-semibold text-[11px]">${escapeHtml(a.status || 'Aktif')}</td>
            <td class="p-2 text-center">
                <div class="flex flex-wrap justify-center gap-1">
                    <button onclick="closeModal('masterModal'); focusCoverageArea('${a.id}')" class="px-2 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-400 font-bold text-[10px]">
                        <i class="fa-solid fa-crosshairs"></i> Sorot
                    </button>
                    ${isSuper() ? `
                        <button onclick="openEditCoverageModal('${a.id}')" class="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 font-bold text-[10px]" title="Edit Area Cover">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                    ` : ''}
                </div>
            </td>
        </tr>`;
    }).join('');

    document.getElementById('masterModalTitle').textContent = `Daftar Area Cover di Peta (${list.length})`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-2.5 text-xs">
            <div class="flex items-center gap-2">
                <input type="text" oninput="filterMapListModalRows(this.value)" placeholder="Cari nama area, ODP, provider, atau admin..." class="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs">
                <span id="mapModalVisibleCount" class="text-[11px] font-bold text-slate-400 shrink-0">${list.length} dari ${list.length} data</span>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%]">#</th>
                            <th class="p-2 w-[44%]">Area / ODP</th>
                            <th class="p-2 w-[22%]">Status</th>
                            <th class="p-2 w-[24%] text-center">Aksi</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openNoCoordCustomersModal() {
    const list = Array.isArray(_lastNoCoordCustomers) ? _lastNoCoordCustomers : [];
    if (!list.length) {
        showToast('Semua pelanggan pada filter ini sudah memiliki titik koordinat!');
        return;
    }

    const shortLinkCount = list.filter(c => isShortMapsUrl(c.sharelok)).length;
    const rowsHtml = list.map((c, idx) => {
        const hasShort = isShortMapsUrl(c.sharelok);
        const rawSharelok = String(c.sharelok || '').trim();
        const admName = getAdminName(c.admin_id);
        const provName = getProviderName(c.provider_id);
        const coordNote = hasShort
            ? `<span class="px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-500 font-bold text-[10px]">Link Pendek (Perlu Sinkron)</span>`
            : rawSharelok
            ? `<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 font-bold text-[10px]">Format Sharelok Belum Terbaca</span>`
            : `<span class="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 font-bold text-[10px]">Belum Diisi</span>`;
        const searchKey = escapeHtml(`${c.nama_ktp || ''} ${c.alamat || ''} ${admName} ${provName}`.toLowerCase());

        return `
        <tr class="map-modal-row border-b border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40" data-search="${searchKey}">
            <td class="p-2 text-slate-400 font-bold">${idx + 1}</td>
            <td class="p-2">
                <div class="font-bold text-amber-400">${escapeHtml(c.nama_ktp)}</div>
                <div class="text-[11px] text-slate-600 dark:text-slate-300">${escapeHtml(c.alamat || '-')}</div>
                <div class="text-[10px] text-slate-400">Admin: <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(admName)}</span> • <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(provName)}</span></div>
            </td>
            <td class="p-2">${coordNote}</td>
            <td class="p-2 text-center">
                ${isSuper() ? `
                    <button onclick="closeModal('masterModal'); openCustomerModal('${c.id}')" class="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-500 font-bold text-[10px]" title="Edit & isi sharelok/GPS pelanggan">
                        <i class="fa-solid fa-pen mr-0.5"></i> Isi Lokasi
                    </button>
                ` : `
                    <button onclick="closeModal('masterModal'); openPaymentModal('${c.id}')" class="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 font-bold text-[10px]">Detail</button>
                `}
            </td>
        </tr>`;
    }).join('');

    document.getElementById('masterModalTitle').textContent = `Pelanggan Tanpa Koordinat (${list.length})`;
    document.getElementById('masterModalBody').innerHTML = `
        <div class="space-y-2.5 text-xs">
            <div class="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span>Ditemukan <b>${list.length} pelanggan</b> yang belum tampil di peta karena belum memiliki titik koordinat valid.</span>
                ${isSuper() && shortLinkCount > 0 ? `
                    <button onclick="closeModal('masterModal'); batchResolveShortLinks()" class="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] shrink-0">
                        <i class="fa-solid fa-wand-magic-sparkles mr-1"></i>Sinkron ${shortLinkCount} Link Pendek
                    </button>
                ` : ''}
            </div>
            <div class="flex items-center gap-2">
                <input type="text" oninput="filterMapListModalRows(this.value)" placeholder="Cari nama, alamat, atau admin..." class="flex-1 min-w-0 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs">
                <span id="mapModalVisibleCount" class="text-[11px] font-bold text-slate-400 shrink-0">${list.length} dari ${list.length} data</span>
            </div>
            <div class="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-80 overflow-y-auto">
                <table class="table-fit text-left">
                    <thead class="bg-slate-100 dark:bg-slate-800 text-[10px] uppercase font-bold sticky top-0">
                        <tr>
                            <th class="p-2 w-[10%]">#</th>
                            <th class="p-2 w-[44%]">Pelanggan &amp; Alamat</th>
                            <th class="p-2 w-[24%]">Status Sharelok</th>
                            <th class="p-2 w-[22%] text-center">Aksi</th>
                        </tr>
                    </thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </div>
            <div class="flex justify-end pt-2 border-t border-slate-200 dark:border-slate-800">
                <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Tutup</button>
            </div>
        </div>
    `;
    openModal('masterModal');
}

function openRouteToCustomer(customerId) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) return;

    const coord = extractLatLng(cust);
    const sharelok = String(cust.sharelok || '').trim();

    if (!coord && !sharelok) {
        showToast(`Pelanggan "${cust.nama_ktp}" belum memiliki titik koordinat / sharelok.`, true);
        return;
    }

    const launchGoogleMaps = (originLat, originLng) => {
        if (coord) {
            const url = (originLat && originLng)
                ? `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${coord.lat},${coord.lng}&travelmode=driving`
                : `https://www.google.com/maps/dir/?api=1&destination=${coord.lat},${coord.lng}&travelmode=driving`;
            window.open(url, '_blank');
        } else if (sharelok.startsWith('http')) {
            window.open(sharelok, '_blank');
        } else {
            window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(sharelok)}`, '_blank');
        }
    };

    if (myGpsPos && myGpsPos.lat && myGpsPos.lng) {
        launchGoogleMaps(myGpsPos.lat, myGpsPos.lng);
    } else if (navigator.geolocation && coord) {
        showToast('Mendeteksi lokasi Anda untuk membuat rute...');
        navigator.geolocation.getCurrentPosition(
            pos => {
                myGpsPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                launchGoogleMaps(myGpsPos.lat, myGpsPos.lng);
            },
            () => launchGoogleMaps(null, null),
            { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
        );
    } else {
        launchGoogleMaps(null, null);
    }
}

function openRouteToProspek(prospekId) {
    const p = state.prospek.find(x => x.id === prospekId);
    if (!p) return;

    const coord = parseCoordsFromText(p.sharelok);
    const sharelok = String(p.sharelok || '').trim();

    if (!coord && !sharelok) {
        showToast(`Calon pelanggan "${p.nama_calon}" belum memiliki titik koordinat / sharelok.`, true);
        return;
    }

    const launchGoogleMaps = (originLat, originLng) => {
        if (coord) {
            const url = (originLat && originLng)
                ? `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${coord.lat},${coord.lng}&travelmode=driving`
                : `https://www.google.com/maps/dir/?api=1&destination=${coord.lat},${coord.lng}&travelmode=driving`;
            window.open(url, '_blank');
        } else if (sharelok.startsWith('http')) {
            window.open(sharelok, '_blank');
        } else {
            window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(sharelok)}`, '_blank');
        }
    };

    if (myGpsPos && myGpsPos.lat && myGpsPos.lng) {
        launchGoogleMaps(myGpsPos.lat, myGpsPos.lng);
    } else if (navigator.geolocation && coord) {
        showToast('Mendeteksi lokasi Anda untuk membuat rute...');
        navigator.geolocation.getCurrentPosition(
            pos => {
                myGpsPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
                launchGoogleMaps(myGpsPos.lat, myGpsPos.lng);
            },
            () => launchGoogleMaps(null, null),
            { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
        );
    } else {
        launchGoogleMaps(null, null);
    }
}

async function focusCustomerOnMap(customerId) {
    const cust = stateIndex.customers?.get(customerId) || state.customers.find(c => c.id === customerId);
    if (!cust) return;

    const coord = extractLatLng(cust);
    if (!coord) {
        if (cust.sharelok && cust.sharelok.startsWith('http')) {
            showToast('Koordinat berupa link pendek Google Maps, membuka langsung...');
            window.open(cust.sharelok, '_blank');
        } else {
            showToast(`Pelanggan "${cust.nama_ktp}" belum memiliki titik koordinat (Lat/Lng).`, true);
        }
        return;
    }

    const sEl = document.getElementById('mapSearch');
    const aEl = document.getElementById('mapAdminFilter');
    const pEl = document.getElementById('mapProvFilter');
    const stEl = document.getElementById('mapStatusFilter');
    const lEl = document.getElementById('mapLayerFilter');
    if (sEl) sEl.value = '';
    if (aEl) aEl.value = 'ALL';
    if (pEl) pEl.value = 'ALL';
    if (stEl) stEl.value = 'ALL';
    if (lEl) lEl.value = 'ALL';

    switchTab('maps');
    await initMapsArea();

    setTimeout(() => {
        if (leafletMap) {
            leafletMap.invalidateSize(true);
            leafletMap.setView([coord.lat, coord.lng], 18);
            const marker = customerMarkersMap[customerId];
            if (marker) marker.openPopup();
            showToast(`Menampilkan titik lokasi: ${cust.nama_ktp}`);
        }
    }, 350);
}

function renderMapAreaPaketSelectorHtml(provId, selectedPaketIds = [], prefix = 'cov') {
    const provPkgs = (state.packages || []).filter(pk => pk.provider_id === provId);
    const chosen = new Set(Array.isArray(selectedPaketIds) ? selectedPaketIds : []);
    const allChecked = chosen.size === 0;
    const provName = getProviderName(provId);
    return `
        <div class="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
            <label class="inline-flex items-center gap-2 font-bold text-emerald-500 cursor-pointer">
                <input id="${prefix}AllPkgChk" type="checkbox" class="rounded" ${allChecked ? 'checked' : ''} onchange="onMapCovAllPkgToggle('${prefix}', this.checked)">
                <span>Tampilkan Semua Paket ${escapeHtml(provName !== '-' ? provName : 'Provider Ini')} di Cek Jangkauan</span>
            </label>
            <div id="${prefix}PkgListBox" class="${allChecked ? 'hidden' : ''} grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-800 max-h-44 overflow-y-auto">
                ${provPkgs.length ? provPkgs.map(pk => `
                    <label class="flex items-center gap-1.5 p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] cursor-pointer">
                        <input type="checkbox" class="${prefix}PkgChk rounded" value="${pk.id}" ${chosen.has(pk.id) ? 'checked' : ''}>
                        <span class="truncate"><b>${escapeHtml(pk.nama_paket)}</b> (${formatRupiah(pk.harga)})</span>
                    </label>
                `).join('') : '<span class="text-[10px] text-slate-400">Belum ada paket untuk provider ini.</span>'}
            </div>
        </div>`;
}

function onMapCovProvChange(prefix = 'cov') {
    const provId = document.getElementById(`${prefix}Prov`)?.value || '';
    const wrap = document.getElementById(`${prefix}PaketWrap`);
    if (wrap) wrap.innerHTML = renderMapAreaPaketSelectorHtml(provId, [], prefix);
}

function onMapCovAllPkgToggle(prefix = 'cov', checked = true) {
    const listBox = document.getElementById(`${prefix}PkgListBox`);
    if (listBox) listBox.classList.toggle('hidden', checked);
}

function collectMapCovPaketIds(prefix = 'cov') {
    const allChk = document.getElementById(`${prefix}AllPkgChk`);
    if (!allChk || allChk.checked) return [];
    return Array.from(document.querySelectorAll(`.${prefix}PkgChk:checked`)).map(el => el.value).filter(Boolean);
}

let _tempLeadFocusMarker = null;
function focusCoordOnMap(lat, lng, label = 'Titik Lokasi Lead') {
    const fLat = Number(lat);
    const fLng = Number(lng);
    if (isNaN(fLat) || isNaN(fLng)) {
        showToast('Koordinat lokasi belum valid.', true);
        return;
    }
    if (typeof switchTab === 'function') switchTab('maps');
    setTimeout(() => {
        if (leafletMap) {
            leafletMap.setView([fLat, fLng], 18);
            if (_tempLeadFocusMarker && mapMainGroup) {
                try { mapMainGroup.removeLayer(_tempLeadFocusMarker); } catch (e) {}
            }
            if (typeof L !== 'undefined') {
                const targetGroup = mapMainGroup || leafletMap;
                _tempLeadFocusMarker = L.marker([fLat, fLng]).addTo(targetGroup);
                _tempLeadFocusMarker.bindPopup(`<b>${escapeHtml(label)}</b><br><span style="font-size:11px;">${fLat.toFixed(6)}, ${fLng.toFixed(6)}</span>`).openPopup();
            }
            showToast(`Menampilkan titik lokasi: ${label}`);
        }
    }, 350);
}

function renderMapStatusOptionsHtml(currentVal = 'Aktif Ready Port') {
    const val = String(currentVal || 'Aktif Ready Port').trim();
    const presets = [
        { v: 'Aktif Ready Port', l: 'Aktif Ready Port (Tercover)' },
        { v: 'Aktif Port Terbatas', l: 'Aktif Port Terbatas (Tercover)' },
        { v: 'Segera Hadir', l: 'Segera Hadir (Waiting List)' },
        { v: 'Nonaktif', l: 'Nonaktif / Tutup (Disembunyikan)' }
    ];
    const hasCustom = val && !presets.some(p => p.v.toLowerCase() === val.toLowerCase());
    const opts = hasCustom ? [{ v: val, l: val }, ...presets] : presets;
    return opts.map(o => `<option value="${escapeHtml(o.v)}" ${o.v.toLowerCase() === val.toLowerCase() ? 'selected' : ''}>${escapeHtml(o.l)}</option>`).join('');
}

function getMapAreaStatusClass(status) {
    const s = String(status || 'Aktif').toLowerCase();
    if (/(nonaktif|tutup|mati|arsip|off)/.test(s)) return 'text-rose-500';
    if (/(segera|rencana|coming|soon|progress|pembangunan)/.test(s)) return 'text-amber-500';
    return 'text-emerald-500';
}

// ================= CRUD AREA COVER =================
function renderCoverageTable(areas, filterSig = '') {
    if (typeof filteredExportData !== 'undefined') filteredExportData.maps = areas;
    const tbody = document.getElementById('coverageTableBody');
    if (!tbody) return;
    if (!areas.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="p-4 text-center text-slate-400">Belum ada area cover tersimpan. Klik "Gambar Area" (Superadmin) untuk menambah.</td></tr>`;
        return;
    }

    const limit = typeof getTableLimit === 'function' ? getTableLimit('maps_cov', filterSig) : areas.length;
    const visibleAreas = areas.slice(0, limit);

    tbody.innerHTML = visibleAreas.map(a => {
        const pkgIds = Array.isArray(a.paket_ids) ? a.paket_ids : [];
        const pkgBadge = pkgIds.length > 0
            ? `<span class="text-[10px] text-sky-400 font-semibold">${pkgIds.length} Paket Pilihan</span>`
            : `<span class="text-[10px] text-emerald-500 font-semibold">Semua Paket</span>`;
        const radTxt = (String(a.geometry_type || '').toUpperCase() === 'CIRCLE' || String(a.geometry_type || '').toUpperCase() === 'POLYLINE')
            ? ` • ${Number(a.radius || (String(a.geometry_type).toUpperCase() === 'POLYLINE' ? 150 : 300))}m`
            : '';
        return `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer" onclick="focusCoverageArea('${a.id}')">
            <td class="p-2 font-bold">${escapeHtml(a.name)}</td>
            <td class="p-2">
                <div><span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500 text-[10px] font-bold">${a.geometry_type}${radTxt}</span> • <span class="text-slate-900 dark:text-white font-semibold">${escapeHtml(getProviderName(a.provider_id))}</span></div>
                <div>${pkgBadge}</div>
            </td>
            <td class="p-2">
                <div class="font-semibold ${getMapAreaStatusClass(a.status)}">${escapeHtml(a.status || 'Aktif Ready Port')}</div>
                ${a.keterangan ? `<div class="text-[10px] text-slate-400 mt-0.5">${escapeHtml(a.keterangan)}</div>` : ''}
            </td>
            <td class="p-2 text-center" onclick="event.stopPropagation()">
                ${isSuper() ? `
                    <div class="flex justify-center gap-1">
                        <button onclick="openEditCoverageModal('${a.id}')" class="p-1.5 rounded-lg bg-amber-500/15 text-amber-500" title="Edit Area Cover"><i class="fa-solid fa-pen"></i></button>
                        <button onclick="deleteCoverageArea('${a.id}')" class="p-1.5 rounded-lg bg-rose-500/15 text-rose-500" title="Hapus Area Cover"><i class="fa-solid fa-trash"></i></button>
                    </div>
                ` : '-'}
            </td>
        </tr>`;
    }).join('') + (typeof buildLoadMoreRowHTML === 'function' ? buildLoadMoreRowHTML('maps_cov', areas.length, visibleAreas.length, 4, 'renderMapLayers') : '');
}

async function openEditCoverageModal(id) {
    if (!isSuper()) return;
    if (!(await syncBeforeWrite())) return;

    const a = (state.mapsArea || []).find(x => x.id === id);
    if (!a) { renderMapLayers(); showToast('Area cover sudah dihapus oleh admin lain.', true); return; }

    const gTypeUp = String(a.geometry_type || '').toUpperCase();
    const isRadiusEditable = gTypeUp === 'CIRCLE' || gTypeUp === 'POLYLINE';
    const defaultRad = gTypeUp === 'POLYLINE' ? 150 : 300;
    const radLabel = gTypeUp === 'POLYLINE' ? 'Jarak Cover dari Kabel (Meter)' : 'Radius (Meter)';
    const initProvId = a.provider_id || state.providers[0]?.id || '';

    document.getElementById('masterModalTitle').textContent = 'Edit Area Cover';
    document.getElementById('masterModalBody').innerHTML = `
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Area / ODP</label>
            <input id="editCovName" value="${escapeHtml(a.name || '')}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
        </div>
        <div class="grid grid-cols-2 gap-2">
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Provider</label>
                <select id="editCovProv" onchange="onMapCovProvChange('editCov')" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    ${state.providers.map(p => `<option value="${p.id}" ${a.provider_id === p.id ? 'selected' : ''}>${escapeHtml(p.nama_provider)}</option>`).join('')}
                </select>
            </div>
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Admin Wilayah</label>
                <select id="editCovAdmin" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    ${state.admins.filter(adm => adm.role !== 'marketing').map(adm => `<option value="${adm.id}" ${a.admin_id === adm.id ? 'selected' : ''}>${escapeHtml(adm.nama_lengkap)}</option>`).join('')}
                </select>
            </div>
        </div>
        <div class="grid grid-cols-2 gap-2">
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Warna Garis / Area</label>
                <input id="editCovColor" type="color" value="${escapeHtml(a.color || '#d4af37')}" class="w-full h-10 rounded-xl cursor-pointer bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 p-1">
            </div>
            ${isRadiusEditable ? `
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">${radLabel}</label>
                    <input id="editCovRadius" type="number" value="${Number(a.radius || defaultRad)}" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                </div>
            ` : `
                <div>
                    <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Tipe Geometri</label>
                    <input value="${escapeHtml(a.geometry_type || '-')}" readonly class="w-full px-3 py-2 rounded-xl bg-slate-200 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-400 font-bold">
                </div>
            `}
        </div>
        <div id="editCovPaketWrap">${renderMapAreaPaketSelectorHtml(initProvId, a.paket_ids || [], 'editCov')}</div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Status Port / Area</label>
            <select id="editCovStatus" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                ${renderMapStatusOptionsHtml(a.status || 'Aktif Ready Port')}
            </select>
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Keterangan (Opsional)</label>
            <input id="editCovKet" value="${escapeHtml(a.keterangan || '')}" placeholder="Mis: Sisa 4 port / dekat masjid / catatan teknis" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
        </div>
        <div class="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button onclick="closeModal('masterModal')" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">Batal</button>
            <button onclick="updateCoverageInSupabase('${a.id}')" class="px-5 py-2 rounded-xl gold-gradient text-slate-950 font-extrabold">Simpan Perubahan</button>
        </div>
    `;
    openModal('masterModal');
}

async function updateCoverageInSupabase(id) {
    if (!isSuper()) return;
    const name = document.getElementById('editCovName')?.value.trim();
    if (!name) { showToast('Nama area wajib diisi!', true); return; }

    const allPkgChk = document.getElementById('editCovAllPkgChk');
    const selectedPaketIds = collectMapCovPaketIds('editCov');
    if (allPkgChk && !allPkgChk.checked && selectedPaketIds.length === 0) {
        showToast('Pilih minimal 1 paket atau centang "Semua Paket"!', true);
        return;
    }

    const payload = {
        name: name,
        provider_id: document.getElementById('editCovProv')?.value || null,
        admin_id: document.getElementById('editCovAdmin')?.value || null,
        color: document.getElementById('editCovColor')?.value || '#d4af37',
        status: document.getElementById('editCovStatus')?.value || 'Aktif Ready Port',
        keterangan: (document.getElementById('editCovKet')?.value || '').trim(),
        paket_ids: selectedPaketIds
    };
    const radEl = document.getElementById('editCovRadius');
    if (radEl) payload.radius = Math.max(10, Number(radEl.value || 150));

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;
        if (!(state.mapsArea || []).some(x => x.id === id)) {
            closeModal('masterModal', true);
            renderMapLayers();
            showToast('Area cover sudah dihapus oleh admin lain.', true);
            return;
        }

        const oldCov = (state.mapsArea || []).find(x => x.id === id);
        let fallbackMissingCols = false;
        try {
            try {
                await dbUpdate('maps_area', id, payload);
            } catch (colErr) {
                if (/paket_ids|keterangan/i.test(String(colErr?.message || colErr || ''))) {
                    fallbackMissingCols = true;
                    const fallbackPayload = { ...payload };
                    delete fallbackPayload.paket_ids;
                    delete fallbackPayload.keterangan;
                    await dbUpdate('maps_area', id, fallbackPayload);
                } else {
                    throw colErr;
                }
            }
            await logAudit('MAPS', 'MAPS_AREA', `Edit area cover ${name}`, oldCov ? {
                ops: [{ action: 'upsert', table: 'maps_area', row: { ...oldCov } }]
            } : null);
            closeModal('masterModal', true);
            await reloadSupabaseTables(['maps_area']);
            renderMapLayers();
            showToast(fallbackMissingCols
                ? `Area "${name}" disimpan (jalankan sql/crm_cover_area_setup.sql agar Paket & Keterangan ikut tersimpan).`
                : `Area cover "${name}" diperbarui!`);
        } catch (e) {
            console.error('updateCoverageInSupabase Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal memperbarui area cover.');
        }
    });
}

function focusCoverageArea(id) {
    const a = (state.mapsArea || []).find(x => x.id === id);
    if (!a || !leafletMap) return;
    const pts = Array.isArray(a.points) ? a.points : [];
    if (pts.length >= 2) {
        leafletMap.fitBounds(pts, { padding: [35, 35], maxZoom: 18 });
    } else if (a.lat && a.lng) {
        leafletMap.setView([a.lat, a.lng], 16);
    }
}

function locateMeOnMap() {
    if (!navigator.geolocation) { showToast('GPS tidak didukung browser ini.', true); return; }
    showToast('Mendeteksi lokasi GPS...');
    navigator.geolocation.getCurrentPosition(pos => {
        myGpsPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        mapGpsGroup.clearLayers();
        L.circleMarker([myGpsPos.lat, myGpsPos.lng], {
            radius: 9, fillColor: '#2563eb', color: '#fff', weight: 3, fillOpacity: 1
        }).bindPopup('<b>Lokasi Saya Saat Ini</b>').addTo(mapGpsGroup).openPopup();
        leafletMap.setView([myGpsPos.lat, myGpsPos.lng], 16);
    }, () => showToast('Izinkan akses GPS di browser Anda.', true), { enableHighAccuracy: true });
}

function toggleDrawAreaMode() {
    if (!isSuper()) return;
    isDrawingArea = !isDrawingArea;
    drawnPts = [];
    renderTempDraw();
    const toolbar = document.getElementById('mapDrawToolbar');
    const btnDraw = document.getElementById('btnToggleDrawMap');
    const lbl = document.getElementById('btnDrawLabel');
    if (toolbar) toolbar.classList.toggle('hidden', !isDrawingArea);
    if (btnDraw) btnDraw.classList.toggle('is-drawing', isDrawingArea);
    if (lbl) lbl.textContent = isDrawingArea ? 'Batal Gambar' : 'Gambar Area';
    if (isDrawingArea) showToast('Klik titik-titik di peta untuk menggambar area cover.');
}

function renderTempDraw() {
    if (!mapTempGroup) return;
    mapTempGroup.clearLayers();
    const gType = document.getElementById('drawGeoType')?.value || 'POLYGON';
    const color = document.getElementById('drawColor')?.value || '#d4af37';
    document.getElementById('drawPtCount').textContent = `${drawnPts.length} titik dipilih`;

    drawnPts.forEach(pt => L.circleMarker(pt, { radius: 5, fillColor: color, color: '#fff', weight: 2, fillOpacity: 1 }).addTo(mapTempGroup));
    if (drawnPts.length >= 2) {
        if (gType === 'POLYGON' && drawnPts.length >= 3) L.polygon(drawnPts, { color, fillColor: color, fillOpacity: 0.25, dashArray: '5,5' }).addTo(mapTempGroup);
        else L.polyline(drawnPts, { color, weight: 3, dashArray: '5,5' }).addTo(mapTempGroup);
    }
}

function undoDrawPt() {
    if (!isSuper()) return;
    drawnPts.pop();
    renderTempDraw();
}

function openSaveCoverageModal() {
    if (!isSuper()) return;
    const gType = document.getElementById('drawGeoType').value;
    if (gType === 'POLYGON' && drawnPts.length < 3) { showToast('Minimal klik 3 titik untuk Polygon!', true); return; }
    if (gType === 'POLYLINE' && drawnPts.length < 2) { showToast('Minimal klik 2 titik untuk Jalur Kabel!', true); return; }
    if (!drawnPts.length) { showToast('Klik minimal 1 titik di peta!', true); return; }

    const initProvId = state.providers[0]?.id || '';
    const isRad = gType === 'CIRCLE' || gType === 'POLYLINE';
    const defRad = gType === 'POLYLINE' ? 150 : 300;
    const radLbl = gType === 'POLYLINE' ? 'Jarak Cover dari Kabel (Meter)' : 'Radius (Meter)';

    document.getElementById('masterModalTitle').textContent = 'Simpan Area Cover Baru';
    document.getElementById('masterModalBody').innerHTML = `
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Nama Area / ODP</label>
            <input id="covName" placeholder="Nama Area / ODP (mis: ODP Sidomulyo GG1)" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
        </div>
        <div class="grid grid-cols-2 gap-2">
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Provider</label>
                <select id="covProv" onchange="onMapCovProvChange('cov')" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    ${state.providers.map(p => `<option value="${p.id}">${escapeHtml(p.nama_provider)}</option>`).join('')}
                </select>
            </div>
            <div>
                <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Admin Wilayah</label>
                <select id="covAdmin" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                    ${state.admins.filter(adm => adm.role !== 'marketing').map(adm => `<option value="${adm.id}" ${adm.id === state.user?.id ? 'selected' : ''}>${escapeHtml(adm.nama_lengkap)}</option>`).join('')}
                </select>
            </div>
        </div>
        ${isRad ? `<div><label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">${radLbl}</label><input id="covRadius" type="number" value="${defRad}" placeholder="Radius (meter)" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold"></div>` : ''}
        <div id="covPaketWrap">${renderMapAreaPaketSelectorHtml(initProvId, [], 'cov')}</div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Status Port / Area</label>
            <select id="covStatus" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-bold">
                ${renderMapStatusOptionsHtml('Aktif Ready Port')}
            </select>
        </div>
        <div>
            <label class="block font-bold text-slate-400 text-[10px] uppercase mb-1">Keterangan (Opsional)</label>
            <input id="covKet" placeholder="Mis: Sisa 4 port / dekat masjid / catatan teknis" class="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
        </div>
        <button onclick="saveCoverageToSupabase()" class="w-full py-2.5 rounded-xl gold-gradient text-slate-950 font-bold">Simpan ke Supabase</button>
    `;
    openModal('masterModal');
}

async function saveCoverageToSupabase() {
    if (!isSuper()) return;
    const name = document.getElementById('covName').value.trim();
    if (!name) { showToast('Nama area wajib diisi!', true); return; }

    const allPkgChk = document.getElementById('covAllPkgChk');
    const selectedPaketIds = collectMapCovPaketIds('cov');
    if (allPkgChk && !allPkgChk.checked && selectedPaketIds.length === 0) {
        showToast('Pilih minimal 1 paket atau centang "Semua Paket"!', true);
        return;
    }

    const gType = document.getElementById('drawGeoType').value;
    const avgLat = drawnPts.reduce((s, p) => s + p[0], 0) / drawnPts.length;
    const avgLng = drawnPts.reduce((s, p) => s + p[1], 0) / drawnPts.length;

    await withWriteLock(async () => {
        if (!(await syncBeforeWrite())) return;

        const covId = genId('COV');
        const insertRow = {
            id: covId,
            name: name,
            provider_id: document.getElementById('covProv').value || null,
            admin_id: document.getElementById('covAdmin')?.value || state.user.id,
            geometry_type: gType,
            color: document.getElementById('drawColor').value || '#d4af37',
            points: drawnPts,
            lat: avgLat,
            lng: avgLng,
            radius: Math.max(10, Number(document.getElementById('covRadius')?.value || (gType === 'POLYLINE' ? 150 : 300))),
            status: document.getElementById('covStatus')?.value || 'Aktif Ready Port',
            keterangan: (document.getElementById('covKet')?.value || '').trim(),
            paket_ids: selectedPaketIds
        };

        let fallbackMissingCols = false;
        try {
            try {
                await dbInsert('maps_area', insertRow);
            } catch (colErr) {
                if (/paket_ids|keterangan/i.test(String(colErr?.message || colErr || ''))) {
                    fallbackMissingCols = true;
                    const fallbackRow = { ...insertRow };
                    delete fallbackRow.paket_ids;
                    delete fallbackRow.keterangan;
                    await dbInsert('maps_area', fallbackRow);
                } else {
                    throw colErr;
                }
            }
            await logAudit('MAPS', 'MAPS_AREA', `Tambah area cover ${name}`, {
                ops: [{ action: 'delete', table: 'maps_area', id: covId }]
            });
            closeModal('masterModal', true);
            toggleDrawAreaMode();
            await reloadSupabaseTables(['maps_area']);
            renderMapLayers();
            showToast(fallbackMissingCols
                ? `Area "${name}" tersimpan (jalankan sql/crm_cover_area_setup.sql agar Paket & Keterangan aktif).`
                : `Area cover "${name}" tersimpan!`);
        } catch (e) {
            console.error('saveCoverageToSupabase Error:', e);
            if (typeof notifyWriteError === 'function') notifyWriteError(e, 'Gagal menyimpan area cover.');
        }
    });
}

function deleteCoverageArea(id) {
    if (!isSuper()) return;
    askConfirm('Hapus Area Cover', 'Hapus penanda area ini dari peta?', async () => {
        if (!(await syncBeforeWrite())) return;
        const oldCov = (state.mapsArea || []).find(x => x.id === id);
        if (!oldCov) { renderMapLayers(); return; }
        try {
            await dbDelete('maps_area', id);
            await logAudit('MAPS', 'MAPS_AREA', `Hapus area cover ${oldCov.name || id}`, {
                ops: [{ action: 'upsert', table: 'maps_area', row: { ...oldCov } }]
            });
            await reloadSupabaseTables(['maps_area']);
            renderMapLayers();
            showToast('Area cover dihapus.');
        } catch (e) {
            console.error('deleteCoverageArea Error:', e);
        }
    });
}
// === END OF maps.js ===