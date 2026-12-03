/* ============================================================
   MYLENA — autenticação Supabase + gate de conteúdo
   ============================================================ */
(function () {
  'use strict';

  var CFG = window.MYLENA_CONFIG || {};
  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);

  var client = configured
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  var state = {
    session: null,
    profile: null,
    entitlements: [],
    pendingPlan: null,
    mode: 'login',
    busy: false,
    error: ''
  };

  /* ---------- DOM ---------- */
  var modal, form, emailInput, passInput, titleEl, submitEl, switchEl, errorEl, closeEl;

  function buildModal() {
    if (document.getElementById('authModal')) return;

    modal = document.createElement('div');
    modal.className = 'auth-overlay';
    modal.id = 'authModal';
    modal.innerHTML =
      '<div class="auth-card" role="dialog" aria-modal="true" aria-labelledby="authTitle">' +
        '<button class="auth-close" id="authClose" aria-label="Fechar">×</button>' +
        '<div class="auth-logo">M</div>' +
        '<h2 id="authTitle">Entrar</h2>' +
        '<p class="auth-sub">Acessa o privado completo. Sem spam, sem enrolação.</p>' +
        '<form id="authForm" novalidate>' +
          '<label>E-mail<input type="email" id="authEmail" placeholder="voce@email.com" autocomplete="email" required /></label>' +
          '<label>Senha<input type="password" id="authPass" placeholder="mínimo 6 caracteres" autocomplete="current-password" minlength="6" required /></label>' +
          '<p class="auth-error" id="authError"></p>' +
          '<button class="btn btn-primary btn-block" type="submit" id="authSubmit">Entrar</button>' +
        '</form>' +
        '<p class="auth-switch" id="authSwitch"></p>' +
        '<p class="auth-foot">Conteúdo para maiores de 18 anos. Ao entrar você confirma sua idade.</p>' +
      '</div>';

    document.body.appendChild(modal);

    form = modal.querySelector('#authForm');
    emailInput = modal.querySelector('#authEmail');
    passInput = modal.querySelector('#authPass');
    titleEl = modal.querySelector('#authTitle');
    submitEl = modal.querySelector('#authSubmit');
    switchEl = modal.querySelector('#authSwitch');
    errorEl = modal.querySelector('#authError');
    closeEl = modal.querySelector('#authClose');

    form.addEventListener('submit', onSubmit);
    closeEl.addEventListener('click', close);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) close();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modal.classList.contains('open')) close();
    });
    switchEl.addEventListener('click', function (e) {
      var t = e.target.closest('[data-mode]');
      if (!t) return;
      setMode(t.getAttribute('data-mode'));
    });
  }

  function setMode(mode) {
    state.mode = mode;
    state.error = '';
    if (errorEl) errorEl.textContent = '';
    if (!modal) return;

    if (mode === 'signup') {
      titleEl.textContent = 'Criar conta';
      submitEl.textContent = 'Criar minha conta';
      passInput.autocomplete = 'new-password';
      switchEl.innerHTML = state.pendingPlan ? 'Já tem conta? <b data-mode="login">Entrar</b>' : '';
    } else {
      titleEl.textContent = 'Entrar';
      submitEl.textContent = 'Entrar';
      passInput.autocomplete = 'current-password';
      switchEl.innerHTML = state.pendingPlan ? 'Primeira compra? <b data-mode="signup">Criar conta</b>' : '';
    }
  }

  function showError(msg) {
    state.error = msg || '';
    if (errorEl) errorEl.textContent = state.error;
  }

  function open(mode, plan) {
    if (!configured) {
      console.warn('[auth] Supabase não configurado — preencha js/config.js');
      return false;
    }
    buildModal();
    state.pendingPlan = plan || null;
    setMode(mode || (plan ? 'signup' : 'login'));
    modal.classList.add('open');
    document.body.classList.add('locked');
    setTimeout(function () { emailInput.focus(); }, 120);
    return true;
  }

  function close() {
    if (!modal) return;
    modal.classList.remove('open');
    document.body.classList.remove('locked');
  }

  /* ---------- auth flow ---------- */
  async function onSubmit(e) {
    e.preventDefault();
    if (state.busy) return;

    var email = (emailInput.value || '').trim();
    var pass = passInput.value || '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showError('Digita um e-mail válido.');
    }
    if (pass.length < 6) {
      return showError('A senha precisa de pelo menos 6 caracteres.');
    }

    state.busy = true;
    submitEl.disabled = true;
    submitEl.textContent = state.mode === 'signup' ? 'Criando…' : 'Entrando…';
    showError('');

    try {
      if (state.mode === 'signup') {
        var su = await client.auth.signUp({
          email: email,
          password: pass,
          options: { data: { source: 'checkout' } }
        });
        if (su.error) throw su.error;

        if (!su.data.session) {
          /* Confirmação de e-mail precisa estar desligada no Supabase.
             Assim o cadastro entra sem disparar e-mail de confirmação. */
          showError('O cadastro não concluiu o login. Verifique se “Confirm email” está desligado no Supabase Auth.');
          submitEl.disabled = false;
          submitEl.textContent = 'Criar minha conta';
          return;
        }
      } else {
        var si = await client.auth.signInWithPassword({ email: email, password: pass });
        if (si.error) throw si.error;
      }

      await refresh();
      close();

      if (state.pendingPlan) {
        var plan = state.pendingPlan;
        state.pendingPlan = null;
        startCheckout(plan);
      }
    } catch (err) {
      showError(translateError(err));
    } finally {
      state.busy = false;
      submitEl.disabled = false;
      submitEl.textContent = state.mode === 'signup' ? 'Criar minha conta' : 'Entrar';
    }
  }

  function translateError(err) {
    var m = (err && err.message) || 'Algo deu errado.';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/already registered/i.test(m)) return 'Esse e-mail já tem conta. Faz login.';
    if (/Email not confirmed/i.test(m)) return 'Este e-mail ainda não foi confirmado. Entre em contato para liberar sua conta.';
    if (/rate limit/i.test(m)) return 'Muitas tentativas. Espera um pouco.';
    return m;
  }

  async function refresh() {
    if (!client) return;
    var s = await client.auth.getSession();
    state.session = s.data.session || null;

    if (!state.session) {
      state.profile = null;
      state.entitlements = [];
      renderNav();
      return;
    }

    var p = await client
      .from('profiles')
      .select('id, email, name')
      .eq('id', state.session.user.id)
      .maybeSingle();
    state.profile = p.data || null;

    var ent = await client
      .from('entitlements')
      .select('product_id, expires_at')
      .eq('user_id', state.session.user.id);
    state.entitlements = (ent.data || []).filter(function (e) {
      return !e.expires_at || new Date(e.expires_at) > new Date();
    });

    renderNav();
    applyEntitlements();
  }

  function hasEntitlement(plan) {
    if (!plan) return state.entitlements.length > 0;
    return state.entitlements.some(function (e) {
      return e.product_id === plan || e.product_id === 'completo' || e.product_id === 'semlimites';
    });
  }

  function applyEntitlements() {
    if (state.entitlements.length && typeof window.unlockGallery === 'function') {
      window.unlockGallery();
    }
  }

  /* ---------- checkout PIX (NexusPag) ---------- */
  var pix = {
    modal: null,
    ref: null,
    timer: null,
    poll: null,
    deadline: 0
  };

  function buildPixModal() {
    if (pix.modal) return pix.modal;

    var el = document.createElement('div');
    el.className = 'pix-overlay';
    el.id = 'pixModal';
    el.innerHTML =
      '<div class="pix-card" role="dialog" aria-modal="true" aria-labelledby="pixTitle">' +
        '<button class="auth-close" id="pixClose" aria-label="Fechar">×</button>' +
        '<div class="pix-head">' +
          '<span class="pix-tag">PIX</span>' +
          '<h2 id="pixTitle">Escaneia e libera agora</h2>' +
          '<p class="pix-sub" id="pixProduct">—</p>' +
        '</div>' +
        '<div class="pix-body" id="pixBody">' +
          '<div class="pix-qr"><div class="spinner"></div><span>Gerando seu QR…</span></div>' +
        '</div>' +
        '<p class="pix-foot" id="pixFoot">O acesso cai na hora depois do pagamento.</p>' +
      '</div>';

    document.body.appendChild(el);

    el.querySelector('#pixClose').addEventListener('click', closePix);
    el.addEventListener('click', function (e) {
      if (e.target === el) closePix();
    });

    pix.modal = el;
    return el;
  }

  function openPix() {
    buildPixModal();
    pix.modal.classList.add('open');
    document.body.classList.add('locked');
  }

  function closePix() {
    if (!pix.modal) return;
    pix.modal.classList.remove('open');
    document.body.classList.remove('locked');
    clearInterval(pix.timer);
    clearInterval(pix.poll);
    pix.timer = pix.poll = null;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function money(cents) {
    return 'R$ ' + (Number(cents || 0) / 100).toFixed(2).replace('.', ',');
  }

  function renderPix(data) {
    var body = pix.modal.querySelector('#pixBody');
    var foot = pix.modal.querySelector('#pixFoot');
    var title = pix.modal.querySelector('#pixTitle');
    var prod = pix.modal.querySelector('#pixProduct');

    if (data.product && data.product.name) {
      prod.textContent = data.product.name + ' · ' + money(data.amount * 100);
    }

    title.textContent = 'Escaneia e libera agora';
    foot.textContent = 'O acesso cai na hora depois do pagamento.';

    var qr = data.qr_image
      ? '<img src="' + esc(data.qr_image) + '" alt="QR Code PIX" />'
      : '<div class="pix-qr-fallback">Abre o app do banco e usa o código abaixo.</div>';

    body.innerHTML =
      '<div class="pix-qr">' + qr + '</div>' +
      '<button class="btn btn-ghost btn-block pix-copy" id="pixCopy">Copiar código PIX</button>' +
      '<div class="pix-status" id="pixStatus"><span class="pix-dot"></span> Aguardando o pagamento…</div>' +
      '<p class="pix-count" id="pixCount"></p>' +
      '<div class="pix-account-note"><strong>Seu acesso ? ?rea de membros</strong><span>Conta: ' + esc(state.session && state.session.user && state.session.user.email) + '</span><small>Guarde a senha que voc? escolheu no checkout. Ela ser? usada para entrar novamente em membros.html.</small></div>';
      '<div class="pix-account-note"><strong>Seu acesso ? ?rea de membros</strong><span>Conta: ' + esc(state.session && state.session.user && state.session.user.email) + '</span><small>Guarde a senha que voc? escolheu no checkout. Ela ser? usada para entrar novamente em membros.html.</small></div>';

    var copyBtn = body.querySelector('#pixCopy');
    copyBtn.addEventListener('click', function () {
      var code = data.copy_paste || '';
      if (!code) return;

      function done() {
        copyBtn.textContent = 'Copiado ✓';
        setTimeout(function () { copyBtn.textContent = 'Copiar código PIX'; }, 1800);
      }

      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(code).then(done, function () {
          fallbackCopy(code, done);
        });
      } else {
        fallbackCopy(code, done);
      }
    });

    var expires = data.expires_at ? new Date(data.expires_at).getTime() : Date.now() + 30 * 60 * 1000;
    startCountdown(expires);
  }

  function fallbackCopy(text, done) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
    done();
  }

  function startCountdown(expiresAt) {
    clearInterval(pix.timer);
    var el = pix.modal.querySelector('#pixCount');

    function tick() {
      var left = expiresAt - Date.now();
      if (!el) return;
      if (left <= 0) {
        el.textContent = 'QR expirado. Fecha e gera outro.';
        clearInterval(pix.timer);
        return;
      }
      var m = Math.floor(left / 60000);
      var s = Math.floor((left % 60000) / 1000);
      el.textContent = 'Vence em ' + m + ':' + (s < 10 ? '0' : '') + s;
    }

    tick();
    pix.timer = setInterval(tick, 1000);
  }

  function markPaid() {
    clearInterval(pix.timer);
    clearInterval(pix.poll);

    var body = pix.modal.querySelector('#pixBody');
    var title = pix.modal.querySelector('#pixTitle');
    var foot = pix.modal.querySelector('#pixFoot');

    title.textContent = 'Pagamento confirmado';
    foot.textContent = 'Abrindo seu conteúdo…';
    body.innerHTML =
      '<div class="pix-paid">' +
        '<div class="pix-check">✓</div>' +
        '<p>Acesso liberado.</p>' +
      '</div>';

    refresh();

    setTimeout(function () {
      window.location.href = 'membros.html?pago=1';
    }, 1400);
  }

  function pollStatus(reference) {
    clearInterval(pix.poll);

    var tries = 0;

    async function check() {
      tries++;
      try {
        var res = await client.functions.invoke('nexus-status', {
          body: { reference: reference }
        });
        if (!res.error && res.data && res.data.paid) {
          markPaid();
          return;
        }
      } catch (e) { /* silencioso, tenta de novo */ }

      // para de pollar depois de ~20 min
      if (tries > 400) clearInterval(pix.poll);
    }

    check();
    pix.poll = setInterval(check, 3000);
  }

  function renderCheckoutCredentials(plan) {
    var body = pix.modal.querySelector('#pixBody');
    var title = pix.modal.querySelector('#pixTitle');
    var prod = pix.modal.querySelector('#pixProduct');
    var foot = pix.modal.querySelector('#pixFoot');
    var loginMode = false;

    title.textContent = 'Finalize sua compra';
    prod.textContent = 'Crie seu acesso para receber o conteúdo';
    foot.textContent = 'A conta é criada dentro do checkout. Não precisa se cadastrar antes.';

    body.innerHTML =
      '<form class="pix-credentials" id="pixCredentials" novalidate>' +
        '<label>E-mail<input type="email" id="pixAccountEmail" autocomplete="email" placeholder="voce@email.com" required></label>' +
        '<label>Senha<input type="password" id="pixAccountPassword" autocomplete="new-password" minlength="6" placeholder="Mínimo de 6 caracteres" required></label>' +
        '<p class="pix-credentials-error" id="pixCredentialsError" role="alert"></p>' +
        '<button class="btn btn-primary btn-block" type="submit" id="pixCredentialsSubmit">Criar conta e gerar PIX</button>' +
        '<button class="pix-login-toggle" type="button" id="pixLoginToggle">Já tenho conta? Entrar</button>' +
      '</form>';

    var formEl = body.querySelector('#pixCredentials');
    var emailEl = body.querySelector('#pixAccountEmail');
    var passEl = body.querySelector('#pixAccountPassword');
    var errorEl = body.querySelector('#pixCredentialsError');
    var submitEl = body.querySelector('#pixCredentialsSubmit');
    var toggleEl = body.querySelector('#pixLoginToggle');

    toggleEl.addEventListener('click', function () {
      loginMode = !loginMode;
      title.textContent = loginMode ? 'Entre para continuar' : 'Finalize sua compra';
      submitEl.textContent = loginMode ? 'Entrar e gerar PIX' : 'Criar conta e gerar PIX';
      passEl.autocomplete = loginMode ? 'current-password' : 'new-password';
      toggleEl.textContent = loginMode ? 'Ainda não tenho conta? Criar agora' : 'Já tenho conta? Entrar';
      errorEl.textContent = '';
    });

    formEl.addEventListener('submit', async function (e) {
      e.preventDefault();
      if (state.busy) return;
      var email = (emailEl.value || '').trim();
      var password = passEl.value || '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        errorEl.textContent = 'Informe um e-mail válido.';
        return;
      }
      if (password.length < 6) {
        errorEl.textContent = 'A senha precisa ter pelo menos 6 caracteres.';
        return;
      }

      state.busy = true;
      submitEl.disabled = true;
      submitEl.textContent = loginMode ? 'Entrando…' : 'Criando conta…';
      errorEl.textContent = '';
      try {
        var authResult = loginMode
          ? await client.auth.signInWithPassword({ email: email, password: password })
          : await client.auth.signUp({
              email: email,
              password: password,
              options: { data: { source: 'checkout' } }
            });
        if (authResult.error) throw authResult.error;
        if (!authResult.data.session) {
          throw new Error('Não foi possível iniciar a sessão. Confirme que Confirm email está desligado no Supabase Auth.');
        }
        await refresh();
        await createPixForUser(plan);
      } catch (err) {
        errorEl.textContent = translateError(err);
        state.busy = false;
        submitEl.disabled = false;
        submitEl.textContent = loginMode ? 'Entrar e gerar PIX' : 'Criar conta e gerar PIX';
      }
    });
  }

  async function startCheckout(plan) {
    if (!client) return;
    var currentSession = await client.auth.getSession();
    state.session = currentSession.data.session || null;
    if (!state.session) {
      openPix();
      renderCheckoutCredentials(plan);
      return;
    }
    await createPixForUser(plan);
  }

  async function createPixForUser(plan) {
    if (!client) return;
    openPix();

    var body = pix.modal.querySelector('#pixBody');
    var title = pix.modal.querySelector('#pixTitle');
    var prod = pix.modal.querySelector('#pixProduct');
    var foot = pix.modal.querySelector('#pixFoot');

    title.textContent = 'Gerando seu PIX';
    prod.textContent = '';
    foot.textContent = 'Só um instante…';
    body.innerHTML = '<div class="pix-qr"><div class="spinner"></div><span>Falando com o banco…</span></div>';

    try {
      var res = await client.functions.invoke('nexus-checkout', {
        body: { product_id: plan }
      });

      if (res.error) throw res.error;
      var data = res.data || {};

      if (data.already && data.url) {
        window.location.href = data.url;
        return;
      }

      if (!data.copy_paste) {
        throw new Error(data.error || 'Não recebi o QR.');
      }

      pix.ref = data.reference;
      renderPix(data);
      pollStatus(data.reference);
    } catch (err) {
      console.error('[nexus-checkout]', err);
      title.textContent = 'Não deu pra gerar o PIX';
      body.innerHTML =
        '<div class="pix-error">' +
          '<p>' + esc((err && err.message) || 'Tenta de novo em alguns segundos.') + '</p>' +
          '<button class="btn btn-primary btn-block" id="pixRetry">Tentar de novo</button>' +
        '</div>';
      foot.textContent = '';

      var retry = body.querySelector('#pixRetry');
      if (retry) retry.addEventListener('click', function () { createPixForUser(plan); });
    } finally {
      state.busy = false;
    }
  }

  /* ---------- nav ---------- */
  function renderNav() {
    var nav = document.getElementById('nav');
    if (!nav) return;

    var btn = document.getElementById('navLogin');
    if (!btn) {
      btn = document.createElement('button');
      btn.id = 'navLogin';
      btn.className = 'btn btn-ghost nav-login';
      var cta = nav.querySelector('.nav-cta');
      if (cta) nav.insertBefore(btn, cta);
      else nav.appendChild(btn);
      btn.addEventListener('click', onNavClick);
    }

    if (state.session) {
      var label = (state.profile && state.profile.name) || state.session.user.email || 'Conta';
      btn.textContent = hasEntitlement() ? '🔓 ' + short(label) : short(label);
      btn.dataset.logged = '1';
    } else {
      btn.textContent = 'Entrar';
      delete btn.dataset.logged;
    }

    var menu = document.querySelector('.mobile-menu');
    if (menu && !menu.querySelector('.m-login')) {
      var a = document.createElement('a');
      a.className = 'm-login';
      a.href = '#';
      a.textContent = 'Entrar';
      a.addEventListener('click', function (e) {
        e.preventDefault();
        onNavClick();
        menu.classList.remove('open');
        var b = document.getElementById('navBurger');
        if (b) b.classList.remove('active');
      });
      menu.insertBefore(a, menu.querySelector('.btn'));
    }
  }

  function short(s) {
    s = String(s || '');
    if (s.indexOf('@') > -1) s = s.split('@')[0];
    return s.length > 14 ? s.slice(0, 14) + '…' : s;
  }

  async function onNavClick() {
    if (!state.session) return open('login');

    var ok = window.confirm('Sair da conta?');
    if (!ok) return;
    await client.auth.signOut();
    await refresh();
  }

  /* ---------- boot ---------- */
  function boot() {
    buildModal();
    renderNav();

    if (!configured) {
      console.warn('[auth] Preencha js/config.js para ativar login.');
      var nb = document.getElementById('navLogin');
      if (nb) nb.style.display = 'none';
      var ml = document.querySelector('.mobile-menu .m-login');
      if (ml) ml.style.display = 'none';
      return;
    }

    client.auth.onAuthStateChange(function (_event, session) {
      state.session = session;
      refresh();
    });

    refresh();
  }

  window.MylenaAuth = {
    get client() { return client; },
    get session() { return state.session; },
    get entitlements() { return state.entitlements; },
    get configured() { return configured; },
    open: open,
    close: close,
    refresh: refresh,
    hasEntitlement: hasEntitlement,
    startCheckout: startCheckout
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
