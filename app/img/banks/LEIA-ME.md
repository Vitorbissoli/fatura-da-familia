# Ícones de bancos

Usados no chip de cada banco (`chipHTML()` e `bankMiniHTML()` no `index.html`). O chip **é**
o ícone do app: preenche de borda a borda, sem margem neutra.

## Origem

**16 arquivos `.png`** — ícone oficial do app de cada banco na **Google Play Store**,
extraído da meta tag `og:image` da página da loja e baixado em 128px (`=s128-rw`). A
identidade de cada app foi confirmada pelo `og:title` antes do download, para não pegar o
aplicativo errado.

| Arquivo | Package na Play Store | App |
|---|---|---|
| `nubank.png` | `com.nu.production` | Nubank: conta, cartão e mais |
| `itau.png` | `com.itau` | Banco Itaú: Conta, Cartão e + |
| `banco-do-brasil.png` | `br.com.bb.android` | BB: Banco, Conta, Pix, Cartão |
| `bradesco.png` | `com.bradesco` | Bradesco: Conta, Cartão e Pix! |
| `caixa.png` | `br.com.gabba.Caixa` | CAIXA |
| `santander.png` | `com.santander.app` | Santander Brasil |
| `inter.png` | `br.com.intermedium` | Inter: Conta, Cartão e Pix |
| `c6bank.png` | `com.c6bank.app` | C6 Bank: Cartão, Conta e Mais! |
| `picpay.png` | `com.picpay` | Banco PicPay: Cartão, Pix e + |
| `mercadopago.png` | `com.mercadopago.wallet` | Mercado Pago: Banco Digital |
| `pagbank.png` | `br.com.uol.ps.myaccount` | Banco PagBank: Conta, Tap On + |
| `neon.png` | `br.com.neon` | Neon cartão de crédito e conta |
| `bancopan.png` | `br.com.bancopan.cartoes` | Banco PAN: Conta, Cartão e + |
| `bmg.png` | `br.com.bancobmg.bancodigital` | Banco Bmg: Cartão e Empréstimo |
| `sicoob.png` | `br.com.sicoobnet` | Sicoob: Pix, Cartão e Conta |
| `btg.png` | `com.btg.pactual.banking` | BTG Pactual Banking |
| `sicredi.png` | `br.com.sicredimobi.smart` | Sicredi |
| `xp.png` | `br.com.xp.carteira` | XP Investimentos |

**Sem ícone:** Will Bank e Banco Original — ficam nas iniciais sobre a cor da marca, que é
o comportamento de fallback.

Total: ~117 KB. Os arquivos têm extensão `.png` mas são **WebP** — o sufixo `=s128-rw` da
Play entrega WebP, e o WebView lê pelo conteúdo, não pela extensão.

## Duas armadilhas já encontradas

**O nome do app não garante o banco certo.** A primeira versão usou `br.com.sicoob.moob`
("Sicoob Moob"), cujo ícone é a marca *Moob*, não a do Sicoob. O app bancário é
`br.com.sicoobnet`. Sempre confira o ícone visualmente, não só o `og:title`.

**Ícone escuro sobre transparência some no chip.** O do XP é 55% transparente com o
símbolo preto — desenhado para fundo claro. Some no chip escuro. Por isso existe
`BANK_ICON_BG` no `index.html`, que força fundo branco só para ele. Ao adicionar um banco,
vale medir alpha e luminância do arquivo antes de confiar.

## Marcas registradas

Estes são os ícones de aplicativo dos bancos e continuam sendo **marcas registradas**
deles. O uso aqui é nominativo — identificar uma conta do próprio usuário — mesma prática
de apps como Mobills e Organizze. Antes de publicar na Play Store, vale conferir as
diretrizes de marca de cada banco: algumas proíbem redistribuição.

## Como adicionar um banco novo

1. Pegue o ícone: abra `https://play.google.com/store/apps/details?id=<package>` e leia a
   meta tag `og:image`; baixe com o sufixo `=s128-rw`.
2. Salve nesta pasta como `<slug>.png`.
3. Registre em `BANK_ICONS` no `index.html`, **com a extensão**:
   `"nome normalizado": "slug.png"`. Chaves mais longas têm prioridade no casamento
   parcial (senão `"banco pan"` seria capturado por `"pan"`).
4. Se a cor da marca ainda não existir, adicione em `BANK_COLORS` — ela aparece atrás de
   ícones com transparência e no fallback de iniciais.
