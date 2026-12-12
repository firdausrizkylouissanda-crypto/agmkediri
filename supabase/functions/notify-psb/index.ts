// Supabase Edge Function: supabase/functions/notify-psb/index.ts
// Dipicu otomatis oleh Database Webhook saat ada INSERT ke tabel `prospek_psb`.
// Mengirim notifikasi Telegram langsung ke semua akun ber-role `admin_utama`
// yang memiliki `telegram_chat_id` di tabel `user_admin`.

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

function cleanPhone62(num: unknown): string {
  let n = String(num || '').replace(/\D/g, '');
  if (n.startsWith('0')) n = '62' + n.slice(1);
  else if (n.startsWith('8')) n = '62' + n;
  return n;
}

function formatRupiah(num: unknown): string {
  return 'Rp ' + Math.round(Number(num || 0)).toLocaleString('id-ID');
}

function formatWibNow(): string {
  const wib = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const dd = String(wib.getUTCDate()).padStart(2, '0');
  const mm = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = wib.getUTCFullYear();
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mi = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi} WIB`;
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
    if (!botToken) {
      return jsonRes({ ok: false, message: 'TELEGRAM_BOT_TOKEN belum diset di Supabase Secrets.' }, 500);
    }

    const payload = await req.json();
    const record = payload?.record || payload;
    if (!record || !record.id || !record.nama_calon) {
      return jsonRes({ ok: false, message: 'Payload record prospek_psb tidak valid.' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceKey) {
      return jsonRes({ ok: false, message: 'Supabase env tidak lengkap.' }, 500);
    }

    const sb = createClient(supabaseUrl, serviceKey);

    // Ambil semua Admin Utama yang sudah mengisi telegram_chat_id
    const { data: utamaRows, error: utamaErr } = await sb
      .from('user_admin')
      .select('id, nama_lengkap, telegram_chat_id')
      .eq('role', 'admin_utama')
      .neq('telegram_chat_id', '');

    if (utamaErr) throw utamaErr;

    const targetChatIds = Array.from(
      new Set(
        (utamaRows || [])
          .flatMap((u) => String(u.telegram_chat_id || '').split(','))
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );

    if (targetChatIds.length === 0) {
      return jsonRes({
        ok: true,
        skipped: true,
        reason: 'Belum ada Admin Utama yang mengisi telegram_chat_id.',
      });
    }

    // Lookup info Mitra, Provider, dan Paket secara paralel
    const [mitraRes, provRes, pkgRes] = await Promise.all([
      record.marketing_id
        ? sb.from('user_admin').select('nama_lengkap, wilayah').eq('id', String(record.marketing_id)).maybeSingle()
        : Promise.resolve({ data: null }),
      record.provider_id
        ? sb.from('provider').select('nama_provider').eq('id', String(record.provider_id)).maybeSingle()
        : Promise.resolve({ data: null }),
      record.paket_id
        ? sb.from('paket').select('nama_paket, kecepatan, harga').eq('id', String(record.paket_id)).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const mitraName = mitraRes.data?.nama_lengkap
      ? `${mitraRes.data.nama_lengkap}${mitraRes.data.wilayah ? ` (${mitraRes.data.wilayah})` : ''}`
      : String(record.marketing_id || '-');
    const provName = String(provRes.data?.nama_provider || '-');
    const pkgLabel = pkgRes.data?.nama_paket
      ? `${pkgRes.data.nama_paket}${pkgRes.data.kecepatan && pkgRes.data.kecepatan !== '-' ? ` (${pkgRes.data.kecepatan})` : ''} - ${formatRupiah(pkgRes.data.harga)}`
      : '-';

    const wa62 = cleanPhone62(record.nomor_wa);
    const waPart = wa62
      ? `<a href="https://wa.me/${encodeURIComponent(wa62)}">${escapeHtml(record.nomor_wa || wa62)}</a>`
      : escapeHtml(record.nomor_wa || '-');

    const sharelokRaw = String(record.sharelok || '').trim();
    const coordMatch = sharelokRaw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    const mapLink = coordMatch
      ? `https://www.google.com/maps?q=${coordMatch[1]},${coordMatch[2]}`
      : (sharelokRaw.startsWith('http') ? sharelokRaw : '');

    const lines = [
      `🆕 <b>INPUT PROSPEK PSB BARU</b>`,
      ``,
      `👤 <b>Calon Pelanggan:</b> ${escapeHtml(record.nama_calon)}`,
      `📱 <b>WA:</b> ${waPart}`,
      `🏠 <b>Alamat:</b> ${escapeHtml(record.alamat || '-')}`,
    ];
    if (mapLink) {
      lines.push(`📌 <b>Sharelok:</b> <a href="${escapeHtml(mapLink)}">Buka Peta</a>`);
    }
    lines.push(
      `📶 <b>Provider:</b> ${escapeHtml(provName)}`,
      `📦 <b>Paket:</b> ${escapeHtml(pkgLabel)}`,
      `💵 <b>Biaya Pasang:</b> ${formatRupiah(record.biaya_pasang || 0)}`,
      `📌 <b>Status PSB:</b> <code>${escapeHtml(record.status_psb || 'Prospek')}</code>`,
      `🧑‍💼 <b>Mitra / Penginput:</b> ${escapeHtml(mitraName)}`,
    );
    if (record.catatan) {
      lines.push(`📝 <b>Catatan:</b> ${escapeHtml(record.catatan)}`);
    }
    lines.push(`🕒 <b>Waktu:</b> ${escapeHtml(formatWibNow())}`);

    const messageHtml = lines.join('\n');

    const results = await Promise.all(
      targetChatIds.map(async (chatId) => {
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
        const tgData = await tgRes.json().catch(() => ({}));
        return { chatId, ok: Boolean(tgData?.ok), description: tgData?.description || null };
      }),
    );

    return jsonRes({ ok: true, sent: results });
  } catch (err) {
    return jsonRes({ ok: false, message: String(err) }, 500);
  }
});
