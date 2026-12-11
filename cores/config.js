// Simpan sebagai: cores/config.js
const SUPABASE_URL = 'https://evmxrqkbcrxbhvthkgdd.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_yEXwA0J7e3PnrudQWuCFVQ_S2sQi22T';

let _agmSessionToken = null;

function setSupabaseSessionToken(token) {
    _agmSessionToken = token || null;
}

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false
    },
    global: {
        fetch: (url, options = {}) => {
            const headers = new Headers(options.headers || {});
            if (_agmSessionToken) {
                headers.set('x-agm-token', _agmSessionToken);
            }
            return fetch(url, { ...options, headers });
        }
    }
});