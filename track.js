/*
 * track.js — cookieless event tracker for site-insights.
 *
 * Sends small JSON beacons to the Cloudflare Worker named in data-endpoint:
 *   view     once per page load
 *   click    any element with data-goatcounter-click="name" (same attribute GoatCounter uses)
 *   scroll   when the reader passes 25 / 50 / 75 / 100 % of the page
 *   engaged  seconds the tab was actually visible, sent when the tab is hidden or closed
 *
 * Nothing is written to the visitor's device: no cookies, no localStorage.
 * The page-view id below lives only in memory and is gone when the page closes.
 * If the browser sends Global Privacy Control (GPC), nothing is sent at all.
 */
(function () {
  "use strict";

  var script = document.currentScript;
  var ENDPOINT = script && script.getAttribute("data-endpoint");
  if (!ENDPOINT) return;
  ENDPOINT = ENDPOINT.replace(/\/+$/, "") + "/e";

  if (script.getAttribute("data-respect-gpc") !== "false" && navigator.globalPrivacyControl === true) return;

  // ---- context for this page load -------------------------------------
  function randomId() {
    var a = new Uint8Array(9), s = "", chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < a.length; i++) s += chars[a[i] % chars.length];
    return s + Date.now().toString(36).slice(-4);
  }

  var params = new URLSearchParams(location.search);
  var rawRef = params.get("ref") || params.get("utm_source") || params.get("src") || "";
  var ref = /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(rawRef) ? rawRef.toLowerCase() : null;

  var referrer = null;
  try {
    if (document.referrer) {
      var h = new URL(document.referrer).hostname;
      if (h && h !== location.hostname) referrer = h;
    }
  } catch (e) {}

  var vid = randomId();

  function send(type, name, value) {
    var payload = JSON.stringify({
      t: type,
      n: name || null,
      v: value == null ? null : value,
      p: location.pathname,
      r: ref,
      rf: referrer,
      vid: vid
    });
    try {
      // A string body is sent as text/plain, so no CORS preflight is needed.
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, payload)) return;
    } catch (e) {}
    try {
      fetch(ENDPOINT, { method: "POST", body: payload, keepalive: true, mode: "cors",
        headers: { "Content-Type": "text/plain" } }).catch(function () {});
    } catch (e) {}
  }

  // ---- page view ------------------------------------------------------
  send("view");

  // ---- clicks ---------------------------------------------------------
  function onClick(e) {
    if (e.type === "auxclick" && e.button !== 1) return; // middle click only
    var el = e.target && e.target.closest && e.target.closest("[data-goatcounter-click]");
    if (el) send("click", el.getAttribute("data-goatcounter-click"));
  }
  document.addEventListener("click", onClick, true);
  document.addEventListener("auxclick", onClick, true);

  // ---- scroll depth ---------------------------------------------------
  var marks = [25, 50, 75, 100], reached = {}, ticking = false;
  function checkScroll() {
    ticking = false;
    var doc = document.documentElement;
    var seen = (window.scrollY || doc.scrollTop) + window.innerHeight;
    var pct = Math.min(100, Math.round((seen / Math.max(doc.scrollHeight, 1)) * 100));
    for (var i = 0; i < marks.length; i++) {
      var m = marks[i];
      if (pct >= m - 2 && !reached[m]) { // -2 so rounding never blocks 100%
        reached[m] = true;
        send("scroll", null, m);
      }
    }
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; window.requestAnimationFrame(checkScroll); }
  }, { passive: true });
  window.addEventListener("load", checkScroll);

  // ---- engaged time (only while the tab is visible) --------------------
  var visibleMs = 0, visibleSince = document.visibilityState === "visible" ? Date.now() : null, lastSent = 0;
  function flush() {
    if (visibleSince != null) { visibleMs += Date.now() - visibleSince; visibleSince = null; }
    var secs = Math.round(visibleMs / 1000);
    if (secs >= 1 && secs > lastSent) { lastSent = secs; send("engaged", null, secs); }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
    else visibleSince = Date.now();
  });
  window.addEventListener("pagehide", flush);
})();
