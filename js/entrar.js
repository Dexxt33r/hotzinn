/* MYLENA â€” pÃ¡gina de login para clientes que jÃ¡ compraram */
(function () {
  'use strict';

  var CFG = window.MYLENA_CONFIG || {};
  var configured = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase);
  var client = configured
    ? window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
    : null;

  var form = document.getElementById('enterForm');
  var emailEl = document.getElementById('enterEmail');
  var passEl = document.getElementById('enterPass');
  var submitEl = document.getElementById('enterSubmit');
  var errorEl = document.getElementById('enterError');
  var busy = false;

  function showError(message) { errorEl.textContent = message || ''; }

  function translate(err) {
    var message = (err && err.message) || 'Algo deu errado.';
    if (/Invalid login credentials/i.test(message)) return 'E-mail ou senha incorretos.';
    if (/Email not confirmed/i.test(message)) return 'Esta conta ainda nÃ£o foi confirmada. Entre em contato para receber ajuda.';
    if (/rate limit/i.test(message)) return 'Muitas tentativas. Aguarde um pouco.';
    return message;
  }

  async function go() {
    var result = await client.auth.getSession();
    if (result.data.session) window.location.replace('membros.html');
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy) return;
    if (!configured) return showError('Login indisponÃ­vel no momento.');

    var email = (emailEl.value || '').trim();
    var password = passEl.value || '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return showError('Digite um e-mail vÃ¡lido.');
    }
    if (password.length < 6) return showError('A senha precisa ter pelo menos 6 caracteres.');

    busy = true;
    submitEl.disabled = true;
    submitEl.textContent = 'Entrandoâ€¦';
    showError('');

    try {
      var result = await client.auth.signInWithPassword({ email: email, password: password });
      if (result.error) throw result.error;
      submitEl.textContent = 'Abrindo seu conteÃºdoâ€¦';
      window.location.replace('membros.html?pago=0');
    } catch (error) {
      showError(translate(error));
      submitEl.disabled = false;
      submitEl.textContent = 'Entrar na minha conta';
    } finally {
      busy = false;
    }
  });

  if (configured) go();
  else showError('Login indisponÃ­vel: configure o Supabase.');
})();