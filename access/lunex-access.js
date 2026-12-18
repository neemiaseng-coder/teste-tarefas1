/* LUNEX · Tela de acesso padrão (Central, ERP, Meu Financeiro; Meu Tempo usa o mesmo CSS em JSX).
   Regras: sem abas Entrar/Cadastrar, Google e Apple primeiro (só aparecem se estiverem ligados no Supabase),
   e-mail vira um botão, menos texto e sem caixa, arte no topo, privacidade e termos no rodapé,
   etiqueta "Último acesso" no jeito que a pessoa entrou da última vez.
   O formulário original de cada app continua o mesmo (mesmos ids e a mesma lógica de login). */
(function () {
  'use strict';
  var BASE = (function () { try { return new URL('.', document.currentScript.src).href; } catch (e) { return 'https://neemiaseng-coder.github.io/meu-tempo/central-lunex/access/'; } })();
  var BRAND = new URL('../brand/', BASE).href;
  var LAST = 'lunex-last-login';
  var G_ICO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.6 15.1 18.9 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';
  var A_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.02-1.5-2.62-1.7-3.19-1.72-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.1 8.79.73 1.06 1.6 2.25 2.74 2.2 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.08 2.65-2.14.84-1.23 1.18-2.42 1.2-2.48-.03-.01-2.3-.88-2.32-3.5zM14.2 6.1c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.55 1.31-.56.65-1.05 1.69-.92 2.68.97.08 1.96-.49 2.57-1.23z"/></svg>';
  var M_ICO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>';
  var ART = function (id) {
    return '<svg class="lxa-sky" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>' +
      '<linearGradient id="' + id + 's" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9463F6"/><stop offset=".55" stop-color="#6C83EB"/><stop offset="1" stop-color="#43BCF3"/></linearGradient>' +
      '<linearGradient id="' + id + 'h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".95"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".55"/></linearGradient></defs>' +
      '<rect width="400" height="300" fill="url(#' + id + 's)"/>' +
      '<circle cx="312" cy="70" r="34" fill="url(#' + id + 'h)" opacity=".9"/><circle cx="312" cy="70" r="58" fill="#FFFFFF" opacity=".10"/>' +
      '<path d="M0 205 L60 150 L105 180 L170 110 L235 175 L290 135 L350 185 L400 150 L400 300 L0 300Z" fill="#3E2FA8" opacity=".35"/>' +
      '<path d="M0 235 L70 185 L130 220 L200 160 L265 215 L330 175 L400 215 L400 300 L0 300Z" fill="#2A2280" opacity=".45"/>' +
      '<path d="M0 270 Q100 235 200 262 T400 250 L400 300 L0 300Z" fill="#1C1760" opacity=".55"/></svg>';
  };
  var providers = null;
  function getProviders(url, key) {
    if (providers) return providers;
    providers = fetch(url.replace(/\/$/, '') + '/auth/v1/settings', { headers: { apikey: key } })
      .then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (s) { var e = (s && s.external) || {}; return { google: !!e.google, apple: !!e.apple }; })
      .catch(function () { return { google: false, apple: false }; });
    return providers;
  }
  function last() { try { return localStorage.getItem(LAST) || ''; } catch (e) { return ''; } }
  function setLast(v) { try { localStorage.setItem(LAST, v); } catch (e) { /* */ } }
  function el(tag, cls, html) { var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function hidden(n) { return !n || n.hidden || n.classList.contains('hidden') || getComputedStyle(n).display === 'none'; }

  /* opts: root (seção da tela de acesso), box (onde ficam os botões; padrão = pai do form), form, app, tagline,
     url, key, sb (cliente), redirect, extras (nós que vão junto com o form: "Esqueci minha senha" etc.), hide (nós a esconder) */
  function mount(o) {
    var root = o.root, form = o.form; if (!root || !form || root.__lxa) return; root.__lxa = true;
    var box = o.box || form.parentNode;
    root.classList.add('lxa');
    var art = el('div', 'lxa-art', ART('lxa' + Math.random().toString(36).slice(2, 7)) +
      '<div class="lxa-brand"><img class="lxa-mark" src="' + BRAND + 'lunex-mark-256.png" alt=""><img class="lxa-word" src="' + BRAND + 'lunex-word-dark.png" alt="LUNEX"></div>');
    root.insertBefore(art, root.firstChild);
    (o.hide || []).forEach(function (n) { if (n) n.classList.add('lxa-hide'); });

    var head = el('div', 'lxa-head', '<h1>' + (o.app || '') + '</h1>' + (o.tagline ? '<p>' + o.tagline + '</p>' : ''));
    var btns = el('div', 'lxa-btns');
    var mail = el('button', 'lxa-btn lxa-mail', M_ICO + '<span>Continuar com e-mail</span>'); mail.type = 'button'; mail.dataset.m = 'email';
    btns.appendChild(mail);
    var panel = el('div', 'lxa-email'); panel.hidden = true;
    var back = el('button', 'lxa-back', '‹ Outras formas de entrar'); back.type = 'button';
    if (box === root) art.after(head); else box.insertBefore(head, box.firstChild);
    head.after(btns);
    btns.after(panel);
    panel.appendChild(form);
    (o.extras || []).forEach(function (n) { if (n) panel.appendChild(n); });
    panel.appendChild(back);

    var foot = el('p', 'lxa-foot', '<a href="' + new URL('privacidade.html', o.legal || new URL('../', BASE).href).href + '" target="_blank" rel="noopener">Política de privacidade</a><span>·</span><a href="' + new URL('termos.html', o.legal || new URL('../', BASE).href).href + '" target="_blank" rel="noopener">Termos de uso</a>');
    (o.footIn || root).appendChild(foot);

    function tag() {
      var l = last();
      btns.querySelectorAll('.lxa-btn').forEach(function (b) {
        var t = b.querySelector('.lxa-last'); if (t) t.remove();
        if (b.dataset.m === l) b.appendChild(el('span', 'lxa-last', 'Último acesso'));
      });
    }
    function openMail() { btns.hidden = true; panel.hidden = false; var i = form.querySelector('input[type=email],input'); if (i) setTimeout(function () { i.focus(); }, 30); }
    function closeMail() { panel.hidden = true; btns.hidden = false; }
    mail.addEventListener('click', openMail);
    back.addEventListener('click', closeMail);
    form.addEventListener('submit', function () { setLast('email'); }, true);
    // se o app trocar para outra tela (cadastro por convite, criar senha), some com os botões
    var wasOff = false;
    function sync() {
      var off = form.hidden || form.classList.contains('hidden');
      if (off) { btns.hidden = true; panel.hidden = true; head.hidden = true; }
      else if (wasOff) { head.hidden = false; openMail(); }
      wasOff = off;
    }
    new MutationObserver(sync).observe(form, { attributes: true, attributeFilter: ['class', 'hidden'] });

    if (o.url && o.key) getProviders(o.url, o.key).then(function (p) {
      var list = [];
      if (p.google) list.push(['google', G_ICO, 'Continuar com Google']);
      if (p.apple) list.push(['apple', A_ICO, 'Continuar com Apple']);
      list.reverse().forEach(function (x) {
        var b = el('button', 'lxa-btn lxa-' + x[0], x[1] + '<span>' + x[2] + '</span>'); b.type = 'button'; b.dataset.m = x[0];
        b.addEventListener('click', function () {
          var sb = typeof o.sb === 'function' ? o.sb() : o.sb; if (!sb) return;
          setLast(x[0]); b.disabled = true;
          sb.auth.signInWithOAuth({ provider: x[0], options: { redirectTo: o.redirect || (location.origin + location.pathname + location.search) } })
            .then(function (r) { if (r && r.error) { b.disabled = false; alert('Não foi possível entrar com ' + x[0] + ': ' + r.error.message); } });
        });
        btns.insertBefore(b, btns.firstChild);
      });
      tag();
    });
    tag(); sync();
    return { open: openMail, close: closeMail };
  }
  window.LunexAccess = { mount: mount, setLast: setLast, last: last, providers: getProviders, base: BASE };
})();
