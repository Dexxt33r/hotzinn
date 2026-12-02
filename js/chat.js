/* ============================================================
   MYLENA — chat simulado
   Conversa guiada que entrega as prévias e leva ao checkout.
   ============================================================ */
(function () {
  'use strict';

  var PREV = 'assets/previas/';
  var P = {
    p1: PREV + 'p1.png',
    p2: PREV + 'p2.png',
    p3: PREV + 'p3.png',
    p4: PREV + 'p4.png',
    p5: PREV + 'p5.png',
    p6: PREV + 'p6.png',
    p7: PREV + 'p7.png',
    foto: PREV + 'p8.png'
  };

  /* ---------- roteiro ---------- */
  /* cada passo: { t:'bot'|'img'|'choice'|'cta', text, src, delay, options } */
  var SCRIPT = [
    { t: 'bot', text: 'oi… você veio pelo link? 👀', delay: 700 },
    { t: 'bot', text: 'achei que ninguém ia clicar hoje. ainda bem que você clicou.', delay: 1400 },
    { t: 'img', text: 'esse sou eu agora, do jeito que eu tô.', src: P.p4, delay: 1200 },
    { t: 'choice', options: ['tá linda 😍', 'quero ver mais'] },

    { t: 'bot', text: 'não fala assim não, senão eu fico sem vergonha 😈', delay: 1100 },
    { t: 'img', text: 'olha o que eu tava guardando pra hoje…', src: P.p1, delay: 1400 },
    { t: 'bot', text: 'isso aqui eu não postei em lugar nenhum. é só pra quem conversa comigo.', delay: 1500 },

    { t: 'choice', options: ['me mostra mais 👀', 'tô curioso'] },
    { t: 'img', text: 'tá vendo? quanto mais você conversa, mais eu mostro.', src: P.p2, delay: 1300 },
    { t: 'bot', text: 'eu tenho vídeo de 12 minutos que eu não coloco em lugar nenhum. sabe por quê?', delay: 1600 },
    { t: 'bot', text: 'porque é demais pra ficar de graça.', delay: 1400 },

    { t: 'choice', options: ['quero ver esse vídeo', 'quanto custa?'] },
    { t: 'img', text: 'calma, viciado. primeiro eu quero saber se você aguenta.', src: P.p5, delay: 1400 },
    { t: 'bot', text: 'se eu abrir tudo pra você agora, você some. e eu não gosto de ser esquecida.', delay: 1700 },

    { t: 'choice', options: ['não vou sumir', 'eu aguento 😏'] },
    { t: 'img', text: 'hmm… gostei da resposta.', src: P.p7, delay: 1200 },
    { t: 'bot', text: 'então tá. eu abro o privado pra você hoje. as prévias são grátis, o resto…', delay: 1600 },
    { t: 'bot', text: 'o resto é onde eu mostro tudo que eu escondo. sem blur, sem corte, sem frescura.', delay: 1800 },
    { t: 'cta', text: 'eu tô online agora. se você entrar, eu mesma te recebo. 😘', label: 'Quero ver meus privadinhos 🔥', href: '#planos' }
  ];

  var body = document.getElementById('chatBody');
  var quick = document.getElementById('chatQuick');
  var form = document.getElementById('chatForm');
  var input = document.getElementById('chatText');
  var statusEl = document.getElementById('chatStatus');
  if (!body) return;

  var index = 0;
  var running = false;
  var waitingChoice = false;
  var finished = false;
  var started = false;

  /* ---------- helpers ---------- */
  function now() {
    var d = new Date();
    return d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0');
  }

  function sleep(ms) {
    return new Promise(function (res) { setTimeout(res, ms); });
  }

  function scrollDown() {
    body.scrollTop = body.scrollHeight;
  }

  function addBubble(text, who) {
    var el = document.createElement('div');
    el.className = 'msg ' + who;
    el.textContent = text;
    body.appendChild(el);
    scrollDown();
    return el;
  }

  function addImage(src, caption) {
    var wrap = document.createElement('div');
    wrap.className = 'msg bot';

    if (caption) {
      var p = document.createElement('span');
      p.textContent = caption;
      wrap.appendChild(p);
    }

    var box = document.createElement('div');
    box.className = 'msg-img-wrap';
    var img = document.createElement('img');
    img.src = src;
    img.alt = 'prévia da Mylena';
    img.loading = 'lazy';
    img.decoding = 'async';
    box.appendChild(img);
    wrap.appendChild(box);

    var time = document.createElement('span');
    time.className = 'msg-time';
    time.textContent = now() + ' ✓✓';
    wrap.appendChild(time);

    body.appendChild(wrap);
    scrollDown();
    return wrap;
  }

  function showTyping() {
    var t = document.createElement('div');
    t.className = 'typing';
    t.innerHTML = '<span></span><span></span><span></span>';
    body.appendChild(t);
    scrollDown();
    if (statusEl) statusEl.textContent = 'digitando…';
    return t;
  }

  function hideTyping(t) {
    if (t && t.parentNode) t.parentNode.removeChild(t);
    if (statusEl) statusEl.textContent = 'online';
  }

  function setQuick(items) {
    quick.innerHTML = '';
    if (!items || !items.length) return;
    items.forEach(function (label, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.animationDelay = (i * 70) + 'ms';
      b.addEventListener('click', function () { choose(label); });
      quick.appendChild(b);
    });
  }

  function clearQuick() { quick.innerHTML = ''; }

  /* ---------- engine ---------- */
  async function run() {
    if (running) return;
    running = true;

    while (index < SCRIPT.length) {
      var step = SCRIPT[index];

      /* passo bot */
      if (step.t === 'bot' || step.t === 'img') {
        var typing = showTyping();
        await sleep(step.delay || 1000);
        hideTyping(typing);

        if (step.t === 'img') {
          addImage(step.src, step.text);
        } else {
          addBubble(step.text, 'bot');
        }

        index++;
        await sleep(320);
        continue;
      }

      /* escolha */
      if (step.t === 'choice') {
        waitingChoice = true;
        setQuick(step.options);
        running = false;
        return;
      }

      /* cta final */
      if (step.t === 'cta') {
        var typing2 = showTyping();
        await sleep(1500);
        hideTyping(typing2);

        addBubble(step.text, 'bot');

        var btn = document.createElement('a');
        btn.className = 'btn btn-primary btn-block';
        btn.href = step.href;
        btn.textContent = step.label;
        btn.style.marginTop = '.5rem';
        btn.addEventListener('click', function () {
          if (typeof window.unlockGallery === 'function') window.unlockGallery();
        });
        body.appendChild(btn);
        scrollDown();

        clearQuick();
        finished = true;
        index++;
        if (statusEl) statusEl.textContent = 'online agora';
        break;
      }

      index++;
    }

    running = false;
  }

  function choose(label) {
    if (!waitingChoice) return;
    waitingChoice = false;
    setQuick([]);
    addBubble(label, 'user');
    index++;

    var delay = 700 + Math.random() * 500;
    setTimeout(function () {
      run();
    }, delay);
  }

  /* ---------- input livre ---------- */
  function freeSend(text) {
    if (!text) return;
    addBubble(text, 'user');
    input.value = '';

    if (waitingChoice) {
      waitingChoice = false;
      setQuick([]);
      index++;
    }

    if (finished) {
      setTimeout(function () {
        var t = showTyping();
        setTimeout(function () {
          hideTyping(t);
          addBubble('eu já te mandei tudo que eu podia por aqui, safado 😏 sobe pro privado que eu continuo lá.', 'bot');
        }, 1200);
      }, 400);
      return;
    }

    if (!running) {
      setTimeout(run, 700 + Math.random() * 500);
    }
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    freeSend(input.value.trim());
  });

  /* ---------- start ---------- */
  function start() {
    if (started) return;
    started = true;
    index = 0;
    finished = false;
    body.innerHTML = '';
    clearQuick();
    run();
  }

  /* só começa quando a seção aparece na tela */
  var section = document.getElementById('chat');

  function maybeStart() {
    if (started || !section) return;
    var r = section.getBoundingClientRect();
    var vh = window.innerHeight || document.documentElement.clientHeight;
    if (r.top < vh * 0.8 && r.bottom > 0) start();
  }

  window.addEventListener('scroll', maybeStart, { passive: true });
  window.addEventListener('resize', maybeStart);
  window.addEventListener('load', maybeStart);
  maybeStart();

  /* rede de segurança: navegadores/abas em background nem sempre disparam scroll */
  var bootCheck = setInterval(function () {
    maybeStart();
    if (started) clearInterval(bootCheck);
  }, 700);

  /* expõe para o botão do hero */
  document.querySelectorAll('a[href="#chat"]').forEach(function (a) {
    a.addEventListener('click', function () {
      setTimeout(start, 400);
    });
  });

  window.MylenaChat = { start: start, choose: choose };
})();
