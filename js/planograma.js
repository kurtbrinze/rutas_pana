/* Planograma: hojas de levantamiento del espacio en góndola, una por ruta de supermercados.
   Fuente: los cierres guardados en Hx\Cierres de las últimas N semanas (8 por defecto).
   - Cada tienda (cliente) va en la hoja de la ruta que más le despachó en el período.
   - Una tabla por cadena (orden de Configuración › Cadenas) con STR Nbr (o el código CLIENTE del crudo
     si la cadena no usa número de tienda), Formato y STR Name.
   - Columnas: las claves que esa cadena recibió en el período; cada clave lleva Fr (frentes),
     Fo (fondo) y Niv (repisa, 1 = la de arriba). Total = Fr × Fo lo calcula el app al capturar.
   - Casilla sombreada: esa tienda no recibió esa clave en el período (se puede anotar igual).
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
    const rutas = [...porRuta.entries()].map(([ruta, ts]) => {
      const cads = {};
      ts.forEach((t) => { (cads[t.cad] = cads[t.cad] || []).push(t); });
      const tablas = Object.keys(cads).sort((a, b) => (ordenCad[a] ?? 99) - (ordenCad[b] ?? 99)).map((cad) => {
        const filas = cads[cad].sort((a, b) => (+a.str || 1e9) - (+b.str || 1e9) || a.nom.localeCompare(b.nom));
        const usaStr = filas.some((t) => t.str);
        return { cadena: cad, usaStr, claves: clavesCad[cad], filas: filas.map((t) => ({ cli: t.cli, id: usaStr && t.str ? t.str : t.cli, formato: t.formato, nombre: t.nom, tiene: Object.keys(t.claves), otras: t.otras })) };
      });
      return { ruta, nombre: nomRuta[ruta] || '', tiendas: ts.length, tablas, preSel: enImg.has(ruta) };
    }).sort((a, b) => (ordenRuta[a.ruta] ?? 999) - (ordenRuta[b.ruta] ?? 999) || a.ruta.localeCompare(b.ruta));
    return { rutas, desc: descClave, desde: P.dias[0].dia, hasta: P.dias[P.dias.length - 1].dia };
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
      <p class="pgi"><b>Fr</b> = frentes (bolsas al frente) · <b>Fo</b> = fondo (bolsas hacia atrás) · <b>Niv</b> = repisa donde está (1 = la de arriba). El total Fr × Fo lo calcula el sistema.
        <span class="mk"></span> = la tienda no recibió esa clave en las últimas ${P.semanas} semanas; si sí la tiene en góndola, anótela igual. Tiendas que no aparecen: use las filas en blanco.</p>
      ${tablas}</section>`;
  }

  /* ---------- guardar la estructura de las hojas impresas (para la captura) ---------- */
  async function guardarHojas(rs, M) {
    const todas = lsGet('rutas.planograma.hojas', {}) || {};
    const creado = new Date().toISOString();
    rs.forEach((r) => {
      const id = idHoja(r.ruta);
      todas[id] = { id, ruta: r.ruta, nombre: r.nombre, creado, semanas: P.semanas, desde: M.desde, hasta: M.hasta,
        tablas: r.tablas.map((tb) => ({ cadena: tb.cadena, usaStr: tb.usaStr, claves: tb.claves, filas: tb.filas.map((f) => ({ cli: f.cli, id: f.id, formato: f.formato, nombre: f.nombre, tiene: f.tiene })) })) };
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
    if (P.sub !== 'hojas') {
      v.innerHTML = `<div class="bar">${seg}</div><div class="card empty"><b>${P.sub === 'captura' ? 'Captura de planograma' : 'Análisis de espacio vs. venta'}</b>Lo armo en la siguiente entrega. Primero salen las hojas para que los vendedores puedan levantar el espacio.</div>`;
      return;
    }
    const top = `<div class="bar">${seg}
      <label class="fld">Período<select data-pg="semanas">${[4, 6, 8, 10, 12].map((s) => `<option value="${s}" ${s === P.semanas ? 'selected' : ''}>Últimas ${s} semanas</option>`).join('')}</select></label>
      <div class="right"><button type="button" class="btn sm" data-act="pgLeer" ${P.cargando ? 'disabled' : ''}>${P.dias ? 'Volver a leer cierres' : 'Leer cierres'}</button></div></div>`;
    if (!P.dias) { v.innerHTML = top + `<div class="card empty"><b>Hojas de levantamiento de planograma</b>${esc(P.info || 'Lee los cierres guardados en Hx\\Cierres para armar una hoja por ruta.')}<br><br><button type="button" class="btn pri" data-act="pgLeer" ${P.cargando ? 'disabled' : ''}>Leer cierres</button></div>`; return; }
    const M = modelo();
    if (!M || !M.rutas.length) { v.innerHTML = top + `<div class="card empty"><b>Sin tiendas de supermercado</b>${esc(P.info)}</div>`; return; }
    if (!P.sel) P.sel = new Set(M.rutas.filter((r) => r.preSel).map((r) => r.ruta));
    if (!P.ver || !M.rutas.some((r) => r.ruta === P.ver)) P.ver = (M.rutas.find((r) => P.sel.has(r.ruta)) || M.rutas[0]).ruta;
    const R = M.rutas.find((r) => r.ruta === P.ver);
    const selN = M.rutas.filter((r) => P.sel.has(r.ruta));
    const lista = M.rutas.map((r) => `<tr class="${r.ruta === P.ver ? 'pgon' : ''}">
        <td><input type="checkbox" data-pgsel="${esc(r.ruta)}" ${P.sel.has(r.ruta) ? 'checked' : ''}></td>
        <td class="wr"><button type="button" class="lnk" data-act="pgVer" data-v="${esc(r.ruta)}"><b>${esc(r.ruta)}</b> ${esc(r.nombre)}</button>${r.preSel ? '' : ' <span class="dim">(fuera del resumen)</span>'}</td>
        <td class="n">${r.tablas.length}</td><td class="n">${n0(r.tiendas)}</td></tr>`).join('');
    v.innerHTML = top + `<div class="pglay">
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

  function clic(a, val) {
    switch (a) {
      case 'pgSub': P.sub = val; pintar(); return true;
      case 'pgLeer': cargar(true); return true;
      case 'pgVer': P.ver = val; pintar(); return true;
      case 'pgImprimir': { const M = modelo(); if (M) imprimir(M.rutas.filter((r) => P.sel.has(r.ruta)), M); return true; }
      case 'pgImprimirUna': { const M = modelo(); if (M) imprimir(M.rutas.filter((r) => r.ruta === P.ver), M); return true; }
    }
    return false;
  }
  function cambio(t) {
    if (t.matches('[data-pgsel]')) { t.checked ? P.sel.add(t.dataset.pgsel) : P.sel.delete(t.dataset.pgsel); pintar(); return true; }
    if (t.matches('[data-pg=semanas]')) { P.semanas = +t.value; lsSet('rutas.pgSemanas', P.semanas); P.sel = null; cargar(true); return true; }
    return false;
  }
  function abrir() { if (!P.dias && !P.cargando) cargar(false); else pintar(); }
  function iniciar(h) { H = h; }

  window.Planograma = { iniciar, abrir, pintar, clic, cambio, _modelo: modelo, _P: P };
})();
