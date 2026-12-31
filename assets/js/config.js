/**
 * Configuración de Kishibe Store
 * Cambia la tasa aquí y se aplicará en toda la tienda.
 */
window.KISHIBE_CFG = Object.assign(window.KISHIBE_CFG || {}, {
  // Tasa de cambio: Bs por 1 USD
  tasa: 1250,

  // WhatsApp (solo número, con código de país)
  whatsapp: "584264519849"
});

// Aplica la tasa en elementos visibles (badges/textos/precios) en cualquier página.
(function () {
  function formatBs(n) {
    return Number(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function parseUsdText(text) {
    var m = String(text || '').replace(/\s/g, '').match(/\$([0-9.,]+)/);
    if (!m) return null;
    var v = m[1];
    if (v.indexOf(',') > -1 && v.indexOf('.') > -1) v = v.replace(/,/g, '');
    else if (v.indexOf(',') > -1) v = v.replace(',', '.');
    var n = parseFloat(v);
    return isFinite(n) ? n : null;
  }
  function applyRate() {
    var tasa = Number((window.KISHIBE_CFG && window.KISHIBE_CFG.tasa) || 0);
    if (!tasa) return;
    var text = 'Tasa: ' + formatBs(tasa) + ' Bs / USDT';
    document.querySelectorAll('.ks-rate-text').forEach(function (el) { el.textContent = text; });
    document.querySelectorAll('.ks-rate-badge').forEach(function (el) { el.setAttribute('title', text); });
    document.querySelectorAll('[data-tasa-text]').forEach(function (el) { el.textContent = text; });

    // Etiquetas de resumen (Steam/Zinli)
    document.querySelectorAll('.svc-sum-row.bs span:first-child, .svc-sum-row.bs .label').forEach(function (el) {
      if ((el.textContent || '').toLowerCase().includes('tasa')) {
        el.textContent = 'Total en Bs (tasa ' + formatBs(tasa) + ')';
      }
    });
    var sumBsLabel = document.getElementById('sumTotalBsLabel');
    if (sumBsLabel) sumBsLabel.textContent = 'Total Bs (tasa ' + formatBs(tasa) + ')';

    // Precios de tarjetas (usan <small>$X</small>)
    document.querySelectorAll('.p-price').forEach(function (el) {
      var small = el.querySelector('small');
      if (!small) return;
      var usd = parseUsdText(small.textContent);
      if (usd === null) return;
      el.innerHTML = 'Desde Bs ' + formatBs(usd * tasa) + ' <small>$' + usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '</small>';
    });

    // "Más pedidos" (popular-price). Si no hay data-usd, intenta extraerlo del texto DESDE Bs ...
    document.querySelectorAll('.popular-price').forEach(function (el) {
      var usdAttr = el.getAttribute('data-usd');
      if (usdAttr) {
        el.textContent = 'DESDE Bs ' + formatBs(Number(usdAttr) * tasa);
        return;
      }
      // fallback: no-op (se deja como está)
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyRate);
  else applyRate();
  window.addEventListener('load', applyRate);
  window.KishibeApplyRate = applyRate;
})();
