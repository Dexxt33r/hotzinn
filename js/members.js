/* ============================================================
   MYLENA — área de membros
   Lista produtos comprados, gera URLs assinadas e abre o
   player custom (js/player.js) com marca d'água por usuário.
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.MYLENA_CONFIG || {};
  var BUCKET = 'privado';
  var SIGNED_TTL = 60 * 60; // 1h — renova ao recarregar

  var $ = function (id) { return document.getElementById(id); };
  var state = {
    products: {},   // product_id -> { name, description, tracks: [] }
    userEmail: '',
    client: null
  };

  function show(which) {
    ['loading', 'noAuth', 'noAccess', 'content'].forEach(function (id) {
      var el = $(id);
      if (el) el.hidden = id !== which;
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function human(size) {
    if (!size) return '';
    var u = ['B', 'KB', 'MB', 'GB'];
    var i = Math.floor(Math.log(size) / Math.log(1024));
    return (size / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i];
  }

  function fmtDur(sec) {
    if (!isFinite(sec) || sec <= 0) return '';
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + String(s).padStart(2, '0');
  }

  /* ---------- player ---------- */
  function openPlayer(productId, index) {
    var p = state.products[productId];
    if (!p || !p.tracks.length) return;

    var videos = p.tracks.filter(function (t) { return t.kind === 'video'; });
    var target = p.tracks[index];
    var list = target && target.kind === 'video' ? videos : p.tracks;
    var startAt = Math.max(0, list.indexOf(target));

    window.MylenaPlayer.open({
      playlist: list.map(function (t) {
        return { src: t.url, name: t.label, duration: t.duration };
      }),
      index: startAt,
      watermark: state.userEmail || 'acesso pessoal',
      title: p.name
    });
  }

  /* ---------- boot ---------- */
  async function boot() {
    if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || !window.supabase) {
      console.warn('[members] Supabase não configurado.');
      show('noAuth');
      return;
    }

    var client = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    state.client = client;

    var logoutBtn = $('logoutBtn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async function () {
        await client.auth.signOut();
        location.href = 'index.html';
      });
    }

    var sess = await client.auth.getSession();
    var session = sess.data.session;
    if (!session) session = await waitForHashSession(client);
    if (!session) { show('noAuth'); return; }

    var user = session.user;
    state.userEmail = user.email || '';
    $('memberEmail').textContent = user.email || '';

    var prof = await client.from('profiles').select('name, email').eq('id', user.id).maybeSingle();
    if (prof.data && prof.data.name) $('memberName').textContent = prof.data.name.split(' ')[0];

    var ent = await client
      .from('entitlements')
      .select('product_id, granted_at, expires_at')
      .eq('user_id', user.id);

    var valid = (ent.data || []).filter(function (e) {
      return !e.expires_at || new Date(e.expires_at) > new Date();
    });

    if (!valid.length) { show('noAccess'); return; }

    var prods = await client
      .from('products')
      .select('id, name, description')
      .in('id', valid.map(function (e) { return e.product_id; }));

    var byId = {};
    (prods.data || []).forEach(function (p) { byId[p.id] = p; });

    var root = $('products');
    root.innerHTML = '';

    for (var i = 0; i < valid.length; i++) {
      var e = valid[i];
      var p = byId[e.product_id] || { name: e.product_id, description: '' };
      state.products[e.product_id] = {
        name: p.name,
        description: p.description || '',
        tracks: []
      };

      var block = document.createElement('section');
      block.className = 'member-product';
      block.innerHTML =
        '<div class="member-product-head">' +
          '<h2>' + esc(p.name) + '</h2>' +
          '<p>' + esc(p.description || '') + '</p>' +
          (e.expires_at
            ? '<span class="member-exp">acesso até ' + new Date(e.expires_at).toLocaleDateString('pt-BR') + '</span>'
            : '<span class="member-exp life">acesso vitalício</span>') +
        '</div>' +
        '<div class="member-tools">' +
          '<span class="member-count" id="count-' + esc(e.product_id) + '">carregando…</span>' +
          '<input class="member-search" type="search" placeholder="buscar vídeo…" ' +
                 'id="search-' + esc(e.product_id) + '" />' +
        '</div>' +
        '<div class="member-grid" id="grid-' + esc(e.product_id) + '">' +
          '<div class="member-empty">Carregando seu conteúdo…</div>' +
        '</div>';

      root.appendChild(block);
      await renderFolder(client, e.product_id);
    }

    show('content');
    setTimeout(scanThumbs, 60);
  }

  /* ---------- conteúdo ---------- */
  async function renderFolder(client, productId) {
    var grid = $('grid-' + productId);
    if (!grid) return;
    var store = state.products[productId];

    var list = await client.storage.from(BUCKET).list(productId, {
      limit: 1000,
      sortBy: { column: 'name', order: 'asc' }
    });

    var files = (list.data || []).filter(function (f) { return f.name && f.id; });

    if (list.error || !files.length) {
      grid.innerHTML = '<div class="member-empty">Nada aqui ainda. O conteúdo novo cai em breve.</div>';
      $('count-' + productId).textContent = '0 itens';
      return;
    }

    var paths = files.map(function (f) { return productId + '/' + f.name; });
    var signed = await signAll(client, paths);

    if (!signed || !signed.length) {
      grid.innerHTML = '<div class="member-empty">Não consegui liberar o conteúdo. Recarrega a página.</div>';
      $('count-' + productId).textContent = 'erro ao carregar';
      return;
    }

    var byPath = {};
    signed.forEach(function (s) { if (s && s.signedUrl) byPath[s.path] = s.signedUrl; });

    grid.innerHTML = '';

    var tracks = [];
    var videoCount = 0;

    files.forEach(function (f) {
      var path = productId + '/' + f.name;
      var url = byPath[path];
      if (!url) return;

      var lower = f.name.toLowerCase();
      var isVideo = /\.(mp4|webm|mov|m4v)$/.test(lower);
      var isImage = /\.(jpg|jpeg|png|webp|gif|avif)$/.test(lower);
      var kind = isVideo ? 'video' : isImage ? 'image' : 'file';

      var track = {
        kind: kind,
        url: url,
        name: f.name,
        label: isVideo ? ('Video ' + String(videoCount + 1).padStart(2, '0')) : cleanName(f.name),
        size: (f.metadata && f.metadata.size) || 0,
        duration: 0,
        index: tracks.length
      };
      tracks.push(track);

      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'member-card';
      card.setAttribute('data-name', isVideo ? ('video ' + String(videoCount + 1).padStart(2, '0')) : cleanName(f.name).toLowerCase());

      var badge = isVideo ? 'VÍDEO' : isImage ? 'FOTO' : 'ARQUIVO';
      var num = tracks.length;

      card.innerHTML =
        '<div class="member-thumb">' +
          '<span class="member-num">' + String(num).padStart(2, '0') + '</span>' +
          (isVideo
            ? '<div class="member-play" aria-hidden="true">' +
                '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>' +
              '</div>'
            : '') +
          '<div class="member-meta">' +
            '<b>' + badge + '</b>' +
            '<span class="member-dur">' + human(track.size) + '</span>' +
          '</div>' +
        '</div>';

      card.addEventListener('click', function () {
        openPlayer(productId, track.index);
      });

      grid.appendChild(card);
      if (isVideo) videoCount++;

      if (isVideo) queueThumb(card.querySelector('.member-thumb'), url, track);
    });

    store.tracks = tracks;

    var countEl = $('count-' + productId);
    if (countEl) {
      countEl.textContent = tracks.length + (tracks.length === 1 ? ' item' : ' itens') +
        (videoCount ? ' • ' + videoCount + (videoCount === 1 ? ' vídeo' : ' vídeos') : '');
    }

    if (!tracks.length) {
      grid.innerHTML = '<div class="member-empty">Nada aqui ainda. O conteúdo novo cai em breve.</div>';
    }

    wireSearch(productId);
  }

  /* assina em lotes (limite por request no Storage) */
  async function signAll(client, paths) {
    var out = [];
    var CHUNK = 50;
    for (var i = 0; i < paths.length; i += CHUNK) {
      var part = paths.slice(i, i + CHUNK);
      var res = await client.storage.from(BUCKET).createSignedUrls(part, SIGNED_TTL);
      if (res.error) {
        console.warn('[members] sign error', res.error.message || res.error);
        continue;
      }
      (res.data || []).forEach(function (s) { out.push(s); });
    }
    return out;
  }

  /* thumbnails: carrega só os cards que estão perto da tela.
     Usa IntersectionObserver quando disponível, com fallback por scroll. */
  var pendingThumbs = [];

  function queueThumb(host, url, track) {
    pendingThumbs.push({ host: host, url: url + '#t=0.3', track: track });
    scanThumbs();
  }

  function scanThumbs() {
    if (!pendingThumbs.length) return;
    var vh = window.innerHeight || 800;
    var left = [];
    pendingThumbs.forEach(function (item) {
      var r = item.host.getBoundingClientRect();
      if (!r.width && !r.height) { left.push(item); return; }
      if (r.bottom > -200 && r.top < vh + 200) {
        mountThumb(item.host, item.url, item.track);
      } else {
        left.push(item);
      }
    });
    pendingThumbs = left;
  }

  var thumbTimer = null;

  function onScrollScan() {
    if (thumbTimer) return;
    thumbTimer = setTimeout(function () {
      thumbTimer = null;
      scanThumbs();
    }, 90);
  }

  window.addEventListener('scroll', onScrollScan, { passive: true });
  window.addEventListener('resize', onScrollScan, { passive: true });
  window.addEventListener('load', onScrollScan);

  /* rede de segurança: se algum evento se perder, varre a cada 1,2s */
  var thumbSweep = setInterval(function () {
    if (!pendingThumbs.length) { clearInterval(thumbSweep); return; }
    scanThumbs();
  }, 1200);

  function mountThumb(host, thumbUrl, track) {
    var v = document.createElement('video');
    v.src = thumbUrl;
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    v.disablePictureInPicture = true;
    v.addEventListener('loadedmetadata', function () {
      track.duration = v.duration || 0;
      var durEl = host.querySelector('.member-dur');
      if (durEl && track.duration) durEl.textContent = fmtDur(track.duration);
      v.currentTime = Math.min(0.4, (v.duration || 1) * 0.05);
    });
    host.insertBefore(v, host.firstChild);
  }

  function cleanName(name) {
    return String(name)
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function wireSearch(productId) {
    var input = $('search-' + productId);
    if (!input) return;
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      var grid = $('grid-' + productId);
      if (!grid) return;
      Array.prototype.forEach.call(grid.querySelectorAll('.member-card'), function (card) {
        var match = !q || (card.getAttribute('data-name') || '').indexOf(q) !== -1;
        card.style.display = match ? '' : 'none';
      });
    });
  }

  /* O Supabase entrega a sessão depois do hash em alguns fluxos */
  function waitForHashSession(client) {
    return new Promise(function (resolve) {
      var done = false;
      client.auth.onAuthStateChange(function (_e, s) {
        if (s && !done) { done = true; resolve(s); }
      });
      setTimeout(async function () {
        if (done) return;
        var r = await client.auth.getSession();
        resolve(r.data.session || null);
      }, 2500);
    });
  }

  boot();
})();
