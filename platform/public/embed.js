/* MethodePay checkout on any website.
 *   <a href="CHECKOUT LINK" data-methodepay="popup">Buy now</a>
 *   <a href="CHECKOUT LINK" data-methodepay="inline">Buy now</a>
 *   <script async src="https://app.methodepay.com/embed.js"></script>
 * Without this script the link still opens the checkout. */
(function () {
  'use strict';
  if (window.MethodePayEmbed) return;
  var me = document.currentScript;
  if (!me || !me.src) return;
  var home = new URL(me.src).origin;
  window.MethodePayEmbed = { version: 1 };

  // Only our own checkout pages are ever framed.
  function checkout(link) {
    try {
      var u = new URL(link.getAttribute('href'), location.href);
      if (u.origin !== home || !/^\/c\/[^/]+\/[^/]+\/?$/.test(u.pathname)) return null;
      u.searchParams.set('embed', '1');
      // The ad click that brought the visitor to this page, for the store's ad tracking.
      new URLSearchParams(location.search).forEach(function (v, k) {
        if (/^(fbclid|ttclid|gclid|gbraid|wbraid|utm_(source|medium|campaign|term|content|id))$/.test(k) && !u.searchParams.has(k)) u.searchParams.set(k, v.slice(0, 500));
      });
      return u.href;
    } catch (e) {
      return null;
    }
  }

  function frame(url, title) {
    var f = document.createElement('iframe');
    f.src = url;
    f.title = title || 'Checkout';
    f.setAttribute('allow', 'payment; clipboard-write');
    f.style.cssText = 'display:block;width:100%;border:0;background:transparent;color-scheme:auto';
    return f;
  }

  var inline = [];
  function mount(link) {
    var url = checkout(link);
    if (!url) return;
    var f = frame(url, link.textContent);
    f.style.height = '720px';
    f.style.maxWidth = 'none';
    link.parentNode.replaceChild(f, link);
    inline.push(f);
  }
  window.addEventListener('message', function (e) {
    if (e.origin !== home || !e.data || e.data.type !== 'methodepay:height') return;
    var h = Number(e.data.height);
    if (!(h > 0 && h < 20000)) return;
    inline.forEach(function (f) {
      if (f.contentWindow === e.source) f.style.height = Math.max(200, h) + 'px';
    });
  });

  var open = null;
  function close() {
    if (!open) return;
    open.box.remove();
    document.documentElement.style.overflow = open.overflow;
    document.removeEventListener('keydown', open.key, true);
    if (open.from && open.from.focus) open.from.focus();
    open = null;
  }
  function popup(url, link) {
    close();
    var box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Checkout');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(10,14,26,.6);display:flex;align-items:center;justify-content:center;padding:min(4vh,32px) min(4vw,24px);box-sizing:border-box';
    var card = document.createElement('div');
    card.style.cssText = 'position:relative;width:100%;max-width:980px;height:100%;border-radius:16px;overflow:hidden;background:#fff;box-shadow:0 24px 80px rgba(0,0,0,.4)';
    var f = frame(url, 'Checkout');
    f.style.height = '100%';
    var x = document.createElement('button');
    x.type = 'button';
    x.setAttribute('aria-label', 'Close checkout');
    x.textContent = '\u00d7';
    x.style.cssText = 'position:absolute;top:10px;right:22px;z-index:1;width:36px;height:36px;padding:0;border:0;border-radius:50%;background:rgba(17,24,39,.8);color:#fff;font:400 24px/36px sans-serif;text-align:center;cursor:pointer';
    x.onclick = close;
    box.onclick = function (e) {
      if (e.target === box) close();
    };
    var key = function (e) {
      if (e.key === 'Escape') close();
    };
    card.appendChild(f);
    card.appendChild(x);
    box.appendChild(card);
    open = { box: box, key: key, from: link, overflow: document.documentElement.style.overflow };
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('keydown', key, true);
    document.body.appendChild(box);
    x.focus();
  }

  document.addEventListener('click', function (e) {
    var link = e.target && e.target.closest && e.target.closest('a[data-methodepay="popup"]');
    // Leave "open in a new tab" alone.
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
    var url = checkout(link);
    if (!url) return;
    e.preventDefault();
    popup(url, link);
  });

  function scan() {
    document.querySelectorAll('a[data-methodepay="inline"]').forEach(mount);
  }
  function start() {
    scan();
    // Page builders add their blocks after the page has loaded.
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
})();
