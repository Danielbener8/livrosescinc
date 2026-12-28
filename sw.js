/* Livro de Serviço SESCINC – SBPS · service worker (PWA offline)
 *
 * O que ele faz, sem mudar o uso do app:
 *  - Guarda o app (página + ícones) no aparelho: abre sem internet.
 *  - Com internet, a página vem sempre da rede primeiro (versão nova
 *    entra sozinha); sem internet, abre a última versão guardada.
 *  - Não mexe nos dados do plantão: nomes, assinaturas, fotos e
 *    histórico continuam no armazenamento do próprio app.
 *  - Não intercepta chamadas para outros domínios (ex.: Supabase,
 *    quando o login voltar): passam direto para a rede.
 *
 * Publicação no site (GitHub/Cloudflare): este arquivo precisa ficar
 * TAMBÉM na raiz do site como "sw.js" — só assim o navegador deixa
 * ele cuidar da página inicial. A pasta assets/ vai como está
 * (manifest + ícones). O registro no index.html procura primeiro o
 * sw.js da raiz e, se não achar, usa este de assets/.
 *
 * Ao publicar uma versão nova do app, troque o número da versão
 * abaixo (v1 -> v2 ...): é isso que faz o aparelho perceber a
 * atualização e limpar o cache antigo.
 */
"use strict";

var VERSAO = "sescinc-v1";
var CACHE = "livro-sescinc-" + VERSAO;

/* Arquivos do app para guardar já na instalação. A lista tenta os
   caminhos dos dois jeitos de publicar (sw.js na raiz do site ou
   dentro de assets/); o que não existir é ignorado, sem quebrar a
   instalação. */
function urlsDoApp() {
  var escopo = self.registration.scope;
  var candidatos = [
    escopo,
    new URL("index.html", escopo).href,
    new URL("../", escopo).href,
    new URL("../index.html", escopo).href,
    new URL("assets/manifest.webmanifest", escopo).href,
    new URL("manifest.webmanifest", escopo).href,
    new URL("assets/icon-192.png", escopo).href,
    new URL("icon-192.png", escopo).href,
    new URL("assets/icon-512.png", escopo).href,
    new URL("icon-512.png", escopo).href,
    new URL("assets/apple-touch-icon.png", escopo).href,
    new URL("apple-touch-icon.png", escopo).href
  ];
  return candidatos.filter(function (u, i) {
    return candidatos.indexOf(u) === i && u.indexOf(self.location.origin) === 0;
  });
}

self.addEventListener("install", function (evento) {
  evento.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(
        urlsDoApp().map(function (url) {
          return cache.add(new Request(url, { cache: "reload" })).catch(function () {
            /* arquivo ausente neste jeito de publicar: segue sem ele */
          });
        })
      );
    })
  );
  /* Sem skipWaiting automático: se já há uma versão em uso, a nova
     espera e a página oferece "Atualizar agora" (ou entra sozinha
     ao fechar e abrir o app). Assim ninguém perde o que está
     preenchendo no meio do plantão por causa de uma atualização. */
});

self.addEventListener("activate", function (evento) {
  evento.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(
        nomes.map(function (nome) {
          if (nome !== CACHE) return caches.delete(nome);
          return null;
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (evento) {
  if (evento.data && evento.data.tipo === "ATUALIZAR_AGORA") {
    self.skipWaiting();
  }
});

function guardarCopia(cache, pedido, resposta) {
  if (resposta && resposta.ok && resposta.type === "basic") {
    cache.put(pedido, resposta.clone()).catch(function () {});
  }
  return resposta;
}

/* Página (abrir/recarregar o app): rede primeiro, cache se cair.
   É isso que traz a versão nova automaticamente quando há internet
   e mantém o app abrindo sem internet. */
function abrirPagina(evento) {
  return caches.open(CACHE).then(function (cache) {
    return fetch(evento.request)
      .then(function (resposta) {
        return guardarCopia(cache, evento.request, resposta);
      })
      .catch(function () {
        return cache.match(evento.request, { ignoreSearch: true }).then(function (guardada) {
          if (guardada) return guardada;
          var escopo = self.registration.scope;
          var alternativas = [
            new URL("index.html", escopo).href,
            escopo,
            new URL("../index.html", escopo).href,
            new URL("../", escopo).href
          ];
          var tentar = function (i) {
            if (i >= alternativas.length) return Response.error();
            return cache.match(alternativas[i], { ignoreSearch: true }).then(function (r) {
              return r || tentar(i + 1);
            });
          };
          return tentar(0);
        });
      });
  });
}

/* Demais arquivos do próprio site (ícones, manifest): entrega a
   cópia guardada na hora e atualiza a cópia em segundo plano. */
function arquivoDoApp(evento) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(evento.request, { ignoreSearch: true }).then(function (guardada) {
      var daRede = fetch(evento.request)
        .then(function (resposta) {
          return guardarCopia(cache, evento.request, resposta);
        })
        .catch(function () {
          return guardada || Response.error();
        });
      return guardada || daRede;
    });
  });
}

self.addEventListener("fetch", function (evento) {
  var pedido = evento.request;
  if (pedido.method !== "GET") return;
  var url;
  try {
    url = new URL(pedido.url);
  } catch (e) {
    return;
  }
  /* Só o próprio site entra no cache. Supabase e qualquer outro
     domínio passam direto, sem interceptação. */
  if (url.origin !== self.location.origin) return;
  if (pedido.headers && pedido.headers.has("range")) return;
  if (pedido.mode === "navigate") {
    evento.respondWith(abrirPagina(evento));
  } else {
    evento.respondWith(arquivoDoApp(evento));
  }
});
