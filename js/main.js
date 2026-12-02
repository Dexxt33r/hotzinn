/* ============================================================
   MYLENA — comportamento do site
   ============================================================ */
(function () {
  'use strict';

  /* ---------- CONFIG (preencha com seus links) ---------- */
  /* Cole aqui o link de cada plano (Kiwify, Cakto, Perfect Pay, Telegram, WhatsApp…) */
  var PLAN_LINKS = {
    provadinha: '',   /* FILL: link do plano Provadinha */
    completo:   '',   /* FILL: link do plano Completo */
    semlimites: ''    /* FILL: link do plano Sem Limites */
  };
  var CHECKOUT_URL = ''; /* FILL opcional: link único para todos os botões */

  /* ---------- age gate ---------- */
  var gate = document.getElementById('ageGate');
  var gateYes = document.getElementById('gateYes');
  var gateNo = document.getElementById('gateNo');
  var KEY = 'mylena_age_ok';

  function closeGate() {
    if (!gate) return;
    gate.classList.add('hidden');
    document.body.classList.remove('locked');
    try { localStorage.setItem(KEY, '1'); } catch (e) {}
  }

  if (gate) {
    var ok = false;
    try { ok = localStorage.getItem(KEY) === '1'; } catch (e) {}
    if (ok) {
      gate.classList.add('hidden');
    } else {
      document.body.classList.add('locked');
    }

    if (gateYes) gateYes.addEventListener('click', closeGate);
    if (gateNo) gateNo.addEventListener('click', function () {
      window.location.href = 'https://www.google.com';
    });
  }

  /* ---------- nav ---------- */
  var nav = document.getElementById('nav');
  function onScroll() {
    if (!nav) return;
    if (window.scrollY > 30) nav.classList.add('scrolled');
    else nav.classList.remove('scrolled');

    var sticky = document.getElementById('stickyCta');
    if (sticky) {
      if (window.scrollY > 600) sticky.classList.add('show');
      else sticky.classList.remove('show');
    }
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- mobile menu ---------- */
  var burger = document.getElementById('navBurger');
  var menu = document.createElement('div');
  menu.className = 'mobile-menu';
  menu.innerHTML =
    '<a href="#chat">Falar comigo</a>' +
    '<a href="#privados">Privadinhos</a>' +
    '<a href="#planos">Planos</a>' +
    '<a href="#faq">Dúvidas</a>' +
    '<a class="nav-bought" href="entrar.html">Já comprei</a>' +
    '<a class="btn btn-primary" href="#chat">Entrar no chat</a>';
  document.body.appendChild(menu);

  if (burger) {
    burger.addEventListener('click', function () {
      menu.classList.toggle('open');
      burger.classList.toggle('active');
    });
    menu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () {
        menu.classList.remove('open');
        burger.classList.remove('active');
      });
    });
  }

  /* ---------- reveal on scroll ---------- */
  var revealTargets = document.querySelectorAll(
    '.section-head, .chat-shell, .g-item, .quotes blockquote, .plan, .faq details, .gallery-cta'
  );
  revealTargets.forEach(function (el) { el.classList.add('reveal'); });

  if ('IntersectionObserver' in window) {
    var ro = new IntersectionObserver(function (entries) {
      entries.forEach(function (en, i) {
        if (en.isIntersecting) {
          en.target.style.transitionDelay = Math.min(i * 40, 240) + 'ms';
          en.target.classList.add('in');
          ro.unobserve(en.target);
        }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    revealTargets.forEach(function (el) { ro.observe(el); });
  } else {
    revealTargets.forEach(function (el) { el.classList.add('in'); });
  }

  /* ---------- counters ---------- */
  function animateCount(el) {
    var target = parseInt(el.getAttribute('data-count'), 10) || 0;
    var start = performance.now();
    var dur = 1400;

    function tick(now) {
      var p = Math.min((now - start) / dur, 1);
      var eased = 1 - Math.pow(1 - p, 3);
      var val = Math.floor(target * eased);
      el.textContent = val.toLocaleString('pt-BR');
      if (p < 1) requestAnimationFrame(tick);
      else el.textContent = target.toLocaleString('pt-BR');
    }
    requestAnimationFrame(tick);
  }

  var counters = document.querySelectorAll('[data-count]');
  if ('IntersectionObserver' in window) {
    var co = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          animateCount(en.target);
          co.unobserve(en.target);
        }
      });
    }, { threshold: 0.6 });
    counters.forEach(function (c) { co.observe(c); });
  } else {
    counters.forEach(animateCount);
  }

  /* ---------- countdown ---------- */
  var cdH = document.getElementById('cd-h');
  var cdM = document.getElementById('cd-m');
  var cdS = document.getElementById('cd-s');

  function tickCountdown() {
    if (!cdH) return;
    var nowT = new Date();
    var end = new Date(nowT);
    end.setHours(23, 59, 59, 0);

    var diff = Math.max(0, end - nowT);
    var h = Math.floor(diff / 3.6e6);
    var m = Math.floor((diff % 3.6e6) / 6e4);
    var s = Math.floor((diff % 6e4) / 1000);

    cdH.textContent = String(h).padStart(2, '0');
    cdM.textContent = String(m).padStart(2, '0');
    cdS.textContent = String(s).padStart(2, '0');
  }
  if (cdH) {
    tickCountdown();
    setInterval(tickCountdown, 1000);
  }

  /* ---------- timer da promo (banner) ---------- */
  var promoEl = document.getElementById('promoTimer');
  if (promoEl) {
    var tickPromo = function () {
      var now = new Date();
      var end = new Date(now);
      end.setHours(23, 59, 59, 0);
      var left = Math.max(0, end - now);

      var h = Math.floor(left / 3.6e6);
      var m = Math.floor((left % 3.6e6) / 6e4);
      var s = Math.floor((left % 6e4) / 1000);

      promoEl.textContent =
        String(h).padStart(2, '0') + ':' +
        String(m).padStart(2, '0') + ':' +
        String(s).padStart(2, '0');
    };
    tickPromo();
    setInterval(tickPromo, 1000);
  }

  /* ---------- gallery unlock ---------- */
  var gallery = document.getElementById('gallery');
  window.unlockGallery = function () {
    if (!gallery) return;
    var items = gallery.querySelectorAll('.g-item.locked');
    items.forEach(function (item, i) {
      setTimeout(function () {
        item.classList.remove('locked');
        item.classList.add('unlocked');
        var lock = item.querySelector('.g-lock');
        if (lock) lock.style.display = 'none';
        /* vídeo começa a tocar mudo ao desbloquear */
        var v = item.querySelector('video');
        if (v) { v.muted = true; v.play().catch(function () {}); }
      }, i * 90);
    });
  };

  if (gallery) {
    gallery.querySelectorAll('.g-item').forEach(function (item) {
      item.addEventListener('click', function () {
        if (item.classList.contains('locked')) {
          var chat = document.getElementById('chat');
          if (chat) chat.scrollIntoView({ behavior: 'smooth' });
        }
      });
      /* hover preview de vídeo */
      var v = item.querySelector('video');
      if (v) {
        item.addEventListener('mouseenter', function () { v.play().catch(function () {}); });
        item.addEventListener('mouseleave', function () { v.pause(); });
      }
    });
  }

  /* ---------- checkout ---------- */
  document.querySelectorAll('[data-checkout]').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      var plan = btn.getAttribute('data-checkout');
      var auth = window.MylenaAuth;
      var url = (PLAN_LINKS[plan] || CHECKOUT_URL || '').trim();

      /* 1) Supabase configurado: exige login e abre o checkout da Edge Function */
      if (auth && auth.configured) {
        e.preventDefault();
        if (!auth.session) {
          auth.open('signup', plan);
          return;
        }
        auth.startCheckout(plan);
        return;
      }

      /* 2) Link estático configurado */
      if (url) {
        window.location.href = url;
        return;
      }

      /* 3) Fallback: leva pro chat */
      e.preventDefault();
      var chat = document.getElementById('chat');
      if (chat) chat.scrollIntoView({ behavior: 'smooth' });
    });
  });

  /* ---------- vídeo do hero/gallery autoplay mudo ---------- */
  document.querySelectorAll('video[autoplay]').forEach(function (v) {
    v.muted = true;
    v.play().catch(function () {});
  });

  /* ---------- ano ---------- */
  var y = document.getElementById('year');
  if (y) y.textContent = new Date().getFullYear();

  /* ---------- smooth anchors ---------- */
  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href');
      if (id === '#' || id.length < 2) return;
      var target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      var top = target.getBoundingClientRect().top + window.scrollY - 70;
      window.scrollTo({ top: top, behavior: 'smooth' });
    });
  });
})();
