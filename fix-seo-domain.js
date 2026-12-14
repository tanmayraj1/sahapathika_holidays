/*
 * SEO + FormSubmit tidy-up for https://sahapathika.com
 *   node fix-seo-domain.js          → apply
 *   node fix-seo-domain.js --check  → report only
 *
 * 1. Share images: absolute https://sahapathika.com/… URLs with their real dimensions.
 * 2. FormSubmit: every submission carries _url = the sahapathika.com page it came from,
 *    so the notification email shows the real page (also on the no-JS footer form).
 * 3. Legal placeholder pages: lang, canonical, description and noindex until real text exists.
 * 4. sitemap.xml: lastmod refreshed for the pages that changed.
 * Safe to re-run: each step skips work that is already done.
 */
const fs = require('fs');

const CHECK = process.argv.includes('--check');
const B = 'https://sahapathika.com/';
const TODAY = '2026-12-14';
const URL_EXPR = "'https://sahapathika.com' + location.pathname + location.search";

const out = [];
let failed = 0;
function save(f, before, after, what) {
  if (before === after) { out.push('same   ' + f + (what ? '  (' + what + ')' : '')); return; }
  out.push((CHECK ? 'would  ' : 'fixed  ') + f + '  (' + what + ')');
  if (!CHECK) fs.writeFileSync(f, after);
}
function fail(f, why) { failed++; out.push('FAIL   ' + f + '  → ' + why); }

const live = fs.readdirSync('.').filter(f => /^(index|packages|about|contact|package-[a-z0-9-]+)\.html$/.test(f));

/* 1. relative share images → absolute, with real size */
const IMG = {
  'package-ayurveda.html': { src: 'packages_cards/kerala_poovar.jpg', w: 1200, h: 900 },
  'package-enchanting-captivating-kerala.html': { src: 'packages_cards/kerala_kathakali.jpg', w: 1200, h: 799 }
};

