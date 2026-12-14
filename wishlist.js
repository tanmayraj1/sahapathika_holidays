/*
 * Sahapathika Holidays — login-only package wishlist.
 *
 * Loaded on every app page after vendor/supabase.js + auth-config.js.
 * Framework-free and event-delegated, so it survives the page component's re-renders.
 *
 *  - Heart buttons:   <button class="sh-wish" data-wish-href="package-<slug>.html" data-wish-title=… >
 *                     (data-wish-self = "the package this page is about")
 *  - Header slot:     <div id="sh-account"></div>  → "Sign in" or ♡ count + account menu
 *  - Mobile menu:     rows appended to #sh-mobile-panel .sh-mob-links (built by motion.js)
 *  - Drawer:          slide-over list of saved packages; open with ♡ in header or #wishlist
 *
 * Guests who tap a heart are sent to login.html?next=<this page>&wish=<slug>…; the login
 * page saves that package after sign-in and returns them here.
 */
(function () {
  'use strict';
  if (window.SHWish) return;

  var CFG = window.SH_SUPABASE || {};
  var sb = null;
  if (CFG.url && CFG.anonKey && window.supabase && window.supabase.createClient) {
    sb = window.supabase.createClient(CFG.url, CFG.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' }
    });
  }

  var WA = '919072769547';
  var user = null;
  var items = [];            // [{slug,title,photo,duration,region,created_at}]
  var authKnown = !sb;       // without config we already know: nobody is signed in
  var busy = {};             // slug -> true while a write is in flight
  var listeners = [];

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function slugFromHref(h) {
    var m = /package-([a-z0-9-]+)\.html/i.exec(h || '');
    return m ? m[1].toLowerCase() : '';
  }
  function has(slug) { for (var i = 0; i < items.length; i++) if (items[i].slug === slug) return true; return false; }
  function emit() { listeners.forEach(function (f) { try { f(user, items); } catch (e) {} }); schedule(); }
  function here() { return (location.pathname.split('/').pop() || 'index.html') + location.search; }
  function reduced() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; }

  function infoFromButton(btn) {
    var slug = btn.getAttribute('data-wish') || slugFromHref(btn.getAttribute('data-wish-href'));
    if (!slug && btn.hasAttribute('data-wish-self')) slug = slugFromHref(location.pathname);
    return {
      slug: slug,
      title: (btn.getAttribute('data-wish-title') || '').trim(),
      photo: btn.getAttribute('data-wish-photo') || '',
      duration: (btn.getAttribute('data-wish-dur') || '').trim(),
      region: (btn.getAttribute('data-wish-region') || '').trim()
    };
  }

  function loginUrl(info, extraHash) {
    var q = 'next=' + encodeURIComponent(here() + (extraHash || ''));
    if (info && info.slug) {
      q += '&wish=' + encodeURIComponent(info.slug);
      ['title', 'photo', 'duration', 'region'].forEach(function (k) {
        if (info[k]) q += '&' + k.charAt(0) + '=' + encodeURIComponent(info[k].slice(0, 160));
      });
    }
    return 'login.html?' + q;
  }
  function goLogin(info, extraHash) { location.href = loginUrl(info, extraHash); }

  /* ---------- data ---------- */
  function load() {
    if (!sb || !user) { items = []; emit(); return Promise.resolve(); }
    return sb.from('wishlist')
      .select('slug,title,photo,duration,region,created_at')
      .order('created_at', { ascending: false })
      .then(function (r) {
        if (r.error) { console.warn('[wishlist] load failed', r.error.message); return; }
        items = r.data || [];
        emit();
      });
  }

  function toggle(info, opts) {
    opts = opts || {};
    if (!info || !info.slug) return;
    if (!user) { goLogin(info); return; }
    if (busy[info.slug]) return;
    busy[info.slug] = true;
    var wasOn = has(info.slug);
    var before = items.slice();
    if (wasOn) items = items.filter(function (x) { return x.slug !== info.slug; });
    else items = [Object.assign({ created_at: new Date().toISOString() }, info)].concat(items);
    emit();
    var req = wasOn
      ? sb.from('wishlist').delete().eq('slug', info.slug)
      : sb.from('wishlist').upsert({ slug: info.slug, title: info.title || null, photo: info.photo || null,
          duration: info.duration || null, region: info.region || null }, { onConflict: 'user_id,slug' });
    req.then(function (r) {
      busy[info.slug] = false;
      if (r.error) {
        items = before; emit();
        toast('Couldn’t update your wishlist. Please try again.');
        return;
      }
      if (!opts.silent) {
        if (wasOn) toast('Removed from your wishlist');
        else toast('Saved to your wishlist', { label: 'View', act: openDrawer });
      }
    }, function () { busy[info.slug] = false; items = before; emit(); toast('You seem to be offline. Please try again.'); });
  }

  function signOut() {
    if (!sb) return;
    sb.auth.signOut().then(function () { toast('You’re signed out'); });
  }

  /* ---------- auth ---------- */
  if (sb) {
    sb.auth.onAuthStateChange(function (evt, session) {
      var next = session ? session.user : null;
      var changed = (next && next.id) !== (user && user.id);
      user = next;
      authKnown = true;
      // Never call Supabase synchronously inside this callback (it can deadlock the auth lock).
      setTimeout(function () {
        if (changed || evt === 'INITIAL_SESSION') load().then(maybeOpenFromHash);
        else emit();
      }, 0);
    });
  } else {
    setTimeout(function () { emit(); maybeOpenFromHash(); }, 0);
  }

  function maybeOpenFromHash() {
    if (location.hash !== '#wishlist') return;
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) {}
    openDrawer();
  }

  /* ---------- styles ---------- */
  var css = [
    '.sh-wish{position:absolute;top:12px;right:12px;z-index:4;width:44px;height:44px;border-radius:999px;border:0;padding:0;display:grid;place-items:center;cursor:pointer;background:rgba(250,246,239,.95);color:#16211D;box-shadow:0 8px 20px -10px rgba(22,33,29,.5);transition:transform .25s cubic-bezier(.2,.7,.3,1),background .2s,color .2s;-webkit-tap-highlight-color:transparent}',
    '.sh-wish:hover{transform:scale(1.08)}',
    '.sh-wish:focus-visible,.sh-acc button:focus-visible,.sh-wl button:focus-visible,.sh-wl a:focus-visible{outline:3px solid rgba(229,72,61,.55);outline-offset:2px}',
    '.sh-wish svg{width:21px;height:21px;display:block}',
    '.sh-wish svg path{fill:none;stroke:currentColor;stroke-width:1.9;stroke-linejoin:round;transition:fill .2s,stroke .2s}',
    '.sh-wish[aria-pressed="true"]{color:#E5483D}',
    '.sh-wish[aria-pressed="true"] svg path{fill:#E5483D;stroke:#E5483D}',
    '.sh-wish.sh-pop svg{animation:shWishPop .45s cubic-bezier(.2,.7,.3,1.4)}',
    '@keyframes shWishPop{0%{transform:scale(1)}40%{transform:scale(1.35)}100%{transform:scale(1)}}',
    /* packages page: the yatra badge sits top-right too — move it below the heart */
    '.px-card{position:relative}.px-card .px-yatra{top:64px}',
    /* detail booking card: full-width save button */
    '.sh-wish--wide{position:static;width:100%;height:auto;min-height:46px;margin:14px 0 0;display:flex;gap:9px;align-items:center;justify-content:center;border-radius:999px;background:#fff;border:1.5px solid rgba(22,33,29,.14);box-shadow:none;font:700 14px/1 "Plus Jakarta Sans",sans-serif;color:#16211D}',
    '.sh-wish--wide:hover{transform:none;border-color:#E5483D;color:#C4362C}',
    '.sh-wish--wide[aria-pressed="true"]{background:#FDE8E4;border-color:#E5483D;color:#C4362C}',
    '.sh-wish--wide .sh-wish-on{display:none}.sh-wish--wide[aria-pressed="true"] .sh-wish-on{display:inline}.sh-wish--wide[aria-pressed="true"] .sh-wish-off{display:none}',
    /* detail mobile bar */
    '.sh-wish--bar{position:static;flex:0 0 auto;width:46px;height:46px;border-radius:14px;background:#FAF6EF;border:1.5px solid rgba(22,33,29,.12);box-shadow:none}',
    '.sh-wish--bar:hover{transform:none}',

    /* header account control */
    '.sh-acc{display:flex;align-items:center;gap:8px;flex:0 0 auto;position:relative}',
    '.sh-acc-btn{height:42px;min-width:42px;border-radius:999px;border:1.5px solid rgba(22,33,29,.14);background:transparent;color:#16211D;display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:0 15px;font:700 13.5px/1 "Plus Jakarta Sans",sans-serif;cursor:pointer;position:relative;transition:border-color .2s,color .2s,background .2s}',
    '.sh-acc-btn:hover{border-color:#E5483D;color:#C4362C}',
    '.sh-acc-btn svg{width:19px;height:19px;flex:0 0 auto}',
    '.sh-acc-icon{padding:0;width:42px}',
    '.sh-acc-badge{position:absolute;top:-5px;right:-5px;min-width:19px;height:19px;padding:0 5px;border-radius:99px;background:#E5483D;color:#fff;font:800 10.5px/19px "Plus Jakarta Sans",sans-serif;text-align:center;box-shadow:0 0 0 2px #FBF7EE}',
    '.sh-acc-avatar{padding:0;width:42px;background:#16211D;border-color:#16211D;color:#FAF6EF;font:600 16px/1 "Fraunces",serif}',
    '.sh-acc-avatar:hover{background:#3A4A44;color:#fff;border-color:#3A4A44}',
    '.sh-acc-menu{position:absolute;right:0;top:calc(100% + 10px);min-width:236px;background:#fff;border-radius:18px;padding:8px;box-shadow:0 28px 54px -20px rgba(22,33,29,.34);border:1px solid rgba(22,33,29,.07);z-index:70;animation:shRise .22s cubic-bezier(.2,.7,.3,1)}',
    '.sh-acc-menu[hidden]{display:none}',
    '.sh-acc-who{padding:10px 12px 12px;border-bottom:1px solid rgba(22,33,29,.08);margin-bottom:6px}',
    '.sh-acc-who small{display:block;font:800 10px/1.4 "Plus Jakarta Sans",sans-serif;letter-spacing:.2em;color:#B5822A;text-transform:uppercase}',
    '.sh-acc-who span{display:block;font:600 13.5px/1.4 "Plus Jakarta Sans",sans-serif;color:#1B1A17;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:210px}',
    '.sh-acc-item{display:flex;width:100%;align-items:center;gap:10px;padding:11px 12px;border:0;background:none;border-radius:12px;font:600 14px/1 "Plus Jakarta Sans",sans-serif;color:#1B1A17;cursor:pointer;text-align:left}',
    '.sh-acc-item:hover{background:#FDE8E4;color:#C4362C}',
    '.sh-acc-item svg{width:18px;height:18px}',
    '@media (max-width:560px){.sh-acc-signin span{display:none}.sh-acc-signin{padding:0;width:42px}}',
    /* phones: header socials are repeated in the mobile menu + footer; make room for the account button */
    '@media (max-width:520px){header .sx-hsoc{display:none!important}}',

    /* mobile menu rows */
    '.sh-mob-acc .sh-mob-link{display:flex;align-items:center;gap:10px}',
    '.sh-mob-acc .sh-mob-count{margin-left:auto;background:#E5483D;color:#fff;font-size:11px;font-weight:800;border-radius:99px;padding:3px 9px}',

    /* drawer */
    '.sh-wl{position:fixed;inset:0;z-index:120}',
    '.sh-wl[hidden]{display:none}',
    '.sh-wl-back{position:absolute;inset:0;background:rgba(22,33,29,.45);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);animation:shFade .25s both}',
    '.sh-wl-panel{position:absolute;top:0;right:0;bottom:0;width:min(440px,100%);background:#FAF6EF;display:flex;flex-direction:column;box-shadow:-20px 0 60px -20px rgba(22,33,29,.45);animation:shSlide .38s cubic-bezier(.22,1,.36,1) both;outline:none}',
    '.sh-wl-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:26px 24px 18px;border-bottom:1px solid rgba(22,33,29,.08)}',
    '.sh-wl-head small{display:block;font:800 11px/1.4 "Plus Jakarta Sans",sans-serif;letter-spacing:.24em;color:#B5822A;text-transform:uppercase;margin-bottom:6px}',
    '.sh-wl-head h2{margin:0;font:400 30px/1.1 "Fraunces",serif;letter-spacing:-.02em;color:#1B1A17}',
    '.sh-wl-head h2 em{font-style:italic;color:#E5483D}',
    '.sh-wl-x{width:42px;height:42px;flex:0 0 auto;border-radius:999px;border:1.5px solid rgba(22,33,29,.14);background:#fff;display:grid;place-items:center;cursor:pointer;color:#16211D}',
    '.sh-wl-x:hover{border-color:#E5483D;color:#C4362C}',
    '.sh-wl-list{flex:1;overflow:auto;padding:18px 24px;display:grid;gap:14px;align-content:start;overscroll-behavior:contain}',
    '.sh-wl-item{display:grid;grid-template-columns:96px 1fr auto;gap:14px;align-items:center;background:#fff;border-radius:18px;padding:10px;box-shadow:0 12px 32px -18px rgba(22,33,29,.25);animation:shRise .35s cubic-bezier(.2,.7,.3,1) both}',
    '.sh-wl-item img{width:96px;height:78px;object-fit:cover;border-radius:12px;display:block;background:#F3EDE2}',
    '.sh-wl-item b{display:block;font:500 16.5px/1.25 "Fraunces",serif;color:#1B1A17}',
    '.sh-wl-item small{display:block;margin-top:4px;font:600 12px/1.4 "Plus Jakarta Sans",sans-serif;color:#6B655C}',
    '.sh-wl-item a.sh-wl-go{display:inline-block;margin-top:7px;font:700 12.5px/1 "Plus Jakarta Sans",sans-serif;color:#C4362C;text-decoration:none}',
    '.sh-wl-item a.sh-wl-go:hover{text-decoration:underline}',
    '.sh-wl-rm{width:38px;height:38px;border-radius:999px;border:0;background:#FAF6EF;color:#6B655C;display:grid;place-items:center;cursor:pointer;align-self:start}',
    '.sh-wl-rm:hover{background:#FDE8E4;color:#C4362C}',
    '.sh-wl-empty{text-align:center;padding:48px 12px;color:#3A4A44}',
    '.sh-wl-empty svg{width:64px;height:64px;color:#E5483D;margin-bottom:14px}',
    '.sh-wl-empty b{display:block;font:400 22px/1.3 "Fraunces",serif;color:#1B1A17;margin-bottom:8px}',
    '.sh-wl-empty p{margin:0 auto 20px;max-width:290px;font:500 14.5px/1.7 "Plus Jakarta Sans",sans-serif}',
    '.sh-wl-cta{display:inline-flex;align-items:center;justify-content:center;gap:8px;border-radius:999px;padding:14px 22px;font:700 14px/1 "Plus Jakarta Sans",sans-serif;text-decoration:none;cursor:pointer;border:0}',
    '.sh-wl-cta--coral{background:#E5483D;color:#fff}.sh-wl-cta--coral:hover{background:#C4362C}',
    '.sh-wl-foot{padding:18px 24px calc(18px + env(safe-area-inset-bottom,0px));background:#DCEEE7;display:grid;gap:10px}',
    '.sh-wl-foot p{margin:0;font:600 13px/1.5 "Plus Jakarta Sans",sans-serif;color:#2F7A63}',
    '.sh-wl-cta--wa{background:#1FAF55;color:#fff;width:100%}.sh-wl-cta--wa:hover{background:#178f45}',
    '.sh-wl-loading{padding:40px 0;text-align:center;font:600 14px/1 "Plus Jakarta Sans",sans-serif;color:#6B655C}',

    /* toast */
    '.sh-toast{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:130;display:flex;align-items:center;gap:14px;background:#16211D;color:#FAF6EF;padding:13px 18px;border-radius:999px;font:600 14px/1.2 "Plus Jakarta Sans",sans-serif;box-shadow:0 20px 40px -16px rgba(22,33,29,.6);animation:shToast .3s cubic-bezier(.2,.7,.3,1) both;max-width:calc(100% - 32px)}',
    '.sh-toast button{background:none;border:0;color:#FF8B80;font:800 13px/1 "Plus Jakarta Sans",sans-serif;cursor:pointer;padding:4px 2px;letter-spacing:.02em}',

    '@keyframes shFade{from{opacity:0}to{opacity:1}}',
    '@keyframes shSlide{from{transform:translateX(100%)}to{transform:none}}',
    '@keyframes shRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
    '@keyframes shToast{from{opacity:0;transform:translate(-50%,14px)}to{opacity:1;transform:translate(-50%,0)}}',
    '@media (prefers-reduced-motion:reduce){.sh-wish,.sh-wl-back,.sh-wl-panel,.sh-wl-item,.sh-toast,.sh-acc-menu{animation:none!important;transition:none!important}.sh-wish.sh-pop svg{animation:none}}'
  ].join('\n');
  var st = document.createElement('style');
  st.id = 'sh-wish-css';
  st.textContent = css;
  (document.head || document.documentElement).appendChild(st);

  /* ---------- icons ---------- */
  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.7 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.7 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4Z"/></svg>';
  var HEART_LINE = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.4C1.4 7.7 3.6 4 7.2 4c2 0 3.6 1.1 4.8 2.8C13.2 5.1 14.8 4 16.8 4c3.6 0 5.8 3.7 4.5 7.1-1.8 4.8-9.3 9.4-9.3 9.4Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
  var USER = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="1.9"/><path d="M4 20c1.4-3.6 4.4-5.5 8-5.5s6.6 1.9 8 5.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';
  var OUT = '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var X = '<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16"/></svg>';
  var WA_ICON = '<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.4-.2Z"/></svg>';

  /* ---------- sync hearts + header + mobile rows ---------- */
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    (window.requestAnimationFrame || setTimeout)(function () { queued = false; syncAll(); });
  }

  function syncHearts() {
    var btns = document.querySelectorAll('.sh-wish');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      if (!b.firstElementChild) b.innerHTML = HEART;   // template renders an empty button
      var info = infoFromButton(b);
      var on = !!(user && info.slug && has(info.slug));
      var want = on ? 'true' : 'false';
      if (b.getAttribute('aria-pressed') !== want) b.setAttribute('aria-pressed', want);
      var name = info.title || 'this package';
      var label = on ? 'Remove ' + name + ' from wishlist' : 'Save ' + name + ' to wishlist';
      if (b.getAttribute('aria-label') !== label) b.setAttribute('aria-label', label);
      if (b.type !== 'button') b.type = 'button';
    }
  }

  function syncAccount() {
    var slot = document.getElementById('sh-account');
    if (!slot) return;
    if (!slot.classList.contains('sh-acc')) slot.classList.add('sh-acc');
    var sig = (authKnown ? 1 : 0) + '|' + (user ? user.id : '') + '|' + items.length;
    if (slot.getAttribute('data-sig') === sig && slot.firstChild) return;
    slot.setAttribute('data-sig', sig);
    if (!authKnown) { slot.innerHTML = ''; return; }
    if (!user) {
      slot.innerHTML = '<button type="button" class="sh-acc-btn sh-acc-signin" data-sh-act="login">' + USER + '<span>Sign in</span></button>';
      return;
    }
    var n = items.length;
    var email = user.email || '';
    var name = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || email;
    var initial = (name || '?').trim().charAt(0).toUpperCase();
    slot.innerHTML =
      '<button type="button" class="sh-acc-btn sh-acc-icon" data-sh-act="drawer" aria-label="My wishlist, ' + n + ' saved">' + HEART_LINE +
        (n ? '<span class="sh-acc-badge" aria-hidden="true">' + (n > 99 ? '99+' : n) + '</span>' : '') + '</button>' +
      '<button type="button" class="sh-acc-btn sh-acc-avatar" data-sh-act="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Account menu">' + esc(initial) + '</button>' +
      '<div class="sh-acc-menu" role="menu" hidden>' +
        '<div class="sh-acc-who"><small>Signed in</small><span>' + esc(name) + '</span></div>' +
        '<button type="button" class="sh-acc-item" role="menuitem" data-sh-act="drawer">' + HEART_LINE + 'My wishlist' + (n ? ' (' + n + ')' : '') + '</button>' +
        '<button type="button" class="sh-acc-item" role="menuitem" data-sh-act="logout">' + OUT + 'Sign out</button>' +
      '</div>';
  }

  function syncMobile() {
    var ul = document.querySelector('#sh-mobile-panel .sh-mob-links');
    if (!ul) return;
    var sig = (authKnown ? 1 : 0) + '|' + (user ? user.id : '') + '|' + items.length;
    var rows = ul.querySelectorAll('.sh-mob-acc');
    if (rows.length && ul.getAttribute('data-acc-sig') === sig) return;
    ul.setAttribute('data-acc-sig', sig);
    for (var i = 0; i < rows.length; i++) rows[i].parentNode.removeChild(rows[i]);
    if (!authKnown) return;
    var html = user
      ? '<li class="sh-mob-acc"><button class="sh-mob-link" data-sh-act="drawer">My wishlist' + (items.length ? '<span class="sh-mob-count">' + items.length + '</span>' : '') + '</button></li>' +
        '<li class="sh-mob-acc"><button class="sh-mob-link" data-sh-act="logout">Sign out</button></li>'
      : '<li class="sh-mob-acc"><button class="sh-mob-link" data-sh-act="login">Sign in / Create account</button></li>';
    ul.insertAdjacentHTML('beforeend', html);
  }

  function syncAll() { syncHearts(); syncAccount(); syncMobile(); renderDrawer(); }

  /* ---------- drawer ---------- */
  var drawer = null, lastFocus = null;

  function buildDrawer() {
    if (drawer) return drawer;
    drawer = document.createElement('div');
    drawer.className = 'sh-wl';
    drawer.id = 'sh-wl';
    drawer.hidden = true;
    drawer.innerHTML =
      '<div class="sh-wl-back" data-sh-act="close"></div>' +
      '<aside class="sh-wl-panel" role="dialog" aria-modal="true" aria-labelledby="sh-wl-h" tabindex="-1">' +
        '<div class="sh-wl-head"><div><small>॥ My wishlist ॥</small><h2 id="sh-wl-h">Your saved <em>journeys</em></h2></div>' +
          '<button type="button" class="sh-wl-x" data-sh-act="close" aria-label="Close wishlist">' + X + '</button></div>' +
        '<div class="sh-wl-list" aria-live="polite"></div>' +
        '<div class="sh-wl-foot" hidden></div>' +
      '</aside>';
    document.body.appendChild(drawer);
    return drawer;
  }

  function renderDrawer() {
    if (!drawer || drawer.hidden) return;
    var list = drawer.querySelector('.sh-wl-list');
    var foot = drawer.querySelector('.sh-wl-foot');
    var sig = items.map(function (x) { return x.slug; }).join(',') + '|' + (user ? 1 : 0);
    if (list.getAttribute('data-sig') === sig) return;
    list.setAttribute('data-sig', sig);
    if (!items.length) {
      list.innerHTML = '<div class="sh-wl-empty">' + HEART_LINE +
        '<b>No saved journeys yet</b><p>Tap the ♡ on any package to keep it here while you plan with family.</p>' +
        '<a class="sh-wl-cta sh-wl-cta--coral" href="packages.html">Browse packages →</a></div>';
      foot.hidden = true;
      return;
    }
    list.innerHTML = items.map(function (x, i) {
      var meta = [x.duration, x.region].filter(Boolean).join(' · ');
      return '<div class="sh-wl-item" style="animation-delay:' + Math.min(i, 8) * 40 + 'ms">' +
        '<a href="package-' + esc(x.slug) + '.html" tabindex="-1" aria-hidden="true">' +
          (x.photo ? '<img src="' + esc(x.photo) + '" alt="" loading="lazy">' : '<img src="Site-logo1.svg" alt="" style="object-fit:contain;padding:12px">') + '</a>' +
        '<div><b>' + esc(x.title || x.slug) + '</b>' + (meta ? '<small>' + esc(meta) + '</small>' : '') +
          '<a class="sh-wl-go" href="package-' + esc(x.slug) + '.html">View journey →</a></div>' +
        '<button type="button" class="sh-wl-rm" data-sh-act="remove" data-slug="' + esc(x.slug) + '" aria-label="Remove ' + esc(x.title || x.slug) + ' from wishlist">' + X + '</button>' +
      '</div>';
    }).join('');
    var msg = "Hi Sahapathika Holidays, I'd like prices and dates for my saved trips:\n" +
      items.map(function (x, i) { return (i + 1) + '. ' + (x.title || x.slug); }).join('\n');
    foot.hidden = false;
    foot.innerHTML = '<p>Ready to plan? Send your shortlist and we’ll reply with prices for your dates.</p>' +
      '<a class="sh-wl-cta sh-wl-cta--wa" target="_blank" rel="noopener" href="https://wa.me/' + WA + '?text=' + encodeURIComponent(msg) + '">' + WA_ICON + 'Ask for prices on WhatsApp</a>';
  }

  function openDrawer() {
    closeMenu();
    if (!authKnown) { setTimeout(openDrawer, 120); return; }
    if (!user) { goLogin(null, '#wishlist'); return; }
    buildDrawer();
    lastFocus = document.activeElement;
    drawer.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    renderDrawer();
    drawer.querySelector('.sh-wl-panel').focus();
  }

  function closeDrawer() {
    if (!drawer || drawer.hidden) return;
    drawer.hidden = true;
    document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }

  /* ---------- account menu ---------- */
  function menuEls() {
    var slot = document.getElementById('sh-account');
    return slot ? { btn: slot.querySelector('[data-sh-act="menu"]'), menu: slot.querySelector('.sh-acc-menu') } : {};
  }
  function closeMenu() {
    var m = menuEls();
    if (m.menu && !m.menu.hidden) { m.menu.hidden = true; if (m.btn) m.btn.setAttribute('aria-expanded', 'false'); }
  }
  function toggleMenu() {
    var m = menuEls();
    if (!m.menu) return;
    var open = m.menu.hidden;
    m.menu.hidden = !open;
    m.btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) { var first = m.menu.querySelector('.sh-acc-item'); if (first) first.focus(); }
  }

  /* ---------- toast ---------- */
  var toastEl = null, toastT = 0;
  function toast(text, action) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'sh-toast';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
    }
    toastEl.innerHTML = '<span>' + esc(text) + '</span>' + (action ? '<button type="button" data-sh-act="toast">' + esc(action.label) + '</button>' : '');
    toastEl._act = action ? action.act : null;
    if (!toastEl.parentNode) document.body.appendChild(toastEl);
    toastEl.style.animation = 'none'; void toastEl.offsetWidth; toastEl.style.animation = '';
    clearTimeout(toastT);
    toastT = setTimeout(function () { if (toastEl.parentNode) toastEl.parentNode.removeChild(toastEl); }, 3600);
  }

  /* ---------- events ---------- */
  // Capture phase on window: runs before the page component's own handlers, so a heart
  // inside a clickable card never also opens the card.
  window.addEventListener('click', function (e) {
    var t = e.target;
    if (!t || !t.closest) return;

    var heart = t.closest('.sh-wish');
    if (heart) {
      e.preventDefault();
      e.stopPropagation();
      var info = infoFromButton(heart);
      if (user && !has(info.slug) && !reduced()) {
        heart.classList.remove('sh-pop'); void heart.offsetWidth; heart.classList.add('sh-pop');
      }
      toggle(info);
      return;
    }

    var act = t.closest('[data-sh-act]');
    if (!act) {
      if (!t.closest('.sh-acc-menu')) closeMenu();
      return;
    }
    var a = act.getAttribute('data-sh-act');
    var inMobile = !!act.closest('#sh-mobile-panel');
    if (inMobile) {
      e.stopPropagation();
      var c = document.getElementById('sh-mobile-close');
      if (c) c.click();
    }
    if (a === 'login') { e.preventDefault(); goLogin(null); }
    else if (a === 'drawer') { e.preventDefault(); setTimeout(openDrawer, inMobile ? 320 : 0); }
    else if (a === 'menu') { e.preventDefault(); toggleMenu(); }
    else if (a === 'logout') { e.preventDefault(); closeMenu(); signOut(); }
    else if (a === 'close') { e.preventDefault(); closeDrawer(); }
    else if (a === 'remove') {
      e.preventDefault();
      var slug = act.getAttribute('data-slug');
      var row = null;
      for (var i = 0; i < items.length; i++) if (items[i].slug === slug) row = items[i];
      if (row) toggle(row);
    }
    else if (a === 'toast') { e.preventDefault(); var f = toastEl && toastEl._act; if (f) f(); }
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (drawer && !drawer.hidden) { closeDrawer(); return; }
      var m = menuEls();
      if (m.menu && !m.menu.hidden) { closeMenu(); if (m.btn) m.btn.focus(); }
      return;
    }
    if (e.key === 'Tab' && drawer && !drawer.hidden) {
      var f = drawer.querySelectorAll('a[href]:not([tabindex="-1"]),button:not([disabled])');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === drawer.querySelector('.sh-wl-panel'))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  window.addEventListener('hashchange', maybeOpenFromHash);

  // Hearts, the header slot and the mobile menu are (re)created by the page component and
  // motion.js at any time — keep them in sync.
  function observe() {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    schedule();
  }
  if (document.body) observe(); else document.addEventListener('DOMContentLoaded', observe);

  /* ---------- public API ---------- */
  window.SHWish = {
    get user() { return user; },
    get items() { return items.slice(); },
    has: has,
    toggle: toggle,
    open: openDrawer,
    close: closeDrawer,
    signOut: signOut,
    onChange: function (f) { listeners.push(f); },
    configured: !!sb
  };
})();
