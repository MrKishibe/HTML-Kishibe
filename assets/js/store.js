(() => {
    'use strict';

    const CFG = window.KISHIBE_CFG || {};
    const CATALOGO = new Map((CFG.productos || []).map(p => [Number(p.id), p]));
    const STORAGE_KEY = 'kishibe_cart_v2';
    const TIPOS_CUSTOM = ['steam_saldo', 'steam_juego', 'zinli_monto'];
    const MAX_JUEGOS = 10;

    const $ = id => document.getElementById(id);
    const round2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    // Formato español: $1,00 (dos decimales con coma; nunca 1,000)
    const usd = n => '$' + round2(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const bs = n => 'Bs ' + round2(Number(n) || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const normCuenta = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
    const randSuffix = () => Math.random().toString(36).slice(2, 8);
    const uid = () => 'c' + Date.now().toString(36) + '_' + randSuffix();
    const uidConPrefijo = prefijo => String(prefijo || 'item') + '_' + Date.now() + '_' + randSuffix();

    function basePath() {
        const b = String(CFG.baseUrl || '').trim();
        if (!b) return '';
        return b.endsWith('/') ? b.slice(0, -1) : b;
    }
    function apiUrl(ruta) {
        const limpia = String(ruta || '').replace(/^\/+/, '');
        const b = basePath();
        return b ? b + '/' + limpia : limpia;
    }
    function paginaUrl(ruta) {
        return apiUrl(ruta);
    }

    /** Acepta 1,50 o 1.50 y devuelve número con máximo 2 decimales, o NaN. */
    function parseMontoValor(raw) {
        if (typeof raw === 'number') {
            if (!Number.isFinite(raw)) return NaN;
            return (Math.abs(round2(raw) - raw) < 1e-9) ? round2(raw) : NaN;
        }
        let txt = String(raw ?? '').trim().replace(/\s/g, '').replace(',', '.');
        if (txt === '') return NaN;
        if (/^\d+\.$/.test(txt)) txt = txt.slice(0, -1);
        if (!/^\d+(\.\d{1,2})?$/.test(txt)) return NaN;
        const n = round2(parseFloat(txt));
        return Number.isFinite(n) ? n : NaN;
    }

    /** Sanitiza texto a formato con coma decimal y máximo dos decimales (1,00 / 12,50). */
    function formatearMontoInput(raw) {
        let txt = String(raw ?? '').trim().replace(/\s/g, '');
        if (txt === '') return '';
        if (/^\d{1,3}(\.\d{3})+$/.test(txt)) txt = txt.replace(/\./g, '');
        txt = txt.replace(/\./g, ',');
        const partes = txt.split(',');
        const ent = partes[0].replace(/\D/g, '') || '0';
        if (partes.length === 1) return ent + ',00';
        const dec = partes.slice(1).join('').replace(/\D/g, '').slice(0, 2);
        return ent + ',' + dec.padEnd(2, '0');
    }

    /** Limita mientras se escribe a un separador decimal y máximo 2 dígitos. */
    function sanitizarMontoInput(input) {
        if (!input) return;
        let txt = String(input.value || '').replace(/[^\d,.]/g, '');
        if (/^\d{1,3}(\.\d{3})+$/.test(txt)) {
            txt = txt.replace(/\./g, '') + ',00';
        } else {
            const firstSep = txt.search(/[,.]/);
            if (firstSep !== -1) {
                const ent = txt.slice(0, firstSep).replace(/[,.]/g, '');
                const dec = txt.slice(firstSep + 1).replace(/[,.]/g, '').slice(0, 2);
                txt = ent + ',' + dec;
            }
        }
        input.value = txt;
    }

    function cookieGet(key) {
        try {
            const m = String(document.cookie || '').match(new RegExp('(?:^|; )' + key.replace(/([.$?*|{}()[\]\\/+^])/g, '\\$1') + '=([^;]*)'));
            return m ? decodeURIComponent(m[1]) : null;
        } catch (_) { return null; }
    }
    function cookieSet(key, value) {
        try {
            document.cookie = key + '=' + encodeURIComponent(value) + '; path=/; max-age=2592000; SameSite=Lax';
            return true;
        } catch (_) { return false; }
    }
    function cookieDelete(key) {
        try { document.cookie = key + '=; path=/; max-age=0; SameSite=Lax'; } catch (_) {}
    }
    function storageGet(key) {
        try { const v = localStorage.getItem(key); if (v) return v; } catch (_) {}
        try { const v2 = sessionStorage.getItem(key); if (v2) return v2; } catch (_) {}
        const cv = cookieGet(key);
        return cv ? cv : null;
    }
    function storageSet(key, value) {
        let ok = false;
        try { localStorage.setItem(key, value); ok = true; } catch (_) {}
        try { sessionStorage.setItem(key, value); ok = true; } catch (_) {}
        // Una cookie truncada (>4KB) corrompería el JSON al leer desde otra pestaña/origen.
        if (String(value).length < 3500) {
            if (cookieSet(key, value)) ok = true;
        } else {
            cookieDelete(key);
            if (ok) return true;
        }
        return ok;
    }

    function primerTexto(...vals) {
        for (const v of vals) {
            if (v !== undefined && v !== null && typeof v !== 'object') {
                const s = String(v).trim();
                if (s !== '') return s;
            }
        }
        return '';
    }

    function leerMeta(i) {
        const raw = i && (i.meta_json !== undefined && i.meta_json !== null ? i.meta_json : i.meta);
        if (typeof raw === 'string' && raw.trim() !== '') {
            try { const d = JSON.parse(raw); return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {}; } catch (_) { return {}; }
        }
        return (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    }

    function normalizarAgregado(val) {
        if (val === true || val === 1) return 'si';
        if (val === false || val === 0) return 'no';
        if (val === undefined || val === null) return '';
        const s = String(val).trim().toLowerCase();
        if (['si', 'sí', '1', 'true'].includes(s)) return 'si';
        if (['no', '0', 'false'].includes(s)) return 'no';
        return '';
    }

    function inferirTipoCustom(i, meta) {
        const t = String(i.tipo || '').trim();
        if (TIPOS_CUSTOM.includes(t)) return t;
        const mt = String(meta.tipo || '').trim();
        if (TIPOS_CUSTOM.includes(mt)) return mt;

        const pidRaw = (i.producto_id !== undefined && i.producto_id !== null && i.producto_id !== '') ? i.producto_id : i.id;
        const tienePid = pidRaw !== undefined && pidRaw !== null && pidRaw !== '' && Number(pidRaw) > 0;
        if (tienePid) return null;

        const slug = String(i.categoria_slug || meta.categoria_slug || '').trim().toLowerCase();
        const juegoRaw = primerTexto(i.juego, i.nombre_juego, meta.juego, meta.nombre_juego);
        if (slug === 'zinli' || mt === 'zinli') return 'zinli_monto';
        if (slug === 'steam' || mt === 'steam') return juegoRaw !== '' ? 'steam_juego' : 'steam_saldo';

        const nombre = primerTexto(i.nombre_item, i.nombre);
        if (nombre) {
            if (/juego\s+steam|steam\s+juego/i.test(nombre)) return 'steam_juego';
            if (/steam\s+saldo/i.test(nombre)) return 'steam_saldo';
            if (/zinli/i.test(nombre)) return 'zinli_monto';
        }
        return null;
    }

    function crearItemCustom(datos) {
        const tipo = TIPOS_CUSTOM.includes(datos.tipo) ? datos.tipo : 'steam_saldo';
        const monto = round2(Number(datos.monto_usd || 0));
        const usuario = primerTexto(datos.usuario_steam, datos.steam_usuario).slice(0, 120);
        const correo = primerTexto(datos.correo_zinli).slice(0, 160);
        const agregadoStr = normalizarAgregado(datos.agregado !== undefined ? datos.agregado : datos.steam_agregado);
        const agregadoBool = agregadoStr === 'si';
        const juego = primerTexto(datos.juego, datos.nombre_juego).slice(0, 120);
        const itemUid = primerTexto(datos.uid, datos.key) || uidConPrefijo(tipo === 'steam_juego' ? 'steam_game' : tipo);

        let nombreItem, metaCanon, cuentaDest, slug, catNombre, imagen;
        if (tipo === 'steam_juego') {
            nombreItem = ('Juego Steam: ' + juego).slice(0, 120);
            metaCanon = { tipo: 'steam_juego', juego, usuario_steam: usuario, agregado: agregadoBool };
            cuentaDest = normCuenta(usuario || datos.cuenta_destino);
            slug = 'steam'; catNombre = 'Steam'; imagen = 'assets/img/Steam logo.webp';
        } else if (tipo === 'steam_saldo') {
            nombreItem = 'Steam Saldo ' + usd(monto);
            metaCanon = { tipo: 'steam_saldo', usuario_steam: usuario, agregado: agregadoBool, monto_usd: monto };
            cuentaDest = normCuenta(usuario || datos.cuenta_destino);
            slug = 'steam'; catNombre = 'Steam'; imagen = 'assets/img/Steam logo.webp';
        } else {
            nombreItem = 'Zinli Saldo ' + usd(monto);
            metaCanon = { tipo: 'zinli_monto', correo_zinli: correo, monto_usd: monto };
            cuentaDest = normCuenta(correo || datos.cuenta_destino);
            slug = 'zinli'; catNombre = 'Zinli'; imagen = 'assets/img/zinli logo.jpg';
        }

        return {
            uid: itemUid,
            key: itemUid,
            tipo,
            producto_id: null,
            monto_usd: monto,
            precio_unitario_usd: monto,
            cantidad: 1,
            nombre_item: nombreItem,
            nombre: nombreItem,
            categoria_slug: slug,
            categoria: catNombre,
            categoria_nombre: catNombre,
            imagen,
            juego: tipo === 'steam_juego' ? juego : '',
            nombre_juego: tipo === 'steam_juego' ? juego : '',
            usuario_steam: usuario,
            steam_usuario: usuario,
            agregado: agregadoBool,
            steam_agregado: agregadoStr,
            correo_zinli: correo,
            cuenta_destino: cuentaDest,
            meta_json: metaCanon,
            meta: metaCanon
        };
    }

    function normalizarItem(i) {
        if (!i || typeof i !== 'object' || Array.isArray(i)) return null;
        const meta = leerMeta(i);
        const tipoCustom = inferirTipoCustom(i, meta);

        if (tipoCustom) {
            // Buscar el monto en todas las claves posibles (incluye meta_json y strings con coma).
            const candidatosMonto = [
                i.precio_unitario_usd, i.monto_usd, i.monto, i.precio,
                meta.precio_unitario_usd, meta.monto_usd
            ];
            let monto = NaN;
            for (const c of candidatosMonto) {
                if (c === undefined || c === null || c === '') continue;
                const n = parseMontoValor(c);
                if (Number.isFinite(n) && n > 0) { monto = n; break; }
            }
            if (!Number.isFinite(monto) || monto <= 0) {
                // Ítem con nombre pero sin precio reconocible: conservar monto en 0 en vez de vaciar el carrito.
                const alt = Number(String(candidatosMonto.find(v => v !== undefined && v !== null) ?? 0).replace(',', '.'));
                monto = Number.isFinite(alt) && alt > 0 ? round2(alt) : 0;
            }

            let juego = primerTexto(i.juego, i.nombre_juego, meta.juego, meta.nombre_juego).slice(0, 120);
            if (!juego && tipoCustom === 'steam_juego') {
                const nm = primerTexto(i.nombre_item, i.nombre).replace(/^(?:juego\s+steam|steam\s+juego)\s*:\s*/i, '');
                juego = nm.slice(0, 120);
            }
            const usuario = primerTexto(i.usuario_steam, i.steam_usuario, meta.usuario_steam, meta.steam_usuario, i.persona).slice(0, 120);
            const correo = primerTexto(
                i.correo_zinli, meta.correo_zinli, meta.cuenta_zinli, i.cuenta_zinli,
                tipoCustom === 'zinli_monto' ? i.cuenta_destino : ''
            ).slice(0, 160);
            const agRaw = i.agregado !== undefined ? i.agregado
                : (i.steam_agregado !== undefined ? i.steam_agregado
                : (meta.agregado !== undefined ? meta.agregado : meta.steam_agregado));
            const agStr = normalizarAgregado(agRaw);

            return crearItemCustom({
                uid: primerTexto(i.uid, i.key) || uidConPrefijo(tipoCustom === 'steam_juego' ? 'steam_game' : tipoCustom),
                tipo: tipoCustom,
                monto_usd: monto,
                juego,
                usuario_steam: usuario,
                agregado: agStr !== '' ? (agStr === 'si') : undefined,
                correo_zinli: correo
            });
        }

        const id = Number((i.producto_id !== undefined && i.producto_id !== null && i.producto_id !== '') ? i.producto_id : (i.id || 0));
        if (!Number.isFinite(id) || id <= 0) return null;
        const p = CATALOGO.get(id);
        const cantidad = Math.min(99, Math.max(1, Math.floor(Number(i.cantidad || 1))));
        const itemUid = primerTexto(i.uid, i.key) || uid();
        const precioSnap = p ? Number(p.precio) : round2(Number(i.precio_unitario_usd ?? i.precio ?? 0) || 0);
        const nombreSnap = primerTexto(p ? p.nombre : '', i.nombre_item, i.nombre, 'Producto #' + id);
        const slugSnap = primerTexto(p ? p.categoria_slug : '', i.categoria_slug, 'otros');
        const catSnap = primerTexto(p ? p.categoria_nombre : '', i.categoria_nombre, i.categoria, slugSnap);
        const imgSnap = primerTexto(p ? p.imagen : '', i.imagen, 'assets/img/default.svg');
        const steamUsuario = primerTexto(i.usuario_steam, i.steam_usuario).slice(0, 120);
        const steamAg = normalizarAgregado(i.agregado !== undefined && slugSnap === 'steam' ? i.agregado : (i.steam_agregado ?? i.agregado));

        return {
            uid: itemUid,
            key: itemUid,
            tipo: 'producto',
            id,
            producto_id: id,
            cantidad,
            nombre_item: nombreSnap,
            nombre: nombreSnap,
            precio_unitario_usd: precioSnap,
            categoria_slug: slugSnap,
            categoria: catSnap,
            categoria_nombre: catSnap,
            imagen: imgSnap,
            aplica_comision: p ? !!p.aplica_comision : (i.aplica_comision !== false && Number(i.aplica_comision ?? 1) !== 0),
            cuenta_destino: String(i.cuenta_destino || '').slice(0, 120),
            usuario_steam: steamUsuario,
            steam_usuario: steamUsuario,
            steam_agregado: steamAg
        };
    }

    function cargarCarrito() {
        let guardado;
        try {
            const raw = storageGet(STORAGE_KEY);
            guardado = raw ? JSON.parse(raw) : [];
        } catch (_) { return []; }
        const lista = Array.isArray(guardado) ? guardado : (Array.isArray(guardado?.items) ? guardado.items : []);
        const usados = new Set();
        const resultado = [];
        for (const entrada of lista) {
            let norm = null;
            try { norm = normalizarItem(entrada); } catch (_) { norm = null; }
            if (!norm) continue;
            // Asegurar uid único por línea sin perder ni fusionar ítems personalizados distintos.
            while (!norm.uid || usados.has(norm.uid)) {
                norm.uid = uidConPrefijo(norm.tipo === 'producto' ? 'prod' : norm.tipo);
            }
            norm.key = norm.uid;
            usados.add(norm.uid);
            resultado.push(norm);
        }
        return resultado;
    }

    let cart = cargarCarrito();
    let activeCoupon = null;
    let modalProductId = null;
    let modalQty = 1;

    function guardarCarrito() {
        const ok = storageSet(STORAGE_KEY, JSON.stringify(cart));
        if (!ok) {
            console.error('No se pudo guardar carrito en storage');
            alert('No se pudo guardar el carrito en el navegador. Revisa el almacenamiento/localStorage.');
        }
    }

    function getSteamFields(contexto = 'auto') {
        let ctx = contexto;
        if (ctx === 'auto') {
            const modalAbierto = $('addModal') && $('addModal').classList.contains('open');
            ctx = (modalProductId !== null && modalAbierto) ? 'modal' : 'saldo';
        }
        let uEl, aEl;
        if (ctx === 'modal') {
            uEl = $('modalSteamUsuario');
            aEl = $('modalSteamAgregado');
        } else if (ctx === 'juegos') {
            uEl = $('juegosSteamUsuario') || $('steamUsuario');
            aEl = $('juegosSteamAgregado') || $('steamAgregado');
        } else {
            uEl = $('steamUsuario');
            aEl = $('steamAgregado');
        }
        const u = (uEl?.value || '').trim();
        const a = (aEl?.value || '').trim().toLowerCase();
        return {
            steam_usuario: u,
            steam_agregado: a,
            usuario_steam: u,
            agregado: a === 'si'
        };
    }

    function requireSteamFields(contexto = 'auto') {
        let ctx = contexto;
        if (ctx === 'auto') {
            const modalAbierto = $('addModal') && $('addModal').classList.contains('open');
            ctx = (modalProductId !== null && modalAbierto) ? 'modal' : 'saldo';
        }
        const s = getSteamFields(ctx);
        const uElId = ctx === 'modal' ? 'modalSteamUsuario' : (ctx === 'juegos' ? 'juegosSteamUsuario' : 'steamUsuario');
        const aElId = ctx === 'modal' ? 'modalSteamAgregado' : (ctx === 'juegos' ? 'juegosSteamAgregado' : 'steamAgregado');
        const foco = el => { if (el) { el.focus(); if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } };

        if (!s.steam_usuario) {
            alert('Falta el nombre de usuario de Steam. Complétalo antes de agregar.');
            foco($(uElId));
            return null;
        }
        if (s.steam_agregado !== 'si' && s.steam_agregado !== 'no') {
            alert('Falta indicar si Kishibe te tiene agregado en Steam (Sí/No).');
            foco($(aElId));
            return null;
        }
        return s;
    }

    function toast(msg) {
        let t = document.getElementById('kToast');
        if (!t && document.createElement) {
            try {
                t = document.createElement('div');
                t.id = 'kToast';
                t.style.cssText = 'position:fixed;right:18px;bottom:18px;background:#1f1530;color:#f5f3f7;border:1px solid #5b2b72;padding:12px 16px;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.35);z-index:9999;font:500 .85rem Inter,sans-serif;opacity:0;transform:translateY(8px);transition:.2s;max-width:340px;';
                if (document.body) document.body.appendChild(t);
            } catch (_) { return; }
        }
        if (!t) return;
        t.textContent = msg;
        t.style.opacity = '1';
        t.style.transform = 'translateY(0)';
        clearTimeout(t._timer);
        t._timer = setTimeout(() => { t.style.opacity = '0'; t.style.transform = 'translateY(8px)'; }, 2400);
    }

    function setMensaje(id, texto, tipo) {
        const el = $(id);
        if (!el) return;
        el.textContent = texto || '';
        el.className = 'svc-msg' + (tipo === 'ok' ? ' ok' : (tipo === 'err' ? ' err' : ''));
        el.style.display = texto ? 'block' : 'none';
    }

    /* ---------------- Catálogo: modal de cantidad ---------------- */
    function openAddModal(productoId) {
        const p = CATALOGO.get(Number(productoId));
        if (!p) return;
        if (p.stock !== null && p.stock <= 0) { alert('Este producto está agotado.'); return; }
        modalProductId = p.id;
        modalQty = 1;
        const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
        if ($('addImg')) { $('addImg').src = p.imagen || 'assets/img/default.svg'; $('addImg').alt = p.nombre; }
        setTxt('addCat', p.categoria_nombre || '');
        setTxt('addName', p.nombre || '');
        setTxt('addPrice', usd(p.precio));
        setTxt('addPriceBs', '~ ' + bs(p.precio * (CFG.tasa || 0)));
        setTxt('addDesc', p.descripcion || (p.aplica_comision ? 'Entrega digital. La comisión se agrupa por plataforma/cuenta.' : 'Producto físico, sin comisión de recarga.'));
        setTxt('addStockNote', p.stock === null ? '' : ('Stock disponible: ' + p.stock));
        if ($('addCuenta')) $('addCuenta').value = '';
        const isSteam = p.categoria_slug === 'steam';
        if ($('addCuentaWrap')) $('addCuentaWrap').style.display = isSteam ? 'none' : (p.aplica_comision ? 'block' : 'none');
        if ($('addSteamWrap')) $('addSteamWrap').style.display = isSteam ? 'block' : 'none';
        setTxt('addCommissionNote', p.aplica_comision
            ? ('Comisión digital: se calcula al confirmar (' + (CFG.comPct || 0) + '% + ' + usd(CFG.comFija || 0) + ') agrupada por categoría+cuenta.')
            : 'Producto físico: precio directo, sin comisión.');
        syncModalTotal();
        const m = $('addModal');
        if (m) { m.classList.add('open'); m.setAttribute('aria-hidden', 'false'); }
    }
    function closeAddModal() {
        const m = $('addModal'); if (!m) return;
        m.classList.remove('open'); m.setAttribute('aria-hidden', 'true');
        modalProductId = null; modalQty = 1;
    }
    function syncModalTotal() {
        const p = CATALOGO.get(Number(modalProductId));
        if (!p) return;
        const max = (p.stock !== null) ? p.stock : 99;
        modalQty = Math.max(1, Math.min(max, modalQty));
        const qEl = $('qtyNum'); if (qEl) qEl.textContent = String(modalQty);
        const tEl = $('addTotal'); if (tEl) tEl.textContent = usd(p.precio * modalQty);
    }
    function confirmAddModal() {
        const p = CATALOGO.get(Number(modalProductId));
        if (!p) return;
        let cuenta = '';
        let steam = { steam_usuario: '', steam_agregado: '', usuario_steam: '' };
        if (p.categoria_slug === 'steam') {
            const s = requireSteamFields('modal'); if (!s) return;
            steam = { steam_usuario: s.steam_usuario, steam_agregado: s.steam_agregado, usuario_steam: s.steam_usuario };
            cuenta = normCuenta(s.steam_usuario);
            if ($('steamUsuario') && !$('steamUsuario').value.trim()) $('steamUsuario').value = s.steam_usuario;
        } else if (p.aplica_comision) {
            cuenta = normCuenta(($('addCuenta')?.value || '').trim());
        }
        const qty = Math.max(1, Math.min((p.stock !== null ? p.stock : 99), modalQty));
        const existing = cart.find(i => i.tipo === 'producto' && Number(i.id || i.producto_id) === Number(p.id)
            && normCuenta(i.cuenta_destino) === cuenta
            && (p.categoria_slug !== 'steam' || (i.steam_usuario === steam.steam_usuario && i.steam_agregado === steam.steam_agregado)));
        if (existing) {
            const nueva = existing.cantidad + qty;
            if (p.stock !== null && nueva > p.stock) { alert('Solo hay ' + p.stock + ' unidad(es) disponible(s) en total para este producto.'); return; }
            existing.cantidad = nueva;
        } else {
            const itemUid = uid();
            cart.push({
                uid: itemUid, key: itemUid, tipo: 'producto', id: p.id, producto_id: p.id, cantidad: qty,
                cuenta_destino: cuenta, nombre_item: p.nombre, nombre: p.nombre,
                precio_unitario_usd: Number(p.precio), categoria_slug: p.categoria_slug,
                categoria: p.categoria_nombre, categoria_nombre: p.categoria_nombre,
                imagen: p.imagen || 'assets/img/default.svg', aplica_comision: !!p.aplica_comision,
                ...steam
            });
        }
        guardarCarrito(); renderCart(); closeAddModal(); toast('Producto agregado al carrito');
    }
    function addToCart(productoId, qty) {
        if (typeof qty === 'number') {
            const p = CATALOGO.get(Number(productoId)); if (!p) return;
            modalProductId = p.id; modalQty = Math.max(1, Math.floor(qty)); confirmAddModal(); return;
        }
        openAddModal(productoId);
    }

    /* ---------------- Vista personalizada: Steam y Zinli ---------------- */
    function addSteamMonto(monto) {
        const m = round2(typeof monto === 'string' ? parseMontoValor(monto) : Number(monto));
        if (!(m >= 5 && m <= 1000) || Math.abs(m % 5) > 0.001) {
            alert('Steam Saldo: ingresa un monto múltiplo de 5 entre ' + usd(5) + ' y ' + usd(1000) + '.');
            return false;
        }
        const s = requireSteamFields('saldo');
        if (!s) return false;

        const itemUid = uidConPrefijo('steam_saldo');
        const item = crearItemCustom({
            uid: itemUid,
            tipo: 'steam_saldo',
            monto_usd: m,
            usuario_steam: s.steam_usuario,
            agregado: s.steam_agregado === 'si'
        });
        // Siempre push: jamás sobrescribir ítems existentes del carrito.
        cart.push(item);
        guardarCarrito();
        renderCart();
        actualizarResumenSteam('saldo');
        toast('Steam ' + usd(m) + ' agregado al carrito');
        return true;
    }

    function addSteamPersonalizado() {
        const raw = ($('steamSaldoMonto')?.value || '').trim();
        const m = parseMontoValor(raw);
        if (!raw || !Number.isFinite(m)) {
            setMensaje('steamSaldoMsg', 'Ingresa un monto válido para Steam (múltiplo de 5 entre $5 y $1.000).', 'err');
            alert('Ingresa un monto válido para Steam (múltiplo de 5).');
            return false;
        }
        const ok = addSteamMonto(m);
        if (ok) {
            if ($('steamSaldoMonto')) $('steamSaldoMonto').value = '';
            marcarBotonesRapidos('steam', null);
            setMensaje('steamSaldoMsg', '✓ Saldo Steam de ' + usd(m) + ' agregado al carrito.', 'ok');
            actualizarResumenSteam('saldo');
        }
        return ok;
    }

    const esCorreoValido = correo => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(correo || '').trim());

    function obtenerCorreoZinliInput() {
        const el = $('zinliCorreo') || $('zinliCuenta');
        return (el?.value || '').trim();
    }

    function addZinliMonto(monto) {
        const m = round2(typeof monto === 'string' ? parseMontoValor(monto) : Number(monto));
        if (!(m >= 1 && m <= 1000)) {
            alert('Zinli: el monto debe estar entre ' + usd(1) + ' y ' + usd(1000) + ' (máximo dos decimales).');
            return false;
        }
        const correo = obtenerCorreoZinliInput();
        if (!esCorreoValido(correo)) {
            setMensaje('zinliMsg', 'Ingresa un correo electrónico válido de Zinli (ej: nombre@correo.com).', 'err');
            alert('Ingresa un correo electrónico válido de Zinli.');
            const el = $('zinliCorreo') || $('zinliCuenta');
            if (el) el.focus();
            return false;
        }
        const itemUid = uidConPrefijo('zinli_monto');
        const item = crearItemCustom({ uid: itemUid, tipo: 'zinli_monto', monto_usd: m, correo_zinli: correo });
        cart.push(item);
        guardarCarrito();
        renderCart();
        actualizarResumenZinli();
        toast('Zinli ' + usd(m) + ' agregado al carrito');
        return true;
    }

    function addZinliPersonalizado() {
        const m = parseMontoValor($('zinliMontoPersonalizado')?.value || '');
        if (!Number.isFinite(m)) {
            setMensaje('zinliMsg', 'Ingresa un monto válido (ej. 10,00 o 25,50). Entre $1 y $1.000, máximo dos decimales.', 'err');
            alert('Ingresa un monto válido (ej. 1,00 o 12,50). Máximo dos decimales.');
            return false;
        }
        const ok = addZinliMonto(m);
        if (ok) {
            if ($('zinliMontoPersonalizado')) $('zinliMontoPersonalizado').value = '';
            marcarBotonesRapidos('zinli', null);
            setMensaje('zinliMsg', '✓ Saldo Zinli de ' + usd(m) + ' agregado al carrito.', 'ok');
            actualizarResumenZinli();
        }
        return ok;
    }

    function contarFilasJuego() {
        const cont = $('gameRows');
        return cont ? cont.querySelectorAll('.game-row').length : 0;
    }

    function juegosEnCarrito() {
        return cart.filter(i => i.tipo === 'steam_juego').length;
    }

    function renumerarFilasJuego() {
        const cont = $('gameRows');
        if (!cont) return;
        Array.from(cont.querySelectorAll('.game-row')).forEach((row, idx) => {
            const idxEl = row.querySelector('.game-row-index');
            if (idxEl) idxEl.textContent = '#' + (idx + 1);
        });
    }

    function updateCounters() {
        const n = contarFilasJuego();
        const jEl = $('cntJuegos');
        if (jEl) jEl.textContent = 'Juegos: ' + n + ' / ' + MAX_JUEGOS;
        const pEl = $('cntPersonas');
        if (pEl) pEl.style.display = 'none';
        const lleno = n >= MAX_JUEGOS;
        const btn = $('btnAgregarJuego') || $('btn-agregar-juego');
        if (btn) {
            btn.disabled = lleno;
            btn.classList.toggle('is-disabled', lleno);
            btn.setAttribute('aria-disabled', lleno ? 'true' : 'false');
            btn.title = lleno ? 'Máximo 10 juegos por selección' : 'Agregar otra fila de juego';
        }
        document.querySelectorAll('[data-btn-add-game]').forEach(b => { b.disabled = lleno; b.classList.toggle('is-disabled', lleno); });
        const limNote = $('juegosLimitNote');
        if (limNote) {
            limNote.textContent = lleno
                ? 'Alcanzaste el máximo de 10 juegos por selección. Elimina uno para cambiarlo o agrega al carrito.'
                : 'Puedes añadir hasta ' + MAX_JUEGOS + ' juegos en esta selección (quedan ' + (MAX_JUEGOS - n) + ').';
        }
    }

    function agregarFilaJuego() {
        const cont = $('gameRows');
        if (!cont) return false;
        if (cont.querySelectorAll('.game-row').length >= MAX_JUEGOS) {
            updateCounters();
            setMensaje('juegosSteamMsg', 'Límite alcanzado: máximo ' + MAX_JUEGOS + ' juegos por selección.', 'err');
            return false;
        }
        const div = document.createElement('div');
        div.className = 'game-row';
        div.innerHTML =
            '<div class="game-row-index" aria-hidden="true">#1</div>' +
            '<div class="game-field-nombre"><label class="lbl">Nombre del juego <span class="req">*</span></label><input class="game-nombre input" type="text" maxlength="120" placeholder="Ej: Elden Ring" required></div>' +
            '<div class="game-field-precio"><label class="lbl">Precio USD <span class="req">*</span></label><input class="game-precio input" type="text" inputmode="decimal" placeholder="Ej: 29,99" required></div>' +
            '<button type="button" class="row-del" title="Eliminar juego" aria-label="Eliminar juego" onclick="Kishibe.quitarFilaJuego(this)">✕</button>';
        cont.appendChild(div);

        const precioInput = div.querySelector('.game-precio');
        const nombreInput = div.querySelector('.game-nombre');
        if (precioInput) {
            precioInput.addEventListener('input', () => { sanitizarMontoInput(precioInput); precioInput.classList.remove('input-error'); actualizarResumenSteam('juegos'); });
            precioInput.addEventListener('blur', () => {
                if (String(precioInput.value).trim() !== '') precioInput.value = formatearMontoInput(precioInput.value);
                actualizarResumenSteam('juegos');
            });
        }
        if (nombreInput) {
            nombreInput.addEventListener('input', () => { nombreInput.classList.remove('input-error'); actualizarResumenSteam('juegos'); });
        }
        renumerarFilasJuego();
        updateCounters();
        actualizarResumenSteam('juegos');
        return true;
    }

    function quitarFilaJuego(btn) {
        const row = btn && typeof btn.closest === 'function' ? btn.closest('.game-row') : null;
        if (row) row.remove();
        renumerarFilasJuego();
        updateCounters();
        actualizarResumenSteam('juegos');
    }

    function irAJuegos() {
        cambiarPestanaSteam('juegos');
        const box = $('panelJuegosSteam') || $('juegosSteam');
        if (box && typeof box.scrollIntoView === 'function') box.scrollIntoView({ behavior: 'smooth', block: 'start' });
        setTimeout(() => {
            const first = $('gameRows')?.querySelector('.game-nombre');
            if (first) first.focus();
        }, 250);
    }

    function cambiarPestanaSteam(tab) {
        const t = (String(tab || '').toLowerCase().includes('juego')) ? 'juegos' : 'saldo';
        const pSaldo = $('panelSaldoSteam');
        const pJuegos = $('panelJuegosSteam');
        if (pSaldo) { pSaldo.style.display = t === 'saldo' ? '' : 'none'; pSaldo.classList.toggle('active', t === 'saldo'); }
        if (pJuegos) { pJuegos.style.display = t === 'juegos' ? '' : 'none'; pJuegos.classList.toggle('active', t === 'juegos'); }
        document.querySelectorAll('[data-steam-tab]').forEach(btn => {
            const activo = btn.getAttribute('data-steam-tab') === t;
            btn.classList.toggle('active', activo);
            btn.setAttribute('aria-selected', activo ? 'true' : 'false');
        });
        if (t === 'juegos' && contarFilasJuego() === 0) {
            agregarFilaJuego();
        } else {
            actualizarResumenSteam(t);
        }
        return t;
    }

    function marcarBotonesRapidos(tipo, montoSeleccionado) {
        const cont = (tipo === 'zinli' ? $('zinliQuickAmts') : $('steamQuickAmts')) || document;
        cont.querySelectorAll('.quick-amt[data-monto]').forEach(btn => {
            const bm = Number(btn.getAttribute('data-monto'));
            btn.classList.toggle('active', montoSeleccionado !== null && Number.isFinite(montoSeleccionado) && Math.abs(bm - montoSeleccionado) < 0.001);
        });
    }

    function seleccionarMontoRapido(tipo, monto) {
        const m = round2(Number(monto));
        if (!Number.isFinite(m) || m <= 0) return false;
        const t = String(tipo || '').toLowerCase();
        if (t === 'zinli') {
            const input = $('zinliMontoPersonalizado');
            if (input) input.value = formatearMontoInput(String(m));
            marcarBotonesRapidos('zinli', m);
            setMensaje('zinliMsg', '', '');
            actualizarResumenZinli();
        } else {
            const input = $('steamSaldoMonto');
            if (input) input.value = formatearMontoInput(String(m));
            marcarBotonesRapidos('steam', m);
            setMensaje('steamSaldoMsg', '', '');
            actualizarResumenSteam('saldo');
        }
        return true;
    }

    function cargarJuegosSteam() {
        const cont = $('gameRows');
        if (!cont) return false;
        // Usuario y "ya agregado" se leen UNA sola vez para toda la selección.
        const s = requireSteamFields('juegos');
        if (!s) return false;

        const filas = Array.from(cont.querySelectorAll('.game-row'));
        if (!filas.length) {
            setMensaje('juegosSteamMsg', 'Agrega al menos un juego con el botón "+ Agregar otro juego".', 'err');
            alert('Agrega al menos un juego.');
            return false;
        }
        if (filas.length > MAX_JUEGOS) {
            setMensaje('juegosSteamMsg', 'Máximo ' + MAX_JUEGOS + ' juegos por selección.', 'err');
            alert('Máximo ' + MAX_JUEGOS + ' juegos por selección.');
            return false;
        }

        const yaEnCarrito = juegosEnCarrito();
        if (yaEnCarrito + filas.length > MAX_JUEGOS) {
            const disponibles = Math.max(0, MAX_JUEGOS - yaEnCarrito);
            const msg = 'Tu carrito ya tiene ' + yaEnCarrito + ' juego(s) de Steam. El pedido admite máximo ' + MAX_JUEGOS + ' juegos en total' + (disponibles > 0 ? (' (puedes agregar ' + disponibles + ' más).') : '. Ve al carrito para finalizar.');
            setMensaje('juegosSteamMsg', msg, 'err');
            alert(msg);
            return false;
        }

        const nuevos = [];
        for (let i = 0; i < filas.length; i++) {
            const f = filas[i];
            const nombreEl = f.querySelector('.game-nombre');
            const precioEl = f.querySelector('.game-precio');
            const nombre = (nombreEl?.value || '').trim().replace(/[\r\n\t]+/g, ' ').slice(0, 120);
            const precio = parseMontoValor(precioEl?.value || '');

            if (!nombre) {
                setMensaje('juegosSteamMsg', 'El juego #' + (i + 1) + ' necesita un nombre (obligatorio).', 'err');
                if (nombreEl) { nombreEl.classList.add('input-error'); nombreEl.focus(); }
                alert('Escribe el nombre del juego en la fila #' + (i + 1) + '.');
                return false;
            }
            if (!Number.isFinite(precio) || precio <= 0 || precio > 1000) {
                setMensaje('juegosSteamMsg', 'El juego #' + (i + 1) + ' ("' + nombre + '") necesita un precio USD válido mayor a $0,00 y máximo $1.000 (ej: 29,99).', 'err');
                if (precioEl) { precioEl.classList.add('input-error'); precioEl.focus(); }
                alert('El precio del juego #' + (i + 1) + ' debe ser mayor a 0 (ej: 29,99).');
                return false;
            }

            // uid único por fila e ítem: steam_game_${i}_${timestamp}_...
            const itemUid = 'steam_game_' + i + '_' + Date.now() + '_' + randSuffix();
            nuevos.push(crearItemCustom({
                uid: itemUid,
                tipo: 'steam_juego',
                monto_usd: precio,
                juego: nombre,
                usuario_steam: s.steam_usuario,
                agregado: s.steam_agregado === 'si'
            }));
        }

        // Siempre push individual para no tocar ningún otro ítem del carrito.
        nuevos.forEach(n => cart.push(n));
        guardarCarrito();
        renderCart();

        cont.innerHTML = '';
        agregarFilaJuego();
        setMensaje('juegosSteamMsg', '✓ ' + nuevos.length + ' juego(s) de Steam agregado(s) al carrito para el usuario "' + s.steam_usuario + '". Ve al carrito para finalizar tu compra.', 'ok');
        toast(nuevos.length + ' juego(s) de Steam agregado(s) al carrito');
        return true;
    }

    // Compatibilidad con llamadas genéricas addCustom
    function addCustom(kind) {
        if (kind === 'zinli') return addZinliPersonalizado();
        if (kind === 'steam_saldo') return addSteamPersonalizado();
        if (kind === 'steam_juego') return cargarJuegosSteam();
        return false;
    }

    function cambiarCantidad(key, delta) {
        const item = cart.find(i => i.key === key || i.uid === key);
        if (!item) return;
        if (item.tipo !== 'producto') { if (delta < 0) removeFromCart(key); return; }
        const p = CATALOGO.get(Number(item.id || item.producto_id));
        const nueva = item.cantidad + delta;
        if (nueva <= 0) { removeFromCart(key); return; }
        if (p && p.stock !== null && nueva > p.stock) { alert('Stock máximo disponible: ' + p.stock); return; }
        item.cantidad = Math.min(99, nueva);
        guardarCarrito(); renderCart();
    }
    function removeFromCart(key) { cart = cart.filter(i => i.key !== key && i.uid !== key); guardarCarrito(); renderCart(); }

    function lineasDetalladas() {
        const out = [];
        for (const item of cart) {
            if (item.tipo === 'producto') {
                const id = Number(item.id || item.producto_id || 0);
                const p = CATALOGO.get(id);
                // Nunca saltar (continue) un producto: usar snapshot guardado si ya no está en CATALOGO.
                const cantidad = Math.min(99, Math.max(1, Math.floor(Number(item.cantidad || 1))));
                const precio = round2(Number(p ? p.precio : (item.precio_unitario_usd ?? item.precio ?? 0)) || 0);
                const subtotal = round2(precio * cantidad);
                const slug = String(p ? p.categoria_slug : (item.categoria_slug || 'otros'));
                const nombre = String(p ? p.nombre : (item.nombre_item || item.nombre || ('Producto #' + id)));
                out.push({
                    key: item.key || item.uid,
                    uid: item.uid || item.key,
                    tipo: 'producto',
                    id: id || null,
                    producto_id: id || null,
                    nombre_item: nombre,
                    nombre,
                    cantidad,
                    precio,
                    precio_unitario_usd: precio,
                    subtotal,
                    imagen: (p && p.imagen) || item.imagen || 'assets/img/default.svg',
                    categoria: String(p ? p.categoria_nombre : (item.categoria || item.categoria_nombre || slug)),
                    categoria_slug: slug,
                    aplica: p ? !!p.aplica_comision : (item.aplica_comision !== false),
                    cuenta_destino: item.cuenta_destino || (slug === 'steam' ? normCuenta(item.usuario_steam || item.steam_usuario) : ''),
                    steam_usuario: item.usuario_steam || item.steam_usuario || '',
                    usuario_steam: item.usuario_steam || item.steam_usuario || '',
                    steam_agregado: item.steam_agregado || '',
                    agregado: item.steam_agregado === 'si',
                    correo_zinli: '',
                    juego: ''
                });
            } else if (TIPOS_CUSTOM.includes(item.tipo)) {
                const precio = round2(Number(item.precio_unitario_usd ?? item.monto_usd ?? 0) || 0);
                const cantidad = Math.max(1, Math.floor(Number(item.cantidad || 1)));
                const subtotal = round2(precio * cantidad);
                const usuario = String(item.usuario_steam || item.steam_usuario || '').trim();
                const correo = String(item.correo_zinli || '').trim();
                const agStr = item.steam_agregado || (item.agregado ? 'si' : 'no');
                const agBool = typeof item.agregado === 'boolean' ? item.agregado : (agStr === 'si');
                const juego = String(item.juego || item.nombre_juego || '').trim();
                const slug = item.tipo === 'zinli_monto' ? 'zinli' : 'steam';
                let nombre = String(item.nombre_item || '').trim();
                if (!nombre) {
                    if (item.tipo === 'steam_juego') nombre = 'Juego Steam: ' + juego;
                    else if (item.tipo === 'steam_saldo') nombre = 'Steam Saldo ' + usd(precio);
                    else nombre = 'Zinli Saldo ' + usd(precio);
                }
                out.push({
                    key: item.key || item.uid,
                    uid: item.uid || item.key,
                    tipo: item.tipo,
                    id: null,
                    producto_id: null,
                    nombre_item: nombre,
                    nombre,
                    cantidad,
                    precio,
                    precio_unitario_usd: precio,
                    subtotal,
                    imagen: item.imagen || (slug === 'steam' ? 'assets/img/Steam logo.webp' : 'assets/img/zinli logo.jpg'),
                    categoria: slug === 'zinli' ? 'Zinli' : 'Steam',
                    categoria_slug: slug,
                    aplica: true,
                    cuenta_destino: slug === 'zinli' ? normCuenta(correo || item.cuenta_destino) : normCuenta(usuario || item.cuenta_destino),
                    steam_usuario: usuario,
                    usuario_steam: usuario,
                    steam_agregado: slug === 'steam' ? agStr : '',
                    agregado: agBool,
                    correo_zinli: correo,
                    juego
                });
            }
        }
        return out;
    }

    function agruparPorCategoriaCuenta(lineas) {
        const grupos = new Map();
        for (const ln of lineas) {
            const cuenta = normCuenta(ln.cuenta_destino || '');
            const key = ln.categoria_slug + '|' + cuenta;
            if (!grupos.has(key)) grupos.set(key, { key, categoria: ln.categoria, slug: ln.categoria_slug, cuenta, aplica: ln.aplica, subtotal: 0, comision: 0, total: 0, items: [] });
            const g = grupos.get(key); g.items.push(ln); g.subtotal = round2(g.subtotal + ln.subtotal);
        }
        for (const g of grupos.values()) {
            g.comision = g.aplica ? round2((g.subtotal * ((CFG.comPct || 0) / 100)) + (CFG.comFija || 0)) : 0;
            g.total = round2(g.subtotal + g.comision);
        }
        return Array.from(grupos.values());
    }

    function calcularTotales() {
        const grupos = agruparPorCategoriaCuenta(lineasDetalladas());
        const subtotalBase = round2(grupos.reduce((s, g) => s + g.subtotal, 0));
        const totalComision = round2(grupos.reduce((s, g) => s + g.comision, 0));
        const sinDescuento = round2(subtotalBase + totalComision);
        let descuento = 0;
        if (activeCoupon) {
            descuento = activeCoupon.tipo === 'porcentaje' ? round2(sinDescuento * (activeCoupon.valor / 100)) : round2(activeCoupon.valor);
            descuento = Math.min(Math.max(descuento, 0), sinDescuento);
        }
        const totalUsd = round2(Math.max(0, sinDescuento - descuento));
        return { grupos, subtotalBase, totalComision, descuento, totalUsd, totalBs: round2(totalUsd * (CFG.tasa || 0)) };
    }

    function renderCart() {
        const lineas = lineasDetalladas();
        const t = calcularTotales();
        const countEl = $('cartCount');
        if (countEl) countEl.textContent = String(lineas.reduce((s, l) => s + (l.cantidad || 1), 0));
        const cont = $('cartGroups');

        if (cont) {
            if (!lineas.length) {
                cont.innerHTML = '<div class="cart-page-empty" style="padding:28px 10px;text-align:center;color:#b9afc8;">'
                    + '<div style="font-size:2rem;margin-bottom:8px;">🛒</div>'
                    + '<div style="color:#f5f3f7;font-weight:700;margin-bottom:6px;">Tu carrito está vacío</div>'
                    + '<div style="font-size:.82rem;">Agrega saldo, juegos o productos para ver el total.</div>'
                    + '<a class="btn btn-outline btn-sm" href="' + esc(paginaUrl('index.php')) + '" style="margin-top:12px;display:inline-flex;">Ir al catálogo</a></div>';
            } else {
                cont.innerHTML = t.grupos.map(g => {
                    const cuentaLabel = g.cuenta ? `<span style="color:#c4b5d0"> · Cuenta: ${esc(g.cuenta)}</span>` : '';
                    const itemsHtml = g.items.map(ln => {
                        const prod = (ln.tipo === 'producto') ? CATALOGO.get(Number(ln.id || ln.producto_id)) : null;
                        let img = (prod && prod.imagen) || ln.imagen || 'assets/img/default.svg';
                        if (img.includes('steam.svg')) img = 'assets/img/Steam logo.webp';
                        if (img.includes('zinli.svg')) img = 'assets/img/zinli logo.jpg';
                        const extra = [];
                        if (ln.tipo === 'steam_juego') {
                            if (ln.juego) extra.push('Juego: <strong style="color:#e9e4f2;">' + esc(ln.juego) + '</strong>');
                            if (ln.usuario_steam) extra.push('Usuario Steam: <strong style="color:#e9e4f2;">' + esc(ln.usuario_steam) + '</strong>');
                            extra.push('Agregado a Kishibe: <strong style="color:' + (ln.agregado ? '#86efac' : '#fbbf24') + ';">' + (ln.agregado ? 'Sí' : 'No') + '</strong>');
                        } else if (ln.tipo === 'steam_saldo') {
                            if (ln.usuario_steam) extra.push('Usuario Steam: <strong style="color:#e9e4f2;">' + esc(ln.usuario_steam) + '</strong>');
                            extra.push('Agregado a Kishibe: <strong style="color:' + (ln.agregado ? '#86efac' : '#fbbf24') + ';">' + (ln.agregado ? 'Sí' : 'No') + '</strong>');
                        } else if (ln.tipo === 'zinli_monto') {
                            const cz = ln.correo_zinli || ln.cuenta_destino;
                            if (cz) extra.push('Correo Zinli: <strong style="color:#e9e4f2;">' + esc(cz) + '</strong>');
                        } else {
                            if (ln.usuario_steam) extra.push('Usuario Steam: ' + esc(ln.usuario_steam));
                            if (ln.steam_agregado) extra.push('Agregado: ' + (ln.steam_agregado === 'si' ? 'Sí' : 'No'));
                            if (!ln.usuario_steam && ln.cuenta_destino) extra.push('Cuenta destino: ' + esc(ln.cuenta_destino));
                        }
                        const extraHtml = extra.length ? `<div class="cart-line-meta" style="margin-top:5px;color:#cbd5e1;line-height:1.5;">${extra.join(' · ')}</div>` : '';
                        const esProducto = ln.tipo === 'producto';
                        const keyAttr = esc(ln.key);
                        return `
                        <div class="cart-line" style="align-items:flex-start;gap:12px;">
                            <img src="${esc(img)}" alt="${esc(ln.nombre)}" style="width:58px;height:58px;object-fit:contain;border-radius:12px;border:1px solid rgba(255,255,255,.08);background:#0f0b16;flex-shrink:0;padding:4px;">
                            <div style="min-width:0;flex:1;">
                                <div class="cart-line-name">${esc(ln.nombre)} — ${usd(ln.precio)}</div>
                                <div class="cart-line-meta">Cantidad: ${ln.cantidad} · ${ln.cantidad} x ${usd(ln.precio_unitario_usd)} = <strong style="color:#f5f3f7;">${usd(ln.subtotal)}</strong></div>
                                ${extraHtml}
                            </div>
                            <div class="qty">
                                ${esProducto ? `<button type="button" data-key="${keyAttr}" onclick="Kishibe.cambiarCantidad(this.dataset.key, -1)">-</button><span style="min-width:18px;text-align:center">${ln.cantidad}</span><button type="button" data-key="${keyAttr}" onclick="Kishibe.cambiarCantidad(this.dataset.key, 1)">+</button>` : `<span style="font-size:.75rem;color:#9e95b0">×${ln.cantidad}</span>`}
                                <button type="button" class="remove" title="Quitar" aria-label="Quitar" data-key="${keyAttr}" onclick="Kishibe.removeFromCart(this.dataset.key)">✕</button>
                            </div>
                        </div>`;
                    }).join('');
                    const comisionFoot = g.aplica
                        ? `<div style="display:flex;justify-content:space-between;gap:10px;padding:10px 12px;border-top:1px dashed rgba(255,255,255,.08);font-size:.76rem;color:#d8b4fe;"><span>Comisión del grupo (${CFG.comPct}% + ${usd(CFG.comFija)})</span><span>${usd(g.comision)}</span></div>`
                        : `<div style="display:flex;justify-content:space-between;gap:10px;padding:10px 12px;border-top:1px dashed rgba(255,255,255,.08);font-size:.76rem;color:#86efac;"><span>Comisión</span><span>Sin comisión</span></div>`;
                    return `<div class="group-card">
                        <div class="group-head"><span>${esc(g.categoria)}${cuentaLabel}</span><span>${usd(g.subtotal)}</span></div>
                        ${itemsHtml}
                        ${comisionFoot}
                    </div>`;
                }).join('');
            }
        }

        const set = (id, val) => { const el = $(id); if (el) el.textContent = val; };
        set('sumBase', usd(t.subtotalBase));
        set('sumComision', usd(t.totalComision));
        set('sumTotalUsd', usd(t.totalUsd));
        set('sumTotalBs', bs(t.totalBs));
        const discountRow = $('discountRow');
        if (discountRow) { if (t.descuento > 0) { discountRow.style.display = 'flex'; set('sumDescuento', '-' + usd(t.descuento)); } else { discountRow.style.display = 'none'; } }
        const submit = $('submitOrder');
        if (submit && !submit.dataset.procesando) submit.disabled = lineas.length === 0;
    }

    function toggleCart(open) {
        const o = $('cartOverlay'), d = $('cartDrawer'); if (!o || !d) return;
        o.classList.toggle('open', !!open); d.classList.toggle('open', !!open);
    }

    async function applyCoupon() {
        const code = ($('couponInput')?.value || '').trim();
        const msg = $('couponMsg');
        if (!code) { if (msg) { msg.textContent = 'Escribe un código de descuento.'; msg.style.color = '#f87171'; } return; }
        if (!CFG.autenticado) { if (msg) { msg.innerHTML = 'Debes <a href="' + esc(CFG.loginUrl || paginaUrl('inicio.php')) + '" style="color:#d946ef">iniciar sesión</a> para canjear cupones.'; msg.style.color = '#f87171'; } return; }
        if (msg) { msg.textContent = 'Validando cupón...'; msg.style.color = '#9e95b0'; }
        try {
            const res = await fetch(apiUrl('api/validar_cupon.php?codigo=' + encodeURIComponent(code)));
            const data = await res.json();
            if (data.requiere_login) { if (msg) { msg.innerHTML = esc(data.mensaje || 'Inicia sesión para canjear cupones.') + ' <a href="' + esc(CFG.loginUrl || paginaUrl('inicio.php')) + '" style="color:#d946ef">Iniciar sesión</a>'; msg.style.color = '#f87171'; } activeCoupon = null; }
            else if (data.valido) { activeCoupon = data.cupon; if (msg) { msg.textContent = data.mensaje; msg.style.color = '#4ade80'; } }
            else { activeCoupon = null; if (msg) { msg.textContent = data.mensaje || 'Cupón no válido.'; msg.style.color = '#f87171'; } }
        } catch (_) { activeCoupon = null; if (msg) { msg.textContent = 'No se pudo conectar para validar el cupón.'; msg.style.color = '#f87171'; } }
        renderCart();
    }
    function quitarCupon() { activeCoupon = null; if ($('couponInput')) $('couponInput').value = ''; if ($('couponMsg')) $('couponMsg').textContent = ''; renderCart(); }

    function filtrarCatalogo() {
        const term = (($('buscarProducto')?.value) || '').trim().toLowerCase();
        const cat = $('filtroCategoria') ? $('filtroCategoria').value : '';
        document.querySelectorAll('.card, .p-card, .amount-card-product').forEach(card => {
            const texto = (card.dataset.search || card.textContent || '').toLowerCase();
            card.style.display = ((cat === '' || card.dataset.categoria === cat) && (!term || texto.includes(term))) ? '' : 'none';
        });
    }

    let METODOS_CUENTAS = { BS: [], USD: [], USDT: [] };

    async function loadMetodosPago() {
        // Solo consulta en páginas con checkout (evita 404s innecesarios en catálogo/perfil).
        if (!$('cuentasPagoLista') && !$('boxPagoPagina')) return;
        try {
            const res = await fetch(apiUrl('api/metodos_pago.php'));
            const data = await res.json();
            if (data && data.ok && data.monedas) METODOS_CUENTAS = data.monedas;
        } catch (_) { /* fallback: se mantienen listas vacías */ }
        renderCuentasPago();
    }

    function getPagoEnPagina() {
        const r = document.querySelector('input[name="pagoEnPagina"]:checked');
        return r ? r.value === '1' : false;
    }

    function getMonedaPago() {
        const r = document.querySelector('input[name="monedaPago"]:checked');
        return r ? r.value : '';
    }

    function getCuentaSeleccionada() {
        const r = document.querySelector('input[name="cuentaPago"]:checked');
        if (!r) return null;
        const id = parseInt(r.value || '0', 10);
        const moneda = getMonedaPago();
        const lista = (METODOS_CUENTAS[moneda] || []);
        return lista.find(x => Number(x.id_cuenta) === id) || null;
    }

    function metodoPagoFromCuenta(cuenta) {
        if (!cuenta) return getMetodoPagoWhatsapp();
        const nombre = String(cuenta.nombre_metodo || '').trim();
        const moneda = String(cuenta.moneda || '').toUpperCase();
        if (nombre) return nombre + ' (' + moneda + ')';
        if (moneda === 'USDT') return 'Binance Pay (USDT)';
        if (moneda === 'USD') return 'Pago USD';
        return 'Pago Bs';
    }

    function getMetodoPagoWhatsapp() {
        const r = document.querySelector('input[name="metodoPago"]:checked');
        if (r) return r.value;
        const h = document.getElementById('metodoPagoWhatsapp');
        return h ? h.value : 'Pago Móvil (Bs.)';
    }

    function getMetodoPago() {
        if (typeof window.KishibeGetMetodoPago === 'function') return window.KishibeGetMetodoPago();
        if (getPagoEnPagina()) {
            const c = getCuentaSeleccionada();
            return metodoPagoFromCuenta(c);
        }
        return getMetodoPagoWhatsapp();
    }

    function renderCuentasPago() {
        const cont = $('cuentasPagoLista');
        const det = $('cuentaPagoDetalle');
        if (!cont) return;
        const moneda = getMonedaPago();
        if (!moneda) {
            cont.innerHTML = '<div class="muted-note" style="padding:8px 0;">Selecciona una moneda para ver los métodos de pago disponibles.</div>';
            if (det) { det.style.display = 'none'; det.innerHTML = ''; }
            return;
        }
        const lista = (METODOS_CUENTAS[moneda] || []);
        if (!lista.length) {
            cont.innerHTML = '<div class="muted-note" style="padding:8px 0;">No hay cuentas registradas para ' + esc(moneda) + '. Contacta por WhatsApp.</div>';
            if (det) { det.style.display = 'none'; det.innerHTML = ''; }
            return;
        }
        cont.innerHTML = lista.map((c, i) => {
            const titulo = esc((c.banco || 'Cuenta') + (c.codigo_banco ? ' (' + c.codigo_banco + ')' : ''));
            const sub = esc((c.nombre_metodo || '') + ' · ' + (c.tipo_cuenta || 'Cuenta'));
            return '<label class="pay-option">'
                + '<input type="radio" name="cuentaPago" value="' + Number(c.id_cuenta) + '" ' + (i === 0 ? 'checked' : '') + '>'
                + '<div><strong>' + titulo + '</strong><span>' + sub + '</span></div>'
                + '</label>';
        }).join('');
        cont.querySelectorAll('input[name="cuentaPago"]').forEach(r => r.addEventListener('change', renderCuentaPagoDetalle));
        renderCuentaPagoDetalle();
    }

    async function copiarTexto(texto, btn) {
        try {
            await navigator.clipboard.writeText(texto);
        } catch (_) {
            const t = document.createElement('textarea'); t.value = texto; document.body.appendChild(t); t.select(); document.execCommand('copy'); document.body.removeChild(t);
        }
        if (btn) { const old = btn.textContent; btn.textContent = 'Copiado'; btn.classList.add('copied'); setTimeout(() => { btn.textContent = old; btn.classList.remove('copied'); }, 1400); }
    }

    function renderCuentaPagoDetalle() {
        const det = $('cuentaPagoDetalle');
        if (!det) return;
        const c = getCuentaSeleccionada();
        if (!c) { det.style.display = 'none'; det.innerHTML = ''; return; }
        det.style.display = 'block';
        const rows = [
            ['Método', (c.nombre_metodo || '') + ' (' + (c.moneda || '') + ')', false],
            ['Banco/Entidad', (c.banco || '') + (c.codigo_banco ? ' (' + c.codigo_banco + ')' : ''), false],
            ['Titular', c.titular || '', false],
            ['Documento', c.documento_titular || '-', true],
            ['Cuenta/ID', c.identificador || '', true],
            ['Tipo', c.tipo_cuenta || '-', false]
        ];
        det.innerHTML = '<h4 style="margin:0 0 8px;font-size:.86rem;color:#f5f3f7;">Datos para pagar</h4>'
            + rows.map(r => {
                const val = String(r[1] || '');
                const canCopy = r[2] && val && val !== '-';
                const copyBtn = canCopy ? '<button type="button" class="copy-btn" data-copy="' + esc(val) + '">Copiar</button>' : '';
                return '<div class="copy-row"><span style="color:#9e95b0;">' + esc(r[0]) + '</span><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;"><strong style="color:#f5f3f7;text-align:right;word-break:break-all;">' + esc(val) + '</strong>' + copyBtn + '</div></div>';
            }).join('');
        det.querySelectorAll('[data-copy]').forEach(btn => {
            btn.addEventListener('click', () => copiarTexto(btn.getAttribute('data-copy') || '', btn));
        });
    }

    function syncPagoUI() {
        const onPage = getPagoEnPagina();
        const boxW = $('boxPagoWhatsapp');
        const boxP = $('boxPagoPagina');
        const btn = $('submitOrder');
        if (boxW) boxW.style.display = onPage ? 'none' : '';
        if (boxP) boxP.style.display = onPage ? '' : 'none';
        if (btn) btn.textContent = onPage ? 'Confirmar pago (enviar comprobante)' : 'Confirmar y enviar por WhatsApp';
        if (onPage) renderCuentasPago();
    }

    function buildPayload() {
        return cart.map(item => {
            if (item.tipo === 'producto') {
                return {
                    tipo: 'producto',
                    producto_id: Number(item.id || item.producto_id || 0),
                    cantidad: item.cantidad,
                    cuenta_destino: item.cuenta_destino || '',
                    usuario_steam: item.usuario_steam || item.steam_usuario || '',
                    steam_usuario: item.usuario_steam || item.steam_usuario || '',
                    agregado: item.steam_agregado === 'si',
                    steam_agregado: item.steam_agregado || ''
                };
            }
            const precio = round2(Number(item.precio_unitario_usd ?? item.monto_usd ?? 0) || 0);
            const usuario = String(item.usuario_steam || item.steam_usuario || '').trim();
            const correo = String(item.correo_zinli || '').trim();
            const agBool = typeof item.agregado === 'boolean' ? item.agregado : (item.steam_agregado === 'si');
            const juego = String(item.juego || item.nombre_juego || '').trim();
            const metaCanon = leerMeta(item);
            return {
                tipo: item.tipo,
                producto_id: null,
                categoria_slug: item.categoria_slug || (item.tipo === 'zinli_monto' ? 'zinli' : 'steam'),
                monto_usd: precio,
                precio_unitario_usd: precio,
                cantidad: 1,
                nombre_item: item.nombre_item || item.nombre || '',
                cuenta_destino: item.cuenta_destino || (item.tipo === 'zinli_monto' ? normCuenta(correo) : normCuenta(usuario)),
                juego: item.tipo === 'steam_juego' ? juego : '',
                nombre_juego: item.tipo === 'steam_juego' ? juego : '',
                usuario_steam: usuario,
                steam_usuario: usuario,
                agregado: agBool,
                steam_agregado: agBool ? 'si' : 'no',
                correo_zinli: correo,
                meta_json: metaCanon
            };
        });
    }

    async function submitOrder() {
        const btn = $('submitOrder');
        try {
            if (!cart.length) { alert('Agrega productos primero.'); return false; }
            const nombre = (($('clienteNombre')?.value) || '').trim();
            const contacto = (($('clienteContacto')?.value) || '').trim();
            if (nombre.length < 2) { alert('Ingresa tu nombre para confirmar el pedido.'); return false; }
            if (contacto.length < 5) { alert('Ingresa tu WhatsApp o correo de contacto.'); return false; }

            const leerAgregadoItem = it => {
                if (typeof it.agregado === 'boolean') return it.agregado ? 'si' : 'no';
                const s = String(it.steam_agregado || '').toLowerCase();
                return (s === 'si' || s === 'no') ? s : '';
            };

            for (const item of cart) {
                if (item.tipo === 'steam_saldo') {
                    const m = Number(item.precio_unitario_usd ?? item.monto_usd);
                    if (!(m >= 5 && m <= 1000) || Math.abs(m % 5) > 0.001) { alert('Steam Saldo debe ser múltiplo de 5 entre ' + usd(5) + ' y ' + usd(1000) + '.'); return false; }
                }
                if (item.tipo === 'zinli_monto') {
                    const m = Number(item.precio_unitario_usd ?? item.monto_usd);
                    if (!(m >= 1 && m <= 1000)) { alert('Zinli debe estar entre ' + usd(1) + ' y ' + usd(1000) + '.'); return false; }
                    if (!esCorreoValido(item.correo_zinli || '')) { alert('Hay un ítem Zinli sin correo electrónico válido. Elimínalo y agrégalo nuevamente.'); return false; }
                }
                const slugProd = item.tipo === 'producto' ? (CATALOGO.get(Number(item.id || item.producto_id))?.categoria_slug || item.categoria_slug) : '';
                if (item.tipo === 'steam_saldo' || item.tipo === 'steam_juego' || slugProd === 'steam') {
                    const u = String(item.usuario_steam || item.steam_usuario || '').trim();
                    if (!u || !['si', 'no'].includes(leerAgregadoItem(item))) {
                        alert('Para los ítems de Steam debes indicar usuario de Steam y si Kishibe te tiene agregado (Sí/No).');
                        return false;
                    }
                }
                if (item.tipo === 'steam_juego' && !String(item.juego || item.nombre_juego || '').trim()) {
                    alert('Cada juego de Steam debe tener nombre.');
                    return false;
                }
            }
            const juegos = cart.filter(i => i.tipo === 'steam_juego');
            if (juegos.length > MAX_JUEGOS) { alert('Máximo 10 juegos de Steam por pedido.'); return false; }

            const onPage = getPagoEnPagina();
            const cuenta = onPage ? getCuentaSeleccionada() : null;
            const referenciaPago = (($('referenciaPago')?.value) || '').trim();
            const comprobanteInput = $('comprobantePago');
            const comprobanteFile = (comprobanteInput && comprobanteInput.files && comprobanteInput.files[0]) ? comprobanteInput.files[0] : null;

            if (onPage) {
                if (!getMonedaPago()) { alert('Selecciona la moneda de pago (Bs, USD o USDT).'); return false; }
                if (!cuenta) { alert('Selecciona la cuenta/método donde realizaste el pago.'); return false; }
                if (referenciaPago.length < 4 || referenciaPago.length > 60) { alert('Ingresa la referencia de pago (entre 4 y 60 caracteres).'); $('referenciaPago')?.focus(); return false; }
                if (!comprobanteFile) { alert('Adjunta el comprobante de pago para continuar.'); return false; }
                if (comprobanteFile.size > 5 * 1024 * 1024) { alert('El comprobante debe pesar máximo 5MB.'); return false; }
            }

            const metodo = getMetodoPago();
            const payload = {
                cliente_nombre: nombre,
                cliente_contacto: contacto,
                metodo_pago: metodo,
                cupon_codigo: activeCoupon ? activeCoupon.codigo : '',
                items: buildPayload(),
                pago_en_pagina: onPage ? 1 : 0,
                id_cuenta: cuenta ? cuenta.id_cuenta : 0,
                referencia_pago: referenciaPago
            };

            if (btn) {
                btn.disabled = true;
                btn.dataset.procesando = '1';
                btn.dataset.originalText = btn.textContent;
                btn.textContent = 'Procesando...';
            }

            let res;
            if (onPage) {
                const fd = new FormData();
                fd.append('payload', JSON.stringify(payload));
                fd.append('comprobante', comprobanteFile);
                res = await fetch(apiUrl('api/crear_pedido.php'), { method: 'POST', body: fd });
            } else {
                res = await fetch(apiUrl('api/crear_pedido.php'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
            }
            const data = await res.json();
            if (!data || !data.ok) {
                alert((data && data.mensaje) ? data.mensaje : 'No se pudo registrar el pedido.');
                return false;
            }

            const verUrl = data.pdf_ver_url || data.pdf_url || '#';
            const dlUrl = data.pdf_descargar_url || data.pdf_url || '#';
            const result = $('orderResult');
            const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
            if (result) {
                setTxt('orderCode', data.codigo_orden || '');
                setTxt('orderTotal', usd(data.total_usd || 0) + ' (' + bs(data.total_bs || 0) + ')');
                const estadoTxt = (data.estado === 'pago_por_confirmar') ? 'Pago por confirmar (esperando confirmación)' : 'Pago pendiente';
                setTxt('orderEstado', estadoTxt);
                const title = $('orderResultTitle');
                if (title) {
                    title.textContent = (data.estado === 'pago_por_confirmar') ? 'Pedido registrado · Pago por confirmar' : 'Pedido registrado · Pago pendiente';
                    title.style.color = (data.estado === 'pago_por_confirmar') ? '#fbbf24' : '#f87171';
                }
                if ($('btnVerPdf')) $('btnVerPdf').href = verUrl;
                if ($('btnPdf')) $('btnPdf').href = dlUrl;
                if ($('btnWhatsapp')) $('btnWhatsapp').href = data.whatsapp_url || '#';
                result.style.display = 'block';
            }

            let ventana = null;
            try { ventana = window.open(data.whatsapp_url, '_blank', 'noopener'); } catch (_) { ventana = null; }

            // Vaciar carrito tanto en memoria como en almacenamiento persistente.
            cart = [];
            quitarCupon();
            guardarCarrito();
            if (!CFG.autenticado) { if ($('clienteNombre')) $('clienteNombre').value = ''; if ($('clienteContacto')) $('clienteContacto').value = ''; }
            if ($('comprobantePago')) $('comprobantePago').value = '';
            toggleCart(false);
            renderCart();

            // Si el navegador bloqueó el popup (window.open tras await), destacar el botón de WhatsApp.
            const btnWa = $('btnWhatsapp');
            if (!ventana) {
                if (btnWa) {
                    btnWa.style.background = '#25D366';
                    btnWa.style.borderColor = '#25D366';
                    btnWa.style.color = '#062012';
                    btnWa.style.fontWeight = '800';
                    btnWa.style.padding = '12px 18px';
                    btnWa.textContent = 'Enviar pedido por WhatsApp ahora →';
                }
                if (result) {
                    result.style.borderColor = '#25D366';
                    result.style.boxShadow = '0 0 0 3px rgba(37,211,102,.25)';
                    let nota = $('waPopupNota');
                    if (!nota && document.createElement) {
                        nota = document.createElement('div');
                        nota.id = 'waPopupNota';
                        nota.style.cssText = 'margin-top:10px;padding:9px 11px;border-radius:10px;background:rgba(37,211,102,.12);color:#bbf7d0;font-size:.8rem;line-height:1.45;';
                        nota.textContent = 'Tu navegador bloqueó la apertura automática de WhatsApp. Haz clic en el botón verde "Enviar pedido por WhatsApp ahora" para completar el envío.';
                        const acciones = btnWa && btnWa.parentNode ? btnWa.parentNode : null;
                        result.insertBefore(nota, acciones || null);
                    }
                    if (typeof result.scrollIntoView === 'function') result.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
                toast('Pedido registrado. Haz clic en el botón verde de WhatsApp para enviarlo.');
            } else {
                if (btnWa) {
                    btnWa.style.background = '';
                    btnWa.style.borderColor = '';
                    btnWa.style.color = '';
                    btnWa.textContent = 'Abrir WhatsApp';
                }
                if (result && typeof result.scrollIntoView === 'function') result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            return true;
        } catch (e) {
            console.error('Error al registrar el pedido:', e);
            alert('Ocurrió un error al procesar el pedido (' + (e && e.message ? e.message : 'conexión') + '). Intenta nuevamente.');
            return false;
        } finally {
            if (btn) {
                delete btn.dataset.procesando;
                btn.disabled = cart.length === 0;
                syncPagoUI();
            }
            renderCart();
        }
    }

    /* ---------------- Resúmenes en vivo (Steam y Zinli) ---------------- */
    function calcularGrupoParaFormulario(slugCategoria, cuentaDestino, subtotalFormulario) {
        const lineasCarrito = lineasDetalladas().filter(ln =>
            ln.categoria_slug === slugCategoria && normCuenta(ln.cuenta_destino || '') === normCuenta(cuentaDestino || '')
        );
        const subCarrito = round2(lineasCarrito.reduce((s, ln) => s + ln.subtotal, 0));
        const subNuevo = round2(subtotalFormulario);
        const subGrupoDespues = round2(subCarrito + subNuevo);
        const pct = Number(CFG.comPct || 0) / 100;
        const fija = Number(CFG.comFija || 0);
        const comisionGrupo = st => st > 0 ? round2(st * pct + fija) : 0;
        const comisionAntes = comisionGrupo(subCarrito);
        const comisionDespues = comisionGrupo(subGrupoDespues);
        // Lo que suma esta selección en comisión: si comparte grupo con ítems del carrito, no repite la fija.
        const comisionIncremental = round2(Math.max(0, comisionDespues - comisionAntes));
        const totalIncremental = round2(subNuevo + comisionIncremental);
        return { subCarrito, subNuevo, subGrupoDespues, comisionAntes, comisionDespues, comisionIncremental, totalIncremental, itemsCarrito: lineasCarrito.length };
    }

    function pintarResumenTarjeta(prefijo, info) {
        const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
        const tasa = Number(CFG.tasa || 0);
        set(prefijo + 'Base', usd(info.subNuevo));
        set(prefijo + 'Comision', usd(info.comisionIncremental));
        set(prefijo + 'TotalUsd', usd(info.totalIncremental));
        set(prefijo + 'TotalBs', bs(round2(info.totalIncremental * tasa)));

        // Detalle transparente del grupo (mismo usuario => misma comisión compartida).
        set(prefijo + 'GrupoCarrito', usd(info.subCarrito));
        set(prefijo + 'GrupoCombinado', usd(info.subGrupoDespues));
        set(prefijo + 'GrupoComisionTotal', usd(info.comisionDespues));

        const notaEl = $(prefijo + 'Nota');
        if (notaEl) {
            if (info.subCarrito > 0 && info.subNuevo > 0) {
                notaEl.textContent = 'Esta selección comparte el grupo "' + info.grupoLabel + '" con ' + info.itemsCarrito + ' ítem(s) ya en tu carrito (' + usd(info.subCarrito) + '). La comisión se calcula UNA sola vez por grupo: aquí solo se suma la parte correspondiente a lo nuevo.';
            } else if (info.subCarrito > 0) {
                notaEl.textContent = 'Ya tienes ' + usd(info.subCarrito) + ' en tu carrito para "' + info.grupoLabel + '" (misma comisión de grupo, una sola vez).';
            } else {
                notaEl.textContent = 'La comisión (' + (CFG.comPct || 10) + '% + ' + usd(CFG.comFija || 0.5) + ') se aplica UNA sola vez por combinación de categoría + cuenta. Si agregas saldo y juegos con el mismo usuario, comparten la misma comisión.';
            }
        }
    }

    function actualizarResumenSteam(panel = 'saldo') {
        const tasa = Number(CFG.tasa || 0);
        void tasa;
        // Saldo Steam
        const rawMonto = ($('steamSaldoMonto')?.value || '').trim();
        const m = parseMontoValor(rawMonto);
        const sSaldo = getSteamFields('saldo');
        const infoSaldo = calcularGrupoParaFormulario('steam', normCuenta(sSaldo.steam_usuario), Number.isFinite(m) && m > 0 ? m : 0);
        infoSaldo.grupoLabel = 'steam|' + (normCuenta(sSaldo.steam_usuario) || '(sin usuario)');
        pintarResumenTarjeta('steamSaldo', infoSaldo);

        if (rawMonto !== '' || sSaldo.steam_usuario !== '') {
            const hint = $('steamSaldoHint') || $('steamSaldoMsg');
            if (!rawMonto) {
                if (hint) { hint.textContent = ''; hint.className = 'svc-hint'; }
            } else if (!Number.isFinite(m)) {
                if (hint) { hint.textContent = 'Monto no válido: máximo 2 decimales.'; hint.className = 'svc-hint err'; }
            } else if (m < 5 || m > 1000) {
                if (hint) { hint.textContent = 'El monto debe estar entre $5,00 y $1.000,00.'; hint.className = 'svc-hint err'; }
            } else if (Math.abs(m % 5) > 0.001) {
                if (hint) { hint.textContent = 'Debe ser múltiplo exacto de 5 (ej: 5, 10, 15, 20, 50, 100).'; hint.className = 'svc-hint err'; }
            } else {
                if (hint) {
                    hint.textContent = '✓ Múltiplo de 5 válido' + (sSaldo.steam_usuario ? (' · Usuario: ' + sSaldo.steam_usuario) : ' · Falta escribir tu usuario Steam') + (sSaldo.steam_agregado === '' ? ' · Indica si Kishibe te tiene agregado' : '');
                    hint.className = 'svc-hint ok';
                }
            }
        }
        // Resaltar botón rápido si coincide el input escrito a mano
        const inputSaldo = $('steamSaldoMonto');
        if (inputSaldo && (document.activeElement === inputSaldo || rawMonto !== '')) {
            marcarBotonesRapidos('steam', Number.isFinite(m) ? m : null);
        }

        // Juegos Steam personalizados
        const cont = $('gameRows');
        let subJuegos = 0;
        let filasValidas = 0;
        let filasIncompletas = 0;
        const listaJuegos = [];
        if (cont) {
            Array.from(cont.querySelectorAll('.game-row')).forEach(f => {
                const nom = (f.querySelector('.game-nombre')?.value || '').trim();
                const prRaw = f.querySelector('.game-precio')?.value || '';
                const pr = parseMontoValor(prRaw);
                if (!nom && !String(prRaw).trim()) return; // fila recién creada vacía
                if (nom && Number.isFinite(pr) && pr > 0) {
                    subJuegos = round2(subJuegos + pr);
                    filasValidas++;
                    listaJuegos.push({ nombre: nom, precio: pr });
                } else {
                    filasIncompletas++;
                }
            });
        }
        const sJuegos = getSteamFields('juegos');
        const infoJuegos = calcularGrupoParaFormulario('steam', normCuenta(sJuegos.steam_usuario), subJuegos);
        infoJuegos.grupoLabel = 'steam|' + (normCuenta(sJuegos.steam_usuario) || '(sin usuario)');
        pintarResumenTarjeta('juegosSteam', infoJuegos);

        const hintJ = $('juegosSteamHint');
        if (hintJ) {
            const jCarr = juegosEnCarrito();
            if (!listaJuegos.length && !filasIncompletas) {
                hintJ.textContent = sJuegos.steam_usuario ? ('Selección para usuario Steam: ' + sJuegos.steam_usuario) : 'Completa usuario Steam, nombre de cada juego y su precio.';
                hintJ.className = 'svc-hint';
            } else if (!sJuegos.steam_usuario || (sJuegos.steam_agregado !== 'si' && sJuegos.steam_agregado !== 'no')) {
                hintJ.textContent = 'Falta completar el usuario Steam o si Kishibe ya te tiene agregado.';
                hintJ.className = 'svc-hint err';
            } else if (filasIncompletas > 0) {
                hintJ.textContent = 'Completa nombre y precio (> 0, máx. 2 decimales) en ' + filasIncompletas + ' fila(s).';
                hintJ.className = 'svc-hint err';
            } else if (jCarr + filasValidas > MAX_JUEGOS) {
                hintJ.textContent = 'Tienes ' + jCarr + ' juegos en el carrito y estás agregando ' + filasValidas + ': supera el máximo de ' + MAX_JUEGOS + ' por pedido.';
                hintJ.className = 'svc-hint err';
            } else {
                hintJ.textContent = '✓ ' + filasValidas + ' juego(s) listos para agregar a "' + sJuegos.steam_usuario + '"' + (jCarr > 0 ? ' (se suman a ' + jCarr + ' ya en carrito)' : '');
                hintJ.className = 'svc-hint ok';
            }
        }
        void panel;
    }

    function actualizarResumenZinli() {
        const rawMonto = ($('zinliMontoPersonalizado')?.value || '').trim();
        const m = parseMontoValor(rawMonto);
        const correo = obtenerCorreoZinliInput();
        const info = calcularGrupoParaFormulario('zinli', normCuenta(correo), Number.isFinite(m) && m > 0 ? m : 0);
        info.grupoLabel = 'zinli|' + (normCuenta(correo) || '(sin correo)');
        pintarResumenTarjeta('zinli', info);

        const hint = $('zinliHint');
        if (hint) {
            const montoOk = Number.isFinite(m) && m >= 1 && m <= 1000;
            const correoOk = esCorreoValido(correo);
            if (!rawMonto && !correo) {
                hint.textContent = 'Ingresa un monto entre $1 y $1.000 y el correo de Zinli destino.';
                hint.className = 'svc-hint';
            } else if (rawMonto && !montoOk) {
                hint.textContent = 'Monto inválido: entre $1,00 y $1.000,00 (máximo dos decimales).';
                hint.className = 'svc-hint err';
            } else if (correo && !correoOk) {
                hint.textContent = 'Correo inválido: revisa el formato (ej: nombre@correo.com).';
                hint.className = 'svc-hint err';
            } else if (montoOk && correoOk) {
                hint.textContent = '✓ Listo para agregar · Destino Zinli: ' + correo;
                hint.className = 'svc-hint ok';
            } else {
                hint.textContent = 'Completa monto y correo Zinli para continuar.';
                hint.className = 'svc-hint';
            }
        }
        const inputZ = $('zinliMontoPersonalizado');
        if (inputZ && (document.activeElement === inputZ || rawMonto !== '')) {
            marcarBotonesRapidos('zinli', Number.isFinite(m) ? m : null);
        }
    }

    window.Kishibe = {
        addToCart, openAddModal, closeAddModal, addCustom, confirmAddModal,
        addSteamMonto, addSteamPersonalizado, addZinliMonto, addZinliPersonalizado,
        agregarFilaJuego, quitarFilaJuego, cargarJuegosSteam, updateCounters, irAJuegos,
        cambiarPestanaSteam, seleccionarMontoRapido, actualizarResumenSteam, actualizarResumenZinli,
        parseMontoValor, formatearMontoInput, sanitizarMontoInput,
        cambiarCantidad, removeFromCart, toggleCart, applyCoupon, quitarCupon,
        submitOrder, filtrarCatalogo, buildPayload,
        // Helpers expuestos para pruebas/diagnóstico sin exponer mutación directa del array interno:
        obtenerCarrito: () => cart.map(i => ({ ...i })),
        lineasDetalladas: () => lineasDetalladas(),
        closeModal: () => { const m = $('orderSuccess'); if (m) m.classList.remove('open'); }
    };

    function init() {
        renderCart();

        // Steam: una fila inicial lista para juego personalizado (sin duplicar).
        if (document.getElementById('gameRows') && contarFilasJuego() === 0) {
            try { agregarFilaJuego(); } catch (_) {}
        }

        // Pago desde página / WhatsApp
        document.querySelectorAll('input[name="pagoEnPagina"]').forEach(r => r.addEventListener('change', syncPagoUI));
        document.querySelectorAll('input[name="monedaPago"]').forEach(r => r.addEventListener('change', () => { renderCuentasPago(); }));
        syncPagoUI();
        loadMetodosPago();

        const viewer = document.getElementById('comprobanteViewer');
        const viewerClose = document.getElementById('cerrarComprobanteViewer');
        if (viewerClose && viewer) viewerClose.addEventListener('click', () => { viewer.style.display = 'none'; });
        if (viewer) viewer.addEventListener('click', (e) => { if (e.target === viewer) viewer.style.display = 'none'; });
        const comp = document.getElementById('comprobantePago');
        const renderComprobantePreview = () => {
            const file = (comp && comp.files && comp.files[0]) ? comp.files[0] : null;
            const label = document.getElementById('comprobanteNombre');
            const dz = document.getElementById('dropzoneComprobante');
            const prev = document.getElementById('comprobantePreview');
            if (label) label.textContent = file ? file.name : 'JPG, PNG, WEBP o PDF (máx. 5MB)';
            if (dz) dz.style.borderColor = file ? 'rgba(74,222,128,.55)' : '';
            if (!prev) return;
            if (!file) { prev.style.display = 'none'; prev.innerHTML = ''; return; }
            const sizeKb = Math.max(1, Math.round(file.size / 1024));
            const sizeTxt = sizeKb >= 1024 ? (sizeKb / 1024).toFixed(1) + ' MB' : sizeKb + ' KB';
            const isImage = /^image\//.test(file.type);
            if (isImage) {
                const url = URL.createObjectURL(file);
                prev.innerHTML = '<img src="' + url + '" alt="Comprobante" class="comprobante-thumb" style="cursor:zoom-in" title="Clic para ver"><div class="file-meta"><div class="file-name"></div><div class="file-size"></div></div><button type="button" class="file-remove" id="btnQuitarComprobante">Quitar</button>';
                const img = prev.querySelector('img');
                img.dataset.full = url;
                img.addEventListener('click', () => {
                    const v = document.getElementById('comprobanteViewer');
                    const vi = document.getElementById('comprobanteViewerImg');
                    if (v && vi) { vi.src = img.dataset.full || img.src; v.style.display = 'flex'; }
                });
            } else {
                prev.innerHTML = '<div class="dropzone-icon" style="width:56px;height:56px;">PDF</div><div class="file-meta"><div class="file-name"></div><div class="file-size"></div></div><button type="button" class="file-remove" id="btnQuitarComprobante">Quitar</button>';
            }
            prev.querySelector('.file-name').textContent = file.name;
            prev.querySelector('.file-size').textContent = sizeTxt + ' · Listo para enviar';
            prev.style.display = 'flex';
            const btnQ = document.getElementById('btnQuitarComprobante');
            if (btnQ) btnQ.addEventListener('click', () => { if (comp) comp.value = ''; renderComprobantePreview(); });
        };
        if (comp) comp.addEventListener('change', renderComprobantePreview);

        try {
            const params = new URLSearchParams(window.location.search || '');
            if (params.get('abrir_carrito') === '1') toggleCart(true);
        } catch (_) {}

        const buscar = $('buscarProducto'); if (buscar) buscar.addEventListener('input', filtrarCatalogo);
        const filtro = $('filtroCategoria'); if (filtro) filtro.addEventListener('change', filtrarCatalogo);
        document.querySelectorAll('.tab').forEach(tab => { tab.addEventListener('click', () => { document.querySelectorAll('.tab').forEach(t => t.classList.remove('active')); tab.classList.add('active'); if ($('filtroCategoria')) $('filtroCategoria').value = tab.dataset.cat || ''; filtrarCatalogo(); }); });

        const modal = $('addModal');
        if (modal) {
            $('addCancel')?.addEventListener('click', closeAddModal);
            $('addConfirm')?.addEventListener('click', confirmAddModal);
            $('qtyMinus')?.addEventListener('click', () => { modalQty = Math.max(1, modalQty - 1); syncModalTotal(); });
            $('qtyPlus')?.addEventListener('click', () => { modalQty = modalQty + 1; syncModalTotal(); });
            modal.addEventListener('click', (e) => { if (e.target === modal) closeAddModal(); });
        }

        // Listeners en vivo de Steam saldo
        const steamMontoInput = $('steamSaldoMonto');
        if (steamMontoInput) {
            steamMontoInput.addEventListener('input', () => {
                sanitizarMontoInput(steamMontoInput);
                setMensaje('steamSaldoMsg', '', '');
                actualizarResumenSteam('saldo');
            });
            steamMontoInput.addEventListener('blur', () => {
                if (String(steamMontoInput.value).trim() !== '') steamMontoInput.value = formatearMontoInput(steamMontoInput.value);
                actualizarResumenSteam('saldo');
            });
        }
        ['steamUsuario', 'steamAgregado'].forEach(id => {
            const el = $(id);
            if (el) {
                el.addEventListener('input', () => actualizarResumenSteam('saldo'));
                el.addEventListener('change', () => actualizarResumenSteam('saldo'));
            }
        });
        ['juegosSteamUsuario', 'juegosSteamAgregado'].forEach(id => {
            const el = $(id);
            if (el) {
                el.addEventListener('input', () => actualizarResumenSteam('juegos'));
                el.addEventListener('change', () => actualizarResumenSteam('juegos'));
            }
        });

        // Listeners en vivo de Zinli
        const zinliInput = $('zinliMontoPersonalizado');
        if (zinliInput) {
            zinliInput.addEventListener('input', () => { sanitizarMontoInput(zinliInput); setMensaje('zinliMsg', '', ''); actualizarResumenZinli(); });
            zinliInput.addEventListener('blur', () => {
                if (String(zinliInput.value).trim() !== '') zinliInput.value = formatearMontoInput(zinliInput.value);
                actualizarResumenZinli();
            });
        }
        ['zinliCorreo', 'zinliCuenta'].forEach(id => {
            const el = $(id);
            if (el) {
                el.addEventListener('input', () => { setMensaje('zinliMsg', '', ''); actualizarResumenZinli(); });
                el.addEventListener('change', actualizarResumenZinli);
            }
        });

        updateCounters();
        actualizarResumenSteam('saldo');
        actualizarResumenZinli();
    }

    let iniciado = false;
    function initUnaVez() {
        if (iniciado) return;
        iniciado = true;
        init();
    }
    if (typeof document.addEventListener === 'function') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', initUnaVez);
        } else {
            initUnaVez();
        }
    }
})();
