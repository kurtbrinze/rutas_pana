/* Devoluciones directas (Tipo Requerimiento = «Cambios»): pan vencido o próximo a vencer que la tienda
   nos devuelve y cambiamos por pan nuevo. Se hace con cadenas y clientes que no son Walmart ni La Torre / Unisuper.
   Fuente: los cierres guardados en Hx\Cierres (todo el historial). Cada línea cuenta en la semana de su fecha
   (semana Walmart, sábado a viernes, igual que en Walmart Análisis).
   % devolución = unidades en cambios ÷ unidades despachadas normales del mismo cliente y clave.
   Valor = Monto Factura de las líneas de cambios. La meta (3.5 % por defecto) se cambia en pantalla.
   Alertas: cliente + clave que en las últimas 4 semanas pasa la meta y lo hizo en 2 o más semanas:
   para que Comercial evalúe enviar menos de esa combinación. */
(function () {
  'use strict';
  const C = window.Core;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (v) => Math.round(v || 0).toLocaleString('en-US');
  const q0 = (v) => 'Q' + Math.round(v || 0).toLocaleString('en-US');
  const pc = (v) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const p2 = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const deIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
  const sumar = (s, n) => { const d = deIso(s); d.setDate(d.getDate() + n); return iso(d); };
  /* Semana Walmart: empieza el sábado más cercano al 1 de febrero */
  const wmInicio = (y) => { const f = new Date(y, 1, 1, 12); let d = 6 - f.getDay(); if (d > 3) d -= 7; return new Date(y, 1, 1 + d, 12); };
  function semana(s) {
    const f = deIso(s); let y = f.getFullYear(); if (f < wmInicio(y)) y--;
    const n = Math.floor(Math.round((f - wmInicio(y)) / 864e5) / 7) + 1;
    const sab = sumar(s, -((f.getDay() + 1) % 7));
    return { wm: y * 100 + n, sab, vie: sumar(sab, 6) };
  }
  const meta = () => { const v = +lsGet('rutas.devMeta', 3.5); return (isFinite(v) && v > 0 ? v : 3.5) / 100; };
  const color = (p) => p == null ? 'var(--tx3)' : p <= meta() ? 'var(--ok)' : p <= meta() * 2 ? 'var(--warn)' : 'var(--bad)';
  const fondo = (p) => p == null ? 'transparent' : p <= meta() ? 'rgba(52,199,89,.16)' : p <= meta() * 2 ? 'rgba(255,176,32,.22)' : p <= meta() * 4 ? 'rgba(255,90,90,.25)' : 'rgba(255,60,60,.45)';

  let H = null;   // helpers de la app (carpeta de cierres, cfg, toast, exportar)
  const D = { dias: null, cargando: false, info: '', vista: 'cadena', sem: null, cadena: '*', ruta: '*', clave: '*' };

  /* ---------- datos: cada cierre → por fecha|cliente|clave ---------- */
  const DBN = 'rutas_devdir';
  const db = () => new Promise((ok, mal) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => r.result.createObjectStore('dias'); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); });
  async function cacheGet(k) { try { const d = await db(); return await new Promise((ok) => { const q = d.transaction('dias').objectStore('dias').get(k); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); } catch (_) { return null; } }
  async function cacheSet(k, v) { try { const d = await db(); await new Promise((ok) => { const t = d.transaction('dias', 'readwrite'); t.objectStore('dias').put(v, k); t.oncomplete = ok; t.onerror = ok; }); } catch (_) {} }
  function resumirCierre(f) {
    const ix = {}; (f.campos || []).forEach((k, i) => { ix[k] = i; });
    const m = {};
    (f.lineas || []).forEach((r) => {
      const tipo = r[ix.tipo];
      if (tipo !== 'Normal' && tipo !== 'Cambios') return;
      const k = r[ix.fecha] + '|' + r[ix.cliente] + '|' + r[ix.codigo];
      const o = m[k] || (m[k] = [r[ix.fecha], String(r[ix.cliente] ?? ''), r[ix.clienteNombre] || '', String(r[ix.ruta] ?? ''), r[ix.codigo], 0, 0, 0]);
      if (tipo === 'Normal') o[5] += r[ix.cantidad] || 0; else { o[6] += r[ix.cantidad] || 0; o[7] += r[ix.monto] || 0; }
    });
    return { rutas: f.rutas || {}, filas: Object.values(m) };
  }
  async function cargar(pedir) {
    D.cargando = true; D.info = 'Leyendo los cierres guardados…'; pintar();
    try {
      const dir = await H.dirCierres(pedir);
      if (!dir) { D.info = 'Falta dar acceso a la carpeta Hx (Configuración → Carpetas OneDrive) para leer los cierres.'; return; }
      const out = []; let nuevos = 0;
      for await (const [n, h] of dir.entries()) {
        const m = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(n); if (!m || h.kind !== 'file') continue;
        const f = await h.getFile(), sello = f.size + '|' + f.lastModified;
        let c = await cacheGet(m[1]);
        if (!c || c.sello !== sello) { c = { sello, ...resumirCierre(JSON.parse(await f.text())) }; await cacheSet(m[1], c); nuevos++; }
        out.push({ dia: m[1], ...c });
      }
      out.sort((a, b) => a.dia.localeCompare(b.dia));
      D.dias = out;
      D.info = out.length ? out.length + ' cierres (' + C.fechaCorta(out[0].dia) + ' al ' + C.fechaCorta(out[out.length - 1].dia) + ')' + (nuevos ? ' · ' + nuevos + ' leídos ahora' : '') : 'Todavía no hay cierres guardados en Hx\\Cierres.';
    } catch (e) { D.info = 'No se pudieron leer los cierres: ' + (e.message || e); }
    finally { D.cargando = false; pintar(); }
  }

  /* ---------- agregados ---------- */
  function base() {
    const cfg = H.cfg();
    const fuera = new Set(cfg.cadenas.filter((c) => c.devDir === false).map((c) => c.nombre));
    const rutasNom = {}; const filas = [];
    const cadCache = new Map();
    const cadDe = (nom) => { if (!cadCache.has(nom)) { const c = C.cadenaDe(nom, cfg.cadenas); cadCache.set(nom, c ? c.nombre : null); } return cadCache.get(nom); };
    (D.dias || []).forEach((d) => {
      Object.assign(rutasNom, d.rutas || {});
      d.filas.forEach((r) => {
        const cad = cadDe(r[2]);
        if (cad && fuera.has(cad)) return;
        filas.push({ fecha: r[0], cliente: r[1], nombre: r[2], ruta: r[3], clave: r[4], n: r[5], c: r[6], q: r[7], cadena: cad, sem: semana(r[0]).wm });
      });
    });
    // Clientes no identificados: solo los que tuvieron algún cambio (los demás no hacen devoluciones directas)
    const conCambio = new Set(filas.filter((f) => !f.cadena && f.c > 0).map((f) => f.cliente));
    const lista = filas.filter((f) => f.cadena || conCambio.has(f.cliente)).map((f) => (f.cadena ? f : { ...f, cadena: 'Otros clientes' }));
    const sems = [...new Set(lista.map((f) => f.sem))].sort();
    return { lista, sems, rutasNom };
  }
  const sum = (l) => { const o = { n: 0, c: 0, q: 0 }; l.forEach((f) => { o.n += f.n; o.c += f.c; o.q += f.q; }); o.p = o.n > 0 ? o.c / o.n : (o.c ? null : 0); return o; };
  function agrupar(lista, key, s4, sAct) {
    const m = new Map();
    lista.forEach((f) => { const k = key(f); if (!m.has(k)) m.set(k, []); m.get(k).push(f); });
    return [...m.entries()].map(([k, l]) => {
      const porSem = {}; l.forEach((f) => { (porSem[f.sem] = porSem[f.sem] || []).push(f); });
      const w = {}; Object.keys(porSem).forEach((s) => { w[s] = sum(porSem[s]); });
      return { k, l, w, s4: sum(l.filter((f) => s4.includes(f.sem))), act: w[sAct] || { n: 0, c: 0, q: 0, p: 0 } };
    });
  }
  function calcular() {
    const B = base();
    if (!B.sems.length) return null;
    // Semana elegida: por defecto la última completa (la que terminó antes de hoy), o la última con datos
    const hoyS = semana(iso(new Date())).wm;
    const completas = B.sems.filter((s) => s < hoyS);
    if (!D.sem || !B.sems.includes(D.sem)) D.sem = completas.length ? completas[completas.length - 1] : B.sems[B.sems.length - 1];
    const i = B.sems.indexOf(D.sem);
    const s4 = B.sems.slice(Math.max(0, i - 3), i + 1), p4 = B.sems.slice(Math.max(0, i - 7), Math.max(0, i - 3));
    const s8 = B.sems.slice(Math.max(0, i - 11), i + 1);
    let L = B.lista.filter((f) => f.sem <= D.sem);
    const opciones = { cadena: [...new Set(L.map((f) => f.cadena))].sort(), ruta: [...new Set(L.map((f) => f.ruta))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })), clave: [...new Set(L.filter((f) => f.c).map((f) => f.clave))].sort() };
    if (D.cadena !== '*') L = L.filter((f) => f.cadena === D.cadena);
    if (D.ruta !== '*') L = L.filter((f) => f.ruta === D.ruta);
    if (D.clave !== '*') L = L.filter((f) => f.clave === D.clave);
    const tot = { act: sum(L.filter((f) => f.sem === D.sem)), s4: sum(L.filter((f) => s4.includes(f.sem))), p4: p4.length ? sum(L.filter((f) => p4.includes(f.sem))) : null };
    const tend = s8.map((s) => ({ s, ...sum(L.filter((f) => f.sem === s)) }));
    const g = {
      cadena: agrupar(L, (f) => f.cadena, s4, D.sem),
      cliente: agrupar(L, (f) => f.cliente, s4, D.sem),
      clave: agrupar(L, (f) => f.clave, s4, D.sem),
      ruta: agrupar(L, (f) => f.ruta, s4, D.sem),
    };
    Object.values(g).forEach((a) => a.sort((x, y) => y.s4.q - x.s4.q || y.s4.c - x.s4.c));
    // Alertas: cliente + clave
    const m = meta();
    const alertas = agrupar(L.filter((f) => s4.includes(f.sem)), (f) => f.cliente + '|' + f.clave, s4, D.sem).map((a) => {
      const sobre = s4.filter((s) => a.w[s] && a.w[s].n > 0 && a.w[s].c / a.w[s].n > m).length;
      return { ...a, sobre };
    }).filter((a) => a.s4.c >= 5 && a.s4.n > 0 && a.s4.p > m && a.sobre >= 2).sort((x, y) => y.s4.q - x.s4.q);
    return { B, s4, p4, s8, tot, tend, g, alertas, opciones, clientesSobre: g.cliente.filter((x) => x.s4.n > 0 && x.s4.p > m).length };
  }

  /* ---------- pantalla ---------- */
  const semTxt = (s, B) => { const f = B ? B.lista.find((x) => x.sem === s) : null; if (!f) return 'Sem ' + s; const w = semana(f.fecha); return 'Sem ' + s + ' · ' + C.fechaCorta(w.sab) + ' al ' + C.fechaCorta(w.vie); };
  function grafica(R) {
    const cv = $('#ddChart'); if (!cv) return;
    const W = cv.clientWidth || 800, Hh = 220, dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr; cv.height = Hh * dpr; cv.style.height = Hh + 'px';
    const x = cv.getContext('2d'); x.scale(dpr, dpr);
    const cs = getComputedStyle(document.body), tx = cs.getPropertyValue('--tx2') || '#999', line = cs.getPropertyValue('--line') || '#333';
    const T = R.tend, n = T.length; if (!n) return;
    const pad = { l: 46, r: 46, t: 16, b: 30 }, w = W - pad.l - pad.r, h = Hh - pad.t - pad.b;
    const maxQ = Math.max(1, ...T.map((t) => t.q)), maxP = Math.max(meta() * 2, ...T.map((t) => t.p || 0)) * 1.15;
    const bw = w / n;
    x.font = '11px system-ui, sans-serif'; x.fillStyle = tx; x.strokeStyle = line;
    T.forEach((t, i) => {
      const bh = t.q / maxQ * h, X = pad.l + i * bw + bw * 0.2;
      x.fillStyle = t.s === D.sem ? 'rgba(96,165,250,.85)' : 'rgba(96,165,250,.45)';
      x.fillRect(X, pad.t + h - bh, bw * 0.6, bh);
      x.fillStyle = tx; x.textAlign = 'center'; x.fillText(String(t.s).slice(4), X + bw * 0.3, Hh - 10);
    });
    const yP = (p) => pad.t + h - (p / maxP) * h;
    x.setLineDash([5, 4]); x.strokeStyle = '#F87171'; x.beginPath(); x.moveTo(pad.l, yP(meta())); x.lineTo(W - pad.r, yP(meta())); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#F87171'; x.textAlign = 'left'; x.fillText('meta ' + pc(meta()), pad.l + 4, yP(meta()) - 4);
    x.strokeStyle = '#FBBF24'; x.lineWidth = 2; x.beginPath();
    T.forEach((t, i) => { const X = pad.l + i * bw + bw / 2, Y = yP(t.p || 0); i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.stroke();
    T.forEach((t, i) => { const X = pad.l + i * bw + bw / 2, Y = yP(t.p || 0); x.fillStyle = '#FBBF24'; x.beginPath(); x.arc(X, Y, 3, 0, 7); x.fill(); x.fillStyle = tx; x.textAlign = 'center'; x.fillText(pc(t.p), X, Y - 8); });
    x.fillStyle = tx; x.textAlign = 'right'; x.fillText(q0(maxQ), pad.l - 6, pad.t + 8); x.textAlign = 'left'; x.fillText('%', W - pad.r + 6, pad.t + 8);
  }
  function celdasSem(a, s8) { return s8.map((s) => { const o = a.w[s]; return `<td class="n" style="background:${o && o.c ? fondo(o.p) : 'transparent'}" title="${o ? n0(o.c) + ' de ' + n0(o.n) : ''}">${o && o.c ? pc(o.p) : (o && o.n ? '<span class="dim">0</span>' : '')}</td>`; }).join(''); }
  function tabla(R, tipo) {
    const B = R.B;
    const lab = {
      cadena: (a) => esc(a.k),
      cliente: (a) => `${esc(a.l[0].nombre)}<div class="dim" style="font-size:11px">${esc(a.k)} · ${esc(a.l[0].cadena)}</div>`,
      clave: (a) => `<span class="mono" style="color:var(--c)">${esc(a.k)}</span>`,
      ruta: (a) => `<span class="mono" style="color:var(--g);margin-right:8px">${esc(a.k)}</span>${esc(B.rutasNom[a.k] || '')}`,
    }[tipo];
    const tit = { cadena: 'CADENA', cliente: 'CLIENTE', clave: 'CLAVE', ruta: 'RUTA' }[tipo];
    const filas = R.g[tipo].filter((a) => a.s4.c || a.act.c);
    return `<div class="tw" style="max-height:calc(100vh - 260px);overflow:auto"><table class="t"><thead><tr><th>${tit}</th>${tipo === 'cliente' ? '<th>RUTA</th>' : ''}
      <th class="n">CAMBIOS SEM</th><th class="n">% SEM</th><th class="n">CAMBIOS 4 SEM</th><th class="n">NORMAL 4 SEM</th><th class="n">% 4 SEM</th><th class="n">Q 4 SEM</th>
      ${R.s8.map((s) => `<th class="n" title="${esc(semTxt(s, B))}">${String(s).slice(4)}</th>`).join('')}</tr></thead><tbody>
      ${filas.map((a) => `<tr><td>${lab(a)}</td>${tipo === 'cliente' ? `<td class="dim">${esc([...new Set(a.l.map((f) => f.ruta))].join(', '))}</td>` : ''}
        <td class="n">${n0(a.act.c)}</td><td class="n" style="color:${color(a.act.n ? a.act.c / a.act.n : null)}">${a.act.c || a.act.n ? pc(a.act.n ? a.act.c / a.act.n : null) : ''}</td>
        <td class="n">${n0(a.s4.c)}</td><td class="n dim">${n0(a.s4.n)}</td><td class="n" style="color:${color(a.s4.p)};font-weight:600">${pc(a.s4.p)}</td><td class="n">${q0(a.s4.q)}</td>${celdasSem(a, R.s8)}</tr>`).join('')}
      ${filas.length ? '' : `<tr><td colspan="${8 + R.s8.length}" class="dim">Sin devoluciones directas en estas semanas.</td></tr>`}
      </tbody></table></div><p class="dim" style="font-size:12px;margin:6px 0 0">% = cambios ÷ despacho normal del mismo cliente y clave. Columnas de la derecha: % por semana Walmart (color contra la meta).</p>`;
  }
  function tablaAlertas(R) {
    const B = R.B;
    if (!R.alertas.length) return '<div class="card empty"><b>Sin alertas</b>Ninguna combinación cliente + clave pasó la meta en 2 o más de las últimas 4 semanas.</div>';
    return `<div class="tw" style="max-height:calc(100vh - 260px);overflow:auto"><table class="t"><thead><tr><th>CLIENTE</th><th>CADENA</th><th>RUTA</th><th>CLAVE</th><th class="n">NORMAL 4 SEM</th><th class="n">CAMBIOS 4 SEM</th><th class="n">% 4 SEM</th><th class="n">SEMANAS SOBRE META</th><th class="n">Q 4 SEM</th>
      ${R.s4.map((s) => `<th class="n">${String(s).slice(4)}</th>`).join('')}<th>SUGERENCIA</th></tr></thead><tbody>
      ${R.alertas.map((a) => { const f = a.l[0]; return `<tr><td>${esc(f.nombre)}<div class="dim" style="font-size:11px">${esc(f.cliente)}</div></td><td class="dim">${esc(f.cadena)}</td><td class="dim">${esc(f.ruta)} ${esc(B.rutasNom[f.ruta] || '')}</td>
        <td class="mono" style="color:var(--c)">${esc(f.clave)}</td><td class="n dim">${n0(a.s4.n)}</td><td class="n">${n0(a.s4.c)}</td><td class="n" style="color:${color(a.s4.p)};font-weight:600">${pc(a.s4.p)}</td>
        <td class="n">${a.sobre} de ${R.s4.length}</td><td class="n">${q0(a.s4.q)}</td>${celdasSem(a, R.s4)}
        <td>${a.s4.p > meta() * 2 ? '<b style="color:var(--bad)">Evaluar enviar menos</b>' : '<span style="color:var(--warn)">Revisar con Comercial</span>'}</td></tr>`; }).join('')}
      </tbody></table></div><p class="dim" style="font-size:12px;margin:6px 0 0">Combinaciones con al menos 5 unidades en cambios en 4 semanas, sobre la meta en el acumulado y en 2 o más semanas. «Evaluar enviar menos» = más del doble de la meta. La decisión es de Comercial.</p>`;
  }
  function pintar() {
    const v = $('#v-devdir'); if (!v) return;
    const cab = `<div class="bar"><h1 class="t">Devoluciones directas</h1>
      <span class="dim" style="font-size:13px;align-self:center">${esc(D.info)}</span>
      <div class="right" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <label class="fld" style="flex-direction:row;align-items:center;gap:6px">Meta <input type="number" step="0.1" min="0.1" data-dd="meta" value="${(meta() * 100).toFixed(1)}" style="width:70px"> %</label>
        <button type="button" class="btn" data-act="ddCargar">Volver a leer cierres</button>
        <button type="button" class="btn" data-act="ddExp">Exportar a Excel</button></div></div>`;
    if (D.cargando && !D.dias) { v.innerHTML = cab + '<div class="card empty"><b>Leyendo cierres…</b></div>'; return; }
    if (!D.dias) { v.innerHTML = cab + `<div class="card empty"><b>Sin datos</b>${esc(D.info || 'Abre esta pestaña para leer los cierres guardados.')}<div style="margin-top:10px"><button type="button" class="btn" data-act="ddCargar">Leer cierres</button></div></div>`; return; }
    const R = calcular(); D.R = R;
    if (!R) { v.innerHTML = cab + '<div class="card empty"><b>Sin devoluciones directas</b>Los cierres no traen líneas de Cambios de cadenas que entren en este análisis.</div>'; return; }
    const m = meta(), T = R.tot;
    const sel = (k, ops, todos) => `<select data-dd="${k}"><option value="*">${todos}</option>${ops.map((o) => `<option ${o === D[k] ? 'selected' : ''} value="${esc(o)}">${esc(k === 'ruta' ? o + ' ' + (R.B.rutasNom[o] || '') : o)}</option>`).join('')}</select>`;
    const delta = (a, b) => (a == null || b == null || !b ? '' : `<span style="color:${a > b ? 'var(--bad)' : 'var(--ok)'}">${a > b ? '▲' : '▼'} ${Math.abs((a / b - 1) * 100).toFixed(0)}%</span> vs 4 sem antes`);
    v.innerHTML = cab + `
      <div class="bar" style="gap:10px;flex-wrap:wrap">
        <label class="fld">Semana<select data-dd="sem">${R.B.sems.slice().reverse().map((s) => `<option ${s === D.sem ? 'selected' : ''} value="${s}">${esc(semTxt(s, R.B))}</option>`).join('')}</select></label>
        <label class="fld">Cadena${sel('cadena', R.opciones.cadena, 'Todas')}</label>
        <label class="fld">Ruta${sel('ruta', R.opciones.ruta, 'Todas')}</label>
        <label class="fld">Clave${sel('clave', R.opciones.clave, 'Todas')}</label>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="l">Cambios ${esc(semTxt(D.sem, R.B))}</div><div class="v">${n0(T.act.c)} u</div><div class="s">${q0(T.act.q)} · ${n0(T.act.n)} u normales</div></div>
        <div class="kpi"><div class="l">% de la semana</div><div class="v" style="color:${color(T.act.p)}">${pc(T.act.p)}</div><div class="s">meta ${pc(m)}</div></div>
        <div class="kpi"><div class="l">% últimas ${R.s4.length} semanas</div><div class="v" style="color:${color(T.s4.p)}">${pc(T.s4.p)}</div><div class="s">${T.p4 ? 'antes ' + pc(T.p4.p) + ' · ' : ''}${n0(T.s4.c)} de ${n0(T.s4.n)} u</div></div>
        <div class="kpi"><div class="l">Valor ${R.s4.length} semanas</div><div class="v">${q0(T.s4.q)}</div><div class="s">${T.p4 ? delta(T.s4.q, T.p4.q) : 'Monto Factura de los cambios'}</div></div>
        <div class="kpi"><div class="l">Clientes sobre la meta</div><div class="v">${R.clientesSobre}</div><div class="s">de ${R.g.cliente.filter((x) => x.s4.n > 0).length} con despacho en ${R.s4.length} sem</div></div>
        <div class="kpi"><div class="l">Alertas para Comercial</div><div class="v" style="color:${R.alertas.length ? 'var(--bad)' : 'var(--ok)'}">${R.alertas.length}</div><div class="s">cliente + clave</div></div>
      </div>
      <div class="card"><div class="hd"><h3>Tendencia · ${R.s8.length} semanas</h3><span class="note">Barras = Q en cambios · línea = % de devolución · rojo = meta</span></div><canvas id="ddChart" style="width:100%;display:block"></canvas></div>
      <div class="seg" role="tablist" style="margin:16px 0 10px">${[['cadena', 'Por cadena'], ['cliente', 'Por cliente'], ['clave', 'Por clave'], ['ruta', 'Por ruta'], ['alertas', 'Alertas (' + R.alertas.length + ')']].map(([k, l]) => `<button type="button" data-act="ddVista" data-v="${k}" class="${D.vista === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="card">${D.vista === 'alertas' ? tablaAlertas(R) : tabla(R, D.vista)}</div>`;
    grafica(R);
    publicar(R);
  }
  /* Tarjeta del Centro de Control */
  function publicar(R) {
    try {
      if (D.cadena !== '*' || D.ruta !== '*' || D.clave !== '*') return;
      const msg = { v: 1, app: 'rutas-devdir', actualizado: new Date().toISOString(), datos: { semana: D.sem, pct: R.tot.act.p, pct4: R.tot.s4.p, q4: R.tot.s4.q, cambios: R.tot.act.c, meta: meta(), alertas: R.alertas.length } };
      lsSet('cc.insight.devdir', msg);
    } catch (_) {}
  }
  async function exportar() {
    const R = D.R; if (!R) return;
    const fila = (tit, a) => [tit, a.act.c, a.act.n ? +(a.act.c / a.act.n * 100).toFixed(2) : '', a.s4.c, a.s4.n, a.s4.p == null ? '' : +(a.s4.p * 100).toFixed(2), +a.s4.q.toFixed(2)];
    const hdr = (t) => [[t, 'Cambios sem', '% sem', 'Cambios 4 sem', 'Normal 4 sem', '% 4 sem', 'Q 4 sem']];
    const hojas = [
      { nombre: 'Por cadena', aoa: hdr('Cadena').concat(R.g.cadena.map((a) => fila(a.k, a))) },
      { nombre: 'Por cliente', aoa: [['Cliente', 'Nombre', 'Cadena', 'Ruta', 'Cambios sem', '% sem', 'Cambios 4 sem', 'Normal 4 sem', '% 4 sem', 'Q 4 sem']].concat(R.g.cliente.filter((a) => a.s4.c || a.act.c).map((a) => [a.k, a.l[0].nombre, a.l[0].cadena, [...new Set(a.l.map((f) => f.ruta))].join(', ')].concat(fila('', a).slice(1)))) },
      { nombre: 'Por clave', aoa: hdr('Clave').concat(R.g.clave.filter((a) => a.s4.c || a.act.c).map((a) => fila(a.k, a))) },
      { nombre: 'Por ruta', aoa: hdr('Ruta').concat(R.g.ruta.filter((a) => a.s4.c || a.act.c).map((a) => fila(a.k + ' ' + (R.B.rutasNom[a.k] || ''), a))) },
      { nombre: 'Alertas', aoa: [['Cliente', 'Nombre', 'Cadena', 'Ruta', 'Clave', 'Normal 4 sem', 'Cambios 4 sem', '% 4 sem', 'Semanas sobre meta', 'Q 4 sem', 'Sugerencia']].concat(R.alertas.map((a) => { const f = a.l[0]; return [f.cliente, f.nombre, f.cadena, f.ruta, f.clave, a.s4.n, a.s4.c, +(a.s4.p * 100).toFixed(2), a.sobre + ' de ' + R.s4.length, +a.s4.q.toFixed(2), a.s4.p > meta() * 2 ? 'Evaluar enviar menos' : 'Revisar con Comercial']; })) },
    ];
    await H.exportar('Devoluciones directas', 'Devoluciones directas Sem ' + D.sem + '.xlsx', hojas, [['Meta', pc(meta())], ['Cadena', D.cadena === '*' ? 'Todas' : D.cadena], ['Ruta', D.ruta === '*' ? 'Todas' : D.ruta], ['Clave', D.clave === '*' ? 'Todas' : D.clave]]);
  }

  window.DevDir = {
    iniciar(h) { H = h; },
    abrir() { if (!D.dias && !D.cargando) cargar(false); else pintar(); },
    pintar,
    clic(a, v) {
      if (a === 'ddCargar') { cargar(true); return true; }
      if (a === 'ddVista') { D.vista = v; pintar(); return true; }
      if (a === 'ddExp') { exportar(); return true; }
      return false;
    },
    cambio(t) {
      const k = t.dataset.dd;
      if (k === 'meta') { const x = parseFloat(String(t.value).replace(',', '.')); if (x > 0) lsSet('rutas.devMeta', x); }
      else if (k === 'sem') D.sem = +t.value;
      else D[k] = t.value;
      pintar();
    },
    _semana: semana,
  };
})();
