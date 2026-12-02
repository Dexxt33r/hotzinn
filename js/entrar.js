/* ============================================================
   MYLENA — página "já comprei" (login / cadastro)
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

  var mode = 'login';
  var busy = false;

  var form = document.getElementById('enterForm');
  var emailEl = document.getElementById('enterEmail');
  var passEl = document.getElementById('enterPass');
  var submitEl = document.getElementById('enterSubmit');
  var errorEl = document.getElementById('enterError');
  var helpEl = document.getElementById('enterHelp');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.enter-tab'));

  function showError(msg) {
    errorEl.textContent = msg || '';
  }

  function setMode(next) {
    mode = next;
    showError('');
    tabs.forEach(function (t) {
      var on = t.getAttribute('data-mode') === next;
      t.classList.toggle('active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    submitEl.textContent = next === 'signup' ? 'Criar minha conta' : 'Entrar na minha conta';
    passEl.autocomplete = next === 'signup' ? 'new-password' : 'current-password';
    helpEl.innerHTML = next === 'signup'
      ? 'Já tem conta? <a href="#" data-switch="login">Entrar aqui</a>.'
      : 'Comprou com outro e-mail? <a href="index.html#chat">Fala comigo no chat</a> que eu resolvo.';
  }

  function translate(err) {
    var m = (err && err.message) || 'Algo deu errado.';
    if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/Email not confirmed/i.test(m)) return 'Confirma teu e-mail primeiro.';
    if (/already registered/i.test(m)) return 'Esse e-mail já tem conta. Faz login.';
    if (/rate limit/i.test(m)) return 'Muitas tentativas. Espera um pouco.';
    return m;
  }

  async function go() {
    var s = await client.auth.getSession();
    if (s.data.session) {
      window.location.replace('membros.html');
    }
  }

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    if (busy) return;
    if (!configured) return showError('Login indisponível: configure js/config.js.');

    var email = (emailEl.value || '').trim();
    var pass = passEl.value || '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showError('Digita um e-mail válido.');
    }
    if (pass.length < 6) {
      return showError('A senha precisa de pelo menos 6 caracteres.');
    }

    busy = true;
    submitEl.disabled = true;
    var original = submitEl.textContent;
    submitEl.textContent = mode === 'signup' ? 'Criando…' : 'Entrando…';
    showError('');

    try {
      if (mode === 'signup') {
        var su = await client.auth.signUp({
          email: email,
          password: pass,
          options: { emailRedirectTo: location.origin + location.pathname }
        });
        if (su.error) throw su.error;

        if (!su.data.session) {
          showError('Conta criada. Confere teu e-mail pra confirmar e volta aqui.');
          return;
        }
      } else {
        var si = await client.auth.signInWithPassword({ email: email, password: pass });
        if (si.error) throw si.error;
      }

      submitEl.textContent = 'Abrindo seu conteúdo…';
      window.location.replace('membros.html?pago=0');
    } catch (err) {
      showError(translate(err));
      submitEl.disabled = false;
      submitEl.textContent = original;
    } finally {
      busy = false;
    }
  });

  tabs.forEach(function (t) {
    t.addEventListener('click', function () { setMode(t.getAttribute('data-mode')); });
  });

  helpEl.addEventListener('click', function (e) {
    var link = e.target.closest('[data-switch]');
    if (!link) return;
    e.preventDefault();
    setMode(link.getAttribute('data-switch'));
  });

  setMode('login');

  if (configured) go();
  else showError('Login indisponível: configure js/config.js.');
})();
