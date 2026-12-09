/*
 * midhrami-analytics.config.js — the ONE place to set analytics IDs for this app.
 *
 * These are public, client-side identifiers (they ship in the page either way),
 * NOT secrets — safe to commit. To go live, replace the placeholders below:
 *   - ga.id          : this app's own GA4 Measurement ID (one GA4 property per app)
 *   - consent.mode   : 'region' (banner only where opt-in is required) or 'everywhere'
 *   - posthog.key    : the shared Midhrami PostHog project key (same in every app;
 *                      the `app` field is what separates each app in PostHog)
 *   - cloudflare.token : this app's Cloudflare Web Analytics beacon token
 *                        (Cloudflare dashboard -> Web Analytics -> Add a site).
 *
 * Until a value is real, that layer stays off; the banner still works.
 * Append ?notrack=1 to any URL to turn all analytics off in that browser.
 * Loaded BEFORE midhrami-analytics.js.
 */
window.MIDHRAMI_ANALYTICS = {
  app: 'nerdbrain',                       // PostHog super-property + GA app_name
  domain: 'nerdbrain.midhrami.com',                      // this app's production hostname
  cookieDomain: 'midhrami.com',                // parent domain for the shared consent + notrack cookies
  brand: 'Midhrami',
  midhramiUrl: 'https://midhrami.com',

  ga: {
    id: 'G-EY69EYM31L'               // this app's GA4 Measurement ID
  },

  consent: {
    // 'region' (default): opt-in banner only where the law asks for one first
    //   (EEA, UK, Switzerland, by browser time zone; Google also enforces it by IP).
    //   Everywhere else GA4 loads with analytics cookies only, and visitors can
    //   turn it off on /cookies/. A Global Privacy Control signal counts as a no.
    // 'everywhere': banner for every visitor (the old behaviour).
    mode: 'region'
  },

  posthog: {
    key: 'phc_XXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', // TODO: shared Midhrami PostHog project key
    host: 'https://us.i.posthog.com',    // US cloud; use https://eu.i.posthog.com for EU
    uiHost: 'https://us.posthog.com',    // match region (eu.posthog.com for EU)
    defaults: '2025-05-24',
    // 'on_reject' (recommended): decliners are still counted ANONYMOUSLY (cookieless,
    //   no device storage); Accept upgrades to full/returning-user tracking.
    //   NOTE: you MUST also enable "cookieless mode" in your PostHog project settings,
    //   or cookieless (decliner) events are dropped server-side.
    // 'always' = everyone always anonymous (no returning-user/loyalty tracking).
    // false    = PostHog loads only after Accept.
    cookieless: 'on_reject'
  },

  cloudflare: {
    // Cookieless, consent-exempt traffic analytics for ALL visitors (loads outside
    // the consent gate). Per-site token from Cloudflare dashboard -> Web Analytics.
    // Loaded by the kit so ?notrack=1 can stop it. Turn OFF the zone's
    // auto-install in Cloudflare (Web Analytics -> midhrami.com -> Manage site)
    // or the edge-injected copy keeps running for no-track browsers. The kit
    // skips its own copy while the injected one is present, so nothing double counts.
    token: '84b1710457d343d3869825e078724203',
    spa: true                              // History-API route changes count as page views
  }
};
