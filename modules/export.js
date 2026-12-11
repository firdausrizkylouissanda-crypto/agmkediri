// ============================================================
// MODUL EXPORT EXCEL (.XLSX / .CSV) (modules/export.js)
// ============================================================

async function exportFilteredExcel(sourceKey) {
    if (!isSuper()) {
        showToast('Fitur download Excel hanya untuk Superadmin!', true);
        return;
    }
    try {
        if (typeof ensureXlsxLoaded === 'function') await ensureXlsxLoaded();
    } catch (e) {}

    let rows = [];
    let filePrefix = 'Export';
    let sheetName = 'Data';

    if (sourceKey === 'dashboard') {
        const list = filteredExportData.dashboard || [];
        filePrefix = 'Dashboard-Penagihan';
        sheetName = 'Penagihan';
        rows = list.map((c, i) => {
            const bill = getEffectiveBillInfo(c);
            return {
                'No': i + 1,
                'Nama Pelanggan': c.nama_ktp || '-',
                'Nomor WA': c.nomor_wa || '-',
                'Alamat': c.alamat || '-',
                'Provider': getProviderName(c.provider_id),
                'Paket': getPackageLabel(c.paket_id),
                'Agen / Admin': getAdminName(c.admin_id),
                'Tgl Tagih': c.tanggal_penagihan || '-',
                'Status': c.status || '-',
                'Harga Paket (Rp)': bill.basePrice,
                'Titip/Kurang (Rp)': bill.carryOver,
                'Tagihan Efektif (Rp)': c.status === 'Lunas' ? bill.basePrice : bill.effectiveBill
            };
        });
    } else if (sourceKey === 'customers') {
        const list = filteredExportData.customers || [];
        filePrefix = 'Database-Pelanggan';
        sheetName = 'Pelanggan';
        rows = list.map((c, i) => {
            const bill = getEffectiveBillInfo(c);
            return {
                'No': i + 1,
                'Nama KTP': c.nama_ktp || '-',
                'Nomor WA': c.nomor_wa || '-',
                'Alamat': c.alamat || '-',
                'Sharelok': c.sharelok || '-',
                'Provider': getProviderName(c.provider_id),
                'Paket': getPackageLabel(c.paket_id),
                'Harga Paket (Rp)': bill.basePrice,
                'Tagihan Efektif (Rp)': c.status === 'Lunas' ? bill.basePrice : bill.effectiveBill,
                'Agen / Admin': getAdminName(c.admin_id),
                'Tanggal Pasang': formatDateID(c.tanggal_pasang),
                'Tgl Tagih': c.tanggal_penagihan || '-',
                'Total Kali Bayar': Number(c.total_kali_bayar || 0),
                'Status': c.status || '-',
                'Catatan': c.catatan || '-'
            };
        });
    } else if (sourceKey === 'marketing') {
        const list = filteredExportData.marketing || [];
        const stF = document.getElementById('mktStatusFilter')?.value || 'ALL';
        filePrefix = stF === 'Riwayat Biaya Pasang'
            ? 'Riwayat-Biaya-Pasang'
            : stF === 'Riwayat PSB'
            ? 'Riwayat-Input-PSB'
            : 'Mitra-Agen-PSB';
        sheetName = stF === 'Riwayat Biaya Pasang' ? 'Biaya_Pasang' : 'Prospek_PSB';
        rows = list.map((p, i) => {
            const linkedCust = p.pelanggan_id ? state.customers.find(c => c.id === p.pelanggan_id) : null;
            const noFee = isNoFeeRole(p.marketing_id) || p.status_fee === 'Tanpa Fee';
            const bpNom = p.status_psb === 'Follow Up' ? 0 : Number(p.biaya_pasang || 0);
            const bpTrx = stateIndex.transactions?.get(`TRX-BP-${p.id}`) || state.transactions.find(t => t.id === `TRX-BP-${p.id}`) || null;
            const statusBp = bpNom <= 0 ? 'Tanpa Biaya Pasang' : (bpTrx ? 'Sudah Masuk Kas' : 'Menunggu Reg/Bayar');
            return {
                'No': i + 1,
                'Tanggal Input': formatDateID(String(p.created_at || '').slice(0, 10)),
                'Tanggal Pasang': linkedCust?.tanggal_pasang ? formatDateID(linkedCust.tanggal_pasang) : '-',
                'Nama Calon': p.nama_calon || '-',
                'Nomor WA': p.nomor_wa || '-',
                'Alamat': p.alamat || '-',
                'Provider': getProviderName(p.provider_id),
                'Paket': getPackageLabel(p.paket_id),
                'Biaya Pasang (Rp)': bpNom,
                'Status Biaya Pasang': statusBp,
                'Tgl Biaya Pasang Masuk': bpTrx?.tanggal ? formatDateID(bpTrx.tanggal) : '-',
                'Mitra / Agen': getAdminName(p.marketing_id),
                'Status PSB': p.status_psb || '-',
                'Status Tagihan': linkedCust ? linkedCust.status : '-',
                'Fee Mitra / Agen (Rp)': noFee ? 0 : Number(p.fee_marketing || 0),
                'Status Fee': noFee ? 'Tanpa Fee (Internal)' : (p.status_fee || '-'),
                'Komisi PSB Provider (Rp)': Number(p.komisi_provider || 0),
                'Status Komisi Provider': p.status_komisi_provider || '-',
                'Catatan': p.catatan || '-'
            };
        });
    } else if (sourceKey === 'crm') {
        const list = filteredExportData.crm || [];
        filePrefix = 'CRM-Lead-Cek-Jangkauan';
        sheetName = 'CRM_Lead';
        rows = list.map((l, i) => {
            const provs = Array.isArray(l.provider_tersedia) ? l.provider_tersedia.map(p => p.nama_provider).filter(Boolean).join(', ') : '-';
            return {
                'No': i + 1,
                'Waktu Cek': l.waktu_wib || formatDateID(String(l.created_at || '').slice(0, 10)),
                'Nama Calon': l.nama_calon || '-',
                'Nomor WA': l.nomor_wa || '-',
                'Kecamatan': l.kecamatan || '-',
                'Desa / Kelurahan': l.desa || '-',
                'Alamat Detail': l.alamat_detail || '-',
                'Sharelok': l.sharelok || '-',
                'Status Area': l.status_cover || '-',
                'Provider Tersedia': provs || '-',
                'Paket Minat': l.paket_minat_label || '-',
                'Admin Link': getAdminName(l.admin_id),
                'Status Lead': l.status_lead || '-',
                'Diambil Oleh': l.claimed_by_admin_name || '-',
                'ID Prospek PSB': l.prospek_id || '-',
                'Catatan': l.catatan || '-'
            };
        });
    } else if (sourceKey === 'transactions') {
        const list = filteredExportData.transactions || [];
        filePrefix = 'Pembukuan-Kas';
        sheetName = 'Transaksi';
        rows = list.map((t, i) => ({
            'No': i + 1,
            'Tanggal': formatDateID(t.tanggal),
            'Jenis': t.jenis || '-',
            'Kategori': t.kategori || '-',
            'Nominal (Rp)': Number(t.nominal || 0),
            'Keterangan': t.keterangan || '-',
            'Admin': getAdminName(t.admin_id)
        }));
    } else if (sourceKey === 'gaji') {
        const list = filteredExportData.gaji || [];
        filePrefix = 'Rekap-Komisi-Fee-Mitra';
        sheetName = 'Komisi_Fee_Mitra';
        rows = list.map((r, i) => ({
            'No': i + 1,
            'Periode': r.periode || '-',
            'Nama Mitra': r.nama || '-',
            'Role': r.role || '-',
            'Wilayah': r.wilayah || '-',
            'Skema': 'Mitra Freelance',
            'PSB Terpasang': Number(r.psbCount || 0),
            'Target Over-Target (PSB)': Number(r.targetFreelance || 12),
            'PSB Over-Target': Number(r.overTargetCount || 0),
            'Komisi Pasang / PSB (Rp)': Number(r.komisiPasang || 0),
            'Fee PSB Sudah Cair (Rp)': Number(r.feePsbCair || 0),
            'Fee PSB Belum Cair (Rp)': Number(r.feePsbBelum || 0),
            'Client Eligible Bulanan': Number(r.eligibleCount || 0),
            'Tarif Komisi (%)': Number(r.komisiRate || 0),
            'Komisi Bulanan (Rp)': Number(r.komisiBulanan || 0),
            'Komisi Bulanan Cair (Rp)': Number(r.komisiSudahCair || 0),
            'Total Hasil (Rp)': Number(r.totalHasil || 0)
        }));
    } else if (sourceKey === 'setor') {
        const list = filteredExportData.setor || [];
        filePrefix = 'Riwayat-Setor-Kantor';
        sheetName = 'Riwayat_Setor';
        rows = list.map((s, i) => ({
            'No': i + 1,
            'Tanggal': formatDateID(s.tanggal),
            'Admin Penyetor': s.admin || '-',
            'Tipe Setor': s.tipe || '-',
            'Nominal Setor (Rp)': Number(s.nominal || 0),
            'Keterangan': s.keterangan || '-',
            'Atas Nama Pelanggan': s.atasNama || '-'
        }));
    } else if (sourceKey === 'riwayat_bayar') {
        const list = filteredExportData.riwayat_bayar || [];
        filePrefix = 'Riwayat-Pembayaran';
        sheetName = 'Riwayat_Bayar';
        rows = list.map((p, i) => ({
            'No': i + 1,
            'Tanggal Bayar': formatDateID(p.tanggal_bayar),
            'Waktu WIB': p.waktu_wib || '-',
            'Nama Pelanggan': p.nama_pelanggan || '-',
            'Paket': p.paket || '-',
            'Periode': p.periode_bulan || '-',
            'Nominal (Rp)': Number(p.nominal || 0),
            'Admin Klik Bayar': p.nama_admin_klik_bayar || '-',
            'Status Setor': p.status_setor || '-',
            'Catatan Plus/Minus': p.catatan_plus_minus || '-'
        }));
    } else if (sourceKey === 'master') {
        const list = filteredExportData.master || [];
        if (activeMasterSub === 'admins') {
            filePrefix = 'Master-User-Agen';
            sheetName = 'User_Agen';
            rows = list.map((a, i) => {
                const areaCusts = state.customers.filter(c => c.admin_id === a.id && c.status !== 'Putus');
                const totalTagihanArea = areaCusts.reduce((s, c) => s + getPackagePrice(c.paket_id), 0);
                return {
                    'No': i + 1,
                    'Nama Lengkap': a.nama_lengkap || '-',
                    'Role': a.role || '-',
                    'Wilayah': a.wilayah || '-',
                    'Username': a.username || '-',
                    'Nomor WA': a.nomor_wa || '-',
                    'Saldo Belum Setor (Rp)': Number(a.saldo_belum_setor || 0),
                    'Saldo Sudah Setor (Rp)': Number(a.saldo_sudah_setor || 0),
                    'Pelanggan Aktif Area': areaCusts.length,
                    'Total Tagihan Area (Rp)': totalTagihanArea
                };
            });
        } else if (activeMasterSub === 'packages') {
            filePrefix = 'Master-Paket';
            sheetName = 'Paket_WiFi';
            rows = list.map((p, i) => ({
                'No': i + 1,
                'Nama Paket': p.nama_paket || '-',
                'Provider': getProviderName(p.provider_id),
                'Kecepatan': p.kecepatan || '-',
                'Harga (Rp)': Number(p.harga || 0),
                'Komisi PSB Provider (Rp)': Number(p.komisi_psb_provider || 0)
            }));
        } else if (activeMasterSub === 'providers') {
            filePrefix = 'Master-Provider';
            sheetName = 'Provider';
            rows = list.map((p, i) => ({
                'No': i + 1,
                'Nama Provider': p.nama_provider || '-',
                'Kontak WA Support': p.kontak_wa || '-',
                'Komisi Bulanan': (typeof isProviderKomisiBulananActive === 'function' ? isProviderKomisiBulananActive(p.id) : p.komisi_bulanan !== false) ? 'Ya' : 'Tidak',
                'Keterangan': p.keterangan || '-'
            }));
        } else if (activeMasterSub === 'categories') {
            filePrefix = 'Master-Kategori-Kas';
            sheetName = 'Kategori_Kas';
            rows = list.map((c, i) => ({
                'No': i + 1,
                'Jenis': c.jenis || '-',
                'Nama Kategori': c.nama_kategori || '-'
            }));
        } else if (activeMasterSub === 'coverareas') {
            filePrefix = 'Master-Cover-Area';
            sheetName = 'Cover_Area';
            rows = list.map((a, i) => {
                const pmap = Array.isArray(a.provider_paket_map) ? a.provider_paket_map : [];
                const provStr = pmap.map(m => {
                    const pn = getProviderName(m.provider_id);
                    return m.all_packages !== false ? `${pn} (Semua Paket)` : `${pn} (${(m.paket_ids || []).length} Paket)`;
                }).join('; ');
                return {
                    'No': i + 1,
                    'Kabupaten': a.kabupaten || '-',
                    'Kecamatan': a.kecamatan || '-',
                    'Desa / Kelurahan': a.desa || '-',
                    'Status': a.status || 'Aktif',
                    'Provider & Paket': provStr || '-',
                    'Catatan': a.catatan || '-'
                };
            });
        } else if (activeMasterSub === 'riwayat') {
            filePrefix = 'Master-Riwayat';
            sheetName = 'Riwayat_Audit';
            rows = list.map((h, i) => ({
                'No': i + 1,
                'Waktu WIB': h.waktu_wib || '-',
                'Jenis Aksi': h.jenis_aksi || '-',
                'Admin': h.nama_admin || '-',
                'Tabel': h.tabel || '-',
                'Keterangan': h.keterangan || '-'
            }));
        }
    } else if (sourceKey === 'maps') {
        const list = filteredExportData.maps || [];
        filePrefix = 'Maps-Area-Cover';
        sheetName = 'Area_Cover';
        rows = list.map((a, i) => ({
            'No': i + 1,
            'Nama Area': a.name || '-',
            'Tipe Geometri': a.geometry_type || '-',
            'Provider': getProviderName(a.provider_id),
            'Admin Wilayah': getAdminName(a.admin_id),
            'Status': a.status || 'Aktif',
            'Latitude': a.lat ?? '',
            'Longitude': a.lng ?? '',
            'Radius (m)': Number(a.radius || 0)
        }));
    }

    if (!rows.length) {
        showToast('Tidak ada data pada filter saat ini untuk diunduh.', true);
        return;
    }

    const baseFilename = `AGM-${filePrefix}-${getWIBDateISO()}`;

    if (typeof XLSX !== 'undefined') {
        const ws = XLSX.utils.json_to_sheet(rows);
        const headers = Object.keys(rows[0]);
        ws['!cols'] = headers.map(h => {
            const maxLen = Math.max(h.length, ...rows.map(r => String(r[h] ?? '').length));
            return { wch: Math.min(45, maxLen + 3) };
        });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);
        XLSX.writeFile(wb, `${baseFilename}.xlsx`);
        showToast(`Berhasil download Excel (${rows.length} baris): ${baseFilename}.xlsx`);
    } else {
        const headers = Object.keys(rows[0]);
        const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [headers.join(','), ...rows.map(r => headers.map(h => esc(r[h])).join(','))].join('\r\n');
        triggerFileDownload('\uFEFF' + csv, `${baseFilename}.csv`, 'text/csv;charset=utf-8');
        showToast(`Berhasil download CSV (${rows.length} baris): ${baseFilename}.csv`);
    }
}