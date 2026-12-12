// Supabase Edge Function: supabase/functions/agm-automation/index.ts
// Menangani:
//   Mode 1 (pg_cron via header `x-agm-cron-secret`):
//     - action: "stale_check"    -> Pengingat Telegram jika CRM Lead / Prospek PSB mengendap >= 1 jam
//                                   (terkirim ke Owner DAN ke Telegram masing-masing Admin/Mitra penanggung jawab)
//     - action: "daily_digest"   -> Laporan Harian Owner ke Telegram (20:00 WIB)
//     - action: "monthly_digest" -> Laporan Bulanan Owner ke Telegram (Tgl 1, 08:00 WIB)
//   Mode 2 (UI Master Admin via header `x-agm-token` terverifikasi sesi):
//     - action: "get_bot_info"   -> Ambil @username bot Telegram untuk link panduan aktivasi 1-klik
//     - action: "test_telegram"  -> Kirim pesan tes ke Chat ID tertentu (khusus superadmin / admin_kantor)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-agm-token, x-agm-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function jsonRes(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function formatRupiah(num: unknown): string {
  const n = Math.round(Number(num || 0));
  const absStr = Math.abs(n).toLocaleString('id-ID');
  return n < 0 ? `-Rp ${absStr}` : `Rp ${absStr}`;
}

