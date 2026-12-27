// Guarda en el celular y sincroniza con la planilla. Sin internet, los cambios esperan su turno.
{
  const KEY = 'gastos_viaje_v1';
  const EMPTY = { token: '', user: '', gastos: {}, config: null, queue: [] };
  let S = { ...EMPTY };
  try { S = { ...EMPTY, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) {}
  const listeners = [];
  let busy = null, problem = '';

  const persist = () => localStorage.setItem(KEY, JSON.stringify(S));
  const notify = () => { listeners.forEach(f => f()); status(); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  function status() {
    const el = document.getElementById('sync-status');
    if (!el) return;
    const n = S.queue.length, wait = n ? ` · ${n} sin subir` : '';
    el.textContent = !navigator.onLine ? 'Sin internet' + wait : busy ? 'Sincronizando…' : problem ? problem + wait : n ? `${n} sin subir` : 'Al día';
    el.className = 'text-xs font-medium truncate ' + (!navigator.onLine || problem || n ? 'text-amber-700' : 'text-emerald-700');
  }

  async function call(body) {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 40000);
    try {
      // text/plain evita un permiso previo del navegador que Apps Script no contesta.
      const r = await fetch(window.DIRECCION_PLANILLA, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), signal: stop.signal });
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  function apply(op) {
    if (op.tipo === 'ajustes') S.config = { ...S.config, ...op.datos };
    else if (op.tipo === 'borrar') delete S.gastos[op.id];
    else S.gastos[op.id] = op.datos;
  }

  async function sync() {
    if (busy) return busy;
    if (!S.token || !navigator.onLine) { status(); return; }
    let again = false;
    busy = (async () => {
      const token = S.token, sent = S.queue.slice(0, 200);
      try {
        const r = await call({ accion: 'sincronizar', token, cambios: sent });
        if (S.token !== token) return;
        if (!r.ok) {
          problem = r.error === 'sesion' ? 'Volvé a entrar' : 'No se pudo sincronizar';
          if (r.error === 'sesion') { S.token = ''; persist(); login(); }
          return;
        }
        problem = '';
        const done = new Set(sent.map(o => o.op));
        S.queue = S.queue.filter(o => !done.has(o.op));
        S.gastos = Object.fromEntries(r.gastos.map(g => [g.id, g]));
        S.config = r.ajustes;
        S.queue.forEach(apply);
        persist();
        again = S.queue.length > 0;
      } catch (e) { problem = 'No se pudo conectar'; }
    })();
    status();
    await busy;
    busy = null;
    notify();
    if (again) sync();
  }

  function change(op) {
    const before = JSON.stringify(S);
    S.queue.push({ ...op, op: uid(), mod: Date.now() });
    apply(op);
    try { persist(); } catch (e) { S = JSON.parse(before); throw e; }
    notify();
    sync();
  }

  const listen = f => { listeners.push(f); f(); };
  window.DATOS = {
    get user() { return S.user; },
    collection: () => ({ onSnapshot: cb => listen(() => cb({ docs: Object.entries(S.gastos).map(([id, d]) => ({ id, data: () => d })) })) }),
    doc: path => {
      const [col, id] = path.split('/');
      return {
        onSnapshot: cb => listen(() => cb({ exists: !!S.config, data: () => S.config })),
        set: async d => {
          if (col !== 'config') return change({ tipo: 'guardar', id, datos: d });
          // Solo viaja lo que cambió, así no se pisa lo que tocó el otro.
          const diff = Object.fromEntries(Object.entries(d).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(S.config?.[k])));
          if (['ars', 'eur', 'gbp'].some(k => k in diff)) diff.fxFecha = '';
          if (Object.keys(diff).length) change({ tipo: 'ajustes', datos: diff });
        },
        delete: async () => change({ tipo: 'borrar', id })
      };
    },
    sync,
    start: () => { status(); if (S.token) sync(); else login(); },
    logout: async () => {
      if (S.queue.length) return false;
      const token = S.token;
      S = { ...EMPTY, gastos: {}, queue: [] };
      persist(); notify(); login();
      call({ accion: 'salir', token }).catch(() => {});
      return true;
    }
  };

  // ---------- Ingreso ----------
  const $ = id => document.getElementById(id);
  function login() {
    $('login').classList.remove('hidden');
    const ready = /^https:\/\/script\.google\.com\/.+\/exec$/.test(window.DIRECCION_PLANILLA || '') || location.hostname === 'localhost';
    $('login-error').textContent = ready ? '' : 'Falta pegar la dirección de la planilla en config.js.';
    $('login-btn').disabled = !ready;
    const r = document.querySelector(`input[name="login-user"][value="${S.user === 'fer' ? 'fer' : 'seba'}"]`);
    if (r) r.checked = true;
  }
  const ERR = {
    clave: 'La clave no coincide. Probá de nuevo.', espera: 'Demasiados intentos. Esperá 15 minutos.',
    sin_clave: 'Falta elegir la clave en el menú de la planilla.', servidor: 'La planilla dio un error. Revisá el paso 1 del menú.'
  };
  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const usuario = document.querySelector('input[name="login-user"]:checked').value;
    $('login-btn').disabled = true; $('login-error').textContent = 'Entrando…';
    try {
      const r = await call({ accion: 'entrar', usuario, clave: $('login-pass').value });
      if (!r.ok) $('login-error').textContent = ERR[r.error] || 'No se pudo entrar.';
      else {
        S.token = r.token; S.user = r.usuario; persist(); problem = '';
        $('login-pass').value = ''; $('login-error').textContent = ''; $('login').classList.add('hidden');
        await sync();
      }
    } catch (err) { $('login-error').textContent = 'No se pudo conectar. Revisá internet y la dirección de la planilla.'; }
    $('login-btn').disabled = false;
  });

  addEventListener('online', () => { status(); sync(); });
  addEventListener('offline', status);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
  setInterval(() => { if (!document.hidden) sync(); }, 60000);
}
