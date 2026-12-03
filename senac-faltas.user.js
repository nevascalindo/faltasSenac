// ==UserScript==
// @name         Senac - Painel de Faltas por Fase
// @namespace    local.senac.faltas
// @version      3.3
// @description  Mostra faltas, limite e faltas restantes de cada matéria, separado por fase, no Portal do Aluno.
// @author       nevascaaw
// @homepageURL  https://github.com/nevascalindo/faltasSenac
// @supportURL   https://github.com/nevascalindo/faltasSenac/issues
// @updateURL    https://raw.githubusercontent.com/nevascalindo/faltasSenac/main/senac-faltas.user.js
// @downloadURL  https://raw.githubusercontent.com/nevascalindo/faltasSenac/main/senac-faltas.user.js
// @match        https://cloud.plataforma.senac.br/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const ENDPOINT = 'ObterInformacoesDoDiario';
  const CACHE_KEY = 'senac_faltas_cache_v1';
  const INSTA_URL = 'https://instagram.com/nevascaaw';
  const PILA_URL = 'https://opila.com.br';
  const NOME_MANUAL = ''; // opcional: se a detecção automática falhar, escreva seu nome aqui
  const NAME_KEY = 'senac_faltas_nome_v1';
  let nomeAtual = '';
  let titleEl = null;

  // ---------- captura dos dados (usa a requisição que o próprio portal já faz) ----------
  function handle(data) {
    if (!data || !data.ofertasDoDiario) return;
    buscarNome();
    const sig = sigOf(data);
    try {
      const prev = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (prev && prev.sig && prev.sig !== sig) { // outra conta/matrícula: o nome antigo não vale mais
        nomeAtual = '';
        try { localStorage.removeItem(NAME_KEY); } catch (e) {}
        openKeys = null;
        updateTitle();
        buscarNome();
      }
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), sig, data }));
    } catch (e) {}
    render(data, Date.now());
  }

  // identifica de quem são os dados (turma + matrícula do aluno)
  function sigOf(data) {
    try {
      const u = data.ofertasDoDiario.flatMap(o => o.unidadesCurricularesDaOferta)[0];
      return data.id + ':' + (u && u.matriculaPorUnidadeCurricularId);
    } catch (e) { return ''; }
  }

  const origFetch = window.fetch;
  window.fetch = function (...args) {
    const p = origFetch.apply(this, args);
    try {
      const u = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
      if (u.includes(ENDPOINT)) p.then(r => r.clone().json()).then(handle).catch(() => {});
      else if (u.includes('/api/')) p.then(r => r.clone().json()).then(d => scanResp(d, u)).catch(() => {});
    } catch (e) {}
    return p;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this._senacUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', () => {
      try {
        const u = String(this._senacUrl);
        if (u.includes(ENDPOINT)) handle(JSON.parse(this.responseText));
        else if (u.includes('/api/')) scanResp(JSON.parse(this.responseText), u);
      } catch (e) {}
    });
    return origSend.apply(this, args);
  };

  // ---------- fontes ----------
  // @font-face não funciona dentro de Shadow DOM, então o <link> vai no documento.
  // Se o portal bloquear o Google Fonts, o painel usa as fontes de reserva.
  function loadFonts() {
    if (document.getElementById('senac-faltas-fonts')) return;
    const l = document.createElement('link');
    l.id = 'senac-faltas-fonts';
    l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Unbounded:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap';
    (document.head || document.documentElement).appendChild(l);
  }

  // ---------- nome da pessoa logada ----------
  // Tudo é lido localmente no seu navegador (storage do portal e respostas que o portal já recebe).
  // Nada é enviado para fora.
  const STRONG = /^(nomecompleto|nomealuno|nomedoaluno|nomeusuario|nomepessoa|fullname|full_name|displayname|given_name|unique_name|name)$/i;
  const STRICT = /^(nomecompleto|nomealuno|nomedoaluno|fullname|full_name|displayname|given_name)$/i; // só chaves que são do aluno
  const WEAK = /^(nome|nomesocial)$/i;
  const USERISH = /^(email|e-mail|cpf|matricula|login|usuario|username|perfil|perfis|roles|sub)$/i;
  const PARENT_USER = /^(usuario|aluno|pessoa|perfil|user|me|logado|identidade)$/i;
  const JWT_RE = /^eyJ[\w-]+\.[\w-]+\.[\w-]*$/;

  function jwtClaims(t) {
    try {
      const b64 = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) { return null; }
  }

  const okName = v => typeof v === 'string' && /^[\p{L}][\p{L}'’. -]{1,80}$/u.test(v.trim()) && !v.includes('@');

  // strict = true: usado nas respostas de API em geral (evita pegar nome de professor etc.)
  function findName(o, d = 0, pk = '', strict = false) {
    if (!o || typeof o !== 'object' || d > 4) return '';
    if (Array.isArray(o)) {
      if (strict) return '';
      for (const x of o.slice(0, 5)) { const r = findName(x, d + 1, pk, strict); if (r) return r; }
      return '';
    }
    const keys = Object.keys(o);
    for (const k of keys) {
      const v = o[k];
      if (typeof v === 'string' && JWT_RE.test(v)) { const c = jwtClaims(v); const r = c && findName(c, d + 1, '', strict); if (r) return r; }
    }
    const strongRe = strict ? STRICT : STRONG;
    for (const k of keys) if (strongRe.test(k) && okName(o[k])) return o[k];
    const weakOk = PARENT_USER.test(pk) || (!strict && keys.some(k => USERISH.test(k)));
    if (weakOk) for (const k of keys) if (WEAK.test(k) && okName(o[k])) return o[k];
    for (const k of keys) { const r = findName(o[k], d + 1, k, strict); if (r) return r; }
    return '';
  }

  function firstName(s) {
    const w = String(s).trim().split(/[\s.]+/)[0] || '';
    return w.length < 2 ? '' : w.charAt(0).toLocaleUpperCase('pt-BR') + w.slice(1).toLocaleLowerCase('pt-BR');
  }

  function updateTitle() {
    if (titleEl) titleEl.textContent = nomeAtual ? 'Olá, ' + nomeAtual + ' 👋' : 'Faltas';
  }

  // limpar = true: se o nome mudou, descarta também os dados salvos da conta anterior
  function setNome(raw, origem, limpar = true) {
    const n = firstName(raw);
    if (!n || n === nomeAtual) return;
    const trocou = !!nomeAtual; // já havia outro nome salvo = trocou de conta
    nomeAtual = n;
    if (trocou && limpar) limparDados();
    try { localStorage.setItem(NAME_KEY, n); } catch (e) {}
    updateTitle();
    console.info('[Faltas] nome atualizado a partir de: ' + origem);
  }

  // junta candidatos de todo o storage; token (JWT) tem prioridade, pois é renovado a cada login
  function scanStorage() {
    const cands = [];
    for (const st of [localStorage, sessionStorage]) {
      try {
        for (let i = 0; i < st.length; i++) {
          const k = st.key(i);
          if (k === CACHE_KEY || k === NAME_KEY) continue;
          const v = st.getItem(k);
          if (!v) continue;
          let r = '', jwt = false;
          if (JWT_RE.test(v)) { const c = jwtClaims(v); r = c ? findName(c) : ''; jwt = true; }
          else if (v[0] === '{' || v[0] === '[') {
            try {
              const j = JSON.parse(v);
              r = findName(j);
              jwt = !!r && JSON.stringify(j).match(/eyJ[\w-]+\.[\w-]+\./) !== null;
            } catch (e) {}
          }
          if (r) cands.push({ r, k: st === localStorage ? 'local:' + k : 'session:' + k, jwt });
        }
      } catch (e) {}
    }
    if (!cands.length) return false;
    const best = cands.find(c => c.jwt) || cands[0];
    setNome(best.r, 'storage "' + best.k + '"');
    return true;
  }

  // respostas de API que o portal recebe (login, perfil...). Sempre atualiza, sem apagar o diário.
  function scanResp(data, url) {
    const r = findName(data, 0, '', true);
    if (r) setNome(r, 'API ' + String(url).split('?')[0].slice(-60), false);
  }

  function buscarNome() {
    if (NOME_MANUAL) return setNome(NOME_MANUAL, 'NOME_MANUAL');
    scanStorage(); // sempre reescaneia: se o login mudou, o nome muda junto
  }

  // apaga os dados salvos da conta anterior
  function limparDados() {
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
    lastData = null;
    openKeys = null;
    if (content) showEmpty();
  }

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function status(faltas, max) {
    const restantes = max - faltas;
    const pct = max > 0 ? (faltas / max) * 100 : 0;
    let cls = 'ok';
    if (restantes < 0 || pct >= 85 || restantes <= 2) cls = 'bad';
    else if (pct >= 60) cls = 'warn';
    return { restantes, pct, cls };
  }
  const colorOf = cls => (cls === 'bad' ? 'red' : cls === 'warn' ? 'amber' : 'green');
  const barCls = cls => (cls === 'ok' ? '' : cls);

  function countUp(el, to, dur = 900) {
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(to * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // logo do Pila redesenhado em SVG a partir do print do app
  const LOGO = size => `
    <svg class="logo" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="30" fill="#09090b" stroke="#fffdf4" stroke-width="3.4"/>
      <circle cx="32" cy="32" r="24.5" fill="#f6f7fc"/>
      <path d="M17.5 31.5 Q23 26 30 27.6" fill="none" stroke="#8c8f9c" stroke-width="2" stroke-linecap="round"/>
      <path d="M34 27.6 Q41 26 46.5 31.5" fill="none" stroke="#8c8f9c" stroke-width="2" stroke-linecap="round"/>
      <ellipse class="eye" cx="24" cy="37" rx="3" ry="4.4" fill="#0b0b0e"/>
      <ellipse class="eye" cx="40" cy="37" rx="3" ry="4.4" fill="#0b0b0e"/>
      <circle cx="46" cy="17" r="2.2" fill="#9aa5ae" opacity=".7"/>
    </svg>`;

  const INSTA_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>`;
  const CHEV = `<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>`;

  // ---------- estilos ----------
  const CSS = `
    :host {
      all: initial;
      --font-d: 'Unbounded', 'Plus Jakarta Sans', system-ui, sans-serif;
      --font: 'Plus Jakarta Sans', 'Inter', 'Segoe UI Variable', system-ui, -apple-system, Roboto, sans-serif;
      --bg: #09090b; --card: #101013; --card2: #17171b; --line: rgba(255,255,255,.08);
      --text: #fafafa; --muted: #82828d; --track: #25252b;
      --green: #6ee7a0; --red: #f2637a; --amber: #fbbf24;
      --ease: cubic-bezier(.22, 1, .36, 1);
    }
    * { box-sizing: border-box; font-family: var(--font); }

    /* botão flutuante = logo do Pila */
    .fab {
      position: fixed; right: 18px; bottom: 18px; z-index: 2147483647; width: 58px; height: 58px; padding: 0;
      border: 0; border-radius: 50%; background: transparent; cursor: pointer;
      filter: drop-shadow(0 10px 22px rgba(0,0,0,.55));
      animation: float 4.5s ease-in-out infinite;
      transition: transform .35s var(--ease);
    }
    .fab:hover { transform: scale(1.08); }
    .fab:active { transform: scale(.94); }
    .fab .logo { width: 100%; height: 100%; display: block; transition: transform .5s var(--ease); }
    .fab.open .logo { transform: rotate(-14deg) scale(.9); }
    @keyframes float { 0%, 100% { translate: 0 0; } 50% { translate: 0 -4px; } }
    .eye { transform-box: fill-box; transform-origin: center; animation: blink 5.5s infinite; }
    @keyframes blink { 0%, 93%, 100% { transform: scaleY(1); } 96% { transform: scaleY(.08); } }

    /* painel */
    .panel {
      position: fixed; right: 18px; bottom: 90px; z-index: 2147483647; width: min(380px, calc(100vw - 36px));
      max-height: 80vh; display: flex; flex-direction: column; overflow: hidden;
      background: var(--bg); color: var(--text); border-radius: 28px;
      box-shadow: 0 30px 80px rgba(0,0,0,.6), 0 0 0 1px var(--line);
      opacity: 0; visibility: hidden; transform: translateY(16px) scale(.96); transform-origin: bottom right;
      transition: opacity .3s var(--ease), transform .45s var(--ease), visibility 0s linear .45s;
    }
    .panel.open {
      opacity: 1; visibility: visible; transform: none;
      transition: opacity .3s var(--ease), transform .45s var(--ease), visibility 0s;
    }

    .top { display: flex; align-items: center; gap: 12px; padding: 18px 18px 12px; }
    .top .logo { width: 36px; height: 36px; flex: none; }
    .tt { flex: 1; min-width: 0; }
    .title { font-family: var(--font-d); font-size: 15px; font-weight: 600; letter-spacing: -.2px; }
    .stamp { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .x { border: 0; background: var(--card2); color: var(--muted); width: 30px; height: 30px; border-radius: 50%;
         cursor: pointer; font-size: 13px; transition: background .2s, color .2s, transform .3s var(--ease); }
    .x:hover { background: #222228; color: var(--text); transform: rotate(90deg); }

    .scroll { overflow: auto; padding: 0 14px 12px; flex: 1; }
    .scroll::-webkit-scrollbar { width: 5px; }
    .scroll::-webkit-scrollbar-thumb { background: var(--track); border-radius: 6px; }

    /* entrada em cascata */
    .rise { opacity: 0; transform: translateY(12px); animation: rise .6s var(--ease) forwards; animation-delay: calc(var(--i, 0) * 60ms); }
    @keyframes rise { to { opacity: 1; transform: none; } }

    .green { color: var(--green); } .red { color: var(--red); } .amber { color: var(--amber); }

    /* resumo */
    .hero { background: var(--card); border: 1px solid var(--line); border-radius: 22px; padding: 18px; }
    .lbl { font-size: 12px; color: var(--muted); font-weight: 500; }
    .big { font-family: var(--font-d); font-size: 34px; font-weight: 600; letter-spacing: -1.5px; margin-top: 6px; line-height: 1.1; }
    .big small { font-size: 12px; letter-spacing: 0; font-weight: 500; color: var(--muted); margin-left: 6px; }
    .who { font-size: 13px; color: var(--muted); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hmeta { display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); margin-top: 10px; }
    .hmeta b { font-weight: 700; }

    /* barras animadas */
    .bar { height: 5px; border-radius: 99px; background: var(--track); overflow: hidden; margin-top: 16px; }
    .bar > i { display: block; height: 100%; width: 0; border-radius: 99px; background: #fff;
               transition: width 1.1s var(--ease) calc(var(--i, 0) * 60ms + .15s); }
    .bar > i.warn { background: var(--amber); } .bar > i.bad { background: var(--red); }
    .play .bar > i { width: var(--w); }

    /* fases */
    .sec { margin-top: 18px; }
    .shead { width: 100%; display: flex; align-items: center; gap: 10px; background: none; border: 0; cursor: pointer;
             padding: 4px 6px 10px; color: var(--text); text-align: left; }
    .sname { font-size: 11px; font-weight: 700; letter-spacing: 1.3px; text-transform: uppercase; color: var(--muted); }
    .sstate { font-size: 11px; color: var(--muted); display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }
    .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--green); animation: pulse 2s ease-in-out infinite; }
    .done .dot { background: var(--muted); animation: none; }
    @keyframes pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(110,231,160,.5); } 50% { box-shadow: 0 0 0 5px rgba(110,231,160,0); } }
    .chev { width: 16px; height: 16px; color: var(--muted); transition: transform .4s var(--ease); flex: none; }
    .sec.open .chev { transform: rotate(180deg); }

    .sbody { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .45s var(--ease); }
    .sec.open .sbody { grid-template-rows: 1fr; }
    .sbody > div { overflow: hidden; min-height: 0; }
    .list { background: var(--card); border: 1px solid var(--line); border-radius: 20px; padding: 2px 16px; }

    .item { padding: 14px 0; }
    .item + .item { border-top: 1px solid var(--line); }
    .irow { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
    .iname { font-size: 14px; font-weight: 600; line-height: 1.3; }
    .rest { font-size: 11px; color: var(--muted); white-space: nowrap; }
    .rest b { font-family: var(--font-d); font-size: 14px; font-weight: 600; margin-left: 3px; }
    .item .bar { margin-top: 10px; height: 4px; }
    .imeta { font-size: 11px; color: var(--muted); margin-top: 8px; }

    .empty { padding: 36px 14px; font-size: 14px; line-height: 1.6; color: var(--muted); text-align: center; }
    .empty b { color: var(--text); }

    /* rodapé */
    .foot { border-top: 1px solid var(--line); padding: 12px 18px; display: flex; justify-content: space-between; align-items: center; gap: 10px; }
    .ig { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 600; color: var(--muted);
          text-decoration: none; transition: color .2s; }
    .ig:hover { color: var(--text); }
    .ig svg { width: 15px; height: 15px; }
    .pila { background: #fff; color: #09090b; text-decoration: none; font-size: 12px; font-weight: 700; border-radius: 999px;
            padding: 9px 15px; transition: transform .3s var(--ease), box-shadow .3s; }
    .pila:hover { transform: translateY(-2px); box-shadow: 0 8px 20px rgba(255,255,255,.18); }

    @media (prefers-reduced-motion: reduce) {
      * { animation: none !important; transition: none !important; }
      .rise { opacity: 1; transform: none; }
      .bar > i { width: var(--w); }
      .panel { transition: none !important; }
    }
  `;

  // ---------- interface ----------
  let root, panel, fab, content, stamp;
  let lastData = null, lastAt = 0, openKeys = null;

  function ensureUI() {
    if (root || !document.documentElement) return;
    loadFonts();
    const host = document.createElement('div');
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>${CSS}</style>
      <button class="fab" title="Faltas por matéria" aria-label="Abrir painel de faltas">${LOGO(58)}</button>
      <div class="panel" role="dialog" aria-label="Painel de faltas">
        <div class="top">
          ${LOGO(36)}
          <div class="tt"><div class="title">Faltas</div><div class="stamp"></div></div>
          <button class="x rst" title="Limpar dados salvos (trocou de conta?)" aria-label="Limpar dados salvos">↻</button>
          <button class="x cls" title="Fechar" aria-label="Fechar">✕</button>
        </div>
        <div class="scroll content"></div>
        <div class="foot">
          <a class="ig" href="${INSTA_URL}" target="_blank" rel="noopener noreferrer">${INSTA_SVG} @nevascaaw</a>
          <a class="pila" href="${PILA_URL}" target="_blank" rel="noopener noreferrer">Use o PILA ↗</a>
        </div>
      </div>`;
    panel = root.querySelector('.panel');
    fab = root.querySelector('.fab');
    content = root.querySelector('.content');
    stamp = root.querySelector('.stamp');
    titleEl = root.querySelector('.title');
    updateTitle();

    const setOpen = open => {
      panel.classList.toggle('open', open);
      fab.classList.toggle('open', open);
      if (open && lastData) render(lastData, lastAt); // replay das animações ao abrir
    };
    fab.addEventListener('click', () => setOpen(!panel.classList.contains('open')));
    root.querySelector('.cls').addEventListener('click', () => setOpen(false));
    root.querySelector('.rst').addEventListener('click', () => {
      limparDados();
      nomeAtual = '';
      try { localStorage.removeItem(NAME_KEY); } catch (e) {}
      updateTitle();
      buscarNome();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });

    content.addEventListener('click', e => {
      const head = e.target.closest('[data-toggle]');
      if (!head) return;
      const sec = head.parentElement;
      const key = sec.dataset.key;
      const nowOpen = !sec.classList.contains('open');
      sec.classList.toggle('open', nowOpen);
      if (openKeys) nowOpen ? openKeys.add(key) : openKeys.delete(key);
    });

    document.documentElement.appendChild(host);
    showEmpty();
  }

  function showEmpty() {
    content.innerHTML = `<div class="empty rise">Ainda sem dados.<br>Abra <b>Diário &gt; Informações</b> no portal e o painel é preenchido automaticamente.</div>`;
    stamp.textContent = '';
  }

  function render(data, at) {
    ensureUI();
    if (!root) return;
    lastData = data; lastAt = at;

    const fases = (data.ofertasDoDiario || []).slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0));
    const isAtiva = u => u.mencaoPorUnidadeCurricular === null;
    const faseAtiva = f => f.unidadesCurricularesDaOferta.some(isAtiva);

    if (!openKeys) {
      openKeys = new Set(fases.filter(faseAtiva).map(f => f.oferta));
      if (!openKeys.size && fases.length) openKeys.add(fases[fases.length - 1].oferta);
    }

    // resumo das matérias em andamento
    const ativas = [];
    fases.forEach(f => f.unidadesCurricularesDaOferta.forEach(u => {
      if (!isAtiva(u)) return;
      const q = u.quantitativoDeFrequencia || {};
      const faltas = q.quantidadeHoraAulaFaltaTotal || 0;
      const max = q.quantidadeMaximaFaltas || 0;
      ativas.push({ nome: u.unidadeCurricular, faltas, max, ...status(faltas, max) });
    }));

    let idx = 0;
    let hero = '';
    let heroCount = null;
    if (ativas.length) {
      const menor = ativas.reduce((a, b) => (b.restantes < a.restantes ? b : a));
      const atencao = ativas.filter(a => a.cls !== 'ok').length;
      const totF = ativas.reduce((s, a) => s + a.faltas, 0);
      const totM = ativas.reduce((s, a) => s + a.max, 0);
      const pctG = totM ? (totF / totM) * 100 : 0;
      const gcls = pctG >= 85 ? 'bad' : pctG >= 60 ? 'warn' : 'ok';
      const mc = colorOf(menor.cls);
      heroCount = menor.restantes;
      hero = `
        <div class="hero rise" style="--i:${idx++}">
          <div class="lbl">Menor folga</div>
          <div class="big ${mc}"><span data-count="${menor.restantes}">0</span><small>${Math.abs(menor.restantes) === 1 ? 'falta' : 'faltas'}</small></div>
          <div class="who">${esc(menor.nome)}</div>
          <div class="bar"><i class="${barCls(gcls)}" style="--w:${Math.min(100, pctG).toFixed(1)}%"></i></div>
          <div class="hmeta"><span>${totF} de ${totM} faltas</span>
            <b class="${atencao ? 'red' : 'green'}">${atencao ? atencao + (atencao === 1 ? ' em atenção' : ' em atenção') : 'Tudo sob controle'}</b></div>
        </div>`;
    }

    const secoes = fases.map(f => {
      const ativa = faseAtiva(f);
      const rows = f.unidadesCurricularesDaOferta.map(u => {
        const q = u.quantitativoDeFrequencia || {};
        const faltas = q.quantidadeHoraAulaFaltaTotal || 0;
        const max = q.quantidadeMaximaFaltas || 0;
        const s = status(faltas, max);
        const c = colorOf(s.cls);
        const rest = s.restantes < 0
          ? `passou <b class="red">${-s.restantes}</b>`
          : `restam <b class="${c}">${s.restantes}</b>`;
        return `<div class="item">
          <div class="irow"><span class="iname">${esc(u.unidadeCurricular)}</span><span class="rest">${rest}</span></div>
          <div class="bar"><i class="${barCls(s.cls)}" style="--w:${Math.min(100, s.pct).toFixed(1)}%"></i></div>
          <div class="imeta">${faltas} de ${max} faltas · ${s.pct.toFixed(0)}%</div>
        </div>`;
      }).join('');
      return `<section class="sec rise ${openKeys.has(f.oferta) ? 'open' : ''} ${ativa ? '' : 'done'}" data-key="${esc(f.oferta)}" style="--i:${idx++}">
        <button class="shead" data-toggle>
          <span class="sname">${esc(f.oferta)}</span>
          <span class="sstate"><i class="dot"></i>${ativa ? 'em andamento' : 'concluída'}</span>${CHEV}
        </button>
        <div class="sbody"><div><div class="list">${rows}</div></div></div>
      </section>`;
    }).join('');

    content.classList.remove('play');
    content.innerHTML = hero + secoes;
    stamp.textContent = 'Suas faltas · atualizado ' + new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

    requestAnimationFrame(() => requestAnimationFrame(() => {
      content.classList.add('play');
      const el = content.querySelector('[data-count]');
      if (el && heroCount !== null) countUp(el, heroCount);
    }));
  }

  function init() {
    try { nomeAtual = localStorage.getItem(NAME_KEY) || ''; } catch (e) {}
    ensureUI();
    buscarNome();
    // o login pode acontecer depois do carregamento: tenta de novo algumas vezes
    [1500, 4000, 8000].forEach(ms => setTimeout(buscarNome, ms));
    setTimeout(() => {
      if (nomeAtual) return;
      const chaves = [];
      for (const st of [localStorage, sessionStorage]) { try { for (let i = 0; i < st.length; i++) chaves.push(st.key(i)); } catch (e) {} }
      console.info('[Faltas] não achei seu nome automaticamente. Chaves do storage (só os nomes):', chaves);
    }, 9000);
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
      if (cached && cached.data) { lastData = cached.data; lastAt = cached.at; render(cached.data, cached.at); }
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
