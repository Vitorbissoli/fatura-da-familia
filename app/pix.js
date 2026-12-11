/* ============================================================================
   Fatura da Família — Pix (cobrança no PDF da fatura)

   Tudo roda no aparelho, sem banco no meio e sem taxa:
     1. valida e normaliza a chave Pix (mesma regra do banco de dados:
        função public.pix_chave_valida, em database/supabase_pix.sql);
     2. monta o "Pix copia e cola" ESTÁTICO no padrão do Banco Central
        (BR Code: campos EMV + CRC16) com o valor da cobrança;
     3. gera o QR Code desse texto (ISO/IEC 18004, modo byte, correção nível M).

   Arquivo à parte, sem dependências e sem recursos novos da linguagem (nada de
   async, ?. ou ??): roda como está no navegador de fábrica do Android 7
   (Chrome 51) e também no Node, que é onde os testes o carregam.
   Uso no app:  Pix.normalizarChave(), Pix.copiaECola(), Pix.qr(), Pix.qrFaixas()
   ============================================================================ */
(function (raiz) {
  "use strict";

  /* ------------------------------------------------------------------------
     1) CHAVE PIX
     ------------------------------------------------------------------------ */
  var TIPOS = [
    { id: "cpf",       nome: "CPF",             exemplo: "000.000.000-00",       teclado: "numeric" },
    { id: "cnpj",      nome: "CNPJ",            exemplo: "00.000.000/0000-00",   teclado: "text" },
    { id: "telefone",  nome: "Celular",         exemplo: "(27) 99999-0000",      teclado: "tel" },
    { id: "email",     nome: "E-mail",          exemplo: "voce@email.com",       teclado: "email" },
    { id: "aleatoria", nome: "Chave aleatória", exemplo: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx", teclado: "text" }
  ];
  var RE_EMAIL = /^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
  var RE_ALEATORIA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  var RE_CELULAR = /^\+55[1-9][1-9]9[0-9]{8}$/;

  function tipoInfo(tipo) {
    for (var i = 0; i < TIPOS.length; i++) if (TIPOS[i].id === tipo) return TIPOS[i];
    return null;
  }

  // CPF: 11 dígitos, com os dois dígitos verificadores certos.
  function cpfOk(d) {
    if (!/^[0-9]{11}$/.test(d) || /^([0-9])\1{10}$/.test(d)) return false;
    var s = 0, i, dv;
    for (i = 0; i < 9; i++) s += Number(d.charAt(i)) * (10 - i);
    dv = (s * 10) % 11; if (dv === 10) dv = 0;
    if (dv !== Number(d.charAt(9))) return false;
    s = 0;
    for (i = 0; i < 10; i++) s += Number(d.charAt(i)) * (11 - i);
    dv = (s * 10) % 11; if (dv === 10) dv = 0;
    return dv === Number(d.charAt(10));
  }

  // CNPJ: 12 números ou letras maiúsculas + 2 dígitos verificadores (vale também o
  // CNPJ com letras). Cada posição vale (código do caractere - 48): 0-9 = 0-9, A = 17...
  function cnpjOk(c) {
    if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^0{14}$/.test(c)) return false;
    function dv(n, pesos) {
      var s = 0;
      for (var i = 0; i < n; i++) s += (c.charCodeAt(i) - 48) * pesos[i];
      var r = s % 11;
      return r < 2 ? 0 : 11 - r;
    }
    if (dv(12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) !== Number(c.charAt(12))) return false;
    return dv(13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(c.charAt(13));
  }

  // A chave já está no formato que vai dentro do código Pix? (mesma regra do banco)
  function chaveValida(tipo, chave) {
    if (typeof chave !== "string") return false;
    if (tipo === "cpf") return cpfOk(chave);
    if (tipo === "cnpj") return cnpjOk(chave);
    if (tipo === "telefone") return RE_CELULAR.test(chave);
    if (tipo === "email") return chave.length <= 77 && chave === chave.toLowerCase() && RE_EMAIL.test(chave);
    if (tipo === "aleatoria") return RE_ALEATORIA.test(chave);
    return false;
  }

  // Pega o que a pessoa digitou (com pontos, traços, espaços, maiúsculas...) e devolve
  // { ok:true, chave } já no formato do código Pix, ou { ok:false, erro:"o que corrigir" }.
  function normalizarChave(tipo, texto) {
    var t = String(texto == null ? "" : texto).trim();
    if (!tipoInfo(tipo)) return { ok: false, erro: "Escolha o tipo da chave." };
    if (!t) return { ok: false, erro: "Informe a chave Pix." };
    var s;
    if (tipo === "cpf") {
      s = t.replace(/[.\-\/\s]/g, "");
      if (!/^[0-9]{11}$/.test(s)) return { ok: false, erro: "O CPF tem 11 números." };
      if (!cpfOk(s)) return { ok: false, erro: "CPF inválido. Confira os números." };
      return { ok: true, chave: s };
    }
    if (tipo === "cnpj") {
      s = t.toUpperCase().replace(/[.\-\/\s]/g, "");
      if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(s)) return { ok: false, erro: "O CNPJ tem 14 posições." };
      if (!cnpjOk(s)) return { ok: false, erro: "CNPJ inválido. Confira os números." };
      return { ok: true, chave: s };
    }
    if (tipo === "telefone") {
      s = t.replace(/[\s().\-]/g, "");
      if (/^\+55[0-9]{11}$/.test(s)) { /* já veio completo */ }
      else if (/^55[0-9]{11}$/.test(s)) s = "+" + s;
      else if (/^0[0-9]{11}$/.test(s)) s = "+55" + s.slice(1);          // DDD com o zero na frente
      else if (/^[0-9]{11}$/.test(s)) s = "+55" + s;
      if (!RE_CELULAR.test(s)) return { ok: false, erro: "Informe o celular com DDD, por exemplo (27) 99999-0000." };
      return { ok: true, chave: s };
    }
    if (tipo === "email") {
      s = t.toLowerCase();
      if (s.length > 77) return { ok: false, erro: "A chave de e-mail tem no máximo 77 caracteres." };
      if (!RE_EMAIL.test(s)) return { ok: false, erro: "E-mail inválido. Confira o endereço." };
      return { ok: true, chave: s };
    }
    // aleatoria
    s = t.toLowerCase().replace(/\s/g, "");
    if (/^[0-9a-f]{32}$/.test(s)) s = s.slice(0, 8) + "-" + s.slice(8, 12) + "-" + s.slice(12, 16) + "-" + s.slice(16, 20) + "-" + s.slice(20);
    if (!RE_ALEATORIA.test(s)) return { ok: false, erro: "A chave aleatória tem 32 letras e números, em cinco grupos separados por traço." };
    return { ok: true, chave: s };
  }

  // Como a chave aparece na tela.
  function formatarChave(tipo, chave) {
    var c = String(chave == null ? "" : chave), m;
    if (tipo === "cpf" && (m = c.match(/^(\d{3})(\d{3})(\d{3})(\d{2})$/))) return m[1] + "." + m[2] + "." + m[3] + "-" + m[4];
    if (tipo === "cnpj" && (m = c.match(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/))) return m[1] + "." + m[2] + "." + m[3] + "/" + m[4] + "-" + m[5];
    if (tipo === "telefone" && (m = c.match(/^\+55(\d{2})(\d{5})(\d{4})$/))) return "+55 (" + m[1] + ") " + m[2] + "-" + m[3];
    return c;
  }

  // Nome e cidade do recebedor como vão no código: sem acento e só com letras, números,
  // espaço e a pontuação comum de nomes (. , - ' & /), cortados no limite do padrão. O BR Code
  // não aceita acentos nesses campos, e símbolo raro é o que um app de banco pode estranhar.
  function ascii(texto, max) {
    var s = String(texto == null ? "" : texto);
    if (s.normalize) s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    s = s.replace(/[^A-Za-z0-9 .,&'\/-]/g, " ").replace(/\s+/g, " ").trim();
    if (max && s.length > max) s = s.slice(0, max).trim();
    return s;
  }

  // Nome/cidade digitados -> texto limpo, ou o motivo da recusa (mesma regra do banco).
  function normalizarTexto(texto, max, rotulo) {
    var s = String(texto == null ? "" : texto).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
    if (!s) return { ok: false, erro: "Informe " + rotulo + "." };
    if (s.length > max) return { ok: false, erro: rotulo.charAt(0).toUpperCase() + rotulo.slice(1) + " pode ter no máximo " + max + " letras." };
    if (!/[A-Za-z0-9]/.test(s)) return { ok: false, erro: "Escreva " + rotulo + " com letras." };
    return { ok: true, texto: s };
  }

  /* ------------------------------------------------------------------------
     2) PIX COPIA E COLA (BR Code estático)
     Cada campo é: 2 dígitos de identificação + 2 dígitos de tamanho + valor.
       00 versão do formato ("01")
       26 conta Pix: 00 = "br.gov.bcb.pix", 01 = chave, 02 = descrição (opcional)
       52 categoria ("0000")      53 moeda ("986" = real)      54 valor ("123.45")
       58 país ("BR")             59 nome do recebedor (até 25)
       60 cidade (até 15)         62 dados extras: 05 = identificador ("***" = sem)
       63 CRC16 de tudo o que vem antes, incluindo o próprio "6304"
     ------------------------------------------------------------------------ */
  function campo(id, valor) {
    var v = String(valor);
    if (!/^[0-9]{2}$/.test(id) || v.length < 1 || v.length > 99) throw new Error("Pix: campo " + id + " com tamanho inválido");
    return id + (v.length < 10 ? "0" : "") + v.length + v;
  }

  // CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), em 4 letras/números maiúsculos.
  function crc16(texto) {
    var crc = 0xFFFF;
    for (var i = 0; i < texto.length; i++) {
      crc ^= (texto.charCodeAt(i) & 0xFF) << 8;
      for (var b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return ("0000" + crc.toString(16).toUpperCase()).slice(-4);
  }

  // dados: { chave, nome, cidade, valor (número em reais; 0 = quem paga digita), descricao?, txid? }
  function copiaECola(dados) {
    var d = dados || {};
    var chave = String(d.chave == null ? "" : d.chave);
    var nome = ascii(d.nome, 25), cidade = ascii(d.cidade, 15);
    if (!chave || /[^\x21-\x7E]/.test(chave) || chave.length > 77) throw new Error("Pix: chave inválida");
    if (!nome || !cidade) throw new Error("Pix: falta o nome ou a cidade do recebedor");

    var conta = campo("00", "br.gov.bcb.pix") + campo("01", chave);
    var livre = 99 - conta.length - 4;                       // o campo 26 inteiro cabe em 99
    var desc = ascii(d.descricao, 72);
    if (desc && livre >= 1) { desc = desc.slice(0, livre).trim(); if (desc) conta += campo("02", desc); }

    var valor = Number(d.valor) || 0, campoValor = "";
    if (valor < 0 || valor >= 1e10 || !isFinite(valor)) throw new Error("Pix: valor inválido");
    if (valor > 0) {
      var v = (Math.round((valor + Number.EPSILON) * 100) / 100).toFixed(2);
      if (Number(v) <= 0) throw new Error("Pix: valor inválido");
      campoValor = campo("54", v);
    }
    var txid = String(d.txid == null ? "" : d.txid).replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";

    var p = campo("00", "01") + campo("26", conta) + campo("52", "0000") + campo("53", "986") + campoValor +
            campo("58", "BR") + campo("59", nome) + campo("60", cidade) + campo("62", campo("05", txid)) + "6304";
    return p + crc16(p);
  }

  // Lê um copia e cola de volta (usado nos testes e para conferir o que foi montado).
  function lerCampos(texto) {
    var r = [], i = 0;
    while (i < texto.length) {
      var id = texto.substr(i, 2), tam = texto.substr(i + 2, 2);
      if (!/^[0-9]{2}$/.test(id) || !/^[0-9]{2}$/.test(tam)) return null;
      var n = Number(tam), v = texto.substr(i + 4, n);
      if (v.length !== n) return null;
      r.push({ id: id, valor: v });
      i += 4 + n;
    }
    return r;
  }
  function lerCopiaECola(codigo) {
    var c = String(codigo == null ? "" : codigo), r = { ok: false, crcOk: false, campos: {}, conta: {}, extra: {} };
    var lista = lerCampos(c);
    if (!lista || !lista.length) return r;
    var i, sub;
    for (i = 0; i < lista.length; i++) r.campos[lista[i].id] = lista[i].valor;
    var ult = lista[lista.length - 1];
    r.crcOk = ult.id === "63" && ult.valor.length === 4 && crc16(c.slice(0, -4)) === ult.valor;
    sub = lerCampos(r.campos["26"] || "") || [];
    for (i = 0; i < sub.length; i++) r.conta[sub[i].id] = sub[i].valor;
    sub = lerCampos(r.campos["62"] || "") || [];
    for (i = 0; i < sub.length; i++) r.extra[sub[i].id] = sub[i].valor;
    r.chave = r.conta["01"] || "";
    r.descricao = r.conta["02"] || "";
    r.valor = r.campos["54"] ? Number(r.campos["54"]) : 0;
    r.nome = r.campos["59"] || "";
    r.cidade = r.campos["60"] || "";
    r.txid = r.extra["05"] || "";
    r.ok = r.crcOk && r.campos["00"] === "01" && r.conta["00"] === "br.gov.bcb.pix" && !!r.chave &&
           r.campos["52"] === "0000" && r.campos["53"] === "986" && r.campos["58"] === "BR" && !!r.nome && !!r.cidade && !!r.txid;
    return r;
  }

  /* ------------------------------------------------------------------------
     3) QR CODE (ISO/IEC 18004) — modo byte, correção de erro nível M
     Tabelas do padrão para o nível M, da versão 1 à 40 (o índice 0 não existe):
     bytes de correção por bloco e quantidade de blocos.
     ------------------------------------------------------------------------ */
  var QR_ECC = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
                26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  var QR_BLOCOS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16,
                   17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  // Quantos módulos sobram para dados + correção depois dos desenhos fixos.
  function qrModulosLivres(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function qrBytesDeDados(ver) { return Math.floor(qrModulosLivres(ver) / 8) - QR_ECC[ver] * QR_BLOCOS[ver]; }

  // Centros dos padrões de alinhamento (os quadradinhos menores).
  function qrAlinhamento(ver) {
    if (ver === 1) return [];
    var na = Math.floor(ver / 7) + 2, n = ver * 4 + 17;
    var passo = (ver === 32) ? 26 : Math.ceil((ver * 4 + 4) / (na * 2 - 2)) * 2;
    var r = [6];
    for (var p = n - 7; r.length < na; p -= passo) r.splice(1, 0, p);
    return r;
  }

  // Reed-Solomon sobre GF(256), polinômio 0x11D.
  function gfMul(x, y) {
    var z = 0;
    for (var i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }
  function rsDivisor(grau) {
    var r = [], i, j, raizAtual = 1;
    for (i = 0; i < grau - 1; i++) r.push(0);
    r.push(1);
    for (i = 0; i < grau; i++) {
      for (j = 0; j < r.length; j++) {
        r[j] = gfMul(r[j], raizAtual);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raizAtual = gfMul(raizAtual, 2);
    }
    return r;
  }
  function rsResto(dados, divisor) {
    var r = [], i, j;
    for (i = 0; i < divisor.length; i++) r.push(0);
    for (i = 0; i < dados.length; i++) {
      var fator = dados[i] ^ r.shift();
      r.push(0);
      for (j = 0; j < divisor.length; j++) r[j] ^= gfMul(divisor[j], fator);
    }
    return r;
  }

  // Divide os dados em blocos, calcula a correção de cada um e intercala tudo.
  function qrIntercalar(dados, ver) {
    var nb = QR_BLOCOS[ver], ecc = QR_ECC[ver], brutos = Math.floor(qrModulosLivres(ver) / 8);
    var curtos = nb - brutos % nb, tamCurto = Math.floor(brutos / nb);
    var blocos = [], divisor = rsDivisor(ecc), k = 0, i, j;
    for (i = 0; i < nb; i++) {
      var d = dados.slice(k, k + tamCurto - ecc + (i < curtos ? 0 : 1));
      k += d.length;
      var e = rsResto(d, divisor);
      if (i < curtos) d.push(0);                               // casa vazia do bloco curto (não é enviada)
      blocos.push(d.concat(e));
    }
    var r = [];
    for (i = 0; i < blocos[0].length; i++) {
      for (j = 0; j < nb; j++) {
        if (i !== tamCurto - ecc || j >= curtos) r.push(blocos[j][i]);
      }
    }
    return r;
  }

  function utf8(texto) {
    var r = [];
    for (var i = 0; i < texto.length; i++) {
      var c = texto.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < texto.length) {
        var c2 = texto.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00); i++; }
      }
      if (c < 0x80) r.push(c);
      else if (c < 0x800) r.push(0xC0 | (c >> 6), 0x80 | (c & 63));
      else if (c < 0x10000) r.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
      else r.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
    return r;
  }

  /* Gera o QR Code de um texto. Devolve { versao, tamanho, mascara, modulos }, onde
     modulos[linha][coluna] é 1 (escuro) ou 0 (claro). A zona de silêncio (borda
     clara de 4 módulos em volta) fica por conta de quem desenha.
     opcoes.mascara (0 a 7) força uma máscara — só os testes usam. */
  function qr(texto, opcoes) {
    var op = opcoes || {};
    var bytes = utf8(String(texto)), ver, i, j, k;
    for (ver = 1; ; ver++) {
      if (ver > 40) throw new Error("QR: texto longo demais");
      if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= qrBytesDeDados(ver) * 8) break;
    }
    // Sequência de bits: modo byte (0100), quantidade, os bytes, terminador e enchimento.
    var bits = [], capacidade = qrBytesDeDados(ver) * 8;
    function poe(valor, n) { for (var q = n - 1; q >= 0; q--) bits.push((valor >>> q) & 1); }
    poe(4, 4);
    poe(bytes.length, ver < 10 ? 8 : 16);
    for (i = 0; i < bytes.length; i++) poe(bytes[i], 8);
    poe(0, Math.min(4, capacidade - bits.length));
    poe(0, (8 - bits.length % 8) % 8);
    for (var enche = 0xEC; bits.length < capacidade; enche ^= 0xEC ^ 0x11) poe(enche, 8);
    var dados = [];
    for (i = 0; i < bits.length; i += 8) {
      var b = 0;
      for (j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dados.push(b);
    }
    var todos = qrIntercalar(dados, ver);

    var n = ver * 4 + 17, m = [], fixo = [];
    for (i = 0; i < n; i++) { m.push(new Uint8Array(n)); fixo.push(new Uint8Array(n)); }
    function fn(x, y, escuro) { m[y][x] = escuro ? 1 : 0; fixo[y][x] = 1; }   // x = coluna, y = linha

    // Linhas de sincronismo.
    for (i = 0; i < n; i++) { fn(6, i, i % 2 === 0); fn(i, 6, i % 2 === 0); }
    // Os três quadrados dos cantos (com a borda clara de separação).
    function localizador(cx, cy) {
      for (var dy = -4; dy <= 4; dy++) {
        for (var dx = -4; dx <= 4; dx++) {
          var dist = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
          if (x >= 0 && x < n && y >= 0 && y < n) fn(x, y, dist !== 2 && dist !== 4);
        }
      }
    }
    localizador(3, 3); localizador(n - 4, 3); localizador(3, n - 4);
    // Padrões de alinhamento (menos nos três cantos dos localizadores).
    var pos = qrAlinhamento(ver), na = pos.length;
    for (i = 0; i < na; i++) {
      for (j = 0; j < na; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
        for (var ay = -2; ay <= 2; ay++) {
          for (var ax = -2; ax <= 2; ax++) fn(pos[i] + ax, pos[j] + ay, Math.max(Math.abs(ax), Math.abs(ay)) !== 1);
        }
      }
    }
    // Informação de formato: nível M (bits 00) + máscara, protegida por BCH e gravada duas vezes.
    function formato(mascara) {
      var d = mascara, r = d, q;
      for (q = 0; q < 10; q++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      var bitsF = ((d << 10) | r) ^ 0x5412;
      function bit(p) { return ((bitsF >>> p) & 1) !== 0; }
      for (q = 0; q <= 5; q++) fn(8, q, bit(q));
      fn(8, 7, bit(6)); fn(8, 8, bit(7)); fn(7, 8, bit(8));
      for (q = 9; q < 15; q++) fn(14 - q, 8, bit(q));
      for (q = 0; q < 8; q++) fn(n - 1 - q, 8, bit(q));
      for (q = 8; q < 15; q++) fn(8, n - 15 + q, bit(q));
      fn(8, n - 8, true);                                      // módulo sempre escuro
    }
    formato(0);                                                // reserva as casas; o valor certo vem depois
    // Informação de versão (só da versão 7 em diante), também gravada duas vezes.
    if (ver >= 7) {
      var rv = ver;
      for (i = 0; i < 12; i++) rv = (rv << 1) ^ ((rv >>> 11) * 0x1F25);
      var bitsV = (ver << 12) | rv;
      for (i = 0; i < 18; i++) {
        var escuro = ((bitsV >>> i) & 1) !== 0, a = n - 11 + i % 3, c = Math.floor(i / 3);
        fn(a, c, escuro); fn(c, a, escuro);
      }
    }
    // Dados em zigue-zague, de baixo para cima, começando no canto inferior direito.
    k = 0;
    var total = todos.length * 8;
    for (var dir = n - 1; dir >= 1; dir -= 2) {
      if (dir === 6) dir = 5;                                  // pula a coluna de sincronismo
      for (var vert = 0; vert < n; vert++) {
        for (j = 0; j < 2; j++) {
          var x = dir - j, sobe = ((dir + 1) & 2) === 0, y = sobe ? n - 1 - vert : vert;
          if (!fixo[y][x] && k < total) { m[y][x] = (todos[k >>> 3] >>> (7 - (k & 7))) & 1; k++; }
        }
      }
    }
    // Máscaras: invertem parte dos módulos de dados para o desenho não confundir o leitor.
    function mascarar(mk) {
      for (var y = 0; y < n; y++) {
        for (var x = 0; x < n; x++) {
          if (fixo[y][x]) continue;
          var inv;
          switch (mk) {
            case 0: inv = (x + y) % 2 === 0; break;
            case 1: inv = y % 2 === 0; break;
            case 2: inv = x % 3 === 0; break;
            case 3: inv = (x + y) % 3 === 0; break;
            case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: inv = x * y % 2 + x * y % 3 === 0; break;
            case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break;
            default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
          }
          if (inv) m[y][x] ^= 1;
        }
      }
    }
    // Nota de cada máscara pelas quatro regras do padrão (quanto menor, melhor de ler).
    function penalidade() {
      var p = 0, x, y, cor, seq, escuros = 0;
      function padrao(v, s) {                                  // 1:1:3:1:1 com 4 claros de um dos lados
        return (v[s] && !v[s + 1] && v[s + 2] && v[s + 3] && v[s + 4] && !v[s + 5] && v[s + 6] && !v[s + 7] && !v[s + 8] && !v[s + 9] && !v[s + 10]) ||
               (!v[s] && !v[s + 1] && !v[s + 2] && !v[s + 3] && v[s + 4] && !v[s + 5] && v[s + 6] && v[s + 7] && v[s + 8] && !v[s + 9] && v[s + 10]);
      }
      var col = new Uint8Array(n);
      for (y = 0; y < n; y++) {
        cor = m[y][0]; seq = 1;
        for (x = 1; x < n; x++) {
          if (m[y][x] === cor) { seq++; if (seq === 5) p += 3; else if (seq > 5) p++; }
          else { cor = m[y][x]; seq = 1; }
        }
        for (x = 0; x + 10 < n; x++) if (padrao(m[y], x)) p += 40;
        for (x = 0; x < n; x++) escuros += m[y][x];
      }
      for (x = 0; x < n; x++) {
        for (y = 0; y < n; y++) col[y] = m[y][x];
        cor = col[0]; seq = 1;
        for (y = 1; y < n; y++) {
          if (col[y] === cor) { seq++; if (seq === 5) p += 3; else if (seq > 5) p++; }
          else { cor = col[y]; seq = 1; }
        }
        for (y = 0; y + 10 < n; y++) if (padrao(col, y)) p += 40;
      }
      for (y = 0; y < n - 1; y++) {
        for (x = 0; x < n - 1; x++) {
          cor = m[y][x];
          if (cor === m[y][x + 1] && cor === m[y + 1][x] && cor === m[y + 1][x + 1]) p += 3;
        }
      }
      var tot = n * n;
      p += (Math.ceil(Math.abs(escuros * 20 - tot * 10) / tot) - 1) * 10;
      return p;
    }
    var melhor = -1, menor = Infinity;
    if (typeof op.mascara === "number" && op.mascara >= 0 && op.mascara <= 7) melhor = op.mascara;
    else {
      for (var mk = 0; mk < 8; mk++) {
        mascarar(mk); formato(mk);
        var nota = penalidade();
        if (nota < menor) { menor = nota; melhor = mk; }
        mascarar(mk);                                          // desfaz (inverter duas vezes volta ao que era)
      }
    }
    mascarar(melhor); formato(melhor);
    return { versao: ver, tamanho: n, mascara: melhor, modulos: m };
  }

  // Para desenhar: junta os módulos escuros vizinhos de cada linha numa faixa só.
  // Devolve [{ x, y, w }] em módulos (sem a zona de silêncio).
  function qrFaixas(q) {
    var r = [], n = q.tamanho;
    for (var y = 0; y < n; y++) {
      var x = 0;
      while (x < n) {
        if (!q.modulos[y][x]) { x++; continue; }
        var ini = x;
        while (x < n && q.modulos[y][x]) x++;
        r.push({ x: ini, y: y, w: x - ini });
      }
    }
    return r;
  }

  var Pix = {
    TIPOS: TIPOS,
    tipoInfo: tipoInfo,
    chaveValida: chaveValida,
    normalizarChave: normalizarChave,
    normalizarTexto: normalizarTexto,
    formatarChave: formatarChave,
    ascii: ascii,
    crc16: crc16,
    copiaECola: copiaECola,
    lerCopiaECola: lerCopiaECola,
    qr: qr,
    qrFaixas: qrFaixas,
    // Usados só pelos testes:
    _qr: { ecc: QR_ECC, blocos: QR_BLOCOS, modulosLivres: qrModulosLivres, bytesDeDados: qrBytesDeDados, alinhamento: qrAlinhamento }
  };
  raiz.Pix = Pix;
  if (typeof module === "object" && module && module.exports) module.exports = Pix;
})(typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : this));
