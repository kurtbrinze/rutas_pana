/* Temporada en Resumen Rutas.

   Lee el pedido de temporada de la app Temporadas del Centro (window.RZTemp, /tema/rz-temporadas.js)
   y, el día de carga, avisa por vendedor qué tiene que llevar. Si hay crudos cargados, compara lo
   que el sistema le despachó a cada tienda contra lo programado.

   - El vendedor del Excel de la cadena es el mismo de aquí, pero escrito a su modo ("Cristian",
     "Lalo"): se casa solo con la ruta por nombre y se puede corregir; la corrección se guarda.
   - Las tiendas se casan por nombre (el crudo no trae número de tienda de la cadena).
   - La fecha del crudo es la de entrega: la carga PM de hoy trae la fecha de mañana. */
(function () {
  'use strict';
  const MAPA = 'rutas.tempMapa';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const n0 = (v) => Math.round(v || 0).toLocaleString('en-US');
  const lee = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
  const pon = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

  /* Distancia de edición corta, para "Denis"/"Dennis", "Cristian"/"Christians". */
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m || !n) return m || n;
    let p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
    return p[n];
  }
  function puntaje(vend, nombre) {
    const A = norm(vend).split(' ').filter((w) => w.length > 2), B = norm(nombre).split(' ').filter((w) => w.length > 2);
    if (!A.length || !B.length) return 0;
    let s = 0;
    A.forEach((a) => {
      let best = 0;
      B.forEach((b) => {
        if (a === b) best = Math.max(best, 1);
        else if (b.includes(a) || a.includes(b)) best = Math.max(best, 0.85);   // Lalo ⊂ Eulalio
        else if (Math.min(a.length, b.length) >= 4 && lev(a, b) <= 2) best = Math.max(best, 0.8);
      });
      s += best;
    });
    return s / A.length;
  }
  /** Ruta del sistema para un vendedor del Excel: la corrección guardada o la de nombre más parecido. */
  function rutaDe(vend, cfg, lineas) {
    const m = lee(MAPA, {}), k = norm(vend);
    if (m[k] != null) return m[k] || null;
    const cands = {};
    (cfg.rutas || []).forEach((r) => { cands[r.ruta] = [r.nombreSistema, r.nombreImagen].filter(Boolean).join(' '); });
    (lineas || []).forEach((l) => { if (l.rutaNombre && !(cands[l.ruta] || '').includes(l.rutaNombre)) cands[l.ruta] = (cands[l.ruta] || '') + ' ' + l.rutaNombre; });
    let best = null, bs = 0;
    Object.entries(cands).forEach(([r, nm]) => { const s = puntaje(vend, nm); if (s > bs) { bs = s; best = r; } });
    return bs >= 0.75 ? best : null;
  }
  const nombreRuta = (r, cfg) => { const x = (cfg.rutas || []).find((y) => String(y.ruta) === String(r)); return x ? (x.nombreImagen || x.nombreSistema || '') : ''; };

  /* Clave del pedido contra el código del crudo: MG4 = MG4 / MG4D (en domo), por alias de Rendimientos. */
  function mismaClave(cl, cod) {
    const a = String(cl).toUpperCase(), b = String(cod).toUpperCase();
    if (a === b || b === a + 'D' || b.replace(/D$/, '') === a) return true;
    const R = window.RZRend; if (!R) return false;
    const fa = R.fila(a), fb = R.fila(b) || R.fila(b.replace(/D$/, ''));
    return !!(fa && fb && fa === fb);
  }

  /** Comparación de una ruta (vendedor) contra el crudo. */
  function comparar(g, t, ruta, lineas) {
    const claves = t.claves || [];
    const entregas = [...new Set(g.lineas.map((l) => l.entrega))];
    const cr = (lineas || []).filter((l) => String(l.ruta) === String(ruta) && entregas.includes(l.fecha) && l.tipo !== 'Cambios' && claves.some((c) => mismaClave(c, l.codigo)));
    // Tiendas del crudo agrupadas por nombre.
    const tc = {}; cr.forEach((l) => { const k = l.clienteNombre; const x = tc[k] || (tc[k] = { nombre: k, q: {}, usada: false }); const c = claves.find((cc) => mismaClave(cc, l.codigo)); x.q[c] = (x.q[c] || 0) + (l.cantidad || 0); });
    const crT = Object.values(tc);
    const tiendas = g.lineas.map((l) => {
      let best = null, bs = 0;
      crT.forEach((x) => { const s = window.RZTemp.parecido(l.suc, x.nombre, t.cadena); if (s > bs) { bs = s; best = x; } });
      if (best && bs >= 0.6) best.usada = true; else best = null;
      return { suc: l.suc, prog: l.q || {}, crudo: best ? best.q : null, crudoNombre: best ? best.nombre : '' };
    });
    const sinProg = crT.filter((x) => !x.usada);
    const tot = { prog: {}, crudo: {} };
    tiendas.forEach((x) => claves.forEach((c) => { tot.prog[c] = (tot.prog[c] || 0) + (+x.prog[c] || 0); if (x.crudo) tot.crudo[c] = (tot.crudo[c] || 0) + (+x.crudo[c] || 0); }));
    sinProg.forEach((x) => claves.forEach((c) => { tot.crudo[c] = (tot.crudo[c] || 0) + (+x.q[c] || 0); }));
    return { tiendas, sinProg, tot, hayCrudo: cr.length > 0 };
  }

  /** Tarjeta para la vista Resumen. dia: el día de carga (el del corte de los crudos o hoy). */
  function html(dia, cfg, est) {
    const T = window.RZTemp; if (!T) return '';
    const cargas = T.cargasDia(dia);
    if (!cargas.length) return '';
    const lineas = est ? est.lineas : null;
    const rutasSis = (cfg.rutas || []).map((r) => r.ruta);
    return cargas.map((c) => {
      const claves = c.claves || [];
      /* Solo se comparan las claves de temporada (las de programa propio, p. ej. MG4D/MGND): las demás
         también van en el pedido normal de la tienda y el crudo las trae juntas. */
      const tt = T.porId(c.id), prs = T.programadasPlanta ? T.programadasPlanta() : (tt.programadas || []), compara = new Set(prs.length ? prs.filter((x) => claves.includes(x)) : claves);
      const bloques = c.rutas.map((g) => {
        const ruta = rutaDe(g.ruta, cfg, lineas);
        const cmp = ruta && lineas ? comparar(g, T.porId(c.id), ruta, lineas) : null;
        const sel = `<select data-tmapa="${esc(g.ruta)}" title="Ruta del sistema de este vendedor"><option value="">— sin ruta —</option>${rutasSis.map((r) => `<option value="${esc(r)}"${String(r) === String(ruta) ? ' selected' : ''}>${esc(r)} ${esc(nombreRuta(r, cfg))}</option>`).join('')}</select>`;
        const celda = (c2) => {
          const p = g.q[c2] || 0;
          if (!lineas || !compara.has(c2)) return `<td class="n">${p ? n0(p) : ''}</td>`;
          if (!cmp || !cmp.hayCrudo) return `<td class="n">${p ? n0(p) : ''}</td><td class="n dim">—</td><td class="n"></td>`;
          const k = cmp.tot.crudo[c2] || 0, d = k - p;
          return `<td class="n">${p ? n0(p) : ''}</td><td class="n">${k ? n0(k) : ''}</td><td class="n" style="color:${d === 0 ? 'var(--g,#4ADE80)' : d < 0 ? 'var(--rz-crit,#F87171)' : 'var(--warn,#FBBF24)'}">${p || k ? (d === 0 ? '✓' : (d > 0 ? '+' : '') + n0(d)) : ''}</td>`;
        };
        const det = cmp && cmp.hayCrudo ? `<details style="margin-top:6px"><summary class="dim" style="cursor:pointer;font-size:12px">Por tienda</summary>
          <table class="t" style="margin-top:6px"><thead><tr><th>Tienda (pedido)</th><th>En el crudo</th>${[...compara].map((k) => `<th class="n">${esc(k)} prog.</th><th class="n">crudo</th>`).join('')}</tr></thead><tbody>
          ${cmp.tiendas.map((x) => `<tr><td>${esc(x.suc)}</td><td class="${x.crudo ? '' : 'dim'}">${x.crudo ? esc(x.crudoNombre) : 'no aparece'}</td>${[...compara].map((k) => { const p = +x.prog[k] || 0, q = x.crudo ? (+x.crudo[k] || 0) : 0; return `<td class="n">${p ? n0(p) : ''}</td><td class="n" style="${p !== q ? 'color:var(--rz-crit,#F87171)' : ''}">${q ? n0(q) : (p ? '0' : '')}</td>`; }).join('')}</tr>`).join('')}
          ${cmp.sinProg.filter((x) => [...compara].some((k) => x.q[k])).map((x) => `<tr><td class="dim">— no programada —</td><td>${esc(x.nombre)}</td>${[...compara].map((k) => `<td class="n"></td><td class="n" style="color:var(--warn,#FBBF24)">${x.q[k] ? n0(x.q[k]) : ''}</td>`).join('')}</tr>`).join('')}
          </tbody></table></details>` : '';
        const estado = !ruta ? '<span style="color:var(--warn,#FBBF24);font-size:12px;font-weight:600">elige su ruta</span>'
          : !lineas ? '' : !cmp.hayCrudo ? '<span class="dim" style="font-size:12px">todavía no está en el crudo</span>'
          : ([...compara].every((k) => (cmp.tot.crudo[k] || 0) === (g.q[k] || 0)) ? '<span style="color:var(--g,#4ADE80);font-size:12px;font-weight:600">cuadra con lo programado</span>' : '<span style="color:var(--rz-crit,#F87171);font-size:12px;font-weight:600">no cuadra</span>');
        return `<tr><td><b>${esc(g.ruta)}</b>${g.ruta === c.rutaCedi ? ' <span class="dim">(CEDI de la cadena)</span>' : ''}<div style="margin-top:4px">${sel}</div></td><td class="n">${g.lineas.length}</td>${claves.map(celda).join('')}<td>${estado}${det}</td></tr>`;
      }).join('');
      const conCrudo = !!lineas;
      const cab = claves.map((k) => conCrudo && compara.has(k) ? `<th class="n">${esc(k)}</th><th class="n">crudo</th><th class="n">dif.</th>` : `<th class="n">${esc(k)}</th>`).join('');
      const tot = {}; c.rutas.forEach((g) => claves.forEach((k) => { tot[k] = (tot[k] || 0) + (g.q[k] || 0); }));
      return `<div class="card pad stack" id="tempRutas" style="border-color:rgba(251,191,36,.45)">
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:baseline"><h2 style="color:var(--warn,#FBBF24)">❄ Temporada · carga de hoy</h2><b>${esc(c.nombre)}</b>
          <span class="dim" style="font-size:12px;margin-left:auto">${c.rutas.length} vendedores · ${claves.map((k) => esc(k) + ' ' + n0(tot[k])).join(' · ')}</span></div>
        <div style="overflow:auto"><table class="t"><thead><tr><th>Vendedor · ruta</th><th class="n">Tiendas</th>${cab}<th>${conCrudo ? 'Contra el crudo' : ''}</th></tr></thead><tbody>${bloques}</tbody></table></div>
        <p class="dim" style="margin:0;font-size:12px">${conCrudo ? 'Crudo: lo que el sistema trae para esa ruta con fecha de entrega del pedido (MG4D cuenta como MG4). Se comparan solo ' + esc([...compara].join(', ')) + ': las demás claves van junto con el pedido normal. Tiendas casadas por nombre.' : 'Carga los crudos AM/PM para comparar contra lo programado.'} El pedido sale de Centro de Control › Temporadas.</p>
      </div>`;
    }).join('');
  }

  document.addEventListener('change', (e) => {
    const s = e.target.closest && e.target.closest('[data-tmapa]'); if (!s) return;
    const m = lee(MAPA, {}); m[norm(s.dataset.tmapa)] = s.value; pon(MAPA, m);
    try { window.dispatchEvent(new CustomEvent('rz-temp-cambio')); } catch (_) {}
  });

  window.TempRutas = { html, rutaDe, comparar, puntaje, mismaClave };
})();
