// Supabase Edge Function: supabase/functions/notify-crm-lead/index.ts
// Dipicu otomatis oleh Supabase Database Webhook saat ada INSERT ke tabel `crm_leads`.
// Mengirim notifikasi Telegram ke:
//   1. Owner / Superadmin (`TELEGRAM_CHAT_ID` di Supabase Secrets)
//   2. Admin / Mitra pemilik link `?ref=` tersebut (melalui `user_admin.telegram_chat_id`)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function jsonRes(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function sendTelegramMsg(botToken: string, chatId: string, html: string) {
  const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  const tgData = await tgRes.json().catch(() => ({}));
  return { chatId, ok: Boolean(tgData?.ok), description: tgData?.description || null };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonRes({ ok: false, message: 'Method not allowed' }, 405);
  }

  try {
    const expectedSecret = Deno.env.get('WEBHOOK_SECRET');
    if (expectedSecret) {
      const incomingSecret = req.headers.get('x-webhook-secret') || '';
      if (incomingSecret !== expectedSecret) {
        return jsonRes({ ok: false, message: 'Unauthorized webhook' }, 401);
      }
    }

    const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN');
    const chatIdRaw = Deno.env.get('TELEGRAM_CHAT_ID') || '';
    if (!botToken) {
      return jsonRes({
        ok: false,
        message: 'TELEGRAM_BOT_TOKEN belum diset di Supabase Secrets.',
      }, 500);
    }

    const payload = await req.json();
    const record = payload?.record || payload;
    if (!record || !record.id || !record.nama_calon) {
      return jsonRes({ ok: false, message: 'Payload record crm_leads tidak valid.' }, 400);
    }

    const adminId = String(record.admin_id || '');
    const waNorm = String(record.nomor_wa_norm || '');
    let adminName = adminId || 'Admin Pusat';
    let adminWilayah = '';
    let adminTelegramRaw = '';
    let duplicateAdminNames: string[] = [];

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey);
      if (adminId) {
        const { data: adm } = await sb
          .from('user_admin')
          .select('nama_lengkap, wilayah, telegram_chat_id')
          .eq('id', adminId)
          .maybeSingle();
        if (adm) {
          adminName = String(adm.nama_lengkap || adminName);
          adminWilayah = String(adm.wilayah || '');
          adminTelegramRaw = String(adm.telegram_chat_id || '').trim();
        }
      }

      if (waNorm) {
        const { data: otherLeads } = await sb
          .from('crm_leads')
          .select('admin_id')
          .eq('nomor_wa_norm', waNorm)
          .neq('admin_id', adminId);

        const otherIds = Array.from(new Set((otherLeads || []).map((x) => String(x.admin_id || '')).filter(Boolean)));
        if (otherIds.length > 0) {
          const { data: otherAdms } = await sb
            .from('user_admin')
            .select('nama_lengkap')
            .in('id', otherIds);
          duplicateAdminNames = (otherAdms || []).map((a) => String(a.nama_lengkap || '')).filter(Boolean);
        }
      }
    }

    const statusCover = String(record.status_cover || 'Belum Tercover');
    const isCovered = statusCover === 'Tercover';
    const ownerHeader = isCovered
      ? '🚀 <b>LEAD BARU CEK COVER AREA (TERCOVER)</b>'
      : statusCover === 'Segera Hadir'
      ? '⏳ <b>WAITING LIST COVER AREA (SEGERA HADIR)</b>'
      : '📍 <b>WAITING LIST (AREA BELUM TERCOVER)</b>';

    const adminHeader = isCovered
      ? '🚀 <b>LEAD BARU DARI LINK ANDA (TERCOVER)</b>'
      : statusCover === 'Segera Hadir'
      ? '⏳ <b>WAITING LIST DARI LINK ANDA (SEGERA HADIR)</b>'
      : '📍 <b>WAITING LIST DARI LINK ANDA (BELUM TERCOVER)</b>';

    const provList = Array.isArray(record.provider_tersedia)
      ? record.provider_tersedia.map((p: Record<string, unknown>) => String(p?.nama_provider || '')).filter(Boolean)
      : [];
    const areaLabel = String(record.matched_area_names || '').trim()
      || [record.desa, record.kecamatan ? `Kec. ${record.kecamatan}` : '', record.kabupaten]
        .filter(Boolean)
        .join(', ');
    const waLink = waNorm ? `https://wa.me/${encodeURIComponent(waNorm)}` : '';
    const sharelokRaw = String(record.sharelok || '').trim();
    const coordMatch = sharelokRaw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    const mapLink = (record.latitude != null && record.longitude != null)
      ? `https://www.google.com/maps?q=${record.latitude},${record.longitude}`
      : coordMatch
      ? `https://www.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}`
      : (sharelokRaw.startsWith('http') ? sharelokRaw : '');

    const commonLines = [
      `👤 <b>Calon:</b> ${escapeHtml(record.nama_calon)}`,
      `📱 <b>WA:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(record.nomor_wa)}</a>` : escapeHtml(record.nomor_wa)}`,
      `🗺️ <b>Area Cover:</b> ${escapeHtml(areaLabel || (mapLink ? 'Sesuai Titik Peta' : '-'))}`,
    ];
    if (record.alamat_detail) {
      commonLines.push(`🏠 <b>Alamat:</b> ${escapeHtml(record.alamat_detail)}`);
    }
    if (mapLink) {
      commonLines.push(`📌 <b>Sharelok:</b> <a href="${escapeHtml(mapLink)}">Buka Peta</a>`);
    }
    commonLines.push(`📶 <b>Status Area:</b> ${escapeHtml(statusCover)}${provList.length ? ` (${escapeHtml(provList.join(', '))})` : ''}`);

    // Pesan untuk Owner
    const ownerLines = [
      ownerHeader,
      '',
      ...commonLines,
      `🧑‍💼 <b>Admin Link:</b> ${escapeHtml(adminName)}${adminWilayah ? ` (${escapeHtml(adminWilayah)})` : ''}`,
    ];
    if (duplicateAdminNames.length > 0) {
      ownerLines.push(`⚠️ <b>Lead Ganda:</b> Juga ada di ${escapeHtml(duplicateAdminNames.join(', '))} (masuk PSB lebih dulu yang berhak)`);
    }
    if (record.status_lead === 'Sudah Diambil' && record.claimed_by_admin_name) {
      ownerLines.push(`🔒 <b>Info PSB:</b> Sudah masuk Prospek PSB ${escapeHtml(record.claimed_by_admin_name)}`);
    }
    ownerLines.push(`🕒 <b>Waktu:</b> ${escapeHtml(record.waktu_wib || '-')}`);

    // Pesan khusus untuk Admin/Mitra pemilik link
    const adminLines = [
      adminHeader,
      '',
      ...commonLines,
    ];
    if (duplicateAdminNames.length > 0) {
      adminLines.push(`⚡ <b>Lead Ganda:</b> Calon ini juga cek dari link admin lain — segera follow-up &amp; input Prospek PSB lengkap lebih dulu agar menjadi milik Anda!`);
    } else if (record.status_lead === 'Sudah Diambil' && record.claimed_by_admin_name) {
      adminLines.push(`🔒 <b>Info PSB:</b> Sudah masuk Prospek PSB ${escapeHtml(record.claimed_by_admin_name)}`);
    } else {
      adminLines.push(`💡 <i>Segera hubungi calon via WA &amp; masukkan ke Prospek PSB di aplikasi.</i>`);
    }
    adminLines.push(`🕒 <b>Waktu:</b> ${escapeHtml(record.waktu_wib || '-')}`);

    const ownerChatIds = chatIdRaw.split(',').map((s) => s.trim()).filter(Boolean);
    const ownerChatSet = new Set(ownerChatIds);
    const adminChatIds = adminTelegramRaw
      .split(',')
      .map((s) => s.trim())
      .filter((id) => Boolean(id) && !ownerChatSet.has(id));

    const tasks: Promise<Record<string, unknown>>[] = [];
    const ownerMsg = ownerLines.join('\n');
    const adminMsg = adminLines.join('\n');

    for (const cid of ownerChatIds) {
      tasks.push(sendTelegramMsg(botToken, cid, ownerMsg).then((r) => ({ ...r, role: 'owner' })));
    }
    for (const cid of adminChatIds) {
      tasks.push(sendTelegramMsg(botToken, cid, adminMsg).then((r) => ({ ...r, role: 'admin_link', adminId })));
    }

    const results = await Promise.all(tasks);
    return jsonRes({ ok: true, sent: results });
  } catch (err) {
    return jsonRes({ ok: false, message: String(err) }, 500);
  }
});
