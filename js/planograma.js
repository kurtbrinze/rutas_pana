/* Planograma: hojas de levantamiento del espacio en góndola, una por ruta de supermercados.
   Fuente: los cierres guardados en Hx\Cierres de las últimas N semanas (8 por defecto).
   - Cada tienda (cliente) va en la hoja de la ruta que más le despachó en el período.
   - Una tabla por cadena (orden de Configuración › Cadenas) con STR Nbr (o el código CLIENTE del crudo
     si la cadena no usa número de tienda), Formato y STR Name.
   - Columnas: las claves que esa cadena recibió en el período; cada clave lleva Fr (frentes),
     Fo (fondo) y Niv (repisa, 1 = la de arriba). Total = Fr × Fo lo calcula el app al capturar.
   - Casilla sombreada: esa tienda no recibió esa clave en el período (se puede anotar igual).
   Captura: la misma cuadrícula (Fr, Fo, Niv por tienda × clave), se guarda al escribir.
   Análisis: espacio vs. venta 2025/2026 con la base Hx\Planograma\Base\planograma-base.json.
   Al imprimir se guarda la estructura de la hoja (rutas.planograma.hojas) para que la captura
   muestre exactamente las mismas filas y columnas. */
(function () {
  'use strict';
  const C = window.Core, K = window.Carpetas;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (v) => Math.round(v || 0).toLocaleString('en-US');
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } };
  const p2 = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const MES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
  const fd = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return d + '/' + MES[+m - 1] + '/' + y; };
  const MAXC = 9;          // claves por bloque en carta horizontal
  const BLANCAS = 2;       // filas en blanco por cadena para tiendas que no salen

  let H = null;            // helpers de la app: dirCierres, cfg, toast
  const P = { sub: 'hojas', dias: null, cargando: false, info: '', semanas: +lsGet('rutas.pgSemanas', 8) || 8, sel: null, ver: null };

  /* ---------- cierres → por cliente|ruta|clave (unidades normales) ---------- */
  const DBN = 'rutas_planograma';
  const db = () => new Promise((ok, mal) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => r.result.createObjectStore('dias'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  async function cacheGet(k) { try { const d = await db(); return await new Promise((ok) => { const q = d.transaction('dias').objectStore('dias').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (_) { return null; } }
  async function cacheSet(k, v) { try { const d = await db(); await new Promise((ok) => { const t = d.transaction('dias', 'readwrite'); t.objectStore('dias').put(v, k); t.oncomplete = ok; t.onerror = ok; }); } catch (_) {} }
  function resumirCierre(f) {
    const ix = {}; (f.campos || []).forEach((k, i) => { ix[k] = i; });
    const m = {};
    (f.lineas || []).forEach((r) => {
      if (r[ix.tipo] !== 'Normal') return;
      const k = r[ix.cliente] + '|' + r[ix.ruta] + '|' + r[ix.codigo];
      const o = m[k] || (m[k] = [String(r[ix.cliente] ?? ''), r[ix.clienteNombre] || '', String(r[ix.tienda] ?? ''), String(r[ix.ruta] ?? ''), r[ix.codigo], 0]);
      o[5] += r[ix.cantidad] || 0;
    });
    return { rutas: f.rutas || {}, filas: Object.values(m) };
  }
  async function cargar(pedir) {
    P.cargando = true; P.info = 'Leyendo los cierres guardados…'; pintar();
    try {
      const dir = await H.dirCierres(pedir);
      if (!dir) { P.info = 'Falta dar acceso a la carpeta Hx para leer los cierres.'; P.dias = null; return; }
      const desde = (() => { const d = new Date(); d.setDate(d.getDate() - P.semanas * 7); return iso(d); })();
      const out = [];
      for await (const [n, h] of dir.entries()) {
        const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(n); if (!m || h.kind !== 'file' || m[1] < desde) continue;
        const f = await h.getFile(), sello = f.size + '|' + f.lastModified;
        let c = await cacheGet(m[1]);
        if (!c || c.sello !== sello) { c = { sello, ...resumirCierre(JSON.parse(await f.text())) }; await cacheSet(m[1], c); }
        out.push({ dia: m[1], ...c });
      }
      out.sort((a, b) => a.dia.localeCompare(b.dia));
      P.dias = out;
      P.info = out.length ? out.length + ' cierres del ' + fd(out[0].dia) + ' al ' + fd(out[out.length - 1].dia) : 'No hay cierres guardados en las últimas ' + P.semanas + ' semanas.';
    } catch (e) { P.info = 'No se pudieron leer los cierres: ' + (e.message || e); }
    finally { P.cargando = false; pintar(); }
  }

  /* ---------- modelo de hojas ---------- */
  const maestroWM = () => lsGet('rz.tiendasWM', {}) || {};
  function modelo() {
    if (!P.dias || !P.dias.length) return null;
    const cfg = H.cfg(), WM = maestroWM();
    const cadCache = new Map();
    const cadDe = (nom) => { if (!cadCache.has(nom)) cadCache.set(nom, C.cadenaDe(nom, cfg.cadenas)); return cadCache.get(nom); };
    const nomRuta = {}; cfg.rutas.forEach((r) => { if (r.nombreSistema) nomRuta[r.ruta] = r.nombreSistema; });
    const T = new Map();   // cliente → tienda
    P.dias.forEach((d) => {
      Object.entries(d.rutas || {}).forEach(([r, n]) => { if (n) nomRuta[r] = n; });
      d.filas.forEach(([cli, nom, str, ruta, cod, u]) => {
        if (!u) return;
        const cad = cadDe(nom); if (!cad || !cad.esSuper) return;
        const t = T.get(cli) || { cli, nom, str: '', cad: cad.nombre, rutas: {}, claves: {} };
        if (nom) t.nom = nom; if (str) t.str = String(str).replace(/^0+/, '');
        t.rutas[ruta] = (t.rutas[ruta] || 0) + u; t.claves[cod] = (t.claves[cod] || 0) + u;
        T.set(cli, t);
      });
    });
    const ordenClave = {}; cfg.claves.forEach((c, i) => { ordenClave[c.codigo] = i; });
    const descClave = {}; cfg.claves.forEach((c) => { descClave[c.codigo] = c.descripcion; });
    const ordenCad = {}; cfg.cadenas.forEach((c, i) => { ordenCad[c.nombre] = i; });
    // Claves de cada cadena (todas sus tiendas, todas las rutas), en el orden de Configuración.
    const clavesCad = {};
    T.forEach((t) => { const s = clavesCad[t.cad] || (clavesCad[t.cad] = new Set()); Object.keys(t.claves).forEach((c) => s.add(c)); });
    Object.keys(clavesCad).forEach((k) => { clavesCad[k] = [...clavesCad[k]].sort((a, b) => (ordenClave[a] ?? 999) - (ordenClave[b] ?? 999) || a.localeCompare(b)); });
    // Ruta principal de cada tienda = la que más le despachó.
    const porRuta = new Map();
    T.forEach((t) => {
      const [r] = Object.entries(t.rutas).sort((a, b) => b[1] - a[1])[0];
      t.ruta = r; t.otras = Object.keys(t.rutas).filter((x) => x !== r);
      const w = t.str && WM[t.str];
      t.formato = (w && w.formato) || t.cad;
      if (w && w.nombre && !t.nom) t.nom = w.nombre;
      if (!porRuta.has(r)) porRuta.set(r, []);
      porRuta.get(r).push(t);
    });
    const enImg = new Set(cfg.rutas.filter((r) => r.enImagen).map((r) => r.ruta));
    const ordenRuta = {}; cfg.rutas.forEach((r, i) => { ordenRuta[r.ruta] = i; });
    const fuera = new Set(lsGet('rutas.pgSinCadenas', []) || []);
    const cadenas = Object.keys(clavesCad).sort((a, b) => (ordenCad[a] ?? 99) - (ordenCad[b] ?? 99))
      .map((c) => ({ nombre: c, tiendas: [...T.values()].filter((t) => t.cad === c).length, on: !fuera.has(c) }));
    const rutas = [...porRuta.entries()].map(([ruta, todas]) => {
      const cads = {};
      const ts = todas.filter((t) => !fuera.has(t.cad));
      ts.forEach((t) => { (cads[t.cad] = cads[t.cad] || []).push(t); });
      const tablas = Object.keys(cads).sort((a, b) => (ordenCad[a] ?? 99) - (ordenCad[b] ?? 99)).map((cad) => {
        const filas = cads[cad].sort((a, b) => (+a.str || 1e9) - (+b.str || 1e9) || a.nom.localeCompare(b.nom));
        const usaStr = filas.some((t) => t.str);
        return { cadena: cad, usaStr, claves: clavesCad[cad], filas: filas.map((t) => ({ cli: t.cli, id: usaStr && t.str ? t.str : t.cli, formato: t.formato, nombre: t.nom, tiene: Object.keys(t.claves), otras: t.otras })) };
      });
      return { ruta, nombre: nomRuta[ruta] || '', tiendas: ts.length, tablas, preSel: enImg.has(ruta) };
    }).filter((r) => r.tiendas).sort((a, b) => (ordenRuta[a.ruta] ?? 999) - (ordenRuta[b.ruta] ?? 999) || a.ruta.localeCompare(b.ruta));
    return { rutas, cadenas, desc: descClave, desde: P.dias[0].dia, hasta: P.dias[P.dias.length - 1].dia };
  }

  /* ---------- hoja (HTML para pantalla e impresión) ---------- */
  const idHoja = (ruta) => { const d = new Date(); return 'PG-' + ruta + '-' + String(d.getFullYear()).slice(2) + p2(d.getMonth() + 1) + p2(d.getDate()); };
  function bloques(claves) {
    /* Reparte parejo: 11 claves → 6 + 5, no 9 + 2. */
    const nb = Math.max(1, Math.ceil(claves.length / MAXC)), por = Math.ceil(claves.length / nb), out = [];
    for (let i = 0; i < claves.length; i += por) out.push(claves.slice(i, i + por));
    return out.length ? out : [[]];
  }
  function tablaHTML(tb, claves, desc, cont) {
    const tiene = (f, c) => f.tiene.includes(c);
    const cab1 = claves.map((c) => `<th colspan="3" class="ck"><b>${esc(c)}</b><small>${esc(desc[c] || '')}</small></th>`).join('');
    const cab2 = claves.map(() => '<th class="sb">Fr</th><th class="sb">Fo</th><th class="sb nv">Niv</th>').join('');
    const celdas = (f) => claves.map((c) => { const x = f && !tiene(f, c) ? ' na' : ''; return `<td class="cc${x}"></td><td class="cc${x}"></td><td class="cc nv${x}"></td>`; }).join('');
    const filas = tb.filas.map((f) => `<tr><td class="id">${esc(f.id)}</td><td class="fm">${esc(f.formato)}</td><td class="nm">${esc(f.nombre)}${f.otras.length ? ` <i>(también R${esc(f.otras.join(', R'))})</i>` : ''}</td>${celdas(f)}</tr>`).join('');
    const blancas = Array.from({ length: BLANCAS }, () => `<tr class="bl"><td class="id"></td><td class="fm"></td><td class="nm"></td>${celdas(null)}</tr>`).join('');
    const col = '<col class="c3">'.repeat(claves.length * 3);
    return `<table class="pgt"><colgroup><col class="cid"><col class="cfm"><col class="cnm">${col}</colgroup>
      <thead><tr><th colspan="${3 + claves.length * 3}" class="cad">${esc(tb.cadena)}${cont ? ' <span>(continuación: más claves)</span>' : ''} <span>· ${tb.filas.length} tienda${tb.filas.length === 1 ? '' : 's'}</span></th></tr>
      <tr><th rowspan="2" class="id">${tb.usaStr ? 'STR Nbr' : 'Cliente'}</th><th rowspan="2" class="fm">Formato</th><th rowspan="2" class="nm">STR Name</th>${cab1}</tr>
      <tr>${cab2}</tr></thead><tbody>${filas}${blancas}</tbody></table>`;
  }
  function hojaHTML(r, M) {
    const id = idHoja(r.ruta);
    const tablas = r.tablas.map((tb) => bloques(tb.claves).map((cl, i) => tablaHTML(tb, cl, M.desc, i > 0)).join('')).join('');
    return `<section class="pgh">
      <header><div><h1>LEVANTAMIENTO DE ESPACIO EN GÓNDOLA</h1><h2>Ruta ${esc(r.ruta)}${r.nombre ? ' · ' + esc(r.nombre) : ''}</h2></div>
        <div class="cod"><b>${id}</b><span>${r.tiendas} tiendas · despachos ${fd(M.desde)} al ${fd(M.hasta)}</span></div></header>
      <div class="pgf"><span>Fecha: ______ / ______ / __________</span><span>Vendedor: ________________________________</span><span>Firma: ____________________</span></div>
      <p class="pgi"><b>Fr</b> = frentes: bolsas que se ven al frente. <b>Fo</b> = fondo: bolsas hacia atrás <b>detrás de UN frente, en UN peldaño (no el total)</b>. <b>Niv</b> = peldaño (1 = el de arriba); si está en vertical, el inicial y el final. <b>Ejemplo:</b> 4 al frente, 5 hacia atrás, del peldaño 2 al 5 → Fr 4 · Fo 5 · Niv 2-5. No sume; el total lo calcula el sistema. Sólo góndola, sin islas ni exhibidores.
        <span class="mk"></span> = la tienda no recibió esa clave en las últimas ${P.semanas} semanas; si sí la tiene en góndola, anótela igual. Tiendas que no aparecen: use las filas en blanco.</p>
      ${tablas}</section>`;
  }

  /* ---------- guardar la estructura de las hojas impresas (para la captura) ---------- */
  async function guardarHojas(rs, M) {
    const todas = lsGet('rutas.planograma.hojas', {}) || {};
    const creado = new Date().toISOString();
    rs.forEach((r) => {
      const id = idHoja(r.ruta);
      const nuevas = r.tablas.map((tb) => ({ cadena: tb.cadena, usaStr: tb.usaStr, claves: tb.claves, filas: tb.filas.map((f) => ({ cli: f.cli, id: f.id, formato: f.formato, nombre: f.nombre, tiene: f.tiene })) }));
      /* Si ese mismo día ya se imprimió la hoja de la ruta con otras cadenas, se juntan (la captura usa el mismo código). */
      const previas = todas[id] ? todas[id].tablas.filter((tb) => !nuevas.some((n) => n.cadena === tb.cadena)) : [];
      const orden = {}; (H.cfg().cadenas || []).forEach((c, i) => { orden[c.nombre] = i; });
      todas[id] = { id, ruta: r.ruta, nombre: r.nombre, creado, semanas: P.semanas, desde: M.desde, hasta: M.hasta,
        tablas: previas.concat(nuevas).sort((a, b) => (orden[a.cadena] ?? 99) - (orden[b.cadena] ?? 99)) };
    });
    lsSet('rutas.planograma.hojas', todas);
    try {
      const hx = await K.obtener('hx', false);
      if (hx) {
        const dir = await K.subcarpeta(hx, 'Planograma/Hojas');
        for (const r of rs) { const id = idHoja(r.ruta); await K.escribir(dir, id + '.json', JSON.stringify(todas[id])); }
      }
    } catch (_) {}
  }
  async function imprimir(rs, M) {
    if (!rs.length) { H.toast('Marca al menos una ruta.', 'bad'); return; }
    await guardarHojas(rs, M);
    let el = document.getElementById('pgPrint');
    if (!el) { el = document.createElement('div'); el.id = 'pgPrint'; document.body.appendChild(el); }
    el.innerHTML = rs.map((r) => hojaHTML(r, M)).join('');
    document.documentElement.classList.add('pg-imprimiendo');
    const fin = () => { document.documentElement.classList.remove('pg-imprimiendo'); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    setTimeout(() => { window.print(); setTimeout(fin, 500); }, 60);
  }

  /* ---------- pantalla ---------- */
  function pintar() {
    const v = $('#v-plan'); if (!v) return;
    const seg = `<div class="seg">${[['hojas', 'Hojas'], ['captura', 'Captura'], ['analisis', 'Análisis']].map(([k, t]) => `<button type="button" data-act="pgSub" data-v="${k}" class="${P.sub === k ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    if (P.sub === 'captura') { v.innerHTML = `<div class="bar">${seg}<div class="right" id="pgCapAcc"></div></div><div id="pgCap"></div>`; pintarCaptura(); return; }
    if (P.sub === 'analisis') { v.innerHTML = `<div class="bar">${seg}<div class="right" id="pgAnAcc"></div></div><div id="pgAn"></div>`; pintarAnalisis(); return; }
    const top = `<div class="bar">${seg}
      <label class="fld">Período<select data-pg="semanas">${[4, 6, 8, 10, 12].map((s) => `<option value="${s}" ${s === P.semanas ? 'selected' : ''}>Últimas ${s} semanas</option>`).join('')}</select></label>
      <div class="right"><button type="button" class="btn sm" data-act="pgLeer" ${P.cargando ? 'disabled' : ''}>${P.dias ? 'Volver a leer cierres' : 'Leer cierres'}</button></div></div>`;
    if (!P.dias) { v.innerHTML = top + `<div class="card empty"><b>Hojas de levantamiento de planograma</b>${esc(P.info || 'Lee los cierres guardados en Hx\\Cierres para armar una hoja por ruta.')}<br><br><button type="button" class="btn pri" data-act="pgLeer" ${P.cargando ? 'disabled' : ''}>Leer cierres</button></div>`; return; }
    const M = modelo();
    if (!M || !M.rutas.length) { v.innerHTML = top + `<div class="card empty"><b>Sin tiendas de supermercado</b>${esc(P.info)}</div>`; return; }
    const chips = `<div class="card pad pgcads"><span class="fld" style="margin:0">Cadenas en las hojas</span>
        ${M.cadenas.map((c) => `<label class="chk"><input type="checkbox" data-pgcad="${esc(c.nombre)}" ${c.on ? 'checked' : ''}> ${esc(c.nombre)} <span class="dim">${c.tiendas}</span></label>`).join('')}
        <button type="button" class="btn sm ghost" data-act="pgCadTodas">Todas</button><button type="button" class="btn sm ghost" data-act="pgCadNinguna">Ninguna</button></div>`;
    if (!M.rutas.length) { v.innerHTML = top + chips + `<div class="card empty"><b>Ninguna cadena marcada</b>Marca al menos una cadena para armar las hojas.</div>`; return; }
    if (!P.sel) P.sel = new Set(M.rutas.filter((r) => r.preSel).map((r) => r.ruta));
    if (!P.ver || !M.rutas.some((r) => r.ruta === P.ver)) P.ver = (M.rutas.find((r) => P.sel.has(r.ruta)) || M.rutas[0]).ruta;
    const R = M.rutas.find((r) => r.ruta === P.ver);
    const selN = M.rutas.filter((r) => P.sel.has(r.ruta));
    const lista = M.rutas.map((r) => `<tr class="${r.ruta === P.ver ? 'pgon' : ''}">
        <td><input type="checkbox" data-pgsel="${esc(r.ruta)}" ${P.sel.has(r.ruta) ? 'checked' : ''}></td>
        <td class="wr"><button type="button" class="lnk" data-act="pgVer" data-v="${esc(r.ruta)}"><b>${esc(r.ruta)}</b> ${esc(r.nombre)}</button>${r.preSel ? '' : ' <span class="dim">(fuera del resumen)</span>'}</td>
        <td class="n">${r.tablas.length}</td><td class="n">${n0(r.tiendas)}</td></tr>`).join('');
    v.innerHTML = top + chips + `<div class="pglay">
      <div class="card"><div class="hd"><h3>Rutas</h3><span class="note">${esc(P.info)}</span></div>
        <div class="scroll"><table class="t"><thead><tr><th></th><th>Ruta</th><th class="n">Cadenas</th><th class="n">Tiendas</th></tr></thead><tbody>${lista}</tbody></table></div>
        <div style="padding:14px 18px;display:flex;flex-direction:column;gap:8px">
          <button type="button" class="btn pri" data-act="pgImprimir" ${selN.length ? '' : 'disabled'}>Imprimir ${selN.length} hoja${selN.length === 1 ? '' : 's'} marcada${selN.length === 1 ? '' : 's'}</button>
          <button type="button" class="btn sm" data-act="pgImprimirUna">Imprimir solo ruta ${esc(P.ver)}</button>
          <p class="dim" style="margin:0;font-size:12px;line-height:1.5">Carta horizontal. Para PDF elige «Guardar como PDF» en la impresora. Cada tienda sale en la ruta que más le despachó; las rutas del resumen vienen marcadas.</p>
        </div></div>
      <div class="card pgprev"><div class="hd"><h3>Vista previa · Ruta ${esc(R.ruta)}</h3><span class="note">${R.tiendas} tiendas · ${R.tablas.length} cadenas</span></div>
        <div class="pgpapel">${hojaHTML(R, M)}</div></div></div>`;
  }

  /* =====================================================================
     CAPTURA: la misma cuadrícula de la hoja impresa. Fr × Fo × peldaños = espacio en unidades; Niv = peldaño (1 = arriba) o inicial-final.
     Se guarda al escribir (rutas.planograma.capturas) y en Hx\Planograma\Capturas\<código>.json.
     ===================================================================== */
  const LS_H = 'rutas.planograma.hojas', LS_C = 'rutas.planograma.capturas', LS_M = 'rutas.pgMargen';
  const WMF = new Set(['Walmart', 'Paiz', 'Despensa Familiar', 'Maxi Despensa']);
  const hojas = () => lsGet(LS_H, {}) || {};
  const capturas = () => lsGet(LS_C, {}) || {};
  const hoyIso = () => iso(new Date());
  const n1 = (v) => v == null || !isFinite(v) ? '—' : (Math.round(v * 10) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 });
  const q0 = (v) => v == null || !isFinite(v) ? '—' : 'Q' + Math.round(v).toLocaleString('en-US');
  const pct = (v) => v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '') + (v * 100).toFixed(0) + '%';
  const numDe = (s) => { const t = String(s ?? '').replace(/[^\d.]/g, ''); if (t === '') return null; const n = +t; return isFinite(n) ? n : null; };
  /* Niv: un peldaño («5») o el inicial y el final si el pan va en vertical («2-5», también 2/5 o 2 5).
     Guardado como [Fr, Fo, inicial, final]; final sólo si hay más de un peldaño. */
  const nivDe = (s) => { const m = String(s ?? '').match(/\d+/g); if (!m) return [null, null]; const a = +m[0], b = m[1] != null ? +m[1] : null; return b == null || a === b ? [a, null] : [Math.min(a, b), Math.max(a, b)]; };
  const nivTxt = (a) => (a && a[2] != null ? a[2] + (a[3] ? '-' + a[3] : '') : '');
  const peld = (a) => (a && a[2] && a[3] ? a[3] - a[2] + 1 : 1);
  const espacio = (a) => a[0] * a[1] * peld(a);
  const espTxt = (a) => a[0] + ' × ' + a[1] + (peld(a) > 1 ? ' × ' + peld(a) + ' peldaños' : '') + ' = ' + espacio(a) + ' unidades';
  const X = { hoja: lsGet('rutas.pgHoja', null), sincHx: false, base: null, baseInfo: '', f: { ruta: '*', cadena: '*', clave: '*', estado: '*' }, tienda: null };

  async function dirPG(sub, pedir) {
    try { const hx = await K.obtener('hx', pedir); return hx ? await K.subcarpeta(hx, 'Planograma/' + sub) : null; } catch (_) { return null; }
  }
  /* Trae de Hx las hojas y capturas hechas en otro equipo (gana la más reciente). */
  async function sincronizarHx(pedir) {
    const dh = await dirPG('Hojas', pedir), dc = await dirPG('Capturas', pedir);
    if (!dh && !dc) return false;
    try {
      const H0 = hojas(), C0 = capturas();
      if (dh) for (const n of await K.listar(dh, '.json')) { try { const j = await K.leerJSON(dh, n); if (j && j.id && !H0[j.id]) H0[j.id] = j; } catch (_) {} }
      if (dc) for (const n of await K.listar(dc, '.json')) { try { const j = await K.leerJSON(dc, n); if (j && j.id && (!C0[j.id] || (j.guardado || '') > (C0[j.id].guardado || ''))) C0[j.id] = j; } catch (_) {} }
      lsSet(LS_H, H0); lsSet(LS_C, C0); X.sincHx = true; return true;
    } catch (_) { return false; }
  }
  let tGuardar = null;
  function guardarCaptura(c) {
    c.guardado = new Date().toISOString();
    const C0 = capturas(); C0[c.id] = c;
    if (!lsSet(LS_C, C0)) H.toast('No se pudo guardar en este equipo (almacenamiento lleno).', 'bad');
    clearTimeout(tGuardar);
    tGuardar = setTimeout(async () => { const d = await dirPG('Capturas', false); if (d) { try { await K.escribir(d, c.id + '.json', JSON.stringify(c)); } catch (_) {} } }, 1500);
  }
  function capDe(id) {
    const C0 = capturas();
    return C0[id] || { id, fecha: hoyIso(), vendedor: '', v: {}, extra: [] };
  }
  const filasTabla = (h, c, ti) => {
    const tb = h.tablas[ti];
    return tb.filas.concat((c.extra || []).filter((x) => x.cadena === tb.cadena).map((x) => ({ ...x, tiene: [], nueva: true })));
  };

  function pintarCaptura() {
    const box = $('#pgCap'); if (!box) return;
    const H0 = hojas(), lista = Object.values(H0).sort((a, b) => (b.creado || '').localeCompare(a.creado || '') || a.ruta.localeCompare(b.ruta));
    const acc = $('#pgCapAcc');
    if (acc) acc.innerHTML = `<button type="button" class="btn sm" data-act="pgSinc">Traer de Hx</button>`;
    if (!X.sincHx) { X.sincHx = true; sincronizarHx(false).then((ok) => { if (ok && P.sub === 'captura') pintarCaptura(); }); }
    if (!lista.length) { box.innerHTML = `<div class="card empty"><b>Todavía no hay hojas impresas</b>Imprime las hojas en la pestaña Hojas: al imprimir se guarda cada hoja con su código para capturarla aquí.<br>Si las imprimiste en otro equipo, presiona «Traer de Hx».</div>`; return; }
    if (!X.hoja || !H0[X.hoja]) X.hoja = lista[0].id;
    const h = H0[X.hoja], c = capDe(h.id);
    let tot = 0, llenas = 0;
    h.tablas.forEach((tb, ti) => filasTabla(h, c, ti).forEach((f) => tb.claves.forEach((cl) => { if (f.tiene.includes(cl)) { tot++; const v = c.v[f.cli + '|' + cl]; if (v && v[0] && v[1]) llenas++; } })));
    const opts = lista.map((x) => `<option value="${esc(x.id)}" ${x.id === h.id ? 'selected' : ''}>${esc(x.id)} · Ruta ${esc(x.ruta)} ${esc(x.nombre || '')}${capturas()[x.id] ? ' ✓' : ''}</option>`).join('');
    const tablas = h.tablas.map((tb, ti) => {
      const filas = filasTabla(h, c, ti);
      const cab1 = tb.claves.map((cl) => `<th colspan="3" class="ck">${esc(cl)}</th>`).join('');
      const cab2 = tb.claves.map(() => '<th>Fr</th><th>Fo</th><th class="nv">Niv</th>').join('');
      const cuerpo = filas.map((f, ri) => `<tr><td class="id">${esc(f.id)}</td><td class="fm">${esc(f.formato || '')}</td><td class="nm" title="${esc(f.nombre)}">${esc(f.nombre)}${f.nueva ? ` <button type="button" class="lnk" data-act="pgQuitarT" data-v="${esc(f.cli)}" title="Quitar esta tienda agregada">✕</button>` : ''}</td>${
        tb.claves.map((cl, ci) => { const v = c.v[f.cli + '|' + cl] || []; const na = !f.tiene.includes(cl) ? ' na' : '';
          const tt = v[0] && v[1] ? ` title="${espTxt(v)}"` : '';
          return [0, 1, 2].map((k) => `<td class="${k === 2 ? 'nv' : ''}${na}"><input type="text" inputmode="${k === 2 ? 'text' : 'numeric'}" autocomplete="off" data-pgc="${esc(f.cli)}|${esc(cl)}|${k}" data-t="${ti}" data-r="${ri}" data-c="${ci * 3 + k}" value="${k === 2 ? nivTxt(v) : v[k] ?? ''}"${tt}></td>`).join(''); }).join('')}</tr>`).join('');
      return `<div class="card pgcapt"><div class="hd"><h3>${esc(tb.cadena)}</h3><span class="note">${filas.length} tiendas · ${tb.claves.length} claves</span>
          <span class="pgadd"><input type="text" placeholder="${tb.usaStr ? 'STR / Cliente' : 'Cliente'}" data-pgx="id" data-t="${ti}" style="width:110px"><input type="text" placeholder="Nombre de la tienda" data-pgx="nom" data-t="${ti}" style="width:200px"><button type="button" class="btn sm" data-act="pgAddT" data-v="${ti}">Agregar tienda</button></span></div>
        <div class="scroll" data-rz-no><table class="pgcap"><thead><tr><th rowspan="2" class="id">${tb.usaStr ? 'STR Nbr' : 'Cliente'}</th><th rowspan="2" class="fm">Formato</th><th rowspan="2" class="nm">STR Name</th>${cab1}</tr><tr>${cab2}</tr></thead><tbody>${cuerpo}</tbody></table></div></div>`;
    }).join('');
    box.innerHTML = `<div class="card pad pgcabcap">
        <label class="fld">Hoja<select data-pg="hoja">${opts}</select></label>
        <label class="fld">Fecha del levantamiento<input type="date" data-pg="fecha" value="${esc(c.fecha || hoyIso())}"></label>
        <label class="fld">Vendedor<input type="text" data-pg="vendedor" value="${esc(c.vendedor || '')}" style="width:220px"></label>
        <div class="pgprog"><b>${llenas} de ${tot}</b><span>combinaciones con Fr y Fo</span><div class="barra"><i style="width:${tot ? Math.round(llenas / tot * 100) : 0}%"></i></div></div>
        <p class="dim" style="margin:0;font-size:12px;line-height:1.5;flex-basis:100%">Enter baja a la siguiente tienda (Shift+Enter sube); las flechas se mueven entre casillas. Se guarda al escribir. Casilla sombreada = no recibió la clave en el período, se puede llenar igual. Niv: 1 = el peldaño de arriba; si el pan está en vertical escribe el inicial y el final, por ejemplo <b>2-5</b>.</p></div>
      ${tablas}`;
  }
  function progreso() {
    const h = hojas()[X.hoja]; if (!h) return; const c = capDe(X.hoja); let tot = 0, llenas = 0;
    h.tablas.forEach((tb, ti) => filasTabla(h, c, ti).forEach((f) => tb.claves.forEach((cl) => { if (f.tiene.includes(cl)) { tot++; const v = c.v[f.cli + '|' + cl]; if (v && v[0] && v[1]) llenas++; } })));
    const b = $('#pgCap .pgprog b'), i = $('#pgCap .pgprog i');
    if (b) b.textContent = llenas + ' de ' + tot; if (i) i.style.width = (tot ? Math.round(llenas / tot * 100) : 0) + '%';
  }
  function moverCelda(inp, dr, dc) {
    const t = inp.dataset.t, r = +inp.dataset.r + dr, c = +inp.dataset.c + dc;
    const sig = $(`#pgCap input[data-t="${t}"][data-r="${r}"][data-c="${c}"]`);
    if (sig) { sig.focus(); sig.select(); return true; }
    return false;
  }
  function eventosExtra() {
    const v = $('#v-plan'); if (!v) return;
    v.addEventListener('input', (e) => {
      const t = e.target; if (!t.matches('[data-pgc]')) return;
      const [cli, cl, k] = t.dataset.pgc.split('|');
      const c = capDe(X.hoja), key = cli + '|' + cl;
      const a = (c.v[key] || [null, null, null]).slice();
      if (k === '2') { const lim = t.value.replace(/[^\d\-\/ ]/g, ''); if (lim !== t.value) t.value = lim; const [i, f] = nivDe(t.value); a[2] = i; if (f) a[3] = f; else a.length = 3; }
      else { const n = numDe(t.value); if (t.value !== '' && n == null) t.value = ''; a[+k] = n; }
      if (a.every((x) => x == null)) delete c.v[key]; else c.v[key] = a;
      if (a[0] && a[1]) t.closest('tr').querySelectorAll(`[data-pgc^="${CSS.escape(cli)}|${CSS.escape(cl)}|"]`).forEach((x) => { x.title = espTxt(a); });
      guardarCaptura(c);
      progreso();
    });
    v.addEventListener('keydown', (e) => {
      const t = e.target; if (!t.matches('[data-pgc]')) return;
      let ok = false;
      if (e.key === 'Enter') ok = moverCelda(t, e.shiftKey ? -1 : 1, 0);
      else if (e.key === 'ArrowDown') ok = moverCelda(t, 1, 0);
      else if (e.key === 'ArrowUp') ok = moverCelda(t, -1, 0);
      else if (e.key === 'ArrowRight' && (t.selectionStart === t.value.length || t.selectionStart == null)) ok = moverCelda(t, 0, 1);
      else if (e.key === 'ArrowLeft' && (t.selectionStart === 0 || t.selectionStart == null)) ok = moverCelda(t, 0, -1);
      if (ok || e.key === 'Enter') e.preventDefault();
    });
  }
  /* Redibuja sin mover la pantalla. */
  function quieto(fn) {
    const y = window.scrollY, sc = [...document.querySelectorAll('#v-plan .scroll')].map((x) => x.scrollLeft);
    fn(); window.scrollTo(0, y);
    document.querySelectorAll('#v-plan .scroll').forEach((x, i) => { if (sc[i] != null) x.scrollLeft = sc[i]; });
  }

  /* =====================================================================
     ANÁLISIS: espacio capturado vs. venta promedio diaria 2025 (Walmart: POS; otras: despacho − cambios).
     Base: Hx\Planograma\Base\planograma-base.json (generada desde DB 2025/2026 y Ventas Dist y Despacho DB).
     ===================================================================== */
  async function cargarBase(pedir) {
    X.baseInfo = 'Leyendo la base de ventas…';
    try {
      const d = await dirPG('Base', pedir);
      if (d) { const j = await K.leerJSON(d, 'planograma-base.json'); X.base = j; await cacheSet('base', j); }
    } catch (_) {}
    if (!X.base) X.base = await cacheGet('base');
    X.baseInfo = X.base ? 'Base del ' + fd(String(X.base.generado || '').slice(0, 10)) : 'Falta la base de ventas (Hx\\Planograma\\Base\\planograma-base.json).';
    if (P.sub === 'analisis') pintarAnalisis();
  }
  const items = () => { const m = {}; (lsGet('rz.itemsWM', []) || []).forEach((x) => { const c = String(x.clave || '').trim().toUpperCase().replace(/\s*CD$/i, ''); const n = String(x.item || '').replace(/\.0+$/, ''); if (!c || !n) return; const o = m[c] || (m[c] = {}); if (String(x.tipo) === '33' || /cross/i.test(x.canal || '')) o.C = n; else o.D = n; }); return m; };
  const prom = (a, n) => { if (!a) return null; let s = 0, k = 0; for (let i = 0; i < n; i++) if (a[i] != null) { s += a[i]; k++; } return k ? s / k : null; };

  /* Planograma vigente: por tienda y clave, la captura con la fecha más reciente. */
  function vigente() {
    const H0 = hojas(), C0 = capturas(), info = {}, val = {};
    Object.values(H0).forEach((h) => h.tablas.forEach((tb) => tb.filas.forEach((f) => { info[f.cli] = { ...f, cadena: tb.cadena, usaStr: tb.usaStr, ruta: h.ruta, rutaNom: h.nombre }; })));
    Object.values(C0).forEach((c) => {
      const h = H0[c.id]; if (!h) return;
      (c.extra || []).forEach((x) => { info[x.cli] = { ...x, usaStr: WMF.has(x.cadena), ruta: h.ruta, rutaNom: h.nombre, tiene: [] }; });
      Object.entries(c.v || {}).forEach(([k, a]) => { if (!a || !a[0] || !a[1]) return; const cur = val[k]; if (!cur || (c.fecha || '') >= cur.fecha) val[k] = { fr: a[0], fo: a[1], niv: a[2], nivF: a[3] || a[2], pel: peld(a), nivT: nivTxt(a), fecha: c.fecha || '', hoja: c.id, vendedor: c.vendedor }; });
    });
    return { info, val };
  }
  const LS_R = 'rutas.pgRellenos', LS_FM = 'rutas.pgFondoMax', MESES = 11, DM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30];
  const rellenos = () => Math.max(1, +lsGet(LS_R, 2) || 2), fondoMax = () => Math.max(1, +lsGet(LS_FM, 12) || 12);
  /* Marcas del análisis (dato confirmado, tienda nueva cerca). Viajan con las capturas en Hx como «_revision». */
  const revision = () => { const c = capturas()._revision || {}; return { id: '_revision', fecha: '', v: {}, conf: c.conf || {}, cerca: c.cerca || {} }; };
  function analizar() {
    const B = X.base; if (!B) return null;
    const { info, val } = vigente(), REV = revision();
    const WM = maestroWM(), IT = items(), cfg = H.cfg();
    const margen = (+lsGet(LS_M, 10) || 0) / 100, REL = rellenos(), FM = fondoMax();
    const cadCli = {}; Object.entries(B.cli || {}).forEach(([c, v]) => { const x = C.cadenaDe(v[0], cfg.cadenas); cadCli[c] = x ? x.nombre : ''; });
    /* Cómo le fue a la misma clave en todo el formato (o cadena), ene–nov 2026 contra 2025. */
    const ref = {}; const sumar = (k, a25, a26) => { if (a25 == null || a26 == null) return; const o = ref[k] || (ref[k] = [0, 0]); o[0] += a25; o[1] += a26; };
    Object.entries(B.wm).forEach(([k, x]) => sumar('W|' + x.f + '|' + k.split('|')[1], prom(x.m25, MESES), prom(x.m26, MESES)));
    Object.entries(B.ot).forEach(([k, x]) => { const [c, cl] = k.split('|'); sumar('O|' + cadCli[c] + '|' + cl, prom(x.m25, MESES), prom(x.m26, MESES)); });
    const precioRef = {}; Object.entries(B.ot).forEach(([k, x]) => { if (!x.p) return; const [c, cl] = k.split('|'); (precioRef[cadCli[c] + '|' + cl] = precioRef[cadCli[c] + '|' + cl] || []).push(x.p); });
    const mediana = (a) => { if (!a || !a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    /* Tienda comparable: ya vendía a más tardar en febrero de 2025. */
    const abre = {}; const primera = (t, m) => { const i = (m || []).findIndex((v) => v > 0); abre[t] = Math.min(abre[t] ?? 99, i < 0 ? 99 : i); };
    Object.entries(B.wm).forEach(([k, x]) => primera('W' + k.split('|')[0], x.m25)); Object.entries(B.ot).forEach(([k, x]) => primera('O' + k.split('|')[0], x.m25));
    const out = [];
    Object.entries(val).forEach(([k, e]) => {
      const [cli, cl] = k.split('|'); const t = info[cli]; if (!t) return;
      const esWM = WMF.has(t.cadena) && /^\d+$/.test(String(t.id)), str = esWM ? String(t.id) : '';
      const w = esWM ? B.wm[str + '|' + cl] : null, o = B.ot[cli + '|' + cl], b = esWM ? w : o, refK = esWM ? (w ? 'W|' + w.f + '|' + cl : null) : 'O|' + t.cadena + '|' + cl;
      const comp = (abre[esWM ? 'W' + str : 'O' + cli] ?? 99) <= 1;
      /* Venta por día de la semana en relación con su promedio: la propia en Walmart, la del POS en otras cadenas. */
      const pat = esWM ? (w && w.a25 > 0 && w.w25 ? w.w25.map((v) => v / w.a25) : null) : (B.pat[cl] || B.pat['*']), P7 = pat || [1, 1, 1, 1, 1, 1, 1];
      const d25 = b ? b.a25 : null, d26 = b ? b.a26 : null, c25 = b ? prom(b.m25, MESES) : null, c26 = b ? prom(b.m26, MESES) : null;
      const pico = d25 != null ? d25 * Math.max(...P7) : null, pico26 = b && b.a26 != null ? b.a26 * Math.max(...P7) : null;
      const E = e.fr * e.fo * e.pel, cap = E * REL, meta = pico > 0 && comp ? pico : Math.max(pico || 0, pico26 || 0) || null;
      const nec = meta != null ? Math.ceil((meta * (1 + margen)) / REL - 1e-9) : null, frNec = nec != null ? Math.ceil(nec / (e.fo * e.pel) - 1e-9) : null;
      /* Dato dudoso: fondo poco creíble, o vende hoy bastante más de lo que cabe con los rellenos del día. */
      const val0 = [e.fr, e.fo, e.nivT].join('/'), motivo = e.fo > FM ? 'Fondo de ' + e.fo + ': ¿es el total?' : c26 != null && c26 > cap * 1.1 ? 'Vende ' + n1(c26) + ' al día y sólo caben ' + n0(cap) + ': ¿faltan peldaños?' : '', dudoso = !!motivo && REV.conf[k] !== val0;
      let estado = 'Sin venta';
      if (dudoso) estado = 'Revisar'; else if (meta > 0) estado = cap < meta ? 'Corto' : cap < meta * (1 + margen) ? 'Justo' : cap > meta * 2.5 ? 'Sobrado' : 'OK';
      /* Venta perdida ene–nov 2026 contra los mismos meses de 2025. Por espacio: lo que en 2025 se vendía por encima de
         lo que cabe hoy en el día (mes × día de la semana), sin pasar de lo que de verdad bajó. */
      let u25 = 0, u26 = 0, noCabe = 0;
      if (b && comp) for (let m = 0; m < MESES; m++) {
        const x = (b.m25 || [])[m], y = (b.m26 || [])[m]; if (x == null && y == null) continue; if (!esWM && (x == null || y == null)) continue; // despacho sin dato ese mes: no se compara
        u25 += (x || 0) * DM[m]; u26 += (y || 0) * DM[m]; noCabe += (P7.reduce((a, q) => a + Math.max(0, (x || 0) * q - cap), 0) / 7) * DM[m];
      }
      const perd = Math.max(0, u25 - u26), cerca = REV.cerca[cli] || '', esp = dudoso || cerca ? 0 : Math.min(perd, noCabe), precio = (o && o.p) || mediana(precioRef[t.cadena + '|' + cl]) || 0;
      const rr = refK && ref[refK] && ref[refK][0] ? ref[refK][1] / ref[refK][0] - 1 : null, canal = str && WM[str] ? WM[str].canal || '' : '';
      out.push({ k, val0, cli, ruta: t.ruta, rutaNom: t.rutaNom, cadena: t.cadena, str: t.id, formato: t.formato || '', nombre: t.nombre, canal,
        item: str ? ((IT[cl] || {})[/cross/i.test(canal) ? 'C' : 'D'] || '') : '', clave: cl, niv: e.niv, nivF: e.nivF, pel: e.pel, nivT: e.nivT, fr: e.fr, fo: e.fo, E, cap, comp, cerca, motivo, dudoso, d25, d26, c25, c26, pico: meta,
        nec, frNec, dFr: frNec != null && !dudoso ? Math.max(0, frNec - e.fr) : null, estado, u25, u26, crec: u25 ? u26 / u25 - 1 : null, ref: rr,
        perdU: perd, perdQ: perd * precio, espU: esp, espQ: esp * precio, precio, fuente: esWM ? 'POS' : 'Despacho', fecha: e.fecha });
    });
    return { filas: out, margen, REL, FM };
  }
  const ESTADOS = { Revisar: 'var(--warn)', Corto: 'var(--bad)', Justo: 'var(--warn)', OK: 'var(--ok)', Sobrado: 'var(--tx2)', 'Sin venta': 'var(--tx3)' };
  function planogramaSVG(filas) {
    const niveles = [...new Set(filas.flatMap((f) => (f.niv ? Array.from({ length: f.pel }, (_, i) => f.niv + i) : [0])))].sort((a, b) => (a || 99) - (b || 99));
    const W = 900, alto = 62, pad = 8, nivW = 70;
    const porNiv = niveles.map((n) => filas.filter((f) => (f.niv ? n >= f.niv && n <= f.nivF : n === 0)));
    const maxFr = Math.max(1, ...porNiv.map((l) => l.reduce((s, f) => s + f.fr, 0)));
    const esc2 = (W - nivW - pad) / maxFr;
    const rect = porNiv.map((l, i) => {
      let x = nivW; const y = pad + i * (alto + 14);
      const bloques = l.map((f) => {
        const w = Math.max(18, f.fr * esc2 - 3), col = ESTADOS[f.estado] || 'var(--tx3)';
        const g = `<g><title>${esc(f.clave)} · ${f.fr} × ${f.fo}${f.pel > 1 ? ' × ' + f.pel + ' peldaños' : ''} = ${f.E} u · venta/día ${n1(f.d25)} · día pico ${n1(f.pico)} · ${f.estado}</title>
          <rect x="${x}" y="${y}" width="${w}" height="${alto}" rx="4" fill="var(--s2)" stroke="${col}" stroke-width="2"/>
          <text x="${x + 6}" y="${y + 18}" font-size="12" font-weight="600" fill="var(--tx)">${esc(f.clave)}</text>
          <text x="${x + 6}" y="${y + 34}" font-size="11" fill="var(--tx2)">${f.fr}×${f.fo}=${f.fr * f.fo}</text>
          <text x="${x + 6}" y="${y + 50}" font-size="10" fill="${col}">${esc(f.estado)}</text></g>`;
        x += f.fr * esc2; return g;
      }).join('');
      return `<text x="0" y="${y + alto / 2 + 4}" font-size="12" fill="var(--tx2)">${niveles[i] ? 'Repisa ' + niveles[i] : 'Sin repisa'}</text><line x1="${nivW}" x2="${W}" y1="${y + alto + 3}" y2="${y + alto + 3}" stroke="var(--line2)"/>` + bloques;
    }).join('');
    const H2 = pad * 2 + niveles.length * (alto + 14);
    return `<svg viewBox="0 0 ${W} ${H2}" width="100%" style="max-width:${W}px" role="img" aria-label="Planograma de la tienda">${rect}</svg>`;
  }
  const suma = (L, k) => L.reduce((a, f) => a + (f[k] || 0), 0);
  /** Resumen por tienda. */
  function porTienda(L) {
    const m = new Map(); L.forEach((f) => { if (!m.has(f.cli)) m.set(f.cli, []); m.get(f.cli).push(f); });
    return [...m.values()].map((g) => { const a = g[0], u25 = suma(g, 'u25'), u26 = suma(g, 'u26'); return { ...a, g, u25, u26, crec: a.comp && u25 ? u26 / u25 - 1 : null, perdU: suma(g, 'perdU'), perdQ: suma(g, 'perdQ'), espU: suma(g, 'espU'), espQ: suma(g, 'espQ'), dFr: suma(g, 'dFr'), corto: g.filter((f) => f.estado === 'Corto').length, rev: g.filter((f) => f.dudoso).length }; })
      .sort((a, b) => b.espQ - a.espQ || b.perdQ - a.perdQ || (+a.str || 0) - (+b.str || 0));
  }
  function pintarAnalisis() {
    const box = $('#pgAn'); if (!box) return;
    const acc = $('#pgAnAcc');
    if (acc) acc.innerHTML = `<label class="fld">Rellenos por día<input type="number" min="1" max="10" step="1" data-pg="rellenos" value="${rellenos()}" style="width:80px"></label>
      <label class="fld">Margen sobre el pico %<input type="number" min="0" max="100" step="5" data-pg="margen" value="${+lsGet(LS_M, 10)}" style="width:80px"></label>
      <label class="fld">Revisar fondo mayor a<input type="number" min="1" max="60" step="1" data-pg="fondoMax" value="${fondoMax()}" style="width:80px"></label>
      <button type="button" class="btn sm" data-act="pgBase">Leer base</button><button type="button" class="btn sm" data-act="pgExcel">Excel</button>`;
    if (!X.base) { if (!X.baseInfo) cargarBase(false); box.innerHTML = `<div class="card empty"><b>Base de ventas 2025–2026</b>${esc(X.baseInfo || 'Leyendo…')}<br><br><button type="button" class="btn pri" data-act="pgBase">Leer base de Hx</button></div>`; return; }
    const A = analizar();
    if (!A.filas.length) { box.innerHTML = `<div class="card empty"><b>Sin capturas</b>Captura al menos una hoja (Fr y Fo) para ver el análisis. ${esc(X.baseInfo)}</div>`; return; }
    const F = X.f, opc = (k, vals) => `<option value="*">Todas</option>` + vals.map((v) => `<option ${F[k] === v ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const uniq = (k) => [...new Set(A.filas.map((f) => f[k]))].filter(Boolean).sort();
    const base = A.filas.filter((f) => (F.ruta === '*' || f.ruta === F.ruta) && (F.cadena === '*' || f.cadena === F.cadena) && (F.clave === '*' || f.clave === F.clave));
    const fil = base.filter((f) => F.estado === '*' || f.estado === F.estado).sort((a, b) => b.espQ - a.espQ || (b.dudoso - a.dudoso) || b.perdQ - a.perdQ);
    const T = porTienda(base), cm = base.filter((f) => f.comp), u25 = suma(cm, 'u25'), u26 = suma(cm, 'u26'), rev = base.filter((f) => f.dudoso), pU = suma(base, 'perdU'), pQ = suma(base, 'perdQ'), eU = suma(base, 'espU'), eQ = suma(base, 'espQ'), nc = T.filter((t) => !t.comp).length;
    const kpi = (t, v, sub) => `<div class="card pad pgk"><span>${t}</span><b>${v}</b><small>${sub || ''}</small></div>`;
    const tT = T.map((t) => `<tr class="${t.cli === X.tienda ? 'pgon' : ''}"><td>${esc(t.ruta)}</td><td class="n">${esc(t.str)}</td><td>${esc(t.formato)}</td><td class="wr"><button type="button" class="lnk" data-act="pgTienda" data-v="${esc(t.cli)}">${esc(t.nombre)}</button></td><td>${esc(t.canal)}</td>
      ${t.comp ? `<td class="n">${n0(t.u25)}</td><td class="n">${n0(t.u26)}</td><td class="n">${pct(t.crec)}</td><td class="n">${n0(t.perdU)}</td><td class="n">${q0(t.perdQ)}</td><td class="n"><b>${n0(t.espU)}</b></td><td class="n"><b>${q0(t.espQ)}</b></td>` : '<td colspan="7" class="dim">Abrió después de febrero de 2025: no hay año completo para comparar</td>'}
      <td class="n">${t.corto || '—'}</td><td class="n">${t.dFr ? '+' + n0(t.dFr) : '—'}</td><td class="n">${t.rev ? `<span style="color:var(--warn)">${t.rev}</span>` : '—'}</td>
      <td><label class="chk"><input type="checkbox" data-pgcerca="${esc(t.cli)}" ${t.cerca ? 'checked' : ''} ${t.comp ? '' : 'disabled'}> Sí</label></td></tr>`).join('');
    const filas = fil.map((f) => `<tr><td>${esc(f.ruta)}</td><td>${esc(f.cadena)}</td><td class="n">${esc(f.str)}</td><td>${esc(f.formato)}</td><td>${esc(f.nombre)}</td><td>${esc(f.canal)}</td><td class="n">${esc(f.item)}</td><td><b>${esc(f.clave)}</b></td>
      <td><span class="pgest" style="color:${ESTADOS[f.estado]}">● ${esc(f.estado)}</span></td><td class="n">${f.nivT || '—'}</td><td class="n">${f.fr}×${f.fo}${f.pel > 1 ? '×' + f.pel : ''}</td><td class="n">${n0(f.E)}</td><td class="n">${n0(f.cap)}</td><td class="n">${n1(f.pico)}</td><td class="n">${f.nec ?? '—'}</td>
      <td class="n">${f.dudoso ? '—' : f.frNec ?? '—'}${f.dFr ? ` <b>(+${f.dFr})</b>` : ''}</td><td class="n">${f.comp ? n1(f.c25) : '—'}</td><td class="n">${n1(f.c26)}</td><td class="n">${f.comp ? pct(f.crec) : '—'}</td><td class="n">${pct(f.ref)}</td>
      <td class="n">${f.perdU ? n0(f.perdU) : '—'}</td><td class="n">${f.perdQ ? q0(f.perdQ) : '—'}</td><td class="n"><b>${f.espU ? n0(f.espU) : '—'}</b></td><td class="n"><b>${f.espQ ? q0(f.espQ) : '—'}</b></td><td>${esc(f.fuente)}</td>
      <td>${f.motivo ? `<label class="chk"><input type="checkbox" data-pgconf="${esc(f.k)}" data-v="${esc(f.val0)}" ${f.dudoso ? '' : 'checked'}> Confirmado</label> <span class="dim">${esc(f.motivo)}</span>` : ''}</td></tr>`).join('');
    const tiendas = T.slice().sort((a, b) => a.cadena.localeCompare(b.cadena) || String(a.str).localeCompare(String(b.str), undefined, { numeric: true }));
    if (!X.tienda || !tiendas.some((t) => t.cli === X.tienda)) X.tienda = tiendas.length ? tiendas[0].cli : null;
    const TT = T.find((t) => t.cli === X.tienda);
    box.innerHTML = `<div class="pgkpis">
        ${kpi('Venta ene–nov', pct(u25 ? u26 / u25 - 1 : null), n0(u25) + ' u en 2025 → ' + n0(u26) + ' en 2026, tiendas comparables')}
        ${kpi('Venta perdida total', q0(pQ), n0(pU) + ' unidades, sólo productos que bajaron')}
        ${kpi('Por falta de espacio', q0(eQ), n0(eU) + ' unidades que ya no caben')}
        ${kpi('Otras causas', q0(pQ - eQ - suma(rev, 'perdQ')), n0(pU - eU - suma(rev, 'perdU')) + ' unidades')}
        ${kpi('Sin clasificar', q0(suma(rev, 'perdQ')), n0(suma(rev, 'perdU')) + ' unidades, en datos por revisar')}
        ${kpi('Frentes por pedir', n0(suma(base, 'dFr')), 'para volver a vender lo de 2025')}
        ${kpi('Datos por revisar', n0(rev.length), 'de ' + n0(base.length) + ' combinaciones' + (nc ? ' · ' + nc + ' tienda' + (nc === 1 ? '' : 's') + ' sin 2025' : ''))}
      </div>
      ${rev.length ? `<div class="card pad" style="margin-top:12px;border-left:3px solid var(--warn)"><b>${n0(rev.length)} datos por revisar.</b> <span class="dim">El fondo no es creíble o la tienda vende más de lo que cabe. No suman a «Por falta de espacio» hasta corregirlos en Captura o marcarlos como confirmados en la tabla.</span></div>` : ''}
      <div class="bar" style="margin-top:12px">
        <label class="fld">Ruta<select data-pgf="ruta">${opc('ruta', uniq('ruta'))}</select></label>
        <label class="fld">Cadena<select data-pgf="cadena">${opc('cadena', uniq('cadena'))}</select></label>
        <label class="fld">Clave<select data-pgf="clave">${opc('clave', uniq('clave'))}</select></label>
        <label class="fld">Estado<select data-pgf="estado">${opc('estado', ['Revisar', 'Corto', 'Justo', 'OK', 'Sobrado', 'Sin venta'])}</select></label>
      </div>
      <div class="card"><div class="hd"><h3>Por tienda</h3><span class="note">Enero a noviembre, 2026 contra 2025. Toca una tienda para ver su hoja abajo.</span></div>
        <div class="scroll"><table class="t"><thead><tr><th>Ruta</th><th class="n">STR Nbr</th><th>Formato</th><th>STR Name</th><th>Canal</th><th class="n">Venta 2025 u.</th><th class="n">Venta 2026 u.</th><th class="n">Var.</th><th class="n">Perdida u.</th><th class="n">Perdida Q</th><th class="n">Por espacio u.</th><th class="n">Por espacio Q</th><th class="n">Claves cortas</th><th class="n">Frentes por pedir</th><th class="n">Por revisar</th><th>Abrió otra tienda cerca</th></tr></thead><tbody>${tT}</tbody></table></div></div>
      <div class="card" style="margin-top:16px"><div class="hd"><h3>Por tienda y clave</h3><span class="note">Venta: Walmart POS (Retail Link), otras cadenas despacho − cambios. ${esc(X.baseInfo)}</span></div>
        <div class="scroll"><table class="t"><thead><tr><th>Ruta</th><th>Cadena</th><th class="n">STR Nbr</th><th>Formato</th><th>STR Name</th><th>Canal</th><th class="n">Item Nbr</th><th>Clave</th><th>Estado</th>
          <th class="n">Niv</th><th class="n">Fr×Fo×Peld.</th><th class="n">Caben</th><th class="n">Caben al día (${A.REL} rellenos)</th><th class="n">Día pico</th><th class="n">Espacio necesario</th><th class="n">Frentes necesarios</th>
          <th class="n">Venta/día 2025</th><th class="n">Venta/día 2026</th><th class="n">Var.</th><th class="n">Var. formato</th><th class="n">Perdida u.</th><th class="n">Perdida Q</th><th class="n">Por espacio u.</th><th class="n">Por espacio Q</th><th>Fuente</th><th>Revisar</th></tr></thead>
          <tbody>${filas || '<tr><td colspan="26" class="dim">Nada con esos filtros.</td></tr>'}</tbody></table></div></div>
      <div class="card" style="margin-top:16px"><div class="hd"><h3>Hoja de la tienda</h3>
          <select data-pgf="tienda" style="margin-left:auto">${tiendas.map((t) => `<option value="${esc(t.cli)}" ${t.cli === X.tienda ? 'selected' : ''}>${esc(t.cadena)} · ${esc(t.str)} ${esc(t.nombre)}</option>`).join('')}</select><button type="button" class="btn sm" data-act="pgHojaT">Imprimir / PDF</button></div>
        <div style="padding:16px 18px">${TT ? textoTienda(TT, A) + planogramaSVG(TT.g) : ''}</div></div>
      <div class="card pad" style="margin-top:16px"><h2>Cómo se calcula</h2><p class="dim" style="font-size:12px;line-height:1.6;margin:8px 0 0">
        <b>Caben</b> = frentes × fondo × peldaños (Niv inicial a final). <b>Caben al día</b> = eso por ${A.REL} rellenos. <b>Día pico</b> = promedio del día de la semana que más vendía en 2025 (en tiendas nuevas, 2026). <b>Espacio necesario</b> = día pico + ${Math.round(A.margen * 100)} % de margen, entre los rellenos; en frentes, con el fondo y los peldaños de hoy.
        <b>Perdida</b> = lo que bajó cada tienda y clave de enero a noviembre, 2026 contra 2025; no descuenta lo que subieron otras claves. En quetzales, al precio de la cadena.
        <b>Por espacio</b> = lo que en 2025 se vendía al día por encima de lo que cabe hoy, sin pasar de lo que de verdad bajó. No cuenta datos por revisar, tiendas sin 2025 completo ni tiendas con otra nueva cerca. Es una estimación: usa el espacio de hoy porque no hay planograma de 2025, y sólo cuenta góndola.
        <b>Var. formato</b> = cómo le fue a esa clave en todas las tiendas del mismo formato.</p></div>`;
  }
  /* Lo que dice la hoja de una tienda, en frases cortas y sin afirmar más de lo que prueban los datos. */
  function textoTienda(t, A) {
    const ok = t.g.filter((f) => !f.dudoso), L = ok.filter((f) => f.estado === 'Corto');
    const a = !t.comp ? 'Tienda nueva: no hay un 2025 completo para comparar.' : `De enero a noviembre vendió ${n0(t.u26)} unidades contra ${n0(t.u25)} en 2025 (${pct(t.crec)}).` + (t.cerca ? ' Abrió otra tienda cerca, por lo que la baja no se atribuye al espacio.' : t.espU >= 1 ? ` ${n0(t.espU)} unidades (${q0(t.espQ)}) corresponden a venta de 2025 que ya no cabe en el espacio actual.` : '');
    const b = L.length ? `${L.length === 1 ? 'Una clave no alcanza' : L.length + ' claves no alcanzan'} a cubrir su día pico con ${A.REL} rellenos: ${L.map((f) => `${f.clave} (caben ${n0(f.cap)}, necesita ${n0(f.pico)})`).join(', ')}.` : ok.length ? 'El espacio alcanza para el día pico en todas las claves revisadas.' : '';
    return `<p style="margin:0 0 14px;line-height:1.6">${esc(a)} ${esc(b)}${t.rev ? ` <span style="color:var(--warn)">${t.rev} ${t.rev === 1 ? 'dato' : 'datos'} por revisar.</span>` : ''}</p>`;
  }
  function imprimirTienda() {
    const A = analizar(), t = A && porTienda(A.filas).find((x) => x.cli === X.tienda); if (!t) return;
    const L = t.g.filter((f) => !f.dudoso && f.pico != null).sort((a, b) => b.espQ - a.espQ || (b.dFr || 0) - (a.dFr || 0) || b.pico - a.pico);
    if (!L.length) { H.toast('Todos los datos de esta tienda están por revisar.', 'bad'); return; }
    if (t.rev && !confirm(`${t.rev} ${t.rev === 1 ? 'clave está' : 'claves están'} por revisar y no ${t.rev === 1 ? 'saldrá' : 'saldrán'} en la hoja. ¿Imprimir así?`)) return;
    let el = document.getElementById('pgPrint'); if (!el) { el = document.createElement('div'); el.id = 'pgPrint'; document.body.appendChild(el); }
    const z = (v) => (v ? n0(v) : '—');
    el.innerHTML = `<section class="pgh"><header><div><h1>ESPACIO EN GÓNDOLA Y VENTA</h1><h2>${esc(t.str)} · ${esc(t.nombre)}</h2></div><div class="cod"><b>${esc(t.formato)}</b><span>Levantamiento ${fd(t.fecha)} · venta enero a noviembre</span></div></header>
      <div class="pgtx">${textoTienda({ ...t, rev: 0 }, A)}</div>
      <table class="pgt pgtw"><thead><tr><th>Clave</th><th>Item Nbr</th><th>Peldaños</th><th>Frentes</th><th>Fondo</th><th>Caben</th><th>Caben al día (${A.REL} rellenos)</th><th>Día pico ${t.comp ? 2025 : 2026}</th><th>Frentes necesarios</th><th>Frentes por agregar</th><th>Venta/día 2025</th><th>Venta/día 2026</th><th>Var.</th><th>Perdida u.</th><th>Por espacio u.</th><th>Por espacio Q</th></tr></thead><tbody>
      ${L.map((f) => `<tr><td><b>${esc(f.clave)}</b></td><td>${esc(f.item)}</td><td>${f.nivT || '—'}</td><td>${f.fr}</td><td>${f.fo}</td><td>${n0(f.E)}</td><td>${n0(f.cap)}</td><td>${n1(f.pico)}</td><td>${f.frNec}</td><td><b>${f.dFr ? '+' + f.dFr : '—'}</b></td><td>${f.comp ? n1(f.c25) : '—'}</td><td>${n1(f.c26)}</td><td>${f.comp ? pct(f.crec) : '—'}</td><td>${z(f.perdU)}</td><td><b>${z(f.espU)}</b></td><td><b>${f.espQ >= 1 ? q0(f.espQ) : '—'}</b></td></tr>`).join('')}
      <tr class="tt"><td colspan="9">TOTAL</td><td>${suma(L, 'dFr') ? '+' + n0(suma(L, 'dFr')) : '—'}</td><td colspan="3"></td><td>${z(suma(L, 'perdU'))}</td><td>${z(suma(L, 'espU'))}</td><td>${suma(L, 'espQ') >= 1 ? q0(suma(L, 'espQ')) : '—'}</td></tr></tbody></table>
      <p class="pgi">Caben = frentes × fondo × peldaños, sólo góndola. Por espacio = venta diaria de 2025 por encima de lo que cabe hoy en el día, sin pasar de la baja real. Es una estimación con el espacio actual.</p></section>`;
    document.documentElement.classList.add('pg-imprimiendo');
    const fin = () => { document.documentElement.classList.remove('pg-imprimiendo'); window.removeEventListener('afterprint', fin); }; window.addEventListener('afterprint', fin);
    setTimeout(() => { window.print(); setTimeout(fin, 500); }, 60);
  }
  async function excelAnalisis() {
    const A = analizar(); if (!A || !A.filas.length) { H.toast('No hay análisis para exportar.', 'bad'); return; }
    const r2 = (v) => v == null || !isFinite(v) ? null : Math.round(v * 100) / 100, U = window.XLSX.utils, wb = U.book_new();
    U.book_append_sheet(wb, U.aoa_to_sheet([['Ruta', 'STR Nbr', 'Formato', 'STR Name', 'Canal', 'Comparable con 2025', 'Venta ene-nov 2025 u.', 'Venta ene-nov 2026 u.', 'Var.', 'Perdida u.', 'Perdida Q', 'Por espacio u.', 'Por espacio Q', 'Claves cortas', 'Frentes por pedir', 'Por revisar', 'Abrió otra tienda cerca']].concat(porTienda(A.filas).map((t) => [t.ruta, t.str, t.formato, t.nombre, t.canal, t.comp ? 'Sí' : 'No', r2(t.u25), r2(t.u26), r2(t.crec), r2(t.perdU), r2(t.perdQ), r2(t.espU), r2(t.espQ), t.corto, t.dFr, t.rev, t.cerca ? 'Sí' : '']))), 'Por tienda');
    const cab = ['Ruta', 'Cadena', 'STR Nbr', 'Formato', 'STR Name', 'Canal', 'Item Nbr', 'Clave', 'Estado', 'Niv', 'Frentes', 'Fondo', 'Peldaños', 'Caben', 'Caben al día', 'Día pico', 'Espacio necesario', 'Frentes necesarios', 'Frentes por pedir', 'Venta/día 2025', 'Venta/día 2026', 'Var.', 'Var. formato', 'Perdida u.', 'Perdida Q', 'Por espacio u.', 'Por espacio Q', 'Precio', 'Fuente', 'Revisar', 'Fecha levantamiento'];
    U.book_append_sheet(wb, U.aoa_to_sheet([cab].concat(A.filas.map((f) => [f.ruta, f.cadena, f.str, f.formato, f.nombre, f.canal, f.item, f.clave, f.estado, f.nivT, f.fr, f.fo, f.pel, f.E, f.cap, r2(f.pico), f.nec, f.dudoso ? null : f.frNec, f.dFr, f.comp ? r2(f.c25) : null, r2(f.c26), f.comp ? r2(f.crec) : null, r2(f.ref), r2(f.perdU), r2(f.perdQ), r2(f.espU), r2(f.espQ), r2(f.precio), f.fuente, f.dudoso ? f.motivo : '', f.fecha]))), 'Planograma');
    const datos = window.XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const d = new Date(), nombre = 'Planograma_' + d.getFullYear() + '_' + p2(d.getMonth() + 1) + '_' + p2(d.getDate()) + '.xlsx';
    const dir = await dirPG('Reportes', false);
    if (dir) { try { await K.escribir(dir, nombre, new Blob([datos])); H.toast('Guardado en Hx\\Planograma\\Reportes\\' + nombre, 'ok'); return; } catch (_) {} }
    K.descargar(nombre, new Blob([datos]));
  }

  function clicExtra(a, val) {
    switch (a) {
      case 'pgSinc': sincronizarHx(true).then((ok) => { H.toast(ok ? 'Hojas y capturas al día con Hx.' : 'Sin acceso a la carpeta Hx.', ok ? 'ok' : 'bad'); pintarCaptura(); }); return true;
      case 'pgAddT': {
        const t = +val, id = ($(`[data-pgx="id"][data-t="${t}"]`).value || '').trim(), nom = ($(`[data-pgx="nom"][data-t="${t}"]`).value || '').trim();
        if (!id || !nom) { H.toast('Escribe el número (STR o cliente) y el nombre de la tienda.', 'bad'); return true; }
        const h = hojas()[X.hoja], c = capDe(X.hoja), tb = h.tablas[t];
        if (filasTabla(h, c, t).some((f) => String(f.id) === id || f.cli === id)) { H.toast('Esa tienda ya está en la tabla.', 'bad'); return true; }
        const w = maestroWM()[id];
        (c.extra = c.extra || []).push({ cadena: tb.cadena, cli: id, id, formato: (w && w.formato) || tb.cadena, nombre: nom });
        guardarCaptura(c); quieto(pintarCaptura); return true;
      }
      case 'pgQuitarT': {
        if (!confirm('¿Quitar esta tienda agregada y lo capturado en ella?')) return true;
        const c = capDe(X.hoja); c.extra = (c.extra || []).filter((x) => x.cli !== val);
        Object.keys(c.v).forEach((k) => { if (k.startsWith(val + '|')) delete c.v[k]; });
        guardarCaptura(c); quieto(pintarCaptura); return true;
      }
      case 'pgBase': cargarBase(true); return true;
      case 'pgExcel': excelAnalisis(); return true;
      case 'pgTienda': X.tienda = val; quieto(pintarAnalisis); return true;
      case 'pgHojaT': imprimirTienda(); return true;
    }
    return false;
  }
  function cambioExtra(t) {
    if (t.matches('[data-pg=hoja]')) { X.hoja = t.value; lsSet('rutas.pgHoja', X.hoja); quieto(pintarCaptura); return true; }
    if (t.matches('[data-pg=fecha],[data-pg=vendedor]')) { const c = capDe(X.hoja); c[t.dataset.pg] = t.value; guardarCaptura(c); return true; }
    if (t.matches('[data-pg=margen]')) { lsSet(LS_M, Math.max(0, +t.value || 0)); quieto(pintarAnalisis); return true; }
    if (t.matches('[data-pg=rellenos]')) { lsSet(LS_R, Math.max(1, Math.round(+t.value) || 2)); quieto(pintarAnalisis); return true; }
    if (t.matches('[data-pg=fondoMax]')) { lsSet(LS_FM, Math.max(1, Math.round(+t.value) || 12)); quieto(pintarAnalisis); return true; }
    if (t.matches('[data-pgconf]')) { const c = revision(); if (t.checked) c.conf[t.dataset.pgconf] = t.dataset.v; else delete c.conf[t.dataset.pgconf]; guardarCaptura(c); quieto(pintarAnalisis); return true; }
    if (t.matches('[data-pgcerca]')) { const c = revision(); if (t.checked) c.cerca[t.dataset.pgcerca] = 1; else delete c.cerca[t.dataset.pgcerca]; guardarCaptura(c); quieto(pintarAnalisis); return true; }
    if (t.matches('[data-pgf]')) { const k = t.dataset.pgf; if (k === 'tienda') X.tienda = t.value; else X.f[k] = t.value; quieto(pintarAnalisis); return true; }
    return false;
  }

  function clic(a, val) {
    switch (a) {
      case 'pgSub': P.sub = val; pintar(); return true;
      case 'pgLeer': cargar(true); return true;
      case 'pgVer': P.ver = val; pintar(); return true;
      case 'pgCadTodas': lsSet('rutas.pgSinCadenas', []); pintarQuieto(); return true;
      case 'pgCadNinguna': { const M = modelo(); if (M) lsSet('rutas.pgSinCadenas', M.cadenas.map((c) => c.nombre)); pintarQuieto(); return true; }
      case 'pgImprimir': { const M = modelo(); if (M) imprimir(M.rutas.filter((r) => P.sel.has(r.ruta)), M); return true; }
      case 'pgImprimirUna': { const M = modelo(); if (M) imprimir(M.rutas.filter((r) => r.ruta === P.ver), M); return true; }
      default: return clicExtra(a, val);
    }
    return false;
  }
  function cambio(t) {
    if (t.matches('[data-pgcad]')) {
      const f = new Set(lsGet('rutas.pgSinCadenas', []) || []);
      t.checked ? f.delete(t.dataset.pgcad) : f.add(t.dataset.pgcad);
      lsSet('rutas.pgSinCadenas', [...f]); pintarQuieto(); return true;
    }
    if (t.matches('[data-pgsel]')) { t.checked ? P.sel.add(t.dataset.pgsel) : P.sel.delete(t.dataset.pgsel); pintar(); return true; }
    if (cambioExtra(t)) return true;
    if (t.matches('[data-pg=semanas]')) { P.semanas = +t.value; lsSet('rutas.pgSemanas', P.semanas); P.sel = null; cargar(true); return true; }
    return false;
  }
  function pintarQuieto() { const y = window.scrollY; pintar(); window.scrollTo(0, y); }
  function abrir() { if (!P.dias && !P.cargando) cargar(false); else pintar(); }
  function iniciar(h) { H = h; eventosExtra(); }

  window.Planograma = { iniciar, abrir, pintar, clic, cambio, _modelo: modelo, _P: P };
})();
