// Opt-in Google Analytics 4. Nothing loads until the visitor clicks "Allow" (GDPR / Dutch cookie law).
// Only feature usage is sent (which model, mic, speak, attachments): never chat text, audio, images or files.
// Hooks into the page with event delegation, so index.html needs only the <script> tag.
const GA_ID = 'G-D6WLCVSJ1F'; // GA4 measurement ID, e.g. 'G-ABC123XYZ'. Empty = analytics off, no banner.
const KEY = 'ga-consent';

let on = false;
const store = { get: () => { try { return localStorage.getItem(KEY); } catch { return null; } },
                set: v => { try { localStorage.setItem(KEY, v); } catch {} } };

function start() {
  if (on) return; on = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  gtag('js', new Date());
  gtag('config', GA_ID);
  const s = document.createElement('script');
  s.async = true; s.src = `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;
  document.head.append(s);
}
const track = (name, params = {}) => on && gtag('event', name, params);

function banner() {
  const b = document.createElement('div');
  b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Analytics consent');
  b.style.cssText = 'position:fixed;left:16px;right:16px;bottom:16px;max-width:620px;margin:0 auto;z-index:10;' +
    'background:var(--acid);border:3px solid #000;box-shadow:6px 6px 0 #000;padding:14px 16px;' +
    'font:700 13px/1.5 "JetBrains Mono",monospace;display:flex;flex-wrap:wrap;gap:10px;align-items:center';
  b.innerHTML = '<span style="flex:1 1 280px">Can I count visits with Google Analytics? It only sees which features you use, never your chats, voice or files.</span>' +
    '<button data-v="yes" style="padding:8px 14px">Allow</button>' +
    '<button data-v="no" style="padding:8px 14px;background:var(--paper)">No thanks</button>';
  b.onclick = e => {
    const v = e.target.dataset?.v; if (!v) return;
    store.set(v); b.remove(); if (v === 'yes') start();
  };
  document.body.append(b);
}

if (GA_ID) {
  const c = store.get();
  if (c === 'yes') start(); else if (c !== 'no') banner();

  const $ = id => document.getElementById(id);
  const val = id => $(id)?.value;
  document.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.classList.contains('card')) track('model_load', { model: t.querySelector('b')?.textContent });
    else if (t.id === 'mic' && !t.classList.contains('rec')) track('mic_start', { stt: val('stt')?.split('/').pop(), lang: val('lang') });
    else if (t.classList.contains('speak') && t.textContent.includes('Speak')) track('speak', { voice: val('voice') });
    else if (t.id === 'switch') track('model_switch');
  }, true);
  document.addEventListener('change', e => {
    if (e.target.id === 'file' && e.target.files?.length) track('file_attach', { kind: e.target.files[0].type.split('/')[0] || 'file' });
    else if (e.target.id === 'auto' && e.target.checked) track('auto_speak_on', { voice: val('voice') });
  }, true);
  document.addEventListener('submit', e => {
    if (e.target.id === 'form') track('message_sent', { model: $('modelName')?.textContent.split(' //')[0] });
  }, true);
}
