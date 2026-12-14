/*
 * Adds the login-only wishlist to every live app page.
 *   node add-wishlist.js          → patch files
 *   node add-wishlist.js --check  → report only, write nothing
 *
 * Every page carries its own copy of the site template, so the same small markup is
 * inserted into each one. All behaviour lives in wishlist.js. Each insert is anchored on
 * exact existing markup and the script stops loudly if an anchor is missing.
 */
const fs = require('fs');

const CHECK = process.argv.includes('--check');
const MARK = '<script src="./wishlist.js" defer></script>';

// Live pages only: debug.html and old_packages.html are unused leftovers.
const files = fs.readdirSync('.').filter(f =>
  /^(index|packages|about|contact|package-[a-z0-9-]+)\.html$/.test(f));

const HEART_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.7 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.7 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4Z"/></svg>';

const CARD_HEART = '<button type="button" class="sh-wish" aria-pressed="false" aria-label="Save to wishlist" ' +
  'data-wish-href="{{ p.href }}" data-wish-title="{{ p.title }}" data-wish-photo="{{ p.photo }}" ' +
  'data-wish-dur="{{ p.dur }}" data-wish-region="{{ p.region }}">' + HEART_SVG + '</button>';

const DETAIL_ATTRS = 'data-wish-self="1" data-wish-title="{{ detail.title }}" data-wish-photo="{{ detail.photo }}" ' +
  'data-wish-dur="{{ dx.durShort }}" data-wish-region="{{ detail.region }}"';
const BOOK_HEART = '<button type="button" class="sh-wish sh-wish--wide" aria-pressed="false" aria-label="Save to wishlist" ' +
  DETAIL_ATTRS + '>' + HEART_SVG +
  '<span class="sh-wish-off">Save to wishlist</span><span class="sh-wish-on">Saved to your wishlist</span></button>';
const BAR_HEART = '<button type="button" class="sh-wish sh-wish--bar" aria-pressed="false" aria-label="Save to wishlist" ' +
  DETAIL_ATTRS + '>' + HEART_SVG + '</button>';

const SCRIPTS = '<script src="./support.js"></script>\n' +
  '<script src="./vendor/supabase.js" defer></script>\n' +
  '<script src="./auth-config.js" defer></script>\n' + MARK;

function count(s, sub) { return s.split(sub).length - 1; }

let failed = 0, patched = 0, skipped = 0;
for (const f of files) {
  let s = fs.readFileSync(f, 'utf8');
  if (s.includes(MARK)) { skipped++; console.log('skip  ', f, '(already patched)'); continue; }
  const errs = [];
  const did = [];

  // 1. Scripts, right after support.js
  const sup = '<script src="./support.js"></script>';
  if (count(s, sup) !== 1) errs.push('support.js tag x' + count(s, sup));
  else { s = s.replace(sup, SCRIPTS); did.push('scripts'); }

  // 2. Header account slot, just before the "Plan My Trip" link
  const planAt = s.indexOf('class="sh-plan-btn"');
  const linkAt = planAt > 0 ? s.lastIndexOf('<a href="contact.html"', planAt) : -1;
  if (count(s, 'class="sh-plan-btn"') !== 1 || linkAt < 0 || planAt - linkAt > 900) errs.push('header plan button');
  else { s = s.slice(0, linkAt) + '<div id="sh-account"></div> ' + s.slice(linkAt); did.push('header'); }

  // 3. Package cards: home picks/themes (hx-card) and packages grid (px-card)
  const HX = '<article class="hx-card" style="--i:{{ $index }}">';
  const PX = '<article class="px-card" style="--i:{{ p.i }}">';
  const nHx = count(s, HX), nPx = count(s, PX);
  if (nPx !== 1) errs.push('px-card x' + nPx);
  s = s.split(HX).join(HX + ' ' + CARD_HEART);
  s = s.split(PX).join(PX + ' ' + CARD_HEART);
  did.push('cards hx:' + nHx + ' px:' + nPx);

  // 4. Detail page: booking card + mobile quick-booking bar
  const band = /(<div class="dx-book-dur">\{\{ dx\.durShort \}\}<\/div>\s*<\/div>\s*<\/div>)/;
  if (!band.test(s)) errs.push('dx-book band');
  else { s = s.replace(band, '$1 ' + BOOK_HEART); did.push('book'); }
  const WA = '<a class="dx-mbar-wa"';
  if (count(s, WA) !== 1) errs.push('dx-mbar-wa x' + count(s, WA));
  else { s = s.replace(WA, BAR_HEART + ' ' + WA); did.push('bar'); }

  if (errs.length) { failed++; console.log('FAIL  ', f, '→', errs.join(', ')); continue; }
  patched++;
  console.log((CHECK ? 'ok    ' : 'patch ') + f.padEnd(62) + did.join(' · '));
  if (!CHECK) fs.writeFileSync(f, s);
}

console.log(`\n${files.length} pages: ${patched} ${CHECK ? 'would patch' : 'patched'}, ${skipped} already done, ${failed} failed`);
if (failed) process.exit(1);
