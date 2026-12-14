/*
 * Deploy-time config: writes auth-config.js from Vercel environment variables.
 *   SUPABASE_URL       e.g. https://abcdefghijkl.supabase.co
 *   SUPABASE_ANON_KEY  anon / publishable key (public; NEVER the service_role key)
 *
 * Runs as `npm run build` (Vercel runs it automatically on deploy).
 * If the variables are not set, auth-config.js is left exactly as committed,
 * so values pasted straight into that file keep working too.
 */
const fs = require('fs');

const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const key = (process.env.SUPABASE_ANON_KEY || '').trim();

if (!url && !key) {
  console.log('[build-config] SUPABASE_URL / SUPABASE_ANON_KEY not set — keeping auth-config.js as committed.');
  process.exit(0);
}
if (!url || !key) {
  console.error('[build-config] Set BOTH SUPABASE_URL and SUPABASE_ANON_KEY.');
  process.exit(1);
}
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) {
  console.error('[build-config] SUPABASE_URL should look like https://<project-ref>.supabase.co');
  process.exit(1);
}
if (/service_role|sb_secret_/i.test(key) || (() => {
  try { return JSON.parse(Buffer.from(key.split('.')[1], 'base64').toString()).role === 'service_role'; } catch (e) { return false; }
})()) {
  console.error('[build-config] That is a SECRET service_role key. Use the anon / publishable key instead.');
  process.exit(1);
}

fs.writeFileSync('auth-config.js',
  '/* Generated at deploy time by build-config.js from Vercel environment variables. */\n' +
  'window.SH_SUPABASE = ' + JSON.stringify({ url, anonKey: key }, null, 2) + ';\n');
console.log('[build-config] Wrote auth-config.js for ' + url);