function cleanPhone62(num: unknown): string {
  let n = String(num || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.slice(1);
  else if (n.startsWith('8')) n = '62' + n;
  return n;
}

function formatDurationId(ms: number): string {
  const totalMins = Math.max(1, Math.floor(ms / 60000));
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days} hr ${hours} jam`;
  if (hours > 0 && mins > 0) return `${hours} jam ${mins} mnt`;
  if (hours > 0) return `${hours} jam`;
  return `${mins} mnt`;
}

function getWibParts(date = new Date()) {
  const wib = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const year = wib.getUTCFullYear();
  const month = wib.getUTCMonth() + 1;
  const day = wib.getUTCDate();
  const dow = wib.getUTCDay();
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mm = String(wib.getUTCMinutes()).padStart(2, '0');
  const mmStr = String(month).padStart(2, '0');
  const ddStr = String(day).padStart(2, '0');
  return {
    year,
    month,
    day,
    dow,
    dateIso: `${year}-${mmStr}-${ddStr}`,
    timeStr: `${hh}:${mm} WIB`,
    dateLabel: `${HARI_ID[dow]}, ${day} ${BULAN_ID[month - 1]} ${year}`,
  };
}

function getMonthRange(year: number, month1To12: number) {
  const mmStr = String(month1To12).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
  const ddLast = String(lastDay).padStart(2, '0');
  const startDate = `${year}-${mmStr}-01`;
  const endDate = `${year}-${mmStr}-${ddLast}`;
  return {
    startDate,
    endDate,
    startUtcIso: `${startDate}T00:00:00+07:00`,
    endUtcIso: `${endDate}T23:59:59.999+07:00`,
    label: `${BULAN_ID[month1To12 - 1]} ${year}`,
  };
}

async function sendTelegramSingle(botToken: string, chatId: string, htmlText: string) {
  const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  const tgData = await tgRes.json().catch(() => ({}));
  return { chatId, ok: Boolean(tgData?.ok), description: tgData?.description || null };
}

async function sendTelegramHtml(botToken: string, chatIdRaw: string, htmlText: string) {
  const chatIds = chatIdRaw.split(',').map((s) => s.trim()).filter(Boolean);
  const results = await Promise.all(chatIds.map((cid) => sendTelegramSingle(botToken, cid, htmlText)));
  return {
    anyOk: results.some((r) => r.ok),
    results,
  };
}

async function handleStaleCheck(
  sb: ReturnType<typeof createClient>,
  botToken: string,
  chatIdRaw: string,
  dryRun = false,
) {
  const nowMs = Date.now();
  const cutoffIso = new Date(nowMs - 60 * 60 * 1000).toISOString();

  const [leadsRes, prospekRes, adminsRes] = await Promise.all([
    sb
      .from('crm_leads')
      .select('id, admin_id, nama_calon, nomor_wa, nomor_wa_norm, status_cover, status_lead, matched_area_names, alamat_detail, created_at')
      .in('status_lead', ['Lead Baru', 'Waiting List'])
      .is('reminded_stale_at', null)
      .lte('created_at', cutoffIso)
      .order('created_at', { ascending: true })
      .limit(25),
    sb
      .from('prospek_psb')
      .select('id, marketing_id, nama_calon, nomor_wa, alamat, status_psb, created_at')
      .eq('status_psb', 'Prospek')
      .is('reminded_stale_at', null)
      .lte('created_at', cutoffIso)
      .order('created_at', { ascending: true })
      .limit(25),
    sb.from('user_admin').select('id, nama_lengkap, wilayah, telegram_chat_id'),
  ]);

  if (leadsRes.error) throw leadsRes.error;
  if (prospekRes.error) throw prospekRes.error;

  const staleLeads = leadsRes.data || [];
  const staleProspek = prospekRes.data || [];

  if (staleLeads.length === 0 && staleProspek.length === 0) {
    return { ok: true, action: 'stale_check', skipped: true, stale_leads: 0, stale_prospek: 0 };
  }

  const adminMap = new Map<string, { nama: string; wilayah: string; telegram: string }>();
  for (const a of adminsRes.data || []) {
    adminMap.set(String(a.id), {
      nama: String(a.nama_lengkap || a.id),
      wilayah: String(a.wilayah || ''),
      telegram: String(a.telegram_chat_id || '').trim(),
    });
  }

  const wib = getWibParts();

  // 1. Pesan Rekap Lengkap untuk Owner
  const ownerLines: string[] = [
    `⏰ <b>PENGINGAT FOLLOW-UP (&ge; 1 JAM)</b>`,
    `<i>${escapeHtml(wib.dateLabel)} • ${escapeHtml(wib.timeStr)}</i>`,
    '',
  ];

  if (staleLeads.length > 0) {
    ownerLines.push(`📌 <b>CRM Lead Belum Ditindaklanjuti (${staleLeads.length}):</b>`);
    staleLeads.forEach((l, idx) => {
      const adm = adminMap.get(String(l.admin_id || ''));
      const admLbl = adm ? `${adm.nama}${adm.wilayah ? ` (${adm.wilayah})` : ''}` : (l.admin_id || 'Admin Pusat');
      const wa62 = l.nomor_wa_norm || cleanPhone62(l.nomor_wa);
      const waPart = wa62
        ? `<a href="https://wa.me/${encodeURIComponent(wa62)}">${escapeHtml(l.nomor_wa || wa62)}</a>`
        : escapeHtml(l.nomor_wa || '-');
      const age = l.created_at ? formatDurationId(nowMs - new Date(l.created_at).getTime()) : '≥ 1 jam';
      const area = l.matched_area_names || l.alamat_detail || '-';
      ownerLines.push(
        `${idx + 1}. <b>${escapeHtml(l.nama_calon || '-')}</b> (${waPart})\n` +
        `   • ${escapeHtml(l.status_cover || '-')} | Area: ${escapeHtml(area)}\n` +
        `   • Mitra: ${escapeHtml(admLbl)} | Mengendap: <b>${escapeHtml(age)}</b>`,
      );
    });
    ownerLines.push('');
  }

  if (staleProspek.length > 0) {
    ownerLines.push(`📋 <b>Prospek PSB Status "Prospek" (${staleProspek.length}):</b>`);
    staleProspek.forEach((p, idx) => {
      const adm = adminMap.get(String(p.marketing_id || ''));
      const admLbl = adm ? `${adm.nama}${adm.wilayah ? ` (${adm.wilayah})` : ''}` : (p.marketing_id || '-');
      const wa62 = cleanPhone62(p.nomor_wa);
      const waPart = wa62
        ? `<a href="https://wa.me/${encodeURIComponent(wa62)}">${escapeHtml(p.nomor_wa || wa62)}</a>`
        : escapeHtml(p.nomor_wa || '-');
      const age = p.created_at ? formatDurationId(nowMs - new Date(p.created_at).getTime()) : '≥ 1 jam';
      ownerLines.push(
        `${idx + 1}. <b>${escapeHtml(p.nama_calon || '-')}</b> (${waPart})\n` +
        `   • Alamat: ${escapeHtml(p.alamat || '-')}\n` +
        `   • Mitra: ${escapeHtml(admLbl)} | Mengendap: <b>${escapeHtml(age)}</b>`,
      );
    });
    ownerLines.push('');
  }

  ownerLines.push(`<i>Segera lakukan follow-up &amp; ubah status di aplikasi agar prospek tidak dingin.</i>`);
  const ownerMsgHtml = ownerLines.join('\n');

  // 2. Kelompokkan pengingat personal untuk masing-masing Admin/Mitra yang punya telegram_chat_id
  const ownerChatSet = new Set(chatIdRaw.split(',').map((s) => s.trim()).filter(Boolean));
  const perAdminBuckets = new Map<string, { leads: typeof staleLeads; prospeks: typeof staleProspek }>();

  for (const l of staleLeads) {
    const aid = String(l.admin_id || '');
    if (!aid) continue;
    const b = perAdminBuckets.get(aid) || { leads: [], prospeks: [] };
    b.leads.push(l);
    perAdminBuckets.set(aid, b);
  }
  for (const p of staleProspek) {
    const aid = String(p.marketing_id || '');
    if (!aid) continue;
    const b = perAdminBuckets.get(aid) || { leads: [], prospeks: [] };
    b.prospeks.push(p);
    perAdminBuckets.set(aid, b);
  }

  const adminNotifications: Array<{ adminId: string; chatIds: string[]; html: string }> = [];
  for (const [aid, bucket] of perAdminBuckets.entries()) {
    const adm = adminMap.get(aid);
    if (!adm || !adm.telegram) continue;
    const cids = adm.telegram.split(',').map((s) => s.trim()).filter((id) => Boolean(id) && !ownerChatSet.has(id));
    if (cids.length === 0) continue;

    const aLines: string[] = [
      `⏰ <b>PENGINGAT FOLLOW-UP ANDA (&ge; 1 JAM)</b>`,
      `<i>Halo ${escapeHtml(adm.nama)} • ${escapeHtml(wib.timeStr)}</i>`,
      '',
    ];
    if (bucket.leads.length > 0) {
      aLines.push(`📌 <b>CRM Lead Link Anda (${bucket.leads.length}):</b>`);
      bucket.leads.forEach((l, idx) => {
        const wa62 = l.nomor_wa_norm || cleanPhone62(l.nomor_wa);
        const waPart = wa62
          ? `<a href="https://wa.me/${encodeURIComponent(wa62)}">${escapeHtml(l.nomor_wa || wa62)}</a>`
          : escapeHtml(l.nomor_wa || '-');
        const age = l.created_at ? formatDurationId(nowMs - new Date(l.created_at).getTime()) : '≥ 1 jam';
        aLines.push(`${idx + 1}. <b>${escapeHtml(l.nama_calon || '-')}</b> (${waPart}) — ${escapeHtml(l.status_cover || '-')} • <b>${escapeHtml(age)}</b>`);
      });
      aLines.push('');
    }
    if (bucket.prospeks.length > 0) {
      aLines.push(`📋 <b>Prospek PSB Anda (${bucket.prospeks.length}):</b>`);
      bucket.prospeks.forEach((p, idx) => {
        const wa62 = cleanPhone62(p.nomor_wa);
        const waPart = wa62
          ? `<a href="https://wa.me/${encodeURIComponent(wa62)}">${escapeHtml(p.nomor_wa || wa62)}</a>`
          : escapeHtml(p.nomor_wa || '-');
        const age = p.created_at ? formatDurationId(nowMs - new Date(p.created_at).getTime()) : '≥ 1 jam';
        aLines.push(`${idx + 1}. <b>${escapeHtml(p.nama_calon || '-')}</b> (${waPart}) • <b>${escapeHtml(age)}</b>`);
      });
      aLines.push('');
    }
    aLines.push(`<i>Segera hubungi calon pelanggan &amp; update statusnya di aplikasi.</i>`);
    adminNotifications.push({ adminId: aid, chatIds: cids, html: aLines.join('\n') });
  }

  if (dryRun) {
    return {
      ok: true,
      action: 'stale_check',
      dry_run: true,
      stale_leads: staleLeads.length,
      stale_prospek: staleProspek.length,
      admin_targets: adminNotifications.length,
      preview: ownerMsgHtml,
    };
  }

  const tgOwner = await sendTelegramHtml(botToken, chatIdRaw, ownerMsgHtml);
  const adminResults = await Promise.all(
    adminNotifications.flatMap((n) =>
      n.chatIds.map((cid) => sendTelegramSingle(botToken, cid, n.html).then((r) => ({ ...r, adminId: n.adminId }))),
    ),
  );

  if (tgOwner.anyOk || adminResults.some((r) => r.ok)) {
    const stamped = new Date().toISOString();
    if (staleLeads.length > 0) {
      await sb.from('crm_leads').update({ reminded_stale_at: stamped }).in('id', staleLeads.map((x) => x.id));
    }
    if (staleProspek.length > 0) {
      await sb.from('prospek_psb').update({ reminded_stale_at: stamped }).in('id', staleProspek.map((x) => x.id));
    }
  }

  return {
    ok: tgOwner.anyOk,
    action: 'stale_check',
    stale_leads: staleLeads.length,
    stale_prospek: staleProspek.length,
    sent_owner: tgOwner.results,
    sent_admins: adminResults,
  };
}

async function handleDailyDigest(
  sb: ReturnType<typeof createClient>,
  botToken: string,
  chatIdRaw: string,
  dryRun = false,
) {
  const wib = getWibParts();
  const todayIso = wib.dateIso;
  const startUtcIso = `${todayIso}T00:00:00+07:00`;
  const endUtcIso = `${todayIso}T23:59:59.999+07:00`;

  const [trxRes, payRes, custRes, psbTodayRes, psbOpenRes, leadsTodayRes, adminsRes] = await Promise.all([
    sb.from('transaksi').select('jenis, kategori, nominal').eq('tanggal', todayIso),
    sb.from('riwayat_bayar_pelanggan').select('nominal').eq('tanggal_bayar', todayIso),
    sb.from('pelanggan').select('status'),
    sb.from('prospek_psb').select('status_psb').gte('created_at', startUtcIso).lte('created_at', endUtcIso),
    sb.from('prospek_psb').select('status_psb').in('status_psb', ['Prospek', 'Pending', 'Follow Up']),
    sb.from('crm_leads').select('status_cover').gte('created_at', startUtcIso).lte('created_at', endUtcIso),
    sb.from('user_admin').select('nama_lengkap, wilayah, saldo_belum_setor').gt('saldo_belum_setor', 0).order('saldo_belum_setor', { ascending: false }),
  ]);

  let pemasukanHariIni = 0;
  let pengeluaranOpsHariIni = 0;
  let setorKantorHariIni = 0;
  for (const t of trxRes.data || []) {
    const nom = Number(t.nominal || 0);
    if (t.jenis === 'Pemasukan') pemasukanHariIni += nom;
    else if (t.jenis === 'Pengeluaran') {
      if (String(t.kategori || '').toLowerCase() === 'setor kantor') setorKantorHariIni += nom;
      else pengeluaranOpsHariIni += nom;
    }
  }

  const payRows = payRes.data || [];
  const totalBayarHariIni = payRows.reduce((s, r) => s + Number(r.nominal || 0), 0);

  let custAktif = 0;
  let custLunas = 0;
  let custBelum = 0;
  let custTelat = 0;
  let custBaru = 0;
  for (const c of custRes.data || []) {
    const st = String(c.status || '');
    if (st === 'Putus' || st === 'Nonaktif') continue;
    custAktif++;
    if (st === 'Lunas') custLunas++;
    else if (st === 'Belum Bayar') custBelum++;
    else if (st === 'Telat Bayar' || st === 'Nunggak') custTelat++;
    else if (st === 'Pelanggan Baru') custBaru++;
  }

  const psbToday = psbTodayRes.data || [];
  const psbTerpasangToday = psbToday.filter((p) => p.status_psb === 'Terpasang').length;
  const psbOpen = psbOpenRes.data || [];
  const psbProspekOpen = psbOpen.filter((p) => p.status_psb === 'Prospek').length;
  const psbPendingOpen = psbOpen.filter((p) => p.status_psb === 'Pending').length;

  const leadsToday = leadsTodayRes.data || [];
  const leadsCoverToday = leadsToday.filter((l) => l.status_cover === 'Tercover').length;
  const leadsWaitToday = leadsToday.length - leadsCoverToday;

  const belumSetorRows = adminsRes.data || [];
  const totalBelumSetor = belumSetorRows.reduce((s, a) => s + Number(a.saldo_belum_setor || 0), 0);

  const lines: string[] = [
    `📊 <b>LAPORAN HARIAN — ARTHA GLOBAL MANDIRI</b>`,
    `<i>${escapeHtml(wib.dateLabel)} • ${escapeHtml(wib.timeStr)}</i>`,
    '',
    `💰 <b>Kas &amp; Transaksi Hari Ini:</b>`,
    `• Pemasukan: <b>${formatRupiah(pemasukanHariIni)}</b>`,
    `• Pengeluaran Ops: <b>${formatRupiah(pengeluaranOpsHariIni)}</b>`,
    `• Tagihan Lunas: <b>${payRows.length} client</b> (${formatRupiah(totalBayarHariIni)})`,
    `• Setor Kantor Hari Ini: ${formatRupiah(setorKantorHariIni)}`,
    '',
    `👥 <b>Status Pelanggan Aktif (${custAktif} Client):</b>`,
    `• Lunas: <b>${custLunas}</b> | Belum Bayar: <b>${custBelum}</b>`,
    `• Telat/Nunggak: <b>${custTelat}</b> | Client Baru: <b>${custBaru}</b>`,
    '',
    `🚀 <b>PSB &amp; CRM Lead Hari Ini:</b>`,
    `• Prospek PSB Baru: <b>${psbToday.length}</b> (Terpasang hari ini: ${psbTerpasangToday})`,
    `• Antrean PSB Aktif: Prospek ${psbProspekOpen} | Proses/Pending ${psbPendingOpen}`,
    `• CRM Cek Cover Area: <b>${leadsToday.length} Lead</b> (Tercover: ${leadsCoverToday}, Waiting List: ${leadsWaitToday})`,
    '',
    `🏦 <b>Dana Belum Setor di Mitra/Admin (${formatRupiah(totalBelumSetor)}):</b>`,
  ];

  if (belumSetorRows.length === 0) {
    lines.push(`• ✅ Semua mitra/admin sudah setor lunas.`);
  } else {
    belumSetorRows.slice(0, 10).forEach((a) => {
      const wil = a.wilayah ? ` (${escapeHtml(a.wilayah)})` : '';
      lines.push(`• ${escapeHtml(a.nama_lengkap)}${wil}: <b>${formatRupiah(a.saldo_belum_setor)}</b>`);
    });
    if (belumSetorRows.length > 10) {
      lines.push(`• ...dan ${belumSetorRows.length - 10} admin lainnya.`);
    }
  }

  const msgHtml = lines.join('\n');
  if (dryRun) {
    return { ok: true, action: 'daily_digest', dry_run: true, date: todayIso, preview: msgHtml };
  }

  const tg = await sendTelegramHtml(botToken, chatIdRaw, msgHtml);
  return { ok: tg.anyOk, action: 'daily_digest', date: todayIso, sent: tg.results };
}

async function handleMonthlyDigest(
  sb: ReturnType<typeof createClient>,
  botToken: string,
  chatIdRaw: string,
  overrideYear?: number,
  overrideMonth?: number,
  dryRun = false,
) {
  const wib = getWibParts();
  let targetYear = overrideYear || wib.year;
  let targetMonth = overrideMonth || (wib.month - 1);
  if (!overrideMonth && targetMonth < 1) {
    targetMonth = 12;
    targetYear = wib.year - 1;
  }

  const range = getMonthRange(targetYear, targetMonth);

  const [trxRes, payRes, psbRes, leadsRes, custRes, adminsRes] = await Promise.all([
    sb.from('transaksi').select('jenis, kategori, nominal').gte('tanggal', range.startDate).lte('tanggal', range.endDate),
    sb.from('riwayat_bayar_pelanggan').select('admin_id, nominal').gte('tanggal_bayar', range.startDate).lte('tanggal_bayar', range.endDate),
    sb.from('prospek_psb').select('status_psb').gte('created_at', range.startUtcIso).lte('created_at', range.endUtcIso),
    sb.from('crm_leads').select('status_cover, status_lead').gte('created_at', range.startUtcIso).lte('created_at', range.endUtcIso),
    sb.from('pelanggan').select('status, tanggal_putus'),
    sb.from('user_admin').select('id, nama_lengkap, wilayah, saldo_belum_setor'),
  ]);

  let totalPemasukan = 0;
  let masukTagihan = 0;
  let masukKomisiPsb = 0;
  let totalPengeluaranOps = 0;
  let keluarFeeKomisi = 0;
  let keluarIsp = 0;
  let keluarGaji = 0;
  let keluarLain = 0;
  let totalSetorKantor = 0;

  for (const t of trxRes.data || []) {
    const nom = Number(t.nominal || 0);
    const katL = String(t.kategori || '').toLowerCase();
    if (t.jenis === 'Pemasukan') {
      totalPemasukan += nom;
      if (katL.includes('tagihan')) masukTagihan += nom;
      else if (katL.includes('komisi')) masukKomisiPsb += nom;
    } else if (t.jenis === 'Pengeluaran') {
      if (katL === 'setor kantor') {
        totalSetorKantor += nom;
      } else {
        totalPengeluaranOps += nom;
        if (katL.includes('fee') || katL.includes('komisi')) keluarFeeKomisi += nom;
        else if (katL.includes('isp') || katL.includes('provider')) keluarIsp += nom;
        else if (katL.includes('gaji')) keluarGaji += nom;
        else keluarLain += nom;
      }
    }
  }
  const labaBersih = totalPemasukan - totalPengeluaranOps;

  const adminNameMap = new Map<string, string>();
  let totalBelumSetorNow = 0;
  for (const a of adminsRes.data || []) {
    adminNameMap.set(String(a.id), String(a.nama_lengkap || a.id));
    totalBelumSetorNow += Number(a.saldo_belum_setor || 0);
  }

  const payByAdmin = new Map<string, { cnt: number; total: number }>();
  let totalPayCnt = 0;
  let totalPayNom = 0;
  for (const r of payRes.data || []) {
    totalPayCnt++;
    const nom = Number(r.nominal || 0);
    totalPayNom += nom;
    const aid = String(r.admin_id || '-');
    const cur = payByAdmin.get(aid) || { cnt: 0, total: 0 };
    cur.cnt++;
    cur.total += nom;
    payByAdmin.set(aid, cur);
  }

  const topAdmins = Array.from(payByAdmin.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 5);

  const psbRows = psbRes.data || [];
  const psbTerpasang = psbRows.filter((p) => p.status_psb === 'Terpasang').length;

  const leadRows = leadsRes.data || [];
  const leadCover = leadRows.filter((l) => l.status_cover === 'Tercover').length;
  const leadKonv = leadRows.filter((l) => l.status_lead === 'Konversi PSB').length;

  let custAktif = 0;
  let custPutusBulanIni = 0;
  for (const c of custRes.data || []) {
    const st = String(c.status || '');
    if (st === 'Putus' || st === 'Nonaktif') {
      const tp = String(c.tanggal_putus || '');
      if (tp >= range.startDate && tp <= range.endDate) custPutusBulanIni++;
    } else {
      custAktif++;
    }
  }

  const lines: string[] = [
    `📈 <b>LAPORAN BULANAN — ARTHA GLOBAL MANDIRI</b>`,
    `<i>Periode: ${escapeHtml(range.label)}</i>`,
    '',
    `💵 <b>Ringkasan Keuangan:</b>`,
    `• Total Pemasukan: <b>${formatRupiah(totalPemasukan)}</b>`,
    `  - Tagihan WiFi: ${formatRupiah(masukTagihan)} | Komisi PSB: ${formatRupiah(masukKomisiPsb)}`,
    `• Total Pengeluaran Ops: <b>${formatRupiah(totalPengeluaranOps)}</b>`,
    `  - Setor ISP/Provider: ${formatRupiah(keluarIsp)}`,
    `  - Fee &amp; Komisi Mitra: ${formatRupiah(keluarFeeKomisi)}`,
    `  - Gaji Internal: ${formatRupiah(keluarGaji)} | Lainnya: ${formatRupiah(keluarLain)}`,
    `• <b>Laba Bersih (${labaBersih >= 0 ? 'SURPLUS' : 'DEFISIT'}): ${formatRupiah(labaBersih)}</b>`,
    `<i>* Mutasi Setor Kantor (${formatRupiah(totalSetorKantor)}) tidak dihitung sebagai beban pengeluaran.</i>`,
    '',
    `👥 <b>Operasional &amp; Pertumbuhan:</b>`,
    `• Pelanggan Aktif Saat Ini: <b>${custAktif}</b> (Putus bulan ${escapeHtml(range.label)}: ${custPutusBulanIni})`,
    `• Pembayaran Masuk: <b>${totalPayCnt} transaksi</b> (${formatRupiah(totalPayNom)})`,
    `• PSB Baru: <b>${psbRows.length} prospek</b> (Terpasang: <b>${psbTerpasang}</b>)`,
    `• CRM Cek Cover Area: <b>${leadRows.length} lead</b> (Tercover: ${leadCover}, Jadi PSB: ${leadKonv})`,
    `• Sisa Dana Belum Setor Saat Ini: <b>${formatRupiah(totalBelumSetorNow)}</b>`,
  ];

  if (topAdmins.length > 0) {
    lines.push('', `🏆 <b>Top Realisasi Penagihan (${escapeHtml(range.label)}):</b>`);
    topAdmins.forEach(([aid, st], idx) => {
      lines.push(`${idx + 1}. ${escapeHtml(adminNameMap.get(aid) || aid)}: <b>${st.cnt} client</b> (${formatRupiah(st.total)})`);
    });
  }

  const msgHtml = lines.join('\n');
  if (dryRun) {
    return { ok: true, action: 'monthly_digest', dry_run: true, period: range.label, preview: msgHtml };
  }

  const tg = await sendTelegramHtml(botToken, chatIdRaw, msgHtml);
  return { ok: tg.anyOk, action: 'monthly_digest', period: range.label, sent: tg.results };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonRes({ ok: false, message: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
    const chatIdRaw = Deno.env.get('TELEGRAM_CHAT_ID') || '';

    if (!supabaseUrl || !serviceKey) {
      return jsonRes({ ok: false, message: 'Supabase env tidak lengkap.' }, 500);
    }

    const sb = createClient(supabaseUrl, serviceKey);
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || '').trim();

    // === MODE 2: Panggilan dari UI Aplikasi (verifikasi sesi x-agm-token) ===
    if (action === 'get_bot_info' || action === 'test_telegram') {
      const agmToken = (req.headers.get('x-agm-token') || '').trim();
      if (!agmToken) {
        return jsonRes({ ok: false, message: 'Unauthorized: token sesi kosong.' }, 401);
      }
      const { data: sess, error: sessErr } = await sb.rpc('agm_verify_session', { p_token: agmToken });
      if (sessErr || !sess || !sess.ok || !sess.user) {
        return jsonRes({ ok: false, message: 'Sesi login tidak valid.' }, 401);
      }
      if (!botToken) {
        return jsonRes({ ok: false, message: 'TELEGRAM_BOT_TOKEN belum diset di Supabase Secrets.' }, 500);
      }

      if (action === 'get_bot_info') {
        const meRes = await fetch(`https://api.telegram.org/bot${botToken}/getMe`);
        const meData = await meRes.json().catch(() => ({}));
        if (!meData?.ok || !meData?.result) {
          return jsonRes({ ok: false, message: 'Gagal membaca info Bot Telegram.' }, 500);
        }
        const uname = String(meData.result.username || '');
        return jsonRes({
          ok: true,
          bot: {
            username: uname,
            first_name: String(meData.result.first_name || 'Bot Telegram AGM'),
            url: uname ? `https://t.me/${uname}` : '',
          },
        });
      }

      // action === 'test_telegram' (hanya superadmin & admin_kantor)
      const role = String(sess.user.role || '').toLowerCase();
      if (!['superadmin', 'admin_kantor'].includes(role)) {
        return jsonRes({ ok: false, message: 'Hanya Superadmin / Admin Kantor yang dapat mengirim tes Telegram.' }, 403);
      }

      const targetChatId = String(body?.chat_id || '').trim();
      if (!/^-?\d{5,20}$/.test(targetChatId)) {
        return jsonRes({ ok: false, message: 'Format Telegram Chat ID tidak valid (harus berupa angka, mis: 123456789).' }, 400);
      }
      const targetName = String(body?.target_name || 'Admin / Mitra').trim();
      const targetRole = String(body?.target_role || 'admin').trim();
      const roleDesc = targetRole === 'admin_utama'
        ? 'Admin Utama (Notif Input PSB Baru)'
        : targetRole === 'superadmin'
        ? 'Superadmin'
        : 'Admin / Mitra (Notif CRM Lead & Pengingat Follow-Up 1 Jam)';

      const wib = getWibParts();
      const testHtml = [
        `✅ <b>TES NOTIFIKASI TELEGRAM BERHASIL!</b>`,
        ``,
        `Halo <b>${escapeHtml(targetName)}</b>, akun Telegram Anda sudah berhasil terhubung dengan sistem <b>ARTHA GLOBAL MANDIRI</b>.`,
        `📌 <b>Jenis Notifikasi:</b> ${escapeHtml(roleDesc)}`,
        `🕒 <b>Waktu Tes:</b> ${escapeHtml(wib.dateLabel)} • ${escapeHtml(wib.timeStr)}`,
      ].join('\n');

      const sent = await sendTelegramSingle(botToken, targetChatId, testHtml);
      if (!sent.ok) {
        const desc = String(sent.description || '');
        const friendly = /chat not found|bot was blocked|user is deactivated|initiate conversation/i.test(desc)
          ? 'Gagal terkirim: Admin belum menekan /start pada Bot Telegram AGM (atau bot diblokir). Minta admin buka link bot & tekan START dulu.'
          : `Gagal mengirim Telegram (${desc || 'error tidak diketahui'}).`;
        return jsonRes({ ok: false, message: friendly, raw: desc }, 200);
      }
      return jsonRes({ ok: true, message: `Pesan tes berhasil dikirim ke Chat ID ${targetChatId}!` });
    }

    // === MODE 1: Panggilan Terjadwal pg_cron (wajib x-agm-cron-secret) ===
    const incomingSecret = (req.headers.get('x-agm-cron-secret') || '').trim();
    if (!incomingSecret) {
      return jsonRes({ ok: false, message: 'Unauthorized: missing cron secret' }, 401);
    }
    const { data: isValid, error: authErr } = await sb.rpc('_agm_verify_automation_secret', {
      p_secret: incomingSecret,
    });
    if (authErr || !isValid) {
      return jsonRes({ ok: false, message: 'Unauthorized: invalid cron secret' }, 401);
    }

    if (!botToken || !chatIdRaw) {
      return jsonRes({
        ok: false,
        message: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset di Supabase Secrets.',
      }, 500);
    }

    const dryRun = Boolean(body?.dry_run);

    if (action === 'stale_check') {
      const res = await handleStaleCheck(sb, botToken, chatIdRaw, dryRun);
      return jsonRes(res, res.ok ? 200 : 500);
    }
    if (action === 'daily_digest') {
      const res = await handleDailyDigest(sb, botToken, chatIdRaw, dryRun);
      return jsonRes(res, res.ok ? 200 : 500);
    }
    if (action === 'monthly_digest') {
      const yr = body?.year ? Number(body.year) : undefined;
      const mo = body?.month ? Number(body.month) : undefined;
      const res = await handleMonthlyDigest(sb, botToken, chatIdRaw, yr, mo, dryRun);
      return jsonRes(res, res.ok ? 200 : 500);
    }

    return jsonRes({ ok: false, message: `Action tidak dikenal: ${action}` }, 400);
  } catch (err) {
    return jsonRes({ ok: false, message: String(err) }, 500);
  }
});
