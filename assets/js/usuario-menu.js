(() => {
    'use strict';

    const roots = () => Array.from(document.querySelectorAll('[data-ks-ud]'));

    function cerrarTodos(excepto) {
        roots().forEach(root => {
            if (excepto && root === excepto) return;
            const btn = root.querySelector('[data-ks-ud-toggle]');
            const menu = root.querySelector('[data-ks-ud-menu]');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            if (menu) menu.hidden = true;
            root.classList.remove('is-open');
        });
    }

    function cerrarNav(exceptoHeader) {
        document.querySelectorAll('[data-ks-header]').forEach(header => {
            if (exceptoHeader && header === exceptoHeader) return;
            header.classList.remove('nav-open');
            const btn = header.querySelector('[data-ks-nav-toggle]');
            const nav = header.querySelector('[data-ks-nav]');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            if (nav) nav.classList.remove('is-open');
        });
    }

    function cerrarBusqueda(exceptoHeader) {
        document.querySelectorAll('[data-ks-header]').forEach(header => {
            if (exceptoHeader && header === exceptoHeader) return;
            const btn = header.querySelector('[data-ks-search-toggle]');
            const bar = header.querySelector('[data-ks-search-bar]');
            if (btn) btn.setAttribute('aria-expanded', 'false');
            if (bar) bar.hidden = true;
            header.classList.remove('search-open');
        });
    }

    let logoutFormPendiente = null;

    function cerrarModalLogout() {
        const modal = document.getElementById('ks-logout-modal');
        if (!modal) return;
        modal.classList.remove('is-open');
        modal.setAttribute('aria-hidden', 'true');
        document.body.classList.remove('ks-modal-open');
        logoutFormPendiente = null;
    }

    function abrirModalLogout(form) {
        let modal = document.getElementById('ks-logout-modal');
        if (!modal) {
            modal = document.createElement('div');
            modal.id = 'ks-logout-modal';
            modal.className = 'ks-logout-modal';
            modal.setAttribute('aria-hidden', 'true');
            modal.innerHTML = ''
                + '<div class="ks-logout-modal-backdrop" data-ks-logout-cancel></div>'
                + '<div class="ks-logout-modal-card" role="dialog" aria-modal="true" aria-labelledby="ks-logout-modal-title">'
                + '  <div class="ks-logout-modal-icon" aria-hidden="true">'
                + '    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>'
                + '  </div>'
                + '  <h3 id="ks-logout-modal-title">¿Cerrar sesión?</h3>'
                + '  <p>Tu sesión actual se cerrará y volverás al catálogo.</p>'
                + '  <div class="ks-logout-modal-actions">'
                + '    <button type="button" class="ks-logout-btn ks-logout-btn-cancel" data-ks-logout-cancel>Cancelar</button>'
                + '    <button type="button" class="ks-logout-btn ks-logout-btn-confirm" data-ks-logout-confirm>Cerrar sesión</button>'
                + '  </div>'
                + '</div>';
            document.body.appendChild(modal);

            modal.addEventListener('click', (e) => {
                if (e.target.closest('[data-ks-logout-cancel]')) {
                    cerrarModalLogout();
                }
                if (e.target.closest('[data-ks-logout-confirm]')) {
                    const f = logoutFormPendiente;
                    if (!f) return;
                    f.dataset.ksLogoutConfirmed = '1';
                    cerrarModalLogout();
                    f.submit();
                }
            });
        }
        logoutFormPendiente = form;
        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');
        document.body.classList.add('ks-modal-open');
        const confirmBtn = modal.querySelector('[data-ks-logout-confirm]');
        if (confirmBtn) confirmBtn.focus({ preventScroll: true });
    }

    document.addEventListener('submit', ev => {
        const form = ev.target.closest('[data-ks-logout-form]');
        if (!form) return;
        if (form.dataset.ksLogoutConfirmed === '1') {
            form.dataset.ksLogoutConfirmed = '';
            return;
        }
        ev.preventDefault();
        abrirModalLogout(form);
    });

    document.addEventListener('click', ev => {
        const toggle = ev.target.closest('[data-ks-ud-toggle]');
        if (toggle) {
            ev.preventDefault();
            const root = toggle.closest('[data-ks-ud]');
            const menu = root ? root.querySelector('[data-ks-ud-menu]') : null;
            if (!root || !menu) return;
            const abierto = !menu.hidden;
            cerrarTodos(root);
            menu.hidden = abierto;
            root.classList.toggle('is-open', !abierto);
            toggle.setAttribute('aria-expanded', abierto ? 'false' : 'true');
            return;
        }

        const navToggle = ev.target.closest('[data-ks-nav-toggle]');
        if (navToggle) {
            ev.preventDefault();
            const header = navToggle.closest('[data-ks-header]');
            if (!header) return;
            const abierto = header.classList.toggle('nav-open');
            navToggle.setAttribute('aria-expanded', abierto ? 'true' : 'false');
            const nav = header.querySelector('[data-ks-nav]');
            if (nav) nav.classList.toggle('is-open', abierto);
            if (abierto) cerrarBusqueda(header);
            return;
        }

        const searchToggle = ev.target.closest('[data-ks-search-toggle]');
        if (searchToggle) {
            ev.preventDefault();
            const header = searchToggle.closest('[data-ks-header]');
            const bar = header ? header.querySelector('[data-ks-search-bar]') : null;
            if (!header || !bar) return;
            const abierto = !bar.hidden;
            cerrarBusqueda(null);
            bar.hidden = abierto;
            header.classList.toggle('search-open', !abierto);
            searchToggle.setAttribute('aria-expanded', abierto ? 'false' : 'true');
            if (!abierto) {
                const input = bar.querySelector('input');
                if (input) input.focus({ preventScroll: true });
                cerrarNav(header);
            }
            return;
        }

        if (ev.target.closest('[data-ks-nav] a')) {
            cerrarNav(null);
        }

        if (!ev.target.closest('[data-ks-ud]')) {
            cerrarTodos(null);
        }
    });

    document.addEventListener('keydown', ev => {
        if (ev.key !== 'Escape') return;
        const logoutModal = document.getElementById('ks-logout-modal');
        if (logoutModal && logoutModal.classList.contains('is-open')) {
            cerrarModalLogout();
            return;
        }
        const abierto = document.querySelector('[data-ks-ud].is-open');
        cerrarTodos(null);
        cerrarBusqueda(null);
        const headerAbierto = document.querySelector('[data-ks-header].nav-open');
        cerrarNav(null);
        if (abierto) {
            const btn = abierto.querySelector('[data-ks-ud-toggle]');
            if (btn) btn.focus();
        } else if (headerAbierto) {
            const btn = headerAbierto.querySelector('[data-ks-nav-toggle]');
            if (btn) btn.focus();
        }
    });

    // Fallback de imagen de avatar si el archivo no existe o falla al cargar
    document.addEventListener('error', ev => {
        const img = ev.target;
        if (!img || img.tagName !== 'IMG') return;
        const fb = img.getAttribute('data-avatar-fallback');
        if (fb && img.getAttribute('data-fallback-applied') !== '1') {
            img.setAttribute('data-fallback-applied', '1');
            img.src = fb;
        }
    }, true);

    // Vista previa al elegir avatar de la galería (clientes)
    document.addEventListener('change', ev => {
        const radio = ev.target.closest('[data-avatar-radio]');
        if (radio && radio.checked) {
            const url = radio.getAttribute('data-avatar-url') || '';
            document.querySelectorAll('[data-avatar-preview-img]').forEach(img => {
                if (url) img.src = url;
            });
        }
        const fileInput = ev.target.closest('[data-avatar-file-input]');
        if (fileInput) {
            const file = fileInput.files && fileInput.files[0];
            const infoEl = document.querySelector('[data-avatar-file-info]');
            if (!file) return;
            if (infoEl) infoEl.textContent = file.name + ' (' + (file.size / 1024).toFixed(0) + ' KB)';
            if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return;
            const preview = document.querySelector('[data-avatar-file-preview]');
            if (preview) {
                preview.src = URL.createObjectURL(file);
            }
        }
        const replaceInput = ev.target.closest('[data-avatar-replace-input]');
        if (replaceInput) {
            const file = replaceInput.files && replaceInput.files[0];
            const targetSel = replaceInput.getAttribute('data-target-preview');
            const preview = targetSel ? document.querySelector(targetSel) : null;
            if (file && preview && /^image\/(jpeg|png|webp)$/.test(file.type)) {
                preview.src = URL.createObjectURL(file);
            }
        }
    });
})();

    // Sincroniza contador del carrito (para pÃ¡ginas que no ejecutan store.js)
    function syncCartCount() {
        try {
            const raw = localStorage.getItem('kishibe_cart_v2');
            if (!raw) return;
            const cart = JSON.parse(raw);
            if (!Array.isArray(cart)) return;
            const total = cart.reduce((s, it) => s + Math.max(1, parseInt(it && it.cantidad ? it.cantidad : 1, 10) || 1), 0);
            document.querySelectorAll('[data-cart-count], #cartCount').forEach(el => { el.textContent = String(total); });
        } catch (_) {}
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncCartCount);
    else syncCartCount();
