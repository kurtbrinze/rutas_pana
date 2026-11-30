/* Fill Rate de OC Walmart a tienda (entrega directa, tipo 0037).
   Pedido: las OC que Documentos del Centro lee de los PDF (Crudos/OC Walmart D/oc_AAAA-MM.json
   y localStorage rz.ocWM.D). Despachado: las líneas de los crudos diarios con ese número en
   «Orden Compra» (Crudos/Despachos diarios/AAAA-MM y los crudos cargados en esta sesión).
   La fecha de la OC que manda es la de cancelación: es la fecha máxima de entrega.
   Fill Rate = unidades despachadas hasta lo pedido ÷ unidades pedidas, por clave. */
(function () {
  'use strict';
  const C = window.Core;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (v) => Math.round(v || 0).toLocaleString('en-US');
  const pc = (v) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const p2 = (n) => String(n).padStart(2, '0');
  const isoDe = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const hoy = () => isoDe(new Date());
  const meses = (a, b) => { const out = []; let [y, m] = a.split('-').map(Number); const [y2, m2] = b.split('-').map(Number); while (y < y2 || (y === y2 && m <= m2)) { out.push(y + '-' + p2(m)); m++; if (m > 12) { m = 1; y++; } } return out; };
  /* Meta de Fill Rate: se cambia en pantalla y queda guardada (por defecto 95 %). Verde desde la meta, ámbar hasta 5 puntos abajo. */
  const meta = () => { const v = +lsGet('rutas.frMeta', 95); return (isFinite(v) && v > 0 ? v : 95) / 100; };
  const color = (fr) => fr == null ? 'var(--tx3)' : fr >= meta() ? 'var(--ok)' : fr >= meta() - 0.05 ? 'var(--warn)' : 'var(--bad)';
  const CACHE = 'rutas.despOC.v1';

  const F = { desde: null, hasta: null, tienda: null, cargando: false, ocs: null, desp: null, info: '', vista: 'tienda' };
  { const h = new Date(); h.setDate(h.getDate() - 1); F.hasta = isoDe(h); h.setDate(h.getDate() - 6); F.desde = isoDe(h); }

  /* ---------- datos ---------- */
  function itemsClave() {
    const m = {};
    (lsGet('rz.itemsWM', null) || []).forEach((x) => { if (x && x.item) m[String(x.item).replace(/^0+/, '')] = String(x.clave || '').toUpperCase(); });
    return m;
  }
  async function leerJSON(dir, nombre) { return JSON.parse(await (await (await dir.getFileHandle(nombre)).getFile()).text()); }
  async function cargarOCs(crudos) {
    const ocs = { ...((lsGet('rz.ocWM.D', { ocs: {} }) || {}).ocs || {}) };
    if (crudos) {
      try {
        const d = await crudos.getDirectoryHandle('OC Walmart D');
        for await (const [n, h] of d.entries()) {
          if (h.kind !== 'file' || !/^oc_\d{4}-\d{2}\.json$/.test(n)) continue;
          try { Object.assign(ocs, (await leerJSON(d, n)).ocs || {}); } catch (_) {}
        }
      } catch (_) {}
    }
    return ocs;
  }
  /* Por archivo de crudo: OC → { tienda, nombre, fecha, ruta, claves:{clave:u} }. Se guarda por nombre+tamaño+fecha del archivo. */
  function ocsDeCrudo(a) {
    const out = {};
    a.lineas.forEach((l) => {
      const oc = String(l.oc || '').replace(/\.0+$/, '');
      if (!/^\d{6,}$/.test(oc) || /^0+$/.test(oc)) return;
      const o = out[oc] || (out[oc] = { t: String(l.tienda || '').replace(/^0+/, ''), n: l.clienteNombre, f: l.fecha, r: l.ruta + ' ' + (l.rutaNombre || ''), c: {} });
      if (l.fecha > o.f) o.f = l.fecha;
      o.c[l.codigo] = (o.c[l.codigo] || 0) + (l.cantidad || 0);
    });
    return out;
  }
  async function cargarDespachos(crudos, desde, hasta, sesion) {
    const cache = lsGet(CACHE, {}), usados = new Set(), porArchivo = [];
    let leidos = 0;
    if (crudos) {
      const d0 = new Date(desde + 'T12:00:00'); d0.setDate(d0.getDate() - 7);
      const d1 = new Date(hasta + 'T12:00:00'); d1.setDate(d1.getDate() + 3);
      for (const mes of meses(isoDe(d0).slice(0, 7), isoDe(d1).slice(0, 7))) {
        let dir; try { dir = await (await crudos.getDirectoryHandle('Despachos diarios')).getDirectoryHandle(mes); } catch (_) { continue; }
        for await (const [n, h] of dir.entries()) {
          if (h.kind !== 'file' || !/\.xls[xm]?$/i.test(n) || n.startsWith('~$')) continue;
          const f = await h.getFile();
          const k = mes + '/' + n + '|' + f.size + '|' + f.lastModified;
          usados.add(k);
          if (!cache[k]) {
            try { cache[k] = { t: f.lastModified, ocs: ocsDeCrudo(C.leerLibro(new Uint8Array(await f.arrayBuffer()), n, window.XLSX)) }; leidos++; }
            catch (_) { cache[k] = { t: f.lastModified, ocs: {} }; }
          }
          porArchivo.push(cache[k]);
        }
      }
      /* Se quita del caché lo que ya no está en las carpetas de estos meses ni es reciente. */
      Object.keys(cache).forEach((k) => { if (!usados.has(k) && !meses(desde.slice(0, 7), hasta.slice(0, 7)).some((m) => k.startsWith(m)) && Date.now() - (cache[k].t || 0) > 90 * 864e5) delete cache[k]; });
      lsSet(CACHE, cache);
    }
    (sesion || []).forEach((a) => porArchivo.push({ t: a.generado || a.cargado || Date.now(), ocs: ocsDeCrudo(a) }));
    /* De cada OC vale el archivo más nuevo que la trae (el AM y el cierre repiten las mismas líneas). */
    const desp = {};
    porArchivo.forEach((x) => Object.entries(x.ocs).forEach(([oc, v]) => { if (!desp[oc] || x.t >= desp[oc]._t) desp[oc] = { ...v, _t: x.t }; }));
    return { desp, leidos, archivos: porArchivo.length };
  }

  /* ---------- cálculo ---------- */
  function calcular() {
    const IC = itemsClave(), TW = lsGet('rz.tiendasWM', {}) || {}, GLN = lsGet('rz.glnWM', {}) || {};
    const hy = hoy(), filas = [];
    for (const o of Object.values(F.ocs || {})) {
      if (!o.cancel || o.cancel < F.desde || o.cancel > F.hasta) continue;
      const d = (F.desp || {})[o.po] || null;
      const tienda = String(o.tienda || (d && d.t) || GLN[o.gln] || '').replace(/^0+/, '');
      const ped = {};
      (o.lineas || []).forEach(([item, cant]) => { const c = IC[String(item).replace(/^0+/, '')] || ('Item ' + item); ped[c] = (ped[c] || 0) + cant; });
      const estado = d ? (d.f > o.cancel ? 'Tarde' : 'Despachada') : o.cancel < hy ? 'Sin despacho' : 'Pendiente';
      const claves = new Set([...Object.keys(ped), ...Object.keys(d ? d.c : {})]);
      const lineas = [...claves].map((c) => { const q = ped[c] || 0, x = d ? d.c[c] || 0 : 0; return { clave: c, ped: q, desp: x, ok: Math.min(q, x), falta: Math.max(q - x, 0), exceso: Math.max(x - q, 0) }; });
      const t = TW[tienda] || {};
      const okU = lineas.reduce((a, l) => a + l.ok, 0), pedU = lineas.reduce((a, l) => a + l.ped, 0);
      const est2 = estado === 'Despachada' && okU < pedU ? 'Parcial' : estado;
      filas.push({ po: o.po, cancel: o.cancel, fecha: o.fecha, tienda, nombre: t.nombre || (d && d.n) || '', canal: t.canal || 'Directo', estado: est2, despFecha: d ? d.f : null, ruta: d ? d.r : '', lineas,
        ped: lineas.reduce((a, l) => a + l.ped, 0), desp: lineas.reduce((a, l) => a + l.desp, 0), ok: lineas.reduce((a, l) => a + l.ok, 0), falta: lineas.reduce((a, l) => a + l.falta, 0), exceso: lineas.reduce((a, l) => a + l.exceso, 0),
        cuenta: estado !== 'Pendiente' });
    }
    const ev = filas.filter((f) => f.cuenta);
    const agg = (key, nombreDe) => {
      const m = {};
      ev.forEach((f) => (key === 'clave' ? f.lineas.map((l) => [l.clave, l]) : [[f[key], f]]).forEach(([k, l]) => {
        const a = m[k] || (m[k] = { k, nombre: nombreDe ? nombreDe(f) : '', canal: f.canal, ocs: new Set(), ped: 0, desp: 0, ok: 0, falta: 0, exceso: 0, sinD: 0, tarde: 0 });
        a.ocs.add(f.po); a.ped += l.ped; a.desp += l.desp; a.ok += l.ok; a.falta += l.falta; a.exceso += l.exceso;
      }));
      ev.forEach((f) => { if (key === 'clave') return; const a = m[f[key]]; if (f.estado === 'Sin despacho') a.sinD++; if (f.estado === 'Tarde') a.tarde++; });
      return Object.values(m).map((a) => ({ ...a, nOcs: a.ocs.size, fr: a.ped ? a.ok / a.ped : null }));
    };
    const tot = ev.reduce((a, f) => { a.ped += f.ped; a.desp += f.desp; a.ok += f.ok; a.falta += f.falta; a.exceso += f.exceso; return a; }, { ped: 0, desp: 0, ok: 0, falta: 0, exceso: 0 });
    return {
      filas, ev, tot, fr: tot.ped ? tot.ok / tot.ped : null,
      sinD: filas.filter((f) => f.estado === 'Sin despacho').length, tarde: filas.filter((f) => f.estado === 'Tarde').length, pend: filas.filter((f) => f.estado === 'Pendiente').length,
      tiendas: agg('tienda', (f) => f.nombre).sort((a, b) => (a.fr ?? 2) - (b.fr ?? 2) || b.falta - a.falta),
      claves: agg('clave').sort((a, b) => b.ped - a.ped),
      dias: agg('cancel').sort((a, b) => a.k.localeCompare(b.k)),
    };
  }

  /* ---------- pantalla ---------- */
  let API = null;
  async function actualizar(pedir) {
    F.cargando = true; pintar();
    try {
      const c = await API.carpetaCrudos(pedir);
      const crudos = c && c.ok ? c.h : null;
      F.ocs = await cargarOCs(crudos);
      const r = await cargarDespachos(crudos, F.desde, F.hasta, API.archivos());
      F.desp = r.desp;
      F.info = crudos ? `${Object.keys(F.ocs).length} OC · ${r.archivos} crudos diarios revisados${r.leidos ? ' (' + r.leidos + ' leídos ahora)' : ''}` : 'Sin acceso a la carpeta Crudos: sólo OC guardadas en esta laptop y crudos cargados en la sesión.';
      F.sinCarpeta = !crudos;
    } catch (e) { API.toast('No se pudo leer: ' + e.message, 'bad'); }
    F.cargando = false; pintar();
  }
  const barraFR = (fr) => `<div class="barra" style="min-width:90px"><i style="width:${Math.round(Math.max(0, Math.min(1, fr || 0)) * 100)}%;background:${color(fr)}"></i></div>`;
  function pintar() {
    const v = $('#v-fill'); if (!v) return;
    const cab = `<div class="bar">
        <h1 class="t">Fill Rate OC Walmart · Directo</h1>
        <label class="dim" style="font-size:12px">Entrega (cancel date) del <input type="date" data-fr="desde" value="${F.desde}"> al <input type="date" data-fr="hasta" value="${F.hasta}"></label>
        <label class="dim" style="font-size:12px">Meta <input type="number" data-fr="meta" min="1" max="100" step="0.5" value="${Math.round(meta() * 1000) / 10}" style="width:64px"> %</label>
        <div class="seg">${[['ayer', 'Ayer'], ['7', '7 días'], ['30', '30 días']].map(([k, l]) => `<button type="button" data-act="frRango" data-v="${k}">${l}</button>`).join('')}</div>
        <div class="right"><button type="button" class="btn" data-act="frLeer">Actualizar</button><button type="button" class="btn" data-act="frExp"${F.ocs ? '' : ' disabled'}>Exportar a Excel</button></div>
      </div>`;
    if (F.cargando) { v.innerHTML = cab + '<div class="card empty"><b>Leyendo OC y crudos…</b>La primera vez lee cada crudo diario del período; después queda guardado.</div>'; return; }
    if (!F.ocs) { v.innerHTML = cab + '<div class="card empty"><b>Fill Rate por tienda</b>Compara lo que pidió cada tienda en sus OC (cárgalas en Documentos del Centro) contra lo despachado en los crudos diarios con ese número de OC.<br><br><button type="button" class="btn pri" data-act="frLeer">Leer OC y despachos</button></div>'; return; }
    const R = calcular(); F.R = R;
    if (!R.filas.length) { v.innerHTML = cab + `<div class="card empty"><b>Sin OC en estas fechas</b>${esc(F.info)}</div>`; return; }
    const kpi = (l, val, s, st) => `<div class="kpi"><div class="l">${l}</div><div class="v"${st ? ` style="${st}"` : ''}>${val}</div>${s ? `<div class="s">${s}</div>` : ''}</div>`;
    const filaT = (a) => `<tr data-act="frTienda" data-v="${esc(a.k)}" style="cursor:pointer"><td><span class="mono" style="color:var(--c);margin-right:6px">${esc(a.k || '?')}</span>${esc(a.nombre)}</td><td class="dim">${esc(a.canal || '')}</td><td class="n">${a.nOcs}</td><td class="n">${n0(a.ped)}</td><td class="n">${n0(a.desp)}</td><td class="n" style="color:${a.falta ? 'var(--bad)' : 'var(--tx3)'}">${n0(a.falta)}</td><td class="n" style="color:${a.exceso ? 'var(--warn)' : 'var(--tx3)'}">${n0(a.exceso)}</td><td class="n">${a.sinD || ''}</td><td>${barraFR(a.fr)}</td><td class="n" style="color:${color(a.fr)};font-weight:600">${pc(a.fr)}</td></tr>`;
    const det = F.tienda != null ? R.filas.filter((f) => f.tienda === F.tienda).sort((a, b) => a.cancel.localeCompare(b.cancel)) : [];
    v.innerHTML = cab + `<p class="dim" style="font-size:12px;margin:-6px 0 12px">${esc(F.info)} · Pendientes (entrega de hoy en adelante y sin despacho) no cuentan.</p>
      <div class="kpis">
        ${kpi('Fill Rate', pc(R.fr), 'meta ' + pc(meta()) + ' · despachado hasta lo pedido', 'color:' + color(R.fr))}
        ${kpi('OC evaluadas', n0(R.ev.length), R.pend ? R.pend + ' pendientes' : 'de ' + R.filas.length)}
        ${kpi('Pedido', n0(R.tot.ped), 'unidades')}
        ${kpi('Despachado', n0(R.tot.desp), n0(R.tot.ok) + ' contra lo pedido')}
        ${kpi('Faltante', n0(R.tot.falta), 'unidades', R.tot.falta ? 'color:var(--bad)' : '')}
        ${kpi('Exceso', n0(R.tot.exceso), 'más de lo pedido', R.tot.exceso ? 'color:var(--warn)' : '')}
        ${kpi('OC sin despacho', n0(R.sinD), R.tarde ? R.tarde + ' despachadas después de su fecha' : 'vencidas', R.sinD ? 'color:var(--bad)' : '')}
      </div>
      ${det.length ? detalleTienda(det) : ''}
      <div class="row">
        <div class="card" style="flex:2 1 620px;min-width:0"><div class="hd"><h3>Por tienda</h3><span class="note">De menor a mayor Fill Rate · toca una tienda para ver sus OC</span></div>
          <div class="tw" style="max-height:620px;overflow:auto"><table class="t"><thead><tr><th>TIENDA</th><th>CANAL</th><th class="n">OC</th><th class="n">PEDIDO</th><th class="n">DESPACHADO</th><th class="n">FALTANTE</th><th class="n">EXCESO</th><th class="n">SIN DESP.</th><th></th><th class="n">FILL RATE</th></tr></thead><tbody>
          ${R.tiendas.map(filaT).join('')}
          <tr class="tot"><td>Total · ${R.tiendas.length} tiendas</td><td></td><td class="n">${R.ev.length}</td><td class="n">${n0(R.tot.ped)}</td><td class="n">${n0(R.tot.desp)}</td><td class="n">${n0(R.tot.falta)}</td><td class="n">${n0(R.tot.exceso)}</td><td class="n">${R.sinD || ''}</td><td></td><td class="n">${pc(R.fr)}</td></tr></tbody></table></div></div>
        <div style="flex:1 1 380px;min-width:0;display:flex;flex-direction:column;gap:16px">
          <div class="card"><div class="hd"><h3>Por clave</h3></div><div class="tw"><table class="t"><thead><tr><th>CLAVE</th><th class="n">PEDIDO</th><th class="n">DESP.</th><th class="n">FALTA</th><th class="n">FILL RATE</th></tr></thead><tbody>
            ${R.claves.map((a) => `<tr><td class="mono" style="color:var(--c)">${esc(a.k)}</td><td class="n">${n0(a.ped)}</td><td class="n">${n0(a.desp)}</td><td class="n">${n0(a.falta)}</td><td class="n" style="color:${color(a.fr)};font-weight:600">${pc(a.fr)}</td></tr>`).join('')}</tbody></table></div></div>
          <div class="card"><div class="hd"><h3>Por día de entrega</h3></div><div class="tw"><table class="t"><thead><tr><th>ENTREGA</th><th class="n">OC</th><th class="n">PEDIDO</th><th class="n">SIN DESP.</th><th class="n">FILL RATE</th></tr></thead><tbody>
            ${R.dias.map((a) => `<tr><td>${esc(C.fechaCorta(a.k))}</td><td class="n">${a.nOcs}</td><td class="n">${n0(a.ped)}</td><td class="n">${a.sinD || ''}</td><td class="n" style="color:${color(a.fr)};font-weight:600">${pc(a.fr)}</td></tr>`).join('')}</tbody></table></div></div>
        </div>
      </div>`;
    const el = $('#frDet'); if (el) el.scrollIntoView({ block: 'nearest' });
  }
  function detalleTienda(det) {
    const t = det[0];
    const tot = det.filter((f) => f.cuenta).reduce((a, f) => { a.ped += f.ped; a.ok += f.ok; return a; }, { ped: 0, ok: 0 });
    const est = (e) => ({ 'Despachada': 'var(--ok)', 'Parcial': 'var(--warn)', 'Tarde': 'var(--warn)', 'Sin despacho': 'var(--bad)', 'Pendiente': 'var(--tx3)' }[e]);
    return `<div class="card" id="frDet" style="margin-bottom:16px"><div class="hd"><h3>${esc(t.tienda)} ${esc(t.nombre)}</h3><span class="note">${det.length} OC · Fill Rate ${pc(tot.ped ? tot.ok / tot.ped : null)}</span><div class="right" style="margin-left:auto"><button type="button" class="btn sm" data-act="frTienda" data-v="">Cerrar</button></div></div>
      <div class="tw"><table class="t"><thead><tr><th>OC</th><th>ENTREGA</th><th>ESTADO</th><th>DESPACHO</th><th>CLAVE</th><th class="n">PEDIDO</th><th class="n">DESPACHADO</th><th class="n">DIFERENCIA</th></tr></thead><tbody>
      ${det.map((f) => f.lineas.map((l, i) => `<tr${i === 0 ? ' style="border-top:2px solid var(--line2)"' : ''}>${i === 0 ? `<td class="mono" rowspan="${f.lineas.length}">${esc(f.po)}</td><td rowspan="${f.lineas.length}">${esc(C.fechaCorta(f.cancel))}</td><td rowspan="${f.lineas.length}" style="color:${est(f.estado)}">${esc(f.estado)}</td><td rowspan="${f.lineas.length}" class="dim">${f.despFecha ? esc(C.fechaCorta(f.despFecha)) + '<div style="font-size:11px">' + esc(f.ruta) + '</div>' : '—'}</td>` : ''}
        <td class="mono" style="color:var(--c)">${esc(l.clave)}</td><td class="n">${n0(l.ped)}</td><td class="n">${n0(l.desp)}</td><td class="n" style="color:${l.desp < l.ped ? 'var(--bad)' : l.desp > l.ped ? 'var(--warn)' : 'var(--tx3)'}">${l.desp - l.ped ? (l.desp > l.ped ? '+' : '') + n0(l.desp - l.ped) : '0'}</td></tr>`).join('')).join('')}
      </tbody></table></div></div>`;
  }
  function exportar() {
    const R = F.R; if (!R) return;
    const hojas = [
      { nombre: 'Por tienda', aoa: [['Tienda', 'Nombre', 'Canal', 'OC', 'Pedido', 'Despachado', 'Faltante', 'Exceso', 'OC sin despacho', 'Fill Rate']].concat(R.tiendas.map((a) => [a.k, a.nombre, a.canal, a.nOcs, a.ped, a.desp, a.falta, a.exceso, a.sinD, a.fr == null ? '' : Math.round(a.fr * 10000) / 10000])) },
      { nombre: 'Por clave', aoa: [['Clave', 'Pedido', 'Despachado', 'Faltante', 'Exceso', 'Fill Rate']].concat(R.claves.map((a) => [a.k, a.ped, a.desp, a.falta, a.exceso, a.fr == null ? '' : Math.round(a.fr * 10000) / 10000])) },
      { nombre: 'Detalle OC', aoa: [['OC', 'Fecha OC', 'Entrega (cancel)', 'Tienda', 'Nombre', 'Estado', 'Fecha despacho', 'Ruta', 'Clave', 'Pedido', 'Despachado', 'Diferencia']].concat(R.filas.flatMap((f) => f.lineas.map((l) => [f.po, f.fecha, f.cancel, f.tienda, f.nombre, f.estado, f.despFecha || '', f.ruta, l.clave, l.ped, l.desp, l.desp - l.ped]))) },
    ];
    API.exportar('Fill Rate', 'Fill Rate OC ' + F.desde + ' al ' + F.hasta + '.xlsx', hojas);
  }
  function clic(act, val) {
    if (act === 'frLeer') { actualizar(true); return true; }
    if (act === 'frExp') { exportar(); return true; }
    if (act === 'frTienda') { F.tienda = val || null; pintar(); return true; }
    if (act === 'frRango') {
      const h = new Date(); h.setDate(h.getDate() - 1); F.hasta = isoDe(h);
      if (val !== 'ayer') h.setDate(h.getDate() - (+val - 1));
      F.desde = isoDe(h); F.ocs ? actualizar(false) : pintar(); return true;
    }
    return false;
  }
  function cambio(el) {
    if (!el.dataset.fr) return false;
    if (el.dataset.fr === 'meta') { const v = +el.value; if (v > 0 && v <= 100) lsSet('rutas.frMeta', v); pintar(); return true; }
    if (el.value) F[el.dataset.fr] = el.value;
    if (F.desde > F.hasta) [F.desde, F.hasta] = [F.hasta, F.desde];
    F.ocs ? actualizar(false) : pintar();
    return true;
  }
  window.FillRate = { iniciar(api) { API = api; }, pintar, clic, cambio, abrir() { if (!F.ocs && !F.cargando) actualizar(false); else pintar(); } };
})();
