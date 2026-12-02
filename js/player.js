/* ============================================================
   MYLENA — player de vídeo (custom)
   - controles próprios (play, seek, volume, velocidade, fullscreen)
   - teclado + double-tap mobile
   - marca d'água por usuário (dificulta print/vazamento)
   - bloqueia PiP, download e menu de contexto
   Uso:
     var p = MylenaPlayer.open({
       playlist: [{ src, name, size }], index: 0,
       watermark: 'email@dominio.com', title: 'Privadinho Completo'
     });
   ============================================================ */
(function () {
  'use strict';

  var SPEEDS = [0.75, 1, 1.25, 1.5, 2];

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    var mm = String(m).padStart(2, '0');
    var ss = String(s).padStart(2, '0');
    return (h ? h + ':' + mm : mm) + ':' + ss;
  }

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  /* ---------------------------------------------------------
     Marca d'água: texto do usuário + horário, vagueando pela tela.
     Não impede print de sistema, mas todo frame sai identificado.
     --------------------------------------------------------- */
  function Watermark(host, text) {
    var el = document.createElement('div');
    el.className = 'mp-wm';
    host.appendChild(el);

    var spots = [
      [8, 12], [68, 12], [8, 74], [68, 74], [38, 44]
    ];
    var i = 0;

    function paint() {
      var s = spots[i % spots.length];
      i++;
      el.style.left = s[0] + '%';
      el.style.top = s[1] + '%';
      el.textContent = text + ' • ' + new Date().toLocaleString('pt-BR');
    }

    paint();
    var timer = setInterval(paint, 9000);

    return {
      destroy: function () { clearInterval(timer); el.remove(); }
    };
  }

  /* ---------------------------------------------------------
     Player
     --------------------------------------------------------- */
  function build(opts) {
    var playlist = (opts.playlist || []).filter(function (t) { return t && t.src; });
    if (!playlist.length) return null;

    var idx = clamp(opts.index || 0, 0, playlist.length - 1);
    var watermarkText = opts.watermark || 'acesso pessoal';

    var overlay = document.createElement('div');
    overlay.className = 'mp-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.innerHTML =
      '<div class="mp-shell">' +
        '<div class="mp-topbar">' +
          '<span class="mp-title"></span>' +
          '<span class="mp-counter"></span>' +
          '<button class="mp-close" aria-label="Fechar">✕</button>' +
        '</div>' +

        '<div class="mp-stage">' +
          '<video class="mp-video" playsinline preload="metadata" ' +
                 'controlslist="nodownload noremoteplayback noplaybackrate" ' +
                 'disablepictureinpicture disableremoteplayback></video>' +
          '<button class="mp-bigplay" aria-label="Reproduzir">' +
            '<svg viewBox="0 0 24 24" width="46" height="46" aria-hidden="true">' +
              '<path d="M8 5v14l11-7z" fill="currentColor"/></svg>' +
          '</button>' +
          '<div class="mp-wmhost"></div>' +
          '<div class="mp-buffer"><span></span></div>' +
        '</div>' +

        '<div class="mp-controls">' +
          '<div class="mp-seek" tabindex="0" role="slider" aria-label="Progresso" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
            '<div class="mp-seek-buf"></div>' +
            '<div class="mp-seek-fill"></div>' +
            '<div class="mp-seek-knob"></div>' +
          '</div>' +
          '<div class="mp-row">' +
            '<button class="mp-btn mp-toggle" aria-label="Reproduzir/Pausar">' +
              '<svg class="i-play" viewBox="0 0 24 24" width="20" height="20"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>' +
              '<svg class="i-pause" viewBox="0 0 24 24" width="20" height="20" hidden><path d="M6 5h4v14H6zM14 5h4v14h-4z" fill="currentColor"/></svg>' +
            '</button>' +
            '<span class="mp-time"><b class="mp-cur">00:00</b> / <span class="mp-dur">00:00</span></span>' +
            '<span class="mp-spacer"></span>' +
            '<div class="mp-vol">' +
              '<button class="mp-btn mp-mute" aria-label="Mudo">' +
                '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 9v6h4l5 5V4L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z" fill="currentColor"/></svg>' +
              '</button>' +
              '<input class="mp-volrange" type="range" min="0" max="1" step="0.05" value="1" aria-label="Volume" />' +
            '</div>' +
            '<button class="mp-btn mp-speed" aria-label="Velocidade">1x</button>' +
            '<button class="mp-btn mp-fs" aria-label="Tela cheia">' +
              '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +

        '<div class="mp-playlist" hidden></div>' +
      '</div>';

    document.body.appendChild(overlay);
    document.body.classList.add('mp-locked');

    var shell = overlay.querySelector('.mp-shell');
    var stage = overlay.querySelector('.mp-stage');
    var video = overlay.querySelector('.mp-video');
    var bigplay = overlay.querySelector('.mp-bigplay');
    var buffering = overlay.querySelector('.mp-buffer');
    var seek = overlay.querySelector('.mp-seek');
    var fill = overlay.querySelector('.mp-seek-fill');
    var bufBar = overlay.querySelector('.mp-seek-buf');
    var knob = overlay.querySelector('.mp-seek-knob');
    var curEl = overlay.querySelector('.mp-cur');
    var durEl = overlay.querySelector('.mp-dur');
    var toggleBtn = overlay.querySelector('.mp-toggle');
    var playIcon = overlay.querySelector('.i-play');
    var pauseIcon = overlay.querySelector('.i-pause');
    var closeBtn = overlay.querySelector('.mp-close');
    var speedBtn = overlay.querySelector('.mp-speed');
    var muteBtn = overlay.querySelector('.mp-mute');
    var volRange = overlay.querySelector('.mp-volrange');
    var fsBtn = overlay.querySelector('.mp-fs');
    var titleEl = overlay.querySelector('.mp-title');
    var counterEl = overlay.querySelector('.mp-counter');
    var playlistEl = overlay.querySelector('.mp-playlist');

    var wm = Watermark(overlay.querySelector('.mp-wmhost'), watermarkText);

    var speedIdx = 1;
    var hideTimer = null;
    var pointerDown = false;
    var lastVol = 1;
    var destroyed = false;

    /* ---------- source ---------- */
    function load(i, autoplay) {
      idx = clamp(i, 0, playlist.length - 1);
      var item = playlist[idx];
      video.src = item.src;
      titleEl.textContent = item.name || ('vídeo ' + (idx + 1));
      counterEl.textContent = playlist.length > 1 ? (idx + 1) + ' / ' + playlist.length : '';
      curEl.textContent = '00:00';
      durEl.textContent = '00:00';
      fill.style.width = '0%';
      bufBar.style.width = '0%';
      knob.style.left = '0%';
      document.title = (item.name ? item.name + ' — ' : '') + 'Mylena';
      if (autoplay) playSafe();
      buildPlaylist();
    }

    function playSafe() {
      var p = video.play();
      if (p && p.catch) p.catch(function () { /* autoplay bloqueado — usuário clica */ });
    }

    function syncPlayState() {
      var playing = !video.paused && !video.ended;
      playIcon.hidden = playing;
      pauseIcon.hidden = !playing;
      bigplay.classList.toggle('gone', playing);
      shell.classList.toggle('playing', playing);
    }

    /* ---------- UI ---------- */
    function setProgress() {
      var d = video.duration || 0;
      var c = video.currentTime || 0;
      var pct = d ? (c / d) * 100 : 0;
      fill.style.width = pct + '%';
      knob.style.left = pct + '%';
      curEl.textContent = fmt(c);
      seek.setAttribute('aria-valuenow', Math.round(pct));
    }

    function setBuffer() {
      var d = video.duration || 0;
      if (!d || !video.buffered.length) return;
      var end = video.buffered.end(video.buffered.length - 1);
      bufBar.style.width = clamp((end / d) * 100, 0, 100) + '%';
    }

    function seekToRatio(r) {
      var d = video.duration || 0;
      if (!d) return;
      video.currentTime = clamp(r, 0, 1) * d;
      setProgress();
    }

    function ratioFromEvent(e) {
      var rect = seek.getBoundingClientRect();
      var x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      return clamp(x / rect.width, 0, 1);
    }

    /* ---------- controles ---------- */
    toggleBtn.addEventListener('click', function () {
      if (video.paused || video.ended) playSafe();
      else video.pause();
    });
    bigplay.addEventListener('click', playSafe);

    stage.addEventListener('click', function (e) {
      if (e.target.closest('button') || e.target === seek) return;
      if (video.paused) playSafe(); else video.pause();
    });

    seek.addEventListener('pointerdown', function (e) {
      pointerDown = true;
      seek.setPointerCapture(e.pointerId);
      seekToRatio(ratioFromEvent(e));
    });
    seek.addEventListener('pointermove', function (e) {
      if (!pointerDown) return;
      seekToRatio(ratioFromEvent(e));
    });
    seek.addEventListener('pointerup', function (e) {
      pointerDown = false;
      try { seek.releasePointerCapture(e.pointerId); } catch (_) {}
    });
    seek.addEventListener('keydown', function (e) {
      var d = video.duration || 0;
      if (e.key === 'ArrowRight') { video.currentTime = clamp(video.currentTime + 5, 0, d); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { video.currentTime = clamp(video.currentTime - 5, 0, d); e.preventDefault(); }
    });

    muteBtn.addEventListener('click', function () {
      if (video.muted || video.volume === 0) {
        video.muted = false;
        video.volume = lastVol || 1;
        volRange.value = video.volume;
      } else {
        lastVol = video.volume;
        video.muted = true;
        volRange.value = 0;
      }
      paintVolume();
    });
    volRange.addEventListener('input', function () {
      video.muted = false;
      video.volume = parseFloat(volRange.value);
      if (video.volume === 0) video.muted = true;
      paintVolume();
    });
    function paintVolume() {
      var v = video.muted ? 0 : video.volume;
      muteBtn.classList.toggle('muted', v === 0);
    }

    speedBtn.addEventListener('click', function () {
      speedIdx = (speedIdx + 1) % SPEEDS.length;
      video.playbackRate = SPEEDS[speedIdx];
      speedBtn.textContent = SPEEDS[speedIdx] + 'x';
    });

    function toggleFs() {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(function () {});
      } else if (shell.requestFullscreen) {
        shell.requestFullscreen().catch(function () {});
      }
    }
    fsBtn.addEventListener('click', toggleFs);

    /* ---------- playlist ---------- */
    function buildPlaylist() {
      if (playlist.length < 2) { playlistEl.hidden = true; return; }
      playlistEl.hidden = false;
      playlistEl.innerHTML = '';
      playlist.forEach(function (item, i) {
        var b = document.createElement('button');
        b.className = 'mp-pl-item' + (i === idx ? ' active' : '');
        b.innerHTML =
          '<span class="mp-pl-n">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="mp-pl-name">' + escapeHtml(item.name || ('vídeo ' + (i + 1))) + '</span>' +
          '<span class="mp-pl-dur">' + (item.duration ? fmt(item.duration) : '') + '</span>';
        b.addEventListener('click', function () { load(i, true); });
        playlistEl.appendChild(b);
      });
      var active = playlistEl.querySelector('.mp-pl-item.active');
      if (active) active.scrollIntoView({ block: 'nearest' });
    }

    function escapeHtml(s) {
      return String(s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }

    /* ---------- eventos do vídeo ---------- */
    video.addEventListener('loadedmetadata', function () {
      durEl.textContent = fmt(video.duration);
      setProgress();
      if (video.videoWidth) {
        stage.style.setProperty('--ar', video.videoWidth + ' / ' + video.videoHeight);
      }
    });
    video.addEventListener('timeupdate', setProgress);
    video.addEventListener('progress', setBuffer);
    video.addEventListener('play', syncPlayState);
    video.addEventListener('pause', syncPlayState);
    video.addEventListener('waiting', function () { buffering.classList.add('on'); });
    video.addEventListener('playing', function () { buffering.classList.remove('on'); });
    video.addEventListener('canplay', function () { buffering.classList.remove('on'); });
    video.addEventListener('ended', function () {
      if (idx < playlist.length - 1) load(idx + 1, true);
      else syncPlayState();
    });
    video.addEventListener('error', function () {
      buffering.classList.remove('on');
      titleEl.textContent = 'não consegui carregar — recarrega a página';
    });
    video.addEventListener('volumechange', paintVolume);

    /* ---------- anti-vazamento (best effort) ---------- */
    function block(e) { e.preventDefault(); return false; }
    overlay.addEventListener('contextmenu', block);
    video.addEventListener('contextmenu', block);
    video.addEventListener('dragstart', block);
    stage.addEventListener('dragstart', block);
    try { video.disablePictureInPicture = true; } catch (_) {}
    video.setAttribute('controlsList', 'nodownload noremoteplayback noplaybackrate');

    /* ---------- teclado ---------- */
    function onKey(e) {
      var tag = (e.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;

      switch (e.key) {
        case ' ':
        case 'k':
          e.preventDefault();
          if (video.paused) playSafe(); else video.pause();
          break;
        case 'ArrowRight':
          video.currentTime = clamp(video.currentTime + 5, 0, video.duration || 0);
          e.preventDefault();
          break;
        case 'ArrowLeft':
          video.currentTime = clamp(video.currentTime - 5, 0, video.duration || 0);
          e.preventDefault();
          break;
        case 'ArrowUp':
          video.volume = clamp(video.volume + 0.05, 0, 1);
          volRange.value = video.volume;
          e.preventDefault();
          break;
        case 'ArrowDown':
          video.volume = clamp(video.volume - 0.05, 0, 1);
          volRange.value = video.volume;
          e.preventDefault();
          break;
        case 'm':
          muteBtn.click();
          break;
        case 'f':
          toggleFs();
          break;
        case 'n':
          if (idx < playlist.length - 1) load(idx + 1, true);
          break;
        case 'p':
          if (idx > 0) load(idx - 1, true);
          break;
        case 'Escape':
          if (!document.fullscreenElement) close();
          break;
      }
    }

    /* ---------- auto-hide dos controles ---------- */
    function showControls() {
      shell.classList.remove('idle');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () {
        if (!video.paused) shell.classList.add('idle');
      }, 2600);
    }
    overlay.addEventListener('pointermove', showControls);
    overlay.addEventListener('touchstart', showControls, { passive: true });
    overlay.addEventListener('pointerleave', function () {
      if (!video.paused) shell.classList.add('idle');
    });

    /* ---------- fechar ---------- */
    function close() {
      if (destroyed) return;
      destroyed = true;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFsChange);
      try { video.pause(); } catch (_) {}
      video.removeAttribute('src');
      try { video.load(); } catch (_) {}
      wm.destroy();
      overlay.classList.add('closing');
      setTimeout(function () {
        overlay.remove();
        document.body.classList.remove('mp-locked');
        document.title = 'Mylena — área de membros';
        if (typeof opts.onClose === 'function') opts.onClose();
      }, 180);
    }
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });

    function onFsChange() { shell.classList.toggle('fs', !!document.fullscreenElement); }
    document.addEventListener('fullscreenchange', onFsChange);

    /* ---------- double-tap / double-click seek ---------- */
    var lastTap = 0;
    var lastTapX = 0;
    stage.addEventListener('dblclick', function (e) {
      var rect = stage.getBoundingClientRect();
      var left = (e.clientX - rect.left) < rect.width / 2;
      video.currentTime = clamp(video.currentTime + (left ? -10 : 10), 0, video.duration || 0);
      flashSkip(left ? '« 10s' : '10s »');
    });
    function flashSkip(txt) {
      var f = document.createElement('div');
      f.className = 'mp-skip';
      f.textContent = txt;
      stage.appendChild(f);
      setTimeout(function () { f.remove(); }, 650);
    }

    /* ---------- start ---------- */
    document.addEventListener('keydown', onKey);
    load(idx, true);
    syncPlayState();
    showControls();

    return {
      close: close,
      next: function () { if (idx < playlist.length - 1) load(idx + 1, true); },
      prev: function () { if (idx > 0) load(idx - 1, true); }
    };
  }

  window.MylenaPlayer = {
    open: function (opts) { return build(opts); },
    fmt: fmt
  };
})();