for (const f of live) {
  const before = fs.readFileSync(f, 'utf8');
  let s = before;
  const did = [];

  const img = IMG[f];
  if (img) {
    const rel = '"' + img.src + '"';
    if (s.includes('<meta property="og:image" content=' + rel)) {
      s = s.replace('<meta property="og:image" content=' + rel, '<meta property="og:image" content="' + B + img.src + '"');
      s = s.replace('<meta name="twitter:image" content=' + rel, '<meta name="twitter:image" content="' + B + img.src + '"');
      s = s.replace('<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">',
        '<meta property="og:image:width" content="' + img.w + '">\n<meta property="og:image:height" content="' + img.h + '">');
      did.push('share image');
    }
  }

  /* 2. Footer newsletter was handled twice (an old handler from the first commit plus the
        newer "website footer" one), so every sign-up sent two emails. Drop the old one. */
  const OLD = "_subject: 'New Footer Newsletter Subscription'";
  const oi = s.indexOf(OLD);
  if (oi > 0) {
    const st = s.lastIndexOf('<script', oi), en = s.indexOf('</script>', oi) + '</script>'.length;
    const blk = s.slice(st, en);
    if (!/^<script>\s*document\.body\.addEventListener\('submit'/.test(blk) || blk.length > 2600) fail(f, 'old footer handler looks different — left alone');
    else { s = s.slice(0, st) + s.slice(en).replace(/^\r?\n/, ''); did.push('removed duplicate footer handler'); }
  }

  /* 2a. FormSubmit AJAX calls: add _url */
  let i = 0, n = 0, added = 0;
  while ((i = s.indexOf('formsubmit.co/ajax/', i + 1)) > 0) {
    n++;
    const j = s.indexOf('JSON.stringify({', i);
    if (j < 0 || j - i > 400) { fail(f, 'FormSubmit call #' + n + ' has no JSON body nearby'); break; }
    const k = j + 'JSON.stringify({'.length;
    const end = s.indexOf('})', k);
    if (s.slice(k, end).includes('_url:')) continue;
    s = s.slice(0, k) + ' _url: ' + URL_EXPR + ',' + s.slice(k);
    added++;
  }
  if (n !== 3) fail(f, 'expected 3 FormSubmit calls, found ' + n);
  if (added) did.push('FormSubmit _url x' + added);

  /* 2b. no-JS footer form: _url next to _next */
  const page = f === 'index.html' ? B : B + f;
  const next = '<input type="hidden" name="_next" value="https://sahapathika.com/">';
  if (s.includes(next) && !s.includes('name="_url"')) {
    s = s.replace(next, next + '\n            <input type="hidden" name="_url" value="' + page + '">');
    did.push('footer form _url');
  } else if (!s.includes(next)) fail(f, 'footer form _next not found');

  save(f, before, s, did.join(', ') || 'nothing to do');
}

/* 3. legal placeholder pages */
const LEGAL = {
  'privacy.html': 'Privacy notice for Sahapathika Holidays.',
  'terms.html': 'Terms and policies for Sahapathika Holidays.',
  'cookies.html': 'Cookie notice for Sahapathika Holidays.'
};
for (const f of Object.keys(LEGAL)) {
  const before = fs.readFileSync(f, 'utf8');
  let s = before;
  if (s.includes('<link rel="canonical"')) { save(f, before, s); continue; }
  s = s.replace(/<html>/, '<html lang="en">');
  const anchor = '<meta name="viewport" content="width=device-width, initial-scale=1">';
  if (!s.includes(anchor)) { fail(f, 'viewport meta not found'); continue; }
  s = s.replace(anchor, anchor +
    '\n<meta name="description" content="' + LEGAL[f] + '">' +
    '\n<!-- placeholder text: remove noindex once the real notice is published -->' +
    '\n<meta name="robots" content="noindex, follow">' +
    '\n<link rel="canonical" href="' + B + f + '">' +
    '\n<link rel="icon" type="image/svg+xml" href="Site-logo1.svg">');
  save(f, before, s, 'lang, description, canonical, noindex');
}

/* 3b. breadcrumb JSON-LD on the top-level pages that lack it */
const CRUMB = { 'packages.html': 'Tour Packages', 'about.html': 'About Us', 'contact.html': 'Contact Us' };
for (const f of Object.keys(CRUMB)) {
  const before = fs.readFileSync(f, 'utf8');
  if (before.includes('"BreadcrumbList"')) { save(f, before, before); continue; }
  const ld = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: B },
    { '@type': 'ListItem', position: 2, name: CRUMB[f], item: B + f }
  ] };
  const at = before.indexOf('</head>');
  if (at < 0) { fail(f, 'no </head>'); continue; }
  const s = before.slice(0, at) + '<script type="application/ld+json">' + JSON.stringify(ld) + '</script>\n' + before.slice(at);
  save(f, before, s, 'breadcrumb JSON-LD');
}

/* 4. sitemap lastmod */
{
  const f = 'sitemap.xml';
  const before = fs.readFileSync(f, 'utf8');
  const s = before.replace(/<lastmod>[^<]*<\/lastmod>/g, '<lastmod>' + TODAY + '</lastmod>');
  const locs = (s.match(/<loc>[^<]*<\/loc>/g) || []);
  const bad = locs.filter(l => !l.startsWith('<loc>' + B));
  const missing = live.filter(p => !s.includes('<loc>' + (p === 'index.html' ? B : B + p) + '</loc>'));
  if (bad.length) fail(f, 'non-sahapathika.com URLs: ' + bad.join(' '));
  if (missing.length) fail(f, 'live pages missing: ' + missing.join(' '));
  save(f, before, s, 'lastmod → ' + TODAY + ' for ' + locs.length + ' URLs');
}

console.log(out.join('\n'));
console.log('\n' + (failed ? failed + ' problem(s) — nothing is wrong to write over, but check above' : 'all checks passed'));
if (failed) process.exit(1);
