/*
 * midhrami-analytics.js — shared dev banner + consent + analytics kit
 * Used across all Midhrami apps/sites so behaviour and design stay consistent.
 *
 * Measurement model:
 *   ALWAYS-ON, cookieless (stores nothing on the device):
 *     - Cloudflare Web Analytics beacon (traffic) for every visitor.
 *     - PostHog in cookieless mode (product usage), when a key is configured.
 *   COOKIE-BASED (Google Analytics 4, PostHog full mode), region-aware:
 *     - Opt-in regions (EEA, UK, Switzerland, detected from the browser's time
 *       zone): nothing cookie-based loads until the visitor clicks Accept.
 *     - Everywhere else: GA4 loads by default with analytics cookies only.
 *       Advertising signals are never granted. The visitor can turn it off
 *       from the banner-free choice panel on /cookies/ (any element with
 *       data-mha-action="decline"), and a Global Privacy Control signal is
 *       treated as a decline.
 *   Google Consent Mode v2 is set before anything loads: ad_* always denied,
 *   analytics_storage granted by default but denied for the opt-in region list
 *   (Google resolves that list by IP, so a visitor whose time zone hides an
 *   EEA location still gets no GA cookies until they accept).
 *
 * No-track switch (keeps the owner's and Claude's visits out of every report):
 *   ?notrack=1 on any page turns all analytics off in that browser, including
 *   the Cloudflare beacon this kit loads. It persists in localStorage and in a
 *   cookie scoped to the parent domain (CFG.domain), so one visit covers every
 *   subdomain. ?notrack=0 turns analytics back on. The parameter is stripped
 *   from the address bar so a shared link never opts someone else out.
 *
 * Consent choice is stored in localStorage ('midhrami-consent') and mirrored to
 * a parent-domain cookie ('midhrami_consent') so one choice covers subdomains.
 *
 * Config comes from `window.MIDHRAMI_ANALYTICS` (midhrami-analytics.config.js,
 * loaded BEFORE this file). Placeholder IDs are treated as "not configured".
 * CSP: this file is same-origin; styles are injected via a constructable
 * stylesheet (style-src 'self' safe). Loading GA/PostHog/Cloudflare requires
 * their hosts allowlisted where a CSP is set. No emoji, no dependencies.
 */
