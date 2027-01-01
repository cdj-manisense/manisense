// ── LA COPIA LOCAL ───────────────────────────────────────────────
// Lo que permite abrir la app sin cobertura: en el tren, en un campo sin
// línea, o cuando la wifi del club va y viene.
//
// Dos cosas que conviene tener claras:
//
//  1. Esto guarda las PANTALLAS (html, css, js, imágenes), no los datos.
//     Los datos viven en el navegador y suben a la nube cuando vuelve la
//     conexión; de eso se encarga oi-sesion.js.
//  2. Siempre se pide primero a internet y solo se tira de la copia si no
//     hay respuesta. Así nunca te sirve una versión vieja estando conectado,
//     que es el fallo clásico de estas copias.
const CACHE = 'igr-v3';

// Lo que se guarda nada más instalarse, sin esperar a que lo abras. Antes
// solo se guardaba lo ya visitado, así que una pantalla que no hubieras
// abierto en ese ordenador no estaba cuando hacía falta.
const PANTALLAS = [
  '/', '/index.html', '/inicio.html', '/pizarra.html', '/sesion.html',
  '/datos.html', '/planificacion.html', '/cuenta.html'
];
const RECURSOS = [
  '/oi-sesion.js', '/oi-movil.css', '/manifest.json',
  '/despacho.jpg', '/logo.png', '/icon-192.png', '/icon-512.png'
];

self.addEventListener('install', e => {
  self.skipWaiting();
  // De una en una y sin cortar: si una falla (un archivo que no existe en
  // esta app, por ejemplo), las demás se guardan igual. `addAll` abandona
  // todo al primer fallo, y por eso antes se quedaba a medias.
  e.waitUntil(caches.open(CACHE).then(c =>
    Promise.all(PANTALLAS.concat(RECURSOS).map(u =>
      fetch(u, {cache:'reload'}).then(r => r.ok ? c.put(u, r) : null).catch(() => null)
    ))
  ));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function guardable(u){
  // Los DATOS no se guardan nunca: una respuesta vieja de la base sería
  // peor que no tener nada, porque parecería al día.
  if (u.includes('/rest/v1/') || u.includes('/auth/v1/')) return false;
  try{
    if (new URL(u).origin === self.location.origin) return true;
  }catch(e){ return false; }
  // Sí se guardan las fotos y escudos del almacén, y las tipografías: sin
  // ellas la app se abre sin conexión pero se ve rota.
  return /\/storage\/v1\//.test(u) || /fonts\.(googleapis|gstatic)\.com/.test(u);
}

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = e.request.url;
  if (!guardable(u)) return;
  e.respondWith(
    fetch(e.request).then(res => {
      // Las de otro sitio vienen "opacas" y no se puede mirar si fueron
      // bien; se guardan igual, que es justo lo que las hace servir luego.
      const copia = res.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia)).catch(() => {});
      return res;
    }).catch(() => caches.match(e.request).then(r =>
      // Una pantalla que no esté guardada: se contesta con el inicio, que
      // sí lo está, en vez de con el error del navegador.
      r || (e.request.mode === 'navigate' ? caches.match('/inicio.html') : undefined)
    ))
  );
});

// Para el botón de "preparar el viaje": la pantalla manda la lista de
// direcciones y se guardan todas, aunque no se hayan abierto nunca.
self.addEventListener('message', e => {
  const d = e.data || {};
  if (d.tipo !== 'guarda' || !Array.isArray(d.urls)) return;
  e.waitUntil(caches.open(CACHE).then(c =>
    Promise.all(d.urls.map(u =>
      fetch(u, {cache:'reload'}).then(r => r.ok || r.type === 'opaque' ? c.put(u, r) : null).catch(() => null)
    )).then(() => {
      if (e.source) e.source.postMessage({tipo:'guardado', n:d.urls.length});
    })
  ));
});
