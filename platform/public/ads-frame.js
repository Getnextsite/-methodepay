/* Runs inside the sealed frame served at /t/<store>, never on a checkout page. */
(function () {
  'use strict';
  const w = window;
  const ids = w.adIds;
  const jar = new Map();
  const store = () => {
    const m = new Map();
    return {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => void m.set(k, String(v)),
      removeItem: (k) => void m.delete(k),
      clear: () => m.clear(),
      key: (i) => Array.from(m.keys())[i] || null,
      get length() {
        return m.size;
      },
    };
  };
  // Without a name for this page the networks keep no cookies at all, so a sale could not be matched to its ad.
  Object.defineProperty(w, 'origin', { value: location.origin });
  Object.defineProperty(w, 'localStorage', { value: store() });
  Object.defineProperty(w, 'sessionStorage', { value: store() });
  Object.defineProperty(document, 'cookie', {
    get: () => Array.from(jar, ([k, v]) => k + '=' + v).join('; '),
    set: (line) => {
      const parts = String(line).split(';');
      const at = parts[0].indexOf('=');
      const name = parts[0].slice(0, at).trim();
      if (at < 1 || !name) return;
      // As a browser would: no cookie for a whole ".com". The networks look for this.
      if (/;\s*domain=\.?[^.;]+\s*(;|$)/i.test(line)) return;
      const age = /;\s*max-age=(-?\d+)/i.exec(line);
      const until = /;\s*expires=([^;]+)/i.exec(line);
      const gone = age ? Number(age[1]) <= 0 : until ? Date.parse(until[1]) <= Date.now() : false;
      if (gone) jar.delete(name);
      else jar.set(name, parts[0].slice(at + 1).trim());
      w.parent.postMessage({ type: 'methodepay:ads-jar', jar: Array.from(jar) }, '*');
    },
  });

  const load = (src) => {
    const s = document.createElement('script');
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  };

  let done = false;
  w.addEventListener('message', (e) => {
    if (done || e.source !== w.parent || e.origin !== location.origin || !e.data || e.data.type !== 'methodepay:ads-event') return;
    done = true;
    (e.data.jar || []).forEach((c) => jar.set(c[0], c[1]));
    const ev = e.data.event;
    const step = ev.name === 'purchase' ? 2 : ev.name === 'order' ? 1 : 0;
    const names = ['InitiateCheckout', 'AddPaymentInfo', 'Purchase'];

    if (ids.metaId) {
      const f = (w.fbq = function (...args) {
        if (f.callMethod) f.callMethod(...args);
        else f.queue.push(args);
      });
      w._fbq = f;
      f.push = f;
      f.loaded = true;
      f.version = '2.0';
      f.queue = [];
      load('https://connect.facebook.net/en_US/fbevents.js');
      f('set', 'autoConfig', false, ids.metaId);
      f('init', ids.metaId);
      if (!step) f('track', 'PageView');
      f('track', names[step], { value: ev.value, currency: ev.currency, content_type: 'product', content_ids: [ev.itemId], content_name: ev.itemName }, { eventID: ev.id });
    }

    if (ids.tiktokId) {
      const t = (w.ttq = w.ttq || []);
      w.TiktokAnalyticsObject = 'ttq';
      t.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent'];
      t.setAndDefer = (o, m) => {
        o[m] = (...args) => void o.push([m, ...args]);
      };
      t.methods.forEach((m) => t.setAndDefer(t, m));
      const url = 'https://analytics.tiktok.com/i18n/pixel/events.js';
      t._i = { [ids.tiktokId]: Object.assign([], { _u: url }) };
      t.methods.forEach((m) => t.setAndDefer(t._i[ids.tiktokId], m));
      t._t = { [ids.tiktokId]: Date.now() };
      t._o = { [ids.tiktokId]: {} };
      load(url + '?sdkid=' + ids.tiktokId + '&lib=ttq');
      if (!step) t.page();
      t.track(names[step], { value: ev.value, currency: ev.currency, contents: [{ content_id: ev.itemId, content_type: 'product', content_name: ev.itemName, quantity: 1, price: ev.value }] }, { event_id: ev.id });
    }

    const ads = ids.googleAds.split('/')[0];
    if (ids.gaId || ads) {
      w.dataLayer = [];
      // gtag reads the arguments object itself, not an array.
      w.gtag = function () {
        w.dataLayer.push(arguments);
      };
      load('https://www.googletagmanager.com/gtag/js?id=' + (ids.gaId || ads));
      w.gtag('js', new Date());
      if (ids.gaId) {
        w.gtag('config', ids.gaId, { send_page_view: !step, page_title: ev.itemName });
        w.gtag('event', ['begin_checkout', 'add_payment_info', 'purchase'][step], {
          send_to: ids.gaId,
          value: ev.value,
          currency: ev.currency,
          ...(step ? { transaction_id: ev.id } : {}),
          items: [{ item_id: ev.itemId, item_name: ev.itemName, price: ev.value, quantity: 1 }],
        });
      }
      if (ads) {
        w.gtag('config', ads);
        if (step === 2) w.gtag('event', 'conversion', { send_to: ids.googleAds, value: ev.value, currency: ev.currency, transaction_id: ev.id });
      }
    }
  });
  w.parent.postMessage({ type: 'methodepay:ads-ready' }, '*');
})();
