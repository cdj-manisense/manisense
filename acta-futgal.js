/* acta-futgal.js — CDJ Manisense
   Lee la ficha de partido que el entrenador tiene abierta en la web de su
   federacion y la manda a la app. Lo carga el marcador del navegador, asi
   que el marcador nunca hay que volver a instalarlo: se cambia este
   archivo y ya esta.

   Federaciones que entiende:
   - futgal.es (Galicia) y cualquier otra con el mismo programa, el PNFG:
     la ficha viene entera en el HTML, asi que se vuelve a pedir la pagina
     para leerla sin traducir y con sus acentos.
   - ffcv.es (Comunidad Valenciana): la ficha se pinta en el navegador por
     pestañas (Alineaciones, Cronologia), asi que se leen de la pagina ya
     montada, pulsando las mismas pestañas que pulsaria una persona. Su
     robots.txt deja leer la ficha y prohibe /competiciones/api/, que es
     justo lo que aqui no se toca.                                      */
(function(){
  'use strict';
  var APP = 'https://manisense-tau.vercel.app';

  function aviso(txt, malo){
    var v=document.getElementById('oi-acta-aviso');
    if(!v){ v=document.createElement('div'); v.id='oi-acta-aviso';
      v.style.cssText='position:fixed;z-index:2147483647;top:14px;right:14px;max-width:320px;'
        +'padding:12px 16px;border-radius:8px;font:600 14px/1.4 system-ui,sans-serif;'
        +'box-shadow:0 6px 24px rgba(0,0,0,.35);';
      document.body.appendChild(v); }
    v.style.background = malo ? '#7a1a1a' : '#1B2A6B';
    v.style.color = '#fff';
    v.style.border = '2px solid ' + (malo ? '#e05252' : '#C8A84B');
    v.textContent = txt;
    if(!malo) setTimeout(function(){ if(v.parentNode) v.parentNode.removeChild(v); }, 4000);
  }

  var lim = function(s){ return String(s==null?'':s).replace(/\s+/g,' ').trim(); };
  var T   = function(e){ return lim(e && e.textContent); };
  var clase0 = function(e){ return (e && typeof e.className==='string') ? e.className : ((e&&e.getAttribute&&e.getAttribute('class'))||''); };
  var sinT = function(s){ return lim(s).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); };

  // (12'), (90'+3) y tambien 12' a secas, que es como lo pone la FFCV
  function minutoDe(s){
    var m = String(s||'').match(/\(?(\d+)'(?:\s*\+\s*(\d+))?\)?/);
    if(!m) return null;
    return { min:+m[1], anadido: m[2]?+m[2]:0, texto:m[0].replace(/[()]/g,'') };
  }
  function quitaMinuto(s){ return lim(String(s||'').replace(/\(\d+'(?:\s*\+\s*\d+)?\)/,'')); }

  // El color del balon dice de que fue el gol (leyenda de la propia acta)
  function tipoGol(fila){
    var i = fila.querySelector('i[style]');
    var c = i ? ((i.getAttribute('style')||'').match(/color:\s*([^;]+)/)||['',''])[1] : '';
    c = c.replace(/\s/g,'').toLowerCase();
    if(/rgb\(21,114,228\)|#1572e4/.test(c)) return 'penalti';
    if(/^red$|#f00|#ff0000|rgb\(255,0,0\)/.test(c)) return 'propia';
    return 'gol';
  }

  // Los apellidos de un nombre, que es lo unico por lo que vale comparar.
  // En el acta vienen "APELLIDOS, NOMBRE" (lo de delante de la coma) y en
  // la cronologia de la FFCV "M. Cervera" (lo de detras de la inicial).
  function apellidosDe(s){
    var t = sinT(s), i = t.indexOf(',');
    if(i >= 0) t = t.slice(0, i);
    else       t = t.replace(/\b[A-ZÑ]\.\s*/g, ' ');
    return t.replace(/[^A-ZÑ ]/g,' ').split(/\s+/).filter(function(w){ return w.length>=3; });
  }
  // "M. CERVERA" y "CERVERA MURILLO, MARIO" son el mismo: comparten apellido.
  // Por el NOMBRE no se compara nunca: dos Oscar distintos no son el mismo,
  // y por ahi se le colgo a un jugador la tarjeta que vio un delegado.
  function mismoJugador(a, b){
    var A = sinT(a), B = sinT(b);
    if(!A || !B) return false;
    if(A === B) return true;
    var pa = apellidosDe(a), pb = apellidosDe(b);
    if(!pa.length || !pb.length) return false;
    return pa.some(function(w){ return pb.indexOf(w) >= 0; });
  }

  // Esperar a que la pagina pinte algo (la FFCV monta cada pestaña al vuelo)
  function esperaA(mira, ms){
    return new Promise(function(res){
      var t0 = Date.now();
      (function vuelta(){
        var v = null;
        try{ v = mira(); }catch(e){}
        if(v) return res(v);
        if(Date.now() - t0 > (ms||7000)) return res(null);
        setTimeout(vuelta, 150);
      })();
    });
  }
  function pulsaTexto(texto, donde){
    var re = new RegExp('^' + texto + '$', 'i');
    var b = Array.prototype.filter.call((donde||document).querySelectorAll('a,button,li,span,div'),
      function(x){ return x.children.length <= 1 && re.test(lim(x.textContent)); })[0];
    if(b) b.click();
    return !!b;
  }

  function equipoVacio(nombre){
    return { nombre:nombre||'', goles:null, titulares:[], suplentes:[],
             cambios:[], tarjetas:[], ct:{}, jugadores:[] };
  }

  // ── El lector ────────────────────────────────────────────────
  function leeActaFutgal(doc){
    var cuerpo = doc.body;
    var aux = cuerpo.cloneNode(true);
    Array.prototype.forEach.call(aux.querySelectorAll('script,style,noscript'), function(e){ e.remove(); });
    var txt = lim(aux.textContent);

    var P = { fuente:'futgal', competicion:'', grupo:'', jornada:'', fecha:'', hora:'',
              temporada:'', estadio:'', ciudad:'', arbitros:[], nuestro:'',
              local:equipoVacio(''), visitante:equipoVacio(''), goles:[] };

    var mCab = txt.match(/Temporada\s+(\d{4}-\d{4})\s+Jornada\s+(\d+)\s+(\d{2}-\d{2}-\d{4})\s*(\d{1,2}:\d{2})?/i);
    if(mCab){ P.temporada=mCab[1]; P.jornada=mCab[2]; P.fecha=mCab[3]; P.hora=mCab[4]||''; }

    var mCmp = txt.match(/([A-ZÁÉÍÓÚÜÑ0-9ª\.\-\/\s]{5,60}?)\s*\(\s*GRUPO\s*([^\)]{1,20})\)/i);
    if(mCmp){
      // delante viene la hora pegada ("12:00 h TERCERA FEDERACION"): se quita
      P.competicion = lim(mCmp[1]).replace(/^[\d\s:]*h?\s*/i,'').replace(/^[\d\s:]+/,'');
      P.grupo = lim(mCmp[2]);
    } else {
      var mC2 = txt.match(/\d{1,2}:\d{2}\s*h?\s+([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑ0-9ª\.\-\/\s]{4,50})/);
      if(mC2) P.competicion = lim(mC2[1]);
    }

    // Estadio y ciudad: mejor de su propia casilla que del texto seguido,
    // porque detras viene ya el nombre del equipo local.
    function casilla(etiqueta){
      var re = new RegExp('^' + etiqueta + '\\s*:', 'i');
      var celdas = Array.prototype.filter.call(doc.querySelectorAll('*'), function(x){
        return x.children.length===0 && re.test(lim(x.textContent));
      });
      if(!celdas.length) return '';
      var t = lim(celdas[0].textContent), i = t.indexOf(':');
      if(lim(t.slice(i+1))) return lim(t.slice(i+1));
      var sig = celdas[0].nextElementSibling ||
                (celdas[0].parentElement && celdas[0].parentElement.nextElementSibling);
      return sig ? lim(sig.textContent) : '';
    }
    P.estadio = casilla('Estadio');
    P.ciudad  = casilla('Ciudad');

    var reArb = /(Árbitro Asistente|Cuarto Árbitro|Asistente|Árbitro|Arbitro)\s+([A-ZÁÉÍÓÚÜÑ][^\n]*?)\s*(?=Árbitro|Arbitro|Asistente|Cuarto|Goles|Estadio|$)/g, mA;
    var zonaArb = (txt.match(/Árbitros?(.*?)(?:Goles|Estadio)/i)||[])[1]||'';
    while((mA = reArb.exec(zonaArb))) P.arbitros.push({ cargo:lim(mA[1]), nombre:lim(mA[2]) });

    // Los dos equipos: primera tabla, fila de los nombres
    var tablas = Array.prototype.slice.call(doc.querySelectorAll('table'));
    for(var t=0; t<tablas.length && !P.local.nombre; t++){
      var fil = tablas[t].querySelectorAll('tr')[0];
      if(!fil) continue;
      var cel = Array.prototype.map.call(fil.children, T).filter(function(s){ return s.length>2; });
      if(cel.length===2 && !/\d{2}-\d{2}-\d{4}/.test(cel.join(' '))){
        P.local.nombre = cel[0]; P.visitante.nombre = cel[1];
      }
    }

    // Goles: la tabla que va debajo del titulo "Goles"
    var tGol = null;
    Array.prototype.forEach.call(doc.querySelectorAll('h1,h2,h3,h4,h5,h6,strong,b,span,div,td'), function(e){
      if(tGol || e.children.length) return;
      if(!/^Goles$/i.test(T(e))) return;
      var n = e.parentElement;
      for(var k=0;k<4 && n && !tGol;k++){ tGol = n.querySelector('table'); n = n.parentElement; }
    });
    if(tGol){
      Array.prototype.forEach.call(tGol.querySelectorAll('tr'), function(f){
        var txtF = T(f), mm = minutoDe(txtF);
        if(!mm) return;
        var nom = quitaMinuto(T(f.children[f.children.length-1]));
        if(!nom) return;
        P.goles.push({ jugador:nom, minuto:mm.min, anadido:mm.anadido,
                       minutoTexto:mm.texto, tipo:tipoGol(f), marcador:'' });
      });
    }

    // ── Cada equipo, en su bloque ──
    var titulos = Array.prototype.filter.call(doc.querySelectorAll('h1,h2,h3,h4,h5,h6'), function(e){
      return /^Titulares$/i.test(T(e));
    });
    var bloques = titulos.map(function(h){ return h.parentElement; });

    function leeBloque(caja, eq){
      var sec = '';
      Array.prototype.forEach.call(caja.children, function(n){
        var et = n.tagName, tx = T(n);
        if(/^H[1-6]$/.test(et)){
          if(/^(Titulares|Suplentes|Cuerpo T.cnico|Sustituciones|Tarjetas)$/i.test(tx)){
            sec = sinT(tx).replace('CUERPO TECNICO','CT').replace('SUSTITUCIONES','CAMBIOS');
            return;
          }
          if(sec==='CT' && tx.indexOf(':')>0){
            var i = tx.indexOf(':');
            eq.ct[lim(tx.slice(0,i))] = lim(tx.slice(i+1));
          }
          return;
        }
        if(et!=='TABLE') return;
        var filas = Array.prototype.slice.call(n.querySelectorAll('tr'));
        if(sec==='TITULARES' || sec==='SUPLENTES'){
          filas.forEach(function(f){
            var c = Array.prototype.map.call(f.children, T);
            var d = (c[0]||'').match(/^\d{1,2}$/) ? c[0] : '';
            var nm = lim(c.slice(1).join(' ')) || (d?'':c.join(' '));
            if(!nm) return;
            (sec==='TITULARES'?eq.titulares:eq.suplentes).push({ dorsal:d, nombre:nm });
          });
        } else if(sec==='CAMBIOS'){
          // cada tabla es un cambio: arriba el que entra, abajo el que sale con su minuto
          var f0 = filas[0], f1 = filas[1];
          if(!f0 || !f1) return;
          var c0 = Array.prototype.map.call(f0.children, T);
          var c1 = Array.prototype.map.call(f1.children, T);
          var mm = minutoDe(c1.join(' '));
          eq.cambios.push({
            entra:{ dorsal:(c0[0]||'').replace(/\D/g,''), nombre:quitaMinuto(c0[1]||'') },
            sale :{ dorsal:(c1[0]||'').replace(/\D/g,''), nombre:quitaMinuto(c1[1]||'') },
            minuto: mm?mm.min:null, anadido: mm?mm.anadido:0
          });
        } else if(sec==='TARJETAS'){
          filas.forEach(function(f){
            var mm = minutoDe(T(f)); if(!mm) return;
            var img = f.querySelector('img');
            var arch = img ? (img.getAttribute('src')||'').split('/').pop().split('?')[0].toLowerCase() : '';
            var tipo = /roja|rojo|expul/.test(arch) ? 'roja' : 'amarilla';
            eq.tarjetas.push({ dorsal:'', nombre:quitaMinuto(T(f.children[f.children.length-1])),
                               minuto:mm.min, anadido:mm.anadido, tipo:tipo });
          });
        }
      });
    }

    if(bloques[0]) leeBloque(bloques[0], P.local);
    if(bloques[1]) leeBloque(bloques[1], P.visitante);

    cierra(P);
    return P;
  }

  // ── Dos amarillas son una roja, y de ahi salen los minutos ───
  function cierra(P){
    var FIN = 90;
    var lados = ['local','visitante'];

    // De que equipo es cada gol. La FFCV ya lo dice (el lado de la
    // cronologia); en el PNFG hay que buscar al goleador en las dos listas.
    //
    // OJO con esto, que ya dio un disgusto: un 4-0 salio 3-1 porque el
    // goleador se buscaba por apellido suelto y "RODRIGUEZ ARIAS, MANUEL"
    // encajaba tambien con un rival. Asi que primero se busca el nombre
    // ENTERO, y solo si no aparece en ninguno de los dos se prueba por
    // apellido; y si encaja en los dos equipos, no se asigna: mas vale
    // avisar que apuntar el gol al equipo equivocado.
    function equipoDelGol(nombre){
      var exacto = lados.filter(function(l){
        return P[l].titulares.concat(P[l].suplentes).some(function(j){
          return sinT(j.nombre) === sinT(nombre); });
      });
      if(exacto.length === 1) return exacto[0];
      if(exacto.length > 1)   return '';
      var flojo = lados.filter(function(l){
        return P[l].titulares.concat(P[l].suplentes).some(function(j){
          return mismoJugador(j.nombre, nombre); });
      });
      return flojo.length === 1 ? flojo[0] : '';
    }
    P.goles.forEach(function(g){
      if(!g.equipo) g.equipo = equipoDelGol(g.jugador);
      // la propia puerta suma para el contrario
      if(!g.para){
        g.para = (g.tipo==='propia')
          ? (g.equipo==='local'?'visitante':(g.equipo==='visitante'?'local':''))
          : g.equipo;
      }
    });
    var gl = P.goles.filter(function(g){ return g.para==='local'; }).length;
    var gv = P.goles.filter(function(g){ return g.para==='visitante'; }).length;
    var sueltos = P.goles.filter(function(g){ return !g.para; }).length;
    // Sin goles el partido acabo 0-0: antes se quedaba en "null - null".
    if(P.local.goles == null){
      P.local.goles = gl; P.visitante.goles = gv;
      // Si algun gol no se ha podido asignar, el resultado queda cojo y hay
      // que decirlo, no colarlo como bueno.
      if(sueltos) P.dudoso = sueltos;
    }

    lados.forEach(function(lado){
      var eq = P[lado], fichas = {}, orden = [];
      function mete(j, titular){
        var k = j.dorsal || ('x'+j.nombre);
        if(fichas[k]) return;
        fichas[k] = { dorsal:j.dorsal, nombre:j.nombre, titular:titular,
                      entra: titular?0:null, sale:null, goles:0, amarillas:0, rojas:0, jid:'' };
        orden.push(k);
      }
      eq.titulares.forEach(function(j){ mete(j,true); });
      eq.suplentes.forEach(function(j){ mete(j,false); });
      // Mismo cuidado que con los goles: el nombre entero manda, y si por
      // apellido encajan dos, mejor no apuntarselo a nadie. Asi tampoco se
      // le cuelga al jugador la tarjeta que vio un tecnico del banquillo.
      function busca(dorsal, nombre){
        if(dorsal && fichas[dorsal]) return fichas[dorsal];
        var claves = Object.keys(fichas);
        var ex = claves.filter(function(k){ return sinT(fichas[k].nombre) === sinT(nombre); });
        if(ex.length === 1) return fichas[ex[0]];
        if(ex.length > 1)   return null;
        // la cronologia de la FFCV abrevia ("M. Cervera"): se mira el apellido
        var fl = claves.filter(function(k){ return mismoJugador(fichas[k].nombre, nombre); });
        return fl.length === 1 ? fichas[fl[0]] : null;
      }
      eq.cambios.forEach(function(c){
        var e = busca(c.entra.dorsal, c.entra.nombre), s = busca(c.sale.dorsal, c.sale.nombre);
        if(e && e.entra==null) e.entra = c.minuto;
        if(s && s.sale==null)  s.sale  = c.minuto;
      });
      // El acta mete en Tarjetas tambien las del banquillo (entrenador,
      // delegado, fisio). Esas no son de ningun jugador: se marcan y se
      // dejan fuera de la cuenta. Los nombres salen del propio acta.
      var tecnicos = Object.keys(eq.ct).map(function(c){ return sinT(eq.ct[c]); });
      function esDelBanquillo(nombre){ return tecnicos.indexOf(sinT(nombre)) >= 0; }

      // segunda amarilla = expulsion
      var vistas = {};
      eq.tarjetas.forEach(function(t){
        if(esDelBanquillo(t.nombre)){ t.tecnico = true; return; }
        var f = busca(t.dorsal, t.nombre);
        var k = sinT(t.nombre);
        if(t.tipo==='amarilla'){
          vistas[k] = (vistas[k]||0) + 1;
          if(vistas[k]===2){ t.dobleAmarilla = true; }
        }
        if(!f) return;                      // puede ser del cuerpo tecnico
        if(t.dorsal==='' && f.dorsal) t.dorsal = f.dorsal;
        if(t.tipo==='roja' || t.dobleAmarilla){
          f.rojas++;
          if(f.sale==null) f.sale = Math.min(t.minuto, FIN);
        }
        if(t.tipo==='amarilla') f.amarillas++;
      });
      P.goles.forEach(function(g){
        if(g.equipo && g.equipo!==lado) return;
        var f = busca('', g.jugador);
        if(f) f.goles++;
      });
      eq.jugadores = orden.map(function(k){ return fichas[k]; }).map(function(f){
        var jugo = f.entra!=null, sale = (f.sale==null?FIN:Math.min(f.sale,FIN));
        f.minutos = jugo ? Math.max(0, sale - f.entra) : 0;
        f.jugo = jugo;
        return f;
      }).sort(function(a,b){ return (+a.dorsal||99)-(+b.dorsal||99); });
    });
    return P;
  }


  // ══ FEDERACIÓN DE LA COMUNIDAD VALENCIANA (ffcv.es) ═══════════
  // Aqui la ficha no viene en el HTML: la monta el navegador por
  // pestañas. Asi que se pulsan las mismas pestañas que pulsaria una
  // persona y se lee lo que queda en pantalla. Nada de su api, que su
  // robots.txt la deja fuera.
  var MESES = ['enero','febrero','marzo','abril','mayo','junio','julio',
               'agosto','septiembre','octubre','noviembre','diciembre'];
  function fechaFfcv(txt){
    var m = lim(txt).toLowerCase().match(/(\d{1,2})\s+de\s+([a-zá-ú]+)\s+de\s+(\d{4})/);
    if(!m) return '';
    var i = MESES.indexOf(m[2]);
    if(i < 0) return '';
    return ('0'+m[1]).slice(-2) + '-' + ('0'+(i+1)).slice(-2) + '-' + m[3];
  }
  function trozo(id){
    var e = document.getElementById(id);
    return e ? lim(e.textContent) : '';
  }

  function chipFfcv(e){
    if(!e) return { dorsal:'', nombre:'' };
    var d = e.querySelector('.tl-dorsal'), n = e.querySelector('.tl-player');
    return { dorsal: d ? lim(d.textContent).replace(/\D/g,'') : '',
             nombre: n ? lim(n.textContent) : '' };
  }

  function leeBloqueFfcv(eq){
    var secs = Array.prototype.slice.call(document.querySelectorAll('.alineacion-seccion'));
    secs.forEach(function(s){
      var tit = sinT(lim((s.querySelector('.alineacion-sub')||{}).textContent || ''));
      Array.prototype.forEach.call(s.querySelectorAll('.alineacion-item'), function(it){
        var nom = lim((it.querySelector('.alineacion-nombre')||{}).textContent || '');
        var pos = lim((it.querySelector('.alineacion-pos')||{}).textContent || '');
        var dor = lim((it.querySelector('.alineacion-dorsal')||{}).textContent || '').replace(/\D/g,'');
        if(!nom) return;
        if(tit.indexOf('TITULAR') === 0)      eq.titulares.push({ dorsal:dor, nombre:nom, puesto:pos });
        else if(tit.indexOf('SUPLENTE') === 0) eq.suplentes.push({ dorsal:dor, nombre:nom, puesto:pos });
        else eq.ct[pos || ('Tecnico ' + (Object.keys(eq.ct).length + 1))] = nom;
      });
    });
  }

  function leeCronologiaFfcv(P){
    Array.prototype.forEach.call(document.querySelectorAll('.timeline-item'), function(f){
      var clase = clase0(f);
      var lado = /\bright\b/.test(clase) ? 'visitante' : 'local';
      var eq = P[lado];
      var mm = minutoDe(lim((f.querySelector('.tl-min')||{}).textContent || ''));
      var min = mm ? mm.min : null, anad = mm ? mm.anadido : 0;

      var dentro = f.querySelector('.sub-chip.in');
      if(dentro){
        eq.cambios.push({ entra: chipFfcv(dentro),
                          sale:  chipFfcv(f.querySelector('.sub-chip.out')),
                          minuto: min, anadido: anad });
        return;
      }
      var ico = f.querySelector('.tl-ico');
      var ci  = ico ? clase0(ico) : '';
      var nom = lim((f.querySelector('.tl-player')||{}).textContent || '');
      if(!nom) return;
      if(/tl-gol/.test(ci)){
        var tag  = lim((f.querySelector('.tl-tag')||{}).textContent || '').toLowerCase();
        var tipo = /pp|propia/.test(tag) ? 'propia' : (/\(p\)|penal/.test(tag) ? 'penalti' : 'gol');
        P.goles.push({ jugador:nom, minuto:min, anadido:anad, minutoTexto: mm?mm.texto:'',
                       tipo:tipo, marcador:'', equipo:lado,
                       para: tipo==='propia' ? (lado==='local'?'visitante':'local') : lado });
      } else if(/tl-card|tarjeta/.test(ci)){
        eq.tarjetas.push({ dorsal:'', nombre:nom, minuto:min, anadido:anad,
                           tipo: /red|roja/.test(ci) ? 'roja' : 'amarilla' });
      }
    });
  }

  function leeActaFfcv(){
    var P = { fuente:'ffcv', competicion:'', grupo:'', jornada:'', fecha:'', hora:'',
              temporada:'', estadio:'', ciudad:'', arbitros:[], nuestro:'',
              local:equipoVacio(''), visitante:equipoVacio(''), goles:[] };
    var vuelvoA = location.hash;

    // ── Cabecera ──
    var tit = document.querySelector('h1,h2');
    var mCmp = lim(tit ? tit.textContent : '').match(/^(.*?)\s*-\s*GRUP[O]?\s*-\s*(.*)$/i);
    if(mCmp){ P.competicion = lim(mCmp[1]); P.grupo = lim(mCmp[2]); }
    else P.competicion = lim(tit ? tit.textContent : '');
    P.jornada = (trozo('md-header-top').match(/Jornada\s*(\d+)/i) || [])[1] || '';
    P.estadio = trozo('md-header-mid');

    var eqs = trozo('md-teams').match(/^(.*?)(\d+)\s*-\s*(\d+)(.*)$/);
    if(eqs){
      P.local.nombre = lim(eqs[1]);     P.local.goles = +eqs[2];
      P.visitante.goles = +eqs[3];      P.visitante.nombre = lim(eqs[4]);
    }

    return Promise.resolve()
      .then(function(){ pulsaTexto('Informaci.n del partido'); return esperaA(function(){ return trozo('info-fecha'); }, 5000); })
      .then(function(){
        P.fecha  = fechaFfcv(trozo('info-fecha'));
        P.hora   = (trozo('info-hora').match(/(\d{1,2}:\d{2})/) || [])[1] || '';
        P.ciudad = lim(trozo('info-localidad').replace(/^[a-z_]+\s/,''));
        var arb = trozo('info-arbitros');
        var re = /(Árbitro principal|Árbitro asistente|Cuarto árbitro|Árbitro)\s+([A-ZÁÉÍÓÚÑ][^ÁÉÍÓÚ]*?)(?=\s*(?:Árbitro|Cuarto|$))/g, m;
        while((m = re.exec(arb))) P.arbitros.push({ cargo: lim(m[1]), nombre: lim(m[2]) });

        pulsaTexto('Alineaciones');
        return esperaA(function(){ return document.querySelector('.alineacion-item'); }, 8000);
      })
      .then(function(){
        var pest = Array.prototype.slice.call(document.querySelectorAll('.alineacion-tab-redesign'));
        if(!pest.length){ leeBloqueFfcv(P.local); return null; }
        pest[0].click();
        return esperaA(function(){ return document.querySelector('.alineacion-item'); }, 6000)
          .then(function(){
            leeBloqueFfcv(P.local);
            var pest2 = Array.prototype.slice.call(document.querySelectorAll('.alineacion-tab-redesign'));
            if(!pest2[1]) return null;
            var antes = P.local.titulares.length ? lim((document.querySelector('.alineacion-nombre')||{}).textContent) : '';
            pest2[1].click();
            return esperaA(function(){
              var n = document.querySelector('.alineacion-nombre');
              return (n && lim(n.textContent) !== antes) ? n : null;
            }, 6000).then(function(){ leeBloqueFfcv(P.visitante); });
          });
      })
      .then(function(){
        pulsaTexto('Cronolog.a');
        return esperaA(function(){ return document.querySelector('.timeline-item'); }, 8000);
      })
      .then(function(){
        leeCronologiaFfcv(P);
        try{ if(vuelvoA) location.hash = vuelvoA; }catch(e){}
        cierra(P);
        return P;
      });
  }

  // ── De la pagina a la app ────────────────────────────────────
  // El acta del PNFG (futgal y las federaciones con su mismo programa)
  // viene entera en el HTML, asi que se vuelve a pedir la pagina: asi se
  // lee sin traducir por el navegador y con la codificacion buena.
  function actaPnfg(){
    var dir = location.href.split('#')[0];
    return fetch(dir, { credentials:'include' })
      .then(function(r){ return r.arrayBuffer(); })
      .then(function(buf){
        var txt = new TextDecoder('utf-8').decode(buf);
        var m = txt.match(/charset["']?\s*[:=]\s*["']?([\w-]+)/i);
        var cs = (m?m[1]:'utf-8').toLowerCase();
        if(cs !== 'utf-8'){ try{ txt = new TextDecoder(cs).decode(buf); }catch(e){} }
        var doc = new DOMParser().parseFromString(txt, 'text/html');
        var P = leeActaFutgal(doc);
        P.origen = dir;
        return P;
      });
  }

  // ¿Que tengo delante? Por la direccion y por lo que hay en la pagina.
  function queFederacion(){
    if(/ffcv\.es$/i.test(location.hostname) || document.getElementById('md-teams')) return 'ffcv';
    if(/NFG_CmpPartido/i.test(location.href) || /\/pnfg\//i.test(location.pathname)) return 'pnfg';
    return '';
  }

  function arranca(){
    var cual = queFederacion();
    if(!cual){
      aviso('Esto se usa estando en la ficha de un partido de la web de tu federación '
          + '(futgal.es, ffcv.es…)', true);
      return;
    }
    aviso('Leyendo el acta…');
    (cual === 'ffcv' ? leeActaFfcv() : actaPnfg())
      .then(function(P){
        if(!P || !P.local.nombre || !P.local.titulares.length){
          aviso('Esta página no parece una ficha de partido con alineaciones', true); return;
        }
        var destino = APP + '/datos.html#acta=' + encodeURIComponent(JSON.stringify(P));
        var v = null;
        try{ v = window.open(destino, '_blank'); }catch(e){}
        if(v) aviso('Acta de la jornada ' + (P.jornada||'?') + ' enviada al CDJ Manisense');
        else  enlaceAMano(destino, P);   // el navegador ha frenado la ventana nueva
      })
      .catch(function(e){ aviso('No he podido leer el acta: ' + e.message, true); });
  }

  // Si el navegador no deja abrir la ventana, se deja el enlace a mano
  function enlaceAMano(destino, P){
    var v = document.getElementById('oi-acta-aviso');
    if(!v){ aviso('…'); v = document.getElementById('oi-acta-aviso'); }
    v.textContent = '';
    var t = document.createElement('div');
    t.textContent = 'Acta de la jornada ' + (P.jornada||'?') + ' lista. El navegador no ha dejado '
                  + 'abrir la app solo, así que:';
    var a = document.createElement('a');
    a.href = destino; a.target = '_blank';
    a.textContent = '→ Abrir la app del Manisense con esta acta';
    a.style.cssText = 'display:inline-block;margin-top:8px;background:#C8A84B;color:#0d1530;'
                    + 'font-weight:700;padding:6px 12px;border-radius:6px;text-decoration:none;';
    v.appendChild(t); v.appendChild(a);
  }

  window.OIActaFutgal = { lee: leeActaFutgal, ffcv: leeActaFfcv, cierra: cierra,
                          federacion: queFederacion };
  if(!window.__OI_ACTA_SOLO_CARGAR) arranca();
})();
