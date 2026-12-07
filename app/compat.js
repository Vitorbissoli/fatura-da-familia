/* ============================================================================
   Fatura da Família — compatibilidade com Android antigo.

   Carregado ANTES de tudo (Supabase, jsPDF e o código do app). Escrito em
   JavaScript antigo (ES5) de propósito: precisa abrir até no navegador interno
   de fábrica do Android 7.0 (WebView/Chrome 51), que nunca foi atualizado.

   1. Complementos (polyfills): só entram quando o navegador NÃO tem o recurso.
      Em celular atualizado nada aqui muda coisa alguma.
   2. Aviso discreto quando o navegador interno está muito velho (Chrome < 84),
      com atalho para atualizar na Play Store.
   3. Rede de segurança: se o código do app não abrir de jeito nenhum, mostra
      uma mensagem clara em vez de uma tela parada.

   O código do app (async/await, ?. etc.) é convertido para Chrome 51 na hora de
   gerar o APK, por app/scripts/compat-android.mjs. Este arquivo cuida só do que
   a conversão de sintaxe não resolve (funções que faltam no navegador).
   ============================================================================ */
(function (w) {
  'use strict';
  var OP = Object.prototype, temProp = OP.hasOwnProperty;

  function def(obj, nome, fn) {
    if (!obj || nome in obj) return;
    try { Object.defineProperty(obj, nome, { value: fn, writable: true, configurable: true, enumerable: false }); }
    catch (e) { obj[nome] = fn; }
  }
  function paraObjeto(o) {
    if (o == null) throw new TypeError('Não dá para converter undefined/null em objeto');
    return Object(o);
  }

  /* ---------- globalThis (Chrome 71) ---------- */
  if (typeof w.globalThis === 'undefined') {
    try { Object.defineProperty(w, 'globalThis', { value: w, writable: true, configurable: true }); }
    catch (e) { w.globalThis = w; }
  }

  /* ---------- Object (Chrome 54 / 73 / 93) ---------- */
  def(Object, 'values', function (o) {
    var ks = Object.keys(paraObjeto(o)), r = [];
    for (var i = 0; i < ks.length; i++) r.push(o[ks[i]]);
    return r;
  });
  def(Object, 'entries', function (o) {
    var ks = Object.keys(paraObjeto(o)), r = [];
    for (var i = 0; i < ks.length; i++) r.push([ks[i], o[ks[i]]]);
    return r;
  });
  def(Object, 'fromEntries', function (it) {
    var o = {}, lista = Array.from(it);
    for (var i = 0; i < lista.length; i++) o[lista[i][0]] = lista[i][1];
    return o;
  });
  // Usado pelo código convertido do esbuild ({...a, b}) e pelo Supabase.
  def(Object, 'getOwnPropertyDescriptors', function (o) {
    o = paraObjeto(o);
    var r = {}, ks = (typeof Reflect !== 'undefined' && Reflect.ownKeys) ? Reflect.ownKeys(o) : Object.getOwnPropertyNames(o);
    for (var i = 0; i < ks.length; i++) {
      var d = Object.getOwnPropertyDescriptor(o, ks[i]);
      if (d !== undefined) r[ks[i]] = d;
    }
    return r;
  });
  def(Object, 'hasOwn', function (o, k) { return temProp.call(paraObjeto(o), k); });

  /* ---------- String (Chrome 57 / 66 / 85 / 92) ---------- */
  function preencher(s, n, f, noInicio) {
    s = String(s); n = n >> 0; f = f === undefined ? ' ' : String(f);
    if (s.length >= n || f === '') return s;
    var falta = n - s.length;
    while (f.length < falta) f += f;
    f = f.slice(0, falta);
    return noInicio ? f + s : s + f;
  }
  def(String.prototype, 'padStart', function (n, f) { return preencher(this, n, f, true); });
  def(String.prototype, 'padEnd', function (n, f) { return preencher(this, n, f, false); });
  def(String.prototype, 'trimStart', String.prototype.trimLeft || function () { return String(this).replace(/^\s+/, ''); });
  def(String.prototype, 'trimEnd', String.prototype.trimRight || function () { return String(this).replace(/\s+$/, ''); });
  def(String.prototype, 'replaceAll', function (procura, troca) {
    if (procura instanceof RegExp) {
      if (!procura.global) throw new TypeError('replaceAll precisa de uma expressão com a marca g');
      return String(this).replace(procura, troca);
    }
    var exp = new RegExp(String(procura).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    return String(this).replace(exp, troca);
  });
  function naPosicao(n) {
    var tam = this.length >>> 0;
    n = Math.trunc(Number(n)) || 0;
    if (n < 0) n += tam;
    return (n < 0 || n >= tam) ? undefined : this[n];
  }
  def(String.prototype, 'at', function (n) { return naPosicao.call(String(this), n); });

  /* ---------- Array (Chrome 69 / 92 / 97) ---------- */
  function achatar(lista, nivel, saida) {
    for (var i = 0; i < lista.length; i++) {
      if (!(i in lista)) continue;
      var v = lista[i];
      if (nivel > 0 && Array.isArray(v)) achatar(v, nivel - 1, saida); else saida.push(v);
    }
    return saida;
  }
  def(Array.prototype, 'flat', function (nivel) { return achatar(this, nivel === undefined ? 1 : Number(nivel), []); });
  def(Array.prototype, 'flatMap', function (fn, ctx) { return achatar(Array.prototype.map.call(this, fn, ctx), 1, []); });
  def(Array.prototype, 'at', naPosicao);
  def(Array.prototype, 'findLast', function (fn, ctx) {
    for (var i = this.length - 1; i >= 0; i--) if (fn.call(ctx, this[i], i, this)) return this[i];
    return undefined;
  });
  def(Array.prototype, 'findLastIndex', function (fn, ctx) {
    for (var i = this.length - 1; i >= 0; i--) if (fn.call(ctx, this[i], i, this)) return i;
    return -1;
  });
  if (w.NodeList) def(w.NodeList.prototype, 'forEach', Array.prototype.forEach);

  /* ---------- Promise (Chrome 63 / 76) e queueMicrotask (Chrome 71) ---------- */
  if (typeof Promise !== 'undefined') {
    def(Promise.prototype, 'finally', function (fn) {
      if (typeof fn !== 'function') return this.then(fn, fn);
      var C = (this.constructor && this.constructor.resolve) ? this.constructor : Promise;
      return this.then(
        function (v) { return C.resolve(fn()).then(function () { return v; }); },
        function (e) { return C.resolve(fn()).then(function () { throw e; }); }
      );
    });
    def(Promise, 'allSettled', function (it) {
      var C = this;
      return C.all(Array.from(it).map(function (p) {
        return C.resolve(p).then(
          function (v) { return { status: 'fulfilled', value: v }; },
          function (e) { return { status: 'rejected', reason: e }; }
        );
      }));
    });
    def(w, 'queueMicrotask', function (fn) {
      Promise.resolve().then(fn)['catch'](function (e) { setTimeout(function () { throw e; }, 0); });
    });
  }

  /* ---------- URLSearchParams com objeto (Chrome 61) ----------
     O Supabase faz new URLSearchParams({grant_type: 'password'}) no login.
     No navegador antigo isso vira "[object Object]" e o login quebra. */
  (function () {
    var USP = w.URLSearchParams;
    if (!USP) return;
    var funciona = false;
    try { funciona = new USP({ a: '1' }).toString() === 'a=1'; } catch (e) { /* fica false */ }
    if (funciona) return;
    function emTexto(init) {
      var partes = [], lista;
      if (Array.isArray(init) || (typeof Symbol !== 'undefined' && typeof init[Symbol.iterator] === 'function')) {
        lista = Array.from(init);
      } else {
        lista = Object.keys(init).map(function (k) { return [k, init[k]]; });
      }
      for (var i = 0; i < lista.length; i++) {
        partes.push(encodeURIComponent(lista[i][0]) + '=' + encodeURIComponent(lista[i][1]));
      }
      return partes.join('&');
    }
    var Novo = function URLSearchParams(init) {
      if (init && typeof init === 'object' && !(init instanceof USP)) init = emTexto(init);
      return init === undefined ? new USP() : new USP(init);
    };
    Novo.prototype = USP.prototype;
    w.URLSearchParams = Novo;
  })();

  /* ---------- AbortController (Chrome 66) ----------
     Versão simples: o pedido continua na rede, mas quem esperava recebe o
     "cancelado" na hora certa (é o que o Supabase usa para limite de tempo). */
  if (typeof w.AbortController === 'undefined') {
    var erroCancelado = function () {
      try { return new DOMException('A operação foi cancelada.', 'AbortError'); }
      catch (e) { var er = new Error('A operação foi cancelada.'); er.name = 'AbortError'; return er; }
    };
    var Sinal = function AbortSignal() { this.aborted = false; this.reason = undefined; this.onabort = null; this._ouvintes = []; };
    Sinal.prototype.addEventListener = function (tipo, fn) { if (tipo === 'abort' && typeof fn === 'function') this._ouvintes.push(fn); };
    Sinal.prototype.removeEventListener = function (tipo, fn) {
      if (tipo === 'abort') this._ouvintes = this._ouvintes.filter(function (f) { return f !== fn; });
    };
    Sinal.prototype.throwIfAborted = function () { if (this.aborted) throw this.reason; };
    var Controle = function AbortController() { this.signal = new Sinal(); };
    Controle.prototype.abort = function (motivo) {
      var s = this.signal;
      if (s.aborted) return;
      s.aborted = true;
      s.reason = motivo !== undefined ? motivo : erroCancelado();
      var ev = { type: 'abort', target: s };
      try { if (typeof s.onabort === 'function') s.onabort(ev); } catch (e) { /* segue */ }
      var lista = s._ouvintes.slice();
      for (var i = 0; i < lista.length; i++) { try { lista[i].call(s, ev); } catch (e) { /* segue */ } }
    };
    w.AbortController = Controle;
    w.AbortSignal = Sinal;
    if (w.fetch) {
      var fetchOriginal = w.fetch;
      w.fetch = function (entrada, opcoes) {
        var sinal = opcoes && opcoes.signal;
        if (!(sinal instanceof Sinal)) return fetchOriginal.apply(w, arguments);
        if (sinal.aborted) return Promise.reject(sinal.reason);
        var semSinal = {};
        for (var k in opcoes) if (k !== 'signal') semSinal[k] = opcoes[k];
        return new Promise(function (ok, falha) {
          var aoCancelar = function () { falha(sinal.reason); };
          sinal.addEventListener('abort', aoCancelar);
          fetchOriginal.call(w, entrada, semSinal).then(
            function (r) { sinal.removeEventListener('abort', aoCancelar); ok(r); },
            function (e) { sinal.removeEventListener('abort', aoCancelar); falha(e); }
          );
        });
      };
    }
  }

  /* ---------- scrollTo({top, behavior}) (Chrome 61) ----------
     No navegador antigo, window.scrollTo com objeto dá erro e para o clique. */
  if (w.document && !('scrollBehavior' in w.document.documentElement.style)) {
    var rolarPara = w.scrollTo, rolarMais = w.scrollBy;
    w.scrollTo = function (a, b) {
      if (a && typeof a === 'object') {
        return rolarPara.call(w, a.left != null ? +a.left : w.pageXOffset, a.top != null ? +a.top : w.pageYOffset);
      }
      return rolarPara.apply(w, arguments);
    };
    w.scrollBy = function (a, b) {
      if (a && typeof a === 'object') return rolarMais.call(w, +a.left || 0, +a.top || 0);
      return rolarMais.apply(w, arguments);
    };
    if (w.Element) {
      def(w.Element.prototype, 'scrollTo', function (a, b) {
        if (a && typeof a === 'object') {
          if (a.left != null) this.scrollLeft = +a.left;
          if (a.top != null) this.scrollTop = +a.top;
        } else { this.scrollLeft = +a || 0; this.scrollTop = +b || 0; }
      });
    }
  }

  /* ============================================================================
     Aviso de navegador velho + rede de segurança
     ============================================================================ */
  var ua = (w.navigator && w.navigator.userAgent) || '';
  var android = /Android/i.test(ua);
  var emApp = /; wv\)/.test(ua) || !!w.Capacitor;
  var mChrome = /Chrome\/(\d+)/.exec(ua);
  var versaoChrome = mChrome ? parseInt(mChrome[1], 10) : 0;
  var LINK_WEBVIEW = 'https://play.google.com/store/apps/details?id=com.google.android.webview';
  var LINK_CHROME = 'https://play.google.com/store/apps/details?id=com.android.chrome';

  var primeiroErro = '';
  w.addEventListener('error', function (ev) {
    if (primeiroErro) return;
    primeiroErro = String((ev && ev.message) || 'erro') + (ev && ev.lineno ? ' (linha ' + ev.lineno + ')' : '');
  });

  function elemento(tag, estilo, texto) {
    var el = w.document.createElement(tag);
    if (estilo) el.setAttribute('style', estilo);
    if (texto) el.appendChild(w.document.createTextNode(texto));
    return el;
  }
  function botaoLink(texto, href, principal, sobreClaro) {
    var a = elemento('a', 'display:inline-block;margin:6px 8px 0 0;padding:9px 14px;border-radius:10px;font-weight:600;' +
      'text-decoration:none;font-size:14px;' + (principal ? 'background:#22C55E;color:#06210F'
        : (sobreClaro ? 'background:rgba(74,48,0,.10);color:#4A3000' : 'background:rgba(255,255,255,.12);color:#fff')), texto);
    a.href = href; a.target = '_blank'; a.rel = 'noopener';
    return a;
  }

  function mostrarAvisoVelho() {
    try {
      var ate = +(w.localStorage.getItem('cf_aviso_webview_ate') || 0);
      if (ate && Date.now() < ate) return;
    } catch (e) { /* sem localStorage: mostra mesmo assim */ }
    // Cartão de aviso dentro do conteúdo do app (logo abaixo do cabeçalho): não cobre nada.
    // Sem "gap" de flexbox de propósito: o navegador que vê este aviso não entende gap.
    var caixa = elemento('div', 'margin:0 0 14px;padding:12px 14px;border-radius:14px;background:#FFF4E0;color:#4A3000;' +
      'border:1px solid #F2C46D;font:14px/1.4 sans-serif');
    caixa.id = 'avisoNavegadorVelho';
    caixa.appendChild(elemento('div', 'font-weight:700;margin-bottom:2px', 'Navegador interno do Android desatualizado'));
    caixa.appendChild(elemento('div', '', emApp
      ? 'O app funciona, mas fica mais bonito e rápido se você atualizar o “Android System WebView” e o “Google Chrome” na Play Store.'
      : 'O app funciona, mas fica mais bonito e rápido se você atualizar o “Google Chrome” na Play Store.'));
    var linha = elemento('div', 'margin-top:4px');
    linha.appendChild(botaoLink('Atualizar', emApp ? LINK_WEBVIEW : LINK_CHROME, true));
    if (emApp) linha.appendChild(botaoLink('Chrome', LINK_CHROME, false, true));
    var fechar = elemento('button', 'margin:6px 0 0;padding:9px 12px;border:0;border-radius:10px;background:transparent;' +
      'color:#4A3000;font-size:14px;text-decoration:underline', 'Agora não');
    fechar.type = 'button';
    fechar.onclick = function () {
      try { w.localStorage.setItem('cf_aviso_webview_ate', String(Date.now() + 30 * 864e5)); } catch (e) { /* ok */ }
      if (caixa.parentNode) caixa.parentNode.removeChild(caixa);
    };
    linha.appendChild(fechar);
    caixa.appendChild(linha);
    var app = w.document.querySelector('.wrap');
    var cabecalho = app && app.querySelector('header');
    if (cabecalho && cabecalho.parentNode === app) app.insertBefore(caixa, cabecalho.nextSibling);
    else w.document.body.insertBefore(caixa, w.document.body.firstChild);
  }

  function mostrarFalhaTotal() {
    var tela = elemento('div', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483001;display:flex;' +
      'flex-direction:column;justify-content:center;padding:28px;background:#08090C;color:#fff;font:15px/1.45 sans-serif');
    tela.appendChild(elemento('div', 'font-size:20px;font-weight:700;margin-bottom:10px', 'Não deu para abrir o Fatura da Família neste aparelho'));
    tela.appendChild(elemento('div', 'opacity:.85;margin-bottom:12px',
      'O navegador interno do Android está velho demais. Atualize o “Android System WebView” e o “Google Chrome” na Play Store e abra o app de novo.'));
    var linha = elemento('div');
    linha.appendChild(botaoLink('Atualizar o WebView', LINK_WEBVIEW, true));
    linha.appendChild(botaoLink('Atualizar o Chrome', LINK_CHROME, false));
    tela.appendChild(linha);
    tela.appendChild(elemento('div', 'opacity:.45;font-size:12px;margin-top:18px',
      'Detalhe técnico: navegador ' + (versaoChrome || '?') + (primeiroErro ? ' — ' + primeiroErro : '')));
    w.document.body.appendChild(tela);
  }

  w.addEventListener('load', function () {
    // O código do app marca FATURA_JS_OK no fim; se não marcou, ele nem abriu.
    if (!w.FATURA_JS_OK) { mostrarFalhaTotal(); return; }
    if (android && versaoChrome && versaoChrome < 84) setTimeout(mostrarAvisoVelho, 2500);
  });
})(window);
