/* Consentimento de cookies â€” LGPD */
(function () {
  'use strict';
  var KEY = 'myl_cookie_consent_v1';
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
  var style = document.createElement('style');
  style.textContent = [
    '#cookie-banner{position:fixed;z-index:99999;left:18px;right:18px;bottom:18px;max-width:760px;margin:auto;padding:20px;background:#160d1d;color:#fff;border:1px solid rgba(255,255,255,.16);border-radius:18px;box-shadow:0 18px 60px rgba(0,0,0,.48);font:14px/1.55 Inter,Arial,sans-serif}',
    '#cookie-banner[hidden],#cookie-settings[hidden]{display:none!important}',
    '#cookie-banner h2,#cookie-settings h2{margin:0 0 7px;font-size:17px;color:#fff}',
    '#cookie-banner p,#cookie-settings p{margin:0 0 14px;color:#d2c8d8}',
    '.cookie-actions{display:flex;gap:9px;flex-wrap:wrap}',
    '.cookie-actions button{border:1px solid rgba(255,255,255,.22);border-radius:10px;padding:10px 14px;background:transparent;color:#fff;font:600 13px Inter,Arial,sans-serif;cursor:pointer}',
    '.cookie-actions .cookie-primary{background:#ff2d8f;border-color:#ff2d8f;color:#fff}',
    '#cookie-banner a{color:#ff8dc0;text-decoration:underline}',
    '#cookie-settings{position:fixed;z-index:100000;inset:0;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:18px}',
    '#cookie-settings .cookie-panel{width:min(100%,520px);padding:22px;background:#160d1d;border:1px solid rgba(255,255,255,.18);border-radius:18px;color:#fff;box-shadow:0 20px 70px #0009}',
    '.cookie-option{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-top:1px solid rgba(255,255,255,.1);color:#eee}',
    '.cookie-option small{display:block;color:#b9adbf;margin-top:3px}',
    '@media(max-width:520px){#cookie-banner{left:10px;right:10px;bottom:10px;padding:16px}.cookie-actions button{flex:1}}'
  ].join('');
  document.head.appendChild(style);

  var banner = document.createElement('section');
  banner.id = 'cookie-banner';
  banner.setAttribute('role', 'dialog');
  banner.setAttribute('aria-label', 'PreferÃªncias de cookies');
  banner.hidden = !!saved;
  banner.innerHTML = '<h2> sua privacidade importa ðŸª</h2><p>Usamos apenas cookies e armazenamento essenciais para o site, login e seguranÃ§a. Cookies opcionais de anÃ¡lise/marketing ficam desligados atÃ© vocÃª autorizar. VocÃª pode mudar sua escolha depois.</p><div class="cookie-actions"><button type="button" class="cookie-primary" data-cookie="accept">Aceitar opcionais</button><button type="button" data-cookie="reject">Rejeitar opcionais</button><button type="button" data-cookie="settings">Personalizar</button></div>';
  document.body.appendChild(banner);

  var settings = document.createElement('div');
  settings.id = 'cookie-settings';
  settings.hidden = true;
  settings.innerHTML = '<div class="cookie-panel" role="dialog" aria-modal="true" aria-labelledby="cookie-title"><h2 id="cookie-title">PreferÃªncias de cookies</h2><p>Os itens essenciais sÃ£o necessÃ¡rios para login, checkout, seguranÃ§a e funcionamento do site. NÃ£o podem ser desligados.</p><div class="cookie-option"><span>Essenciais<small>AutenticaÃ§Ã£o, seguranÃ§a e preferÃªncias de consentimento</small></span><strong>Sempre ativos</strong></div><label class="cookie-option"><span>AnÃ¡lise<small>MediÃ§Ã£o de visitas e desempenho (nÃ£o ativada sem consentimento)</small></span><input id="cookie-analytics" type="checkbox"></label><label class="cookie-option"><span>Marketing<small>Publicidade personalizada e mediÃ§Ã£o de campanhas</small></span><input id="cookie-marketing" type="checkbox"></label><div class="cookie-actions"><button type="button" class="cookie-primary" id="cookie-save">Salvar escolhas</button><button type="button" id="cookie-cancel">Cancelar</button></div></div>';
  document.body.appendChild(settings);

  function save(value) {
    var consent = { necessary: true, analytics: !!value.analytics, marketing: !!value.marketing, updatedAt: new Date().toISOString() };
    try { localStorage.setItem(KEY, JSON.stringify(consent)); } catch (_) {}
    banner.hidden = true;
    settings.hidden = true;
    window.dispatchEvent(new CustomEvent('cookie-consent-updated', { detail: consent }));
  }
  banner.addEventListener('click', function (event) {
    var action = event.target.getAttribute('data-cookie');
    if (action === 'accept') save({ analytics: true, marketing: true });
    if (action === 'reject') save({ analytics: false, marketing: false });
    if (action === 'settings') {
      var current = saved || {};
      document.getElementById('cookie-analytics').checked = !!current.analytics;
      document.getElementById('cookie-marketing').checked = !!current.marketing;
      settings.hidden = false;
    }
  });
  document.getElementById('cookie-save').addEventListener('click', function () {
    save({ analytics: document.getElementById('cookie-analytics').checked, marketing: document.getElementById('cookie-marketing').checked });
  });
  document.getElementById('cookie-cancel').addEventListener('click', function () { settings.hidden = true; });
  window.openCookieSettings = function () {
    var current = {};
    try { current = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) {}
    document.getElementById('cookie-analytics').checked = !!current.analytics;
    document.getElementById('cookie-marketing').checked = !!current.marketing;
    settings.hidden = false;
  };
  {
    var footer = document.querySelector('.footer-links, .enter-foot');
    if (footer) {
      var link = document.createElement('button');
      link.type = 'button';
      link.textContent = 'PreferÃªncias de cookies';
      link.style.cssText = 'border:0;background:none;color:inherit;text-decoration:underline;cursor:pointer;font:inherit;padding:6px';
      link.addEventListener('click', window.openCookieSettings);
      footer.appendChild(link);
    }
  }
})();

