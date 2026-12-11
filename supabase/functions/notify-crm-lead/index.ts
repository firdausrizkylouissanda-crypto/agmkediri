// Supabase Edge Function: supabase/functions/notify-crm-lead/index.ts
// Dipicu otomatis oleh Supabase Database Webhook saat ada INSERT ke tabel `crm_leads`.
//
// Deploy:
//   supabase functions deploy notify-crm-lead --no-verify-jwt
//
// Memakai Secrets yang sama dengan notify-superadmin:
//   TELEGRAM_BOT_TOKEN & TELEGRAM_CHAT_ID (opsional WEBHOOK_SECRET)
//
// Webhook di Supabase Dashboard -> Database -> Webhooks:
//   Table: public.crm_leads | Events: INSERT | URL: .../functions/v1/notify-crm-lead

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
    const chatIdRaw = Deno.env.get('TELEGRAM_CHAT_ID');
    if (!botToken || !chatIdRaw) {
      return jsonRes({
        ok: false,
        message: 'TELEGRAM_BOT_TOKEN atau TELEGRAM_CHAT_ID belum diset di Supabase Secrets.',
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
    let duplicateAdminNames: string[] = [];

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (supabaseUrl && serviceKey) {
      const sb = createClient(supabaseUrl, serviceKey);
      if (adminId) {
        const { data: adm } = await sb
          .from('user_admin')
          .select('nama_lengkap, wilayah')
          .eq('id', adminId)
          .maybeSingle();
        if (adm) {
          adminName = String(adm.nama_lengkap || adminName);
          adminWilayah = String(adm.wilayah || '');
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
    const header = isCovered
      ? '🚀 <b>LEAD BARU CEK JANGKAUAN (TERCOVER)</b>'
      : statusCover === 'Segera Hadir'
      ? '⏳ <b>WAITING LIST JANGKAUAN (SEGERA HADIR)</b>'
      : '📍 <b>WAITING LIST (AREA BELUM TERCOVER)</b>';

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

    const lines = [
      header,
      '',
      `👤 <b>Calon:</b> ${escapeHtml(record.nama_calon)}`,
      `📱 <b>WA:</b> ${waLink ? `<a href="${waLink}">${escapeHtml(record.nomor_wa)}</a>` : escapeHtml(record.nomor_wa)}`,
      `🗺️ <b>Area Cover:</b> ${escapeHtml(areaLabel || (mapLink ? 'Sesuai Titik Peta' : '-'))}`,
    ];
    if (record.alamat_detail) {
      lines.push(`🏠 <b>Alamat:</b> ${escapeHtml(record.alamat_detail)}`);
    }
    if (mapLink) {
      lines.push(`📌 <b>Sharelok:</b> <a href="${escapeHtml(mapLink)}">Buka Peta</a>`);
    }
    lines.push(`📶 <b>Status Area:</b> ${escapeHtml(statusCover)}${provList.length ? ` (${escapeHtml(provList.join(', '))})` : ''}`);
    lines.push(`🧑‍💼 <b>Admin Link:</b> ${escapeHtml(adminName)}${adminWilayah ? ` (${escapeHtml(adminWilayah)})` : ''}`);
    if (duplicateAdminNames.length > 0) {
      lines.push(`⚠️ <b>Lead Ganda:</b> Juga ada di ${escapeHtml(duplicateAdminNames.join(', '))} (masuk PSB lebih dulu yang berhak)`);
    }
    if (record.status_lead === 'Sudah Diambil' && record.claimed_by_admin_name) {
      lines.push(`🔒 <b>Info PSB:</b> Sudah masuk Prospek PSB ${escapeHtml(record.claimed_by_admin_name)}`);
    }
    lines.push(`🕒 <b>Waktu:</b> ${escapeHtml(record.waktu_wib || '-')}`);

    const messageHtml = lines.join('\n');
    const chatIds = chatIdRaw.split(',').map((s) => s.trim()).filter(Boolean);

    const results = await Promise.all(
      chatIds.map(async (chatId) => {
        const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: messageHtml,
            parse_mode: 'HTML',
            disable_web_page_preview: true,
          }),
        });
        const tgData = await tgRes.json();
        return { chatId, ok: Boolean(tgData?.ok), description: tgData?.description || null };
      })
    );

    return jsonRes({ ok: true, sent: results });
  } catch (err) {
    return jsonRes({ ok: false, message: String(err) }, 500);
  }
});