(function () {
  'use strict';

  if (window.__midhramiAnalyticsLoaded) return; // guard against double-inclusion
  window.__midhramiAnalyticsLoaded = true;

  var CFG = window.MIDHRAMI_ANALYTICS || {};
  var APP = CFG.app || 'unknown';
  var APP_DOMAIN = CFG.domain || (location && location.hostname) || '';
  var MIDHRAMI_URL = CFG.midhramiUrl || 'https://midhrami.com';
  var GA = CFG.ga || {};
  var PH = CFG.posthog || {};
  var CF = CFG.cloudflare || {};
  var CONSENT_CFG = CFG.consent || {};
  var CONSENT_KEY = 'midhrami-consent';      // localStorage
  var CONSENT_COOKIE = 'midhrami_consent';   // parent-domain mirror
  var NOTRACK_KEY = 'midhrami-notrack';      // localStorage
  var NOTRACK_COOKIE = 'midhrami_notrack';   // parent-domain mirror
  var BRAND = CFG.brand || 'Midhrami';

  function isReal(v) {
    return typeof v === 'string' && v.length > 0 && v.indexOf('XXXX') === -1;
  }
  var GA_ID = isReal(GA.id) ? GA.id : null;
  var PH_KEY = isReal(PH.key) ? PH.key : null;
  var PH_HOST = PH.host || 'https://us.i.posthog.com';
  var PH_UI_HOST = PH.uiHost || 'https://us.posthog.com';
  var PH_DEFAULTS = PH.defaults || '2025-05-24';
  // PostHog cookieless mode: 'on_reject' (default) | 'always' | false
  var PH_MODE = ('cookieless' in PH) ? PH.cookieless : 'on_reject';
  var CF_TOKEN = isReal(CF.token) ? CF.token : null;
  var CF_SPA = (CF.spa === false) ? false : true;

  // Regions where analytics cookies need an opt-in first: EEA + UK + Switzerland.
  var OPT_IN_REGIONS = [
    'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
    'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES',
    'SE', 'IS', 'LI', 'NO', 'GB', 'CH'
  ];
  // EEA/UK/CH time zones outside the Europe/* family.
  var OPT_IN_EXTRA_TZ = [
    'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores',
    'Atlantic/Faroe', 'Arctic/Longyearbyen', 'Asia/Nicosia', 'Asia/Famagusta'
  ];

  // --- cookies on the parent domain ------------------------------------------
  function cookieDomainAttr() {
    var h = (location && location.hostname) || '';
    // cookieDomain: the parent domain shared by sibling apps (e.g. 'midhrami.com'
    // for chronoscope.midhrami.com). Falls back to domain.
    var d = (CFG.cookieDomain || CFG.domain || '').replace(/^www\./, '');
    if (d && (h === d || h.slice(-(d.length + 1)) === '.' + d)) return '; domain=' + d;
    return ''; // localhost, previews on other hosts: host-only cookie
  }
  function setCookie(name, value, maxAgeSeconds) {
    try {
      document.cookie = name + '=' + encodeURIComponent(value) + '; path=/; max-age=' +
        maxAgeSeconds + '; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '') +
        cookieDomainAttr();
    } catch (e) {}
  }
  function getCookie(name) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) { return null; }
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  // --- no-track switch ---------------------------------------------------------
  var TEN_YEARS = 315360000;
  function applyNoTrackParam() {
    var url;
    try { url = new URL(location.href); } catch (e) { return; }
    if (!url.searchParams.has('notrack')) return;
    var v = url.searchParams.get('notrack');
    if (v === '0' || v === 'false' || v === 'off') {
      lsDel(NOTRACK_KEY);
      setCookie(NOTRACK_COOKIE, '', 0);
    } else {
      lsSet(NOTRACK_KEY, '1');
      setCookie(NOTRACK_COOKIE, '1', TEN_YEARS);
    }
    url.searchParams.delete('notrack');
    try { history.replaceState(history.state, '', url.pathname + url.search + url.hash); } catch (e) {}
  }
  applyNoTrackParam();
  var NO_TRACK = lsGet(NOTRACK_KEY) === '1' || getCookie(NOTRACK_COOKIE) === '1';
  if (NO_TRACK) {
    // Re-mirror so a cleared cookie or cleared storage heals from the other one.
    lsSet(NOTRACK_KEY, '1');
    if (getCookie(NOTRACK_COOKIE) !== '1') setCookie(NOTRACK_COOKIE, '1', TEN_YEARS);
    if (GA_ID) window['ga-disable-' + GA_ID] = true;
  }
  window.__midhramiNoTrack = NO_TRACK;

  // --- region: does this visitor need to opt in first? -------------------------
  function needsOptIn() {
    if (CONSENT_CFG.mode === 'everywhere') return true;
    if (CONSENT_CFG.mode === 'nowhere') return false;
    var tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    if (!tz) return true; // unknown: ask
    if (tz.indexOf('Europe/') === 0) return true;
    return OPT_IN_EXTRA_TZ.indexOf(tz) !== -1;
  }
  var OPT_IN = needsOptIn();

  // --- Google Consent Mode v2 defaults, set before any Google tag loads --------
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  window.gtag = window.gtag || gtag;
  // No ads on these sites, so advertising signals are never granted anywhere.
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: (NO_TRACK || OPT_IN) ? 'denied' : 'granted',
    wait_for_update: 500
  });
  // Google applies this by IP, so it holds even when the time-zone guess misses.
  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    region: OPT_IN_REGIONS
  });

  // --- styles (constructable stylesheet => CSP style-src 'self' safe) ---------
  var CSS = [
    '.mha-devbar{position:sticky;top:0;left:0;right:0;z-index:2147483000;',
    '  display:flex;align-items:center;justify-content:center;gap:.6em;flex-wrap:wrap;',
    '  box-sizing:border-box;width:100%;padding:7px 16px;',
    '  background:#171310;color:#f3ead9;',
    '  border-bottom:1px solid rgba(214,158,74,.42);',
    '  font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;',
    '  font-size:12.5px;line-height:1.35;font-weight:500;letter-spacing:.01em;text-align:center}',
    '.mha-devbar__dot{width:7px;height:7px;border-radius:50%;background:#d69e4a;',
    '  box-shadow:0 0 0 3px rgba(214,158,74,.18);flex:none;display:inline-block}',
    '.mha-devbar__txt{color:#e7dcc7}',
    '.mha-devbar__txt b{color:#f3ead9;font-weight:600}',
    '.mha-devbar__sep{opacity:.4;color:#d69e4a}',
    '.mha-devbar__brand{color:#e7b866;text-decoration:none;font-weight:650;white-space:nowrap}',
    '.mha-devbar__brand:hover{color:#f0cf90;text-decoration:underline}',
    '.mha-devbar__brand:focus-visible{outline:2px solid #e7b866;outline-offset:2px;border-radius:3px}',
    '@media (max-width:520px){.mha-devbar{font-size:11.5px;padding:6px 12px}}',

    '.mha-consent{position:fixed;left:0;right:0;bottom:0;z-index:2147483600;',
    '  box-sizing:border-box;width:100%;display:flex;align-items:center;justify-content:center;',
    '  gap:16px 20px;flex-wrap:wrap;padding:14px clamp(14px,4vw,40px);',
    '  background:#100d0b;color:#ece3d4;',
    '  border-top:1px solid rgba(214,158,74,.34);',
    '  box-shadow:0 -8px 34px rgba(0,0,0,.42);',
    '  font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;',
    '  font-size:13px;line-height:1.5}',
    '.mha-consent[hidden]{display:none}',
    '.mha-consent__body{max-width:74ch;flex:1 1 340px;color:#d8cdba}',
    '.mha-consent__body b{color:#f3ead9;font-weight:600}',
    '.mha-consent__body a{color:#e7b866;text-decoration:underline}',
    '.mha-consent__actions{display:flex;gap:10px;flex:0 0 auto;flex-wrap:wrap}',
    '.mha-btn{font:inherit;font-weight:600;cursor:pointer;border-radius:8px;',
    '  padding:9px 18px;border:1px solid transparent;white-space:nowrap;transition:filter .15s ease,background .15s ease}',
    '.mha-btn:focus-visible{outline:2px solid #e7b866;outline-offset:2px}',
    '.mha-btn--accept{background:#d69e4a;color:#20160a;border-color:#d69e4a}',
    '.mha-btn--accept:hover{filter:brightness(1.07)}',
    '.mha-btn--decline{background:transparent;color:#d8cdba;border-color:rgba(216,205,186,.34)}',
    '.mha-btn--decline:hover{background:rgba(216,205,186,.09)}',
    '@media (max-width:520px){.mha-consent{font-size:12.5px}.mha-consent__actions{width:100%}.mha-btn{flex:1 1 auto;text-align:center}}',
    '.mha-notrack{position:fixed;right:12px;bottom:12px;z-index:2147483600;',
    '  padding:7px 12px;border-radius:8px;background:#171310;color:#e7dcc7;',
    '  border:1px solid rgba(214,158,74,.42);box-shadow:0 4px 18px rgba(0,0,0,.35);',
    '  font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:12px;line-height:1.4}',
    '.mha-notrack a{color:#e7b866;text-decoration:underline}',
    '@media (prefers-reduced-motion:reduce){.mha-btn{transition:none}}'
  ].join('');

  function injectStyles() {
    try {
      if ('adoptedStyleSheets' in Document.prototype && typeof CSSStyleSheet !== 'undefined') {
        var sheet = new CSSStyleSheet();
        sheet.replaceSync(CSS);
        document.adoptedStyleSheets = document.adoptedStyleSheets.concat(sheet);
        return;
      }
    } catch (e) { /* fall through to <style> */ }
    var el = document.createElement('style');
    el.textContent = CSS;
    (document.head || document.documentElement).appendChild(el);
  }

  function el(tag, cls, attrs) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }


  // --- dev banner -------------------------------------------------------------
  function renderDevBanner() {
    if (document.querySelector('.mha-devbar')) return;
    var bar = el('div', 'mha-devbar', { role: 'status' });
    var dot = el('span', 'mha-devbar__dot', { 'aria-hidden': 'true' });
    var txt = el('span', 'mha-devbar__txt');
    txt.innerHTML = '<b>In active development</b>, so features and data may change.';
    var sep = el('span', 'mha-devbar__sep', { 'aria-hidden': 'true' });
    sep.textContent = '·';
    var brand = el('a', 'mha-devbar__brand', {
      href: MIDHRAMI_URL, target: '_blank', rel: 'noopener noreferrer'
    });
    brand.textContent = 'a ' + BRAND + '.com project';
    bar.appendChild(dot); bar.appendChild(txt); bar.appendChild(sep); bar.appendChild(brand);
    document.body.insertBefore(bar, document.body.firstChild);
  }


  // --- PostHog loader (shared snippet) ----------------------------------------
  function loadPostHogSnippet() {
    if (window.posthog && window.posthog.__loaded) return;
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug getPageViewId captureTraceFeedback captureTraceMetric".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
  }
  function phRegister() {
    try { if (window.posthog && window.posthog.register) window.posthog.register({ app: APP, app_domain: APP_DOMAIN }); } catch (e) {}
  }
  // Init PostHog in cookieless mode for everyone (used when PH_MODE is truthy).
  function initPostHogCookieless() {
    if (!PH_KEY || !PH_MODE || window.__mhaPHInit) return;
    window.__mhaPHInit = true;
    loadPostHogSnippet();
    window.posthog.init(PH_KEY, {
      api_host: PH_HOST, ui_host: PH_UI_HOST, defaults: PH_DEFAULTS,
      cookieless_mode: PH_MODE,               // 'on_reject' | 'always'
      person_profiles: 'identified_only',
      disable_session_recording: true,
      capture_pageview: true, capture_pageleave: true, autocapture: true
    });
    phRegister();
  }
  // Init PostHog fully (used only when PH_MODE === false and consent granted).
  function initPostHogFull() {
    if (!PH_KEY || window.__mhaPHInit) return;
    window.__mhaPHInit = true;
    loadPostHogSnippet();
    window.posthog.init(PH_KEY, {
      api_host: PH_HOST, ui_host: PH_UI_HOST, defaults: PH_DEFAULTS,
      person_profiles: 'identified_only',
      disable_session_recording: true,
      capture_pageview: true, capture_pageleave: true, autocapture: true
    });
    phRegister();
  }


  // --- Cloudflare Web Analytics (cookieless, all visitors who haven't opted out) -
  function loadCloudflare() {
    if (!CF_TOKEN || window.__mhaCFLoaded) return;
    window.__mhaCFLoaded = true;
    // Cloudflare's edge auto-install may already have added the beacon.
    if (document.querySelector('script[src*="cloudflareinsights.com/beacon"]')) return;
    var s = el('script', null, { defer: '' });
    s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    s.setAttribute('data-cf-beacon', JSON.stringify({ token: CF_TOKEN, spa: CF_SPA }));
    (document.head || document.documentElement).appendChild(s);
  }

  // --- Google Analytics 4 -----------------------------------------------------
  function loadGA() {
    if (!GA_ID || window.__mhaGALoaded) return;
    window.__mhaGALoaded = true;
    window['ga-disable-' + GA_ID] = false;
    var s = el('script', null, { async: '' });
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(GA_ID);
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', GA_ID, {
      app_name: APP,
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
  }
  function clearGACookies() {
    try {
      var names = document.cookie.split('; ').map(function (c) { return c.split('=')[0]; });
      names.forEach(function (n) {
        if (n === '_ga' || n.indexOf('_ga_') === 0) {
          var base = n + '=; path=/; max-age=0';
          document.cookie = base;
          document.cookie = base + cookieDomainAttr();
          document.cookie = base + '; domain=.' + location.hostname;
        }
      });
    } catch (e) {}
  }

  // --- consent transitions ----------------------------------------------------
  // explicit: the visitor said yes (now or earlier). Only then is consent
  // updated; a default-on visit leaves Google's defaults alone, so the
  // IP-based EEA/UK/CH denial above still holds if the time-zone guess missed.
  function grant(explicit) {
    if (NO_TRACK) return;
    if (explicit) gtag('consent', 'update', { analytics_storage: 'granted' });
    loadGA();
    if (!PH_KEY) return;
    if (PH_MODE === 'on_reject') {
      try { if (window.posthog && window.posthog.opt_in_capturing) window.posthog.opt_in_capturing(); } catch (e) {}
      phRegister();
    } else if (!PH_MODE) {
      initPostHogFull();
    } else { /* 'always': stays anonymous; just ensure the app tag is set */
      phRegister();
    }
  }
  function deny() {
    gtag('consent', 'update', { analytics_storage: 'denied' });
    if (GA_ID && window.__mhaGALoaded) { window['ga-disable-' + GA_ID] = true; }
    clearGACookies();
    // Keep decliners in cookieless PostHog (still counted, no storage).
    if (PH_KEY && PH_MODE === 'on_reject') {
      try { if (window.posthog && window.posthog.opt_out_capturing) window.posthog.opt_out_capturing(); } catch (e) {}
      phRegister();
    }
  }

  // --- consent banner (opt-in regions only) -----------------------------------
  function renderConsentBanner() {
    if (document.querySelector('.mha-consent')) return;
    var bar = el('div', 'mha-consent', { role: 'dialog', 'aria-label': 'Privacy and analytics consent', 'aria-live': 'polite' });
    var body = el('div', 'mha-consent__body');
    body.innerHTML =
      'We count visits with <b>cookieless</b> analytics that store nothing on your device. ' +
      'Can we also use <b>Google Analytics</b>, which sets cookies, to see how people use this ' +
      BRAND + ' project? If you decline, only the cookieless count runs. Details are in our ' +
      '<a href="' + MIDHRAMI_URL + '/privacy/" target="_blank" rel="noopener noreferrer">privacy notice</a>.';
    var actions = el('div', 'mha-consent__actions');
    var decline = el('button', 'mha-btn mha-btn--decline', { type: 'button' });
    decline.textContent = 'Decline';
    var accept = el('button', 'mha-btn mha-btn--accept', { type: 'button' });
    accept.textContent = 'Accept';
    accept.addEventListener('click', function () { setDecision('granted'); });
    decline.addEventListener('click', function () { setDecision('denied'); });
    actions.appendChild(decline); actions.appendChild(accept);
    bar.appendChild(body); bar.appendChild(actions);
    document.body.appendChild(bar);
  }
  function hideConsentBanner() {
    var b = document.querySelector('.mha-consent');
    if (b) b.parentNode.removeChild(b);
  }

  // --- small notice while no-track is on ---------------------------------------
  function renderNoTrackNotice() {
    if (document.querySelector('.mha-notrack')) return;
    var n = el('div', 'mha-notrack', { role: 'status' });
    var off = el('a', null, { href: '?notrack=0' });
    off.textContent = 'Turn back on';
    n.appendChild(document.createTextNode('Analytics off in this browser. '));
    n.appendChild(off);
    document.body.appendChild(n);
  }

  // --- consent state ----------------------------------------------------------
  function readDecision() {
    var v = lsGet(CONSENT_KEY) || getCookie(CONSENT_COOKIE);
    return (v === 'granted' || v === 'denied') ? v : null;
  }
  function setDecision(value) {
    lsSet(CONSENT_KEY, value);
    setCookie(CONSENT_COOKIE, value, 34560000); // 400 days, the browser cap
    hideConsentBanner();
    if (value === 'granted') grant(true); else deny();
    updateChoicePanels();
  }
  function effectiveState() {
    if (NO_TRACK) return 'notrack';
    var d = readDecision();
    if (d) return d;
    if (navigator.globalPrivacyControl === true) return 'denied';
    return OPT_IN ? 'undecided' : 'granted';
  }

  // --- choice panel: any page can host one (used on /cookies/) ----------------
  // <button data-mha-action="accept|decline"> and <span data-mha-status>.
  var STATUS_TEXT = {
    notrack: 'All analytics are off in this browser (no-track switch).',
    granted: 'Google Analytics is on for you.',
    denied: 'Google Analytics is off for you. Only the cookieless count runs.',
    undecided: 'You have not chosen yet, so Google Analytics is off.'
  };
  function updateChoicePanels() {
    var s = effectiveState();
    var nodes = document.querySelectorAll('[data-mha-status]');
    for (var i = 0; i < nodes.length; i++) nodes[i].textContent = STATUS_TEXT[s];
  }
  function bindChoicePanels() {
    var btns = document.querySelectorAll('[data-mha-action]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function (ev) {
        ev.preventDefault();
        var a = this.getAttribute('data-mha-action');
        if (a === 'accept') setDecision('granted');
        else if (a === 'decline') setDecision('denied');
      });
    }
    updateChoicePanels();
  }

  // --- boot -------------------------------------------------------------------
  function boot() {
    injectStyles();
    renderDevBanner();
    bindChoicePanels();
    if (NO_TRACK) { renderNoTrackNotice(); return; }
    loadCloudflare();                      // cookieless, all visitors
    if (PH_MODE) initPostHogCookieless();  // cookieless base for all visitors
    var state = effectiveState();
    if (state === 'granted') grant(readDecision() === 'granted');
    else if (state === 'denied') deny();
    else renderConsentBanner();            // opt-in region, undecided
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.MidhramiAnalytics = {
    accept: function () { setDecision('granted'); },
    decline: function () { setDecision('denied'); },
    reset: function () {
      lsDel(CONSENT_KEY); setCookie(CONSENT_COOKIE, '', 0);
      if (OPT_IN && !NO_TRACK) renderConsentBanner();
      updateChoicePanels();
    },
    decision: readDecision,
    state: effectiveState,
    needsOptIn: function () { return OPT_IN; },
    noTrack: function () { return NO_TRACK; }
  };
})();
