// Supabase Edge Function: supabase/functions/notify-superadmin/index.ts
// Dipicu otomatis oleh Supabase Database Webhook saat ada INSERT ke tabel `riwayat`.
//
// Deploy:
//   supabase functions deploy notify-superadmin --no-verify-jwt
//
// Secrets yang dibutuhkan:
//   supabase secrets set TELEGRAM_BOT_TOKEN=123456:ABC-DEF...
//   supabase secrets set TELEGRAM_CHAT_ID=123456789
//   (Opsional, pisahkan koma jika lebih dari 1 penerima: 123456789,987654321)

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
    // Opsional: validasi secret header jika WEBHOOK_SECRET diset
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
    // Payload Database Webhook Supabase membungkus baris baru di `record`
    const record = payload?.record || payload;
    if (!record || !record.jenis_aksi) {
      return jsonRes({ ok: false, message: 'Payload record riwayat tidak valid.' }, 400);
    }

    const adminId = record.admin_id ? String(record.admin_id) : null;
    let actorRole = '';
    let actorName = String(record.nama_admin || 'System');
    let actorWilayah = '';

    // Cek role pelaku di tabel user_admin (memakai env bawaan Supabase Edge Function)
    if (adminId) {
      const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      if (supabaseUrl && serviceKey) {
        const sb = createClient(supabaseUrl, serviceKey);
        const { data: adm } = await sb
          .from('user_admin')
          .select('role, nama_lengkap, wilayah')
          .eq('id', adminId)
          .maybeSingle();

        if (adm) {
          actorRole = String(adm.role || '').toLowerCase();
          actorName = String(adm.nama_lengkap || actorName);
          actorWilayah = String(adm.wilayah || '');
        }
      }
    }

    // Lewati notifikasi jika dilakukan oleh superadmin
    if (actorRole === 'superadmin') {
      return jsonRes({ ok: true, skipped: true, reason: 'Aksi oleh superadmin' });
    }

    const roleLabel = actorRole
      ? actorRole.replace('_', ' ').toUpperCase()
      : 'NON-SUPERADMIN';
    const wilayahPart = actorWilayah ? ` (${escapeHtml(actorWilayah)})` : '';

    const messageHtml = [
      `🔔 <b>AKTIVITAS ${escapeHtml(roleLabel)}</b>`,
      ``,
      `👤 <b>Pelaku:</b> ${escapeHtml(actorName)}${wilayahPart}`,
      `⚡ <b>Aksi:</b> <code>${escapeHtml(record.jenis_aksi)}</code>`,
      `🗂️ <b>Tabel:</b> ${escapeHtml(record.tabel || '-')}`,
      `📝 <b>Detail:</b> ${escapeHtml(record.keterangan || '-')}`,
      `🕒 <b>Waktu:</b> ${escapeHtml(record.waktu_wib || '-')}`,
    ].join('\n');

    const chatIds = chatIdRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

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
