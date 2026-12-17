// Service Worker v11 — GeoSnap completamente offline após a primeira visita/instalação
var CACHE = "geosnap-v11";
var TILES = "geosnap-tiles"; /* ruas já vistas: preservadas entre versões */
var FILES = ["./", "index.html","mk-face-auth.js", "manifest.json", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "icon-180.png", "tutorial-geosnap.mp4"];
/* Bibliotecas externas guardadas na instalação para o sistema abrir e
   funcionar sem internet: mapa (Leaflet), PDF (jsPDF) e fonte. */
var LIBS = [
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers.png",
  "https://unpkg.com/leaflet@1.9.4/dist/images/layers-2x.png",
  "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap"
];
var MAX_TILES = 800;

function guardar(cache, pedido, resposta) {
  try {
    if (resposta && (resposta.ok || resposta.type === "opaque")) {
      cache.put(pedido, resposta.clone()).catch(function () {});
    }
  } catch (e) {}
  return resposta;
}

function apararTiles() {
  return caches.open(TILES).then(function (c) {
    return c.keys().then(function (chaves) {
      if (chaves.length <= MAX_TILES) return null;
      return Promise.all(chaves.slice(0, chaves.length - MAX_TILES).map(function (k) { return c.delete(k); }));
    });
  }).catch(function () { return null; });
}

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      var shell = Promise.all(FILES.map(function (f) {
        return c.add(new Request(f, { cache: "reload" })).catch(function () { return null; });
      }));
      var libs = Promise.all(LIBS.map(function (u) {
        return fetch(u, { mode: "cors", credentials: "omit" })
          .then(function (r) { return guardar(c, u, r); })
          .catch(function () {
            return fetch(u, { mode: "no-cors", credentials: "omit" })
              .then(function (r) { return guardar(c, u, r); })
              .catch(function () { return null; });
          });
      }));
      return Promise.all([shell, libs]);
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf("geosnap-") === 0 && k !== CACHE && k !== TILES;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  var host = url.hostname;

  /* Central, busca de endereço e links externos: só rede, nunca cache.
     Sem internet, o próprio sistema usa o último estado guardado. */
  if (host.indexOf("supabase.co") !== -1 ||
      host === "nominatim.openstreetmap.org" ||
      host === "viacep.com.br" ||
      host === "wa.me" ||
      host.indexOf("google.com") !== -1) {
    return;
  }

  /* Abertura do sistema: tenta a rede rapidinho (versão nova quando há
     internet); sem internet ou demorando, abre na hora a cópia guardada. */
  if (e.request.mode === "navigate") {
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match("index.html").then(function (guardado) {
          var rede = fetch(e.request, { cache: "no-store" }).then(function (r) {
            if (r && r.ok) c.put("index.html", r.clone()).catch(function () {});
            return r;
          });
          if (!guardado) return rede;
          var limite = new Promise(function (resolve) {
            setTimeout(function () { resolve(guardado); }, 2500);
          });
          return Promise.race([rede.catch(function () { return guardado; }), limite]);
        });
      })
    );
    return;
  }

  /* Ruas do mapa já vistas: guardadas no aparelho e servidas offline. */
  if (host.indexOf("tile.openstreetmap.org") !== -1 || host === "server.arcgisonline.com") {
    e.respondWith(
      caches.open(TILES).then(function (c) {
        return c.match(e.request).then(function (hit) {
          if (hit) return hit;
          return fetch(e.request).then(function (r) {
            guardar(c, e.request, r);
            apararTiles();
            return r;
          });
        });
      })
    );
    return;
  }

  /* Arquivos do sistema, bibliotecas e fonte: cópia guardada primeiro
     (funciona offline), rede só se ainda não estiver guardado. */
  if (url.origin === self.location.origin ||
      host === "unpkg.com" || host === "cdn.jsdelivr.net" ||
      host === "cdnjs.cloudflare.com" ||
      host === "fonts.googleapis.com" || host === "fonts.gstatic.com") {
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        return c.match(e.request, { ignoreSearch: url.origin === self.location.origin }).then(function (hit) {
          if (hit) return hit;
          return fetch(e.request).then(function (r) { return guardar(c, e.request, r); });
        });
      })
    );
    return;
  }
});
