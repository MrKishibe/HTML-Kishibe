/**
 * Configuracion de Kishibe Store
 * Cambia la tasa aqui y se aplicara en toda la tienda.
 */
window.KISHIBE_CFG = Object.assign(window.KISHIBE_CFG || {}, {
  // Tasa de cambio: Bs por 1 USD
  tasa: 1180,

  // WhatsApp (solo numero, con codigo de pais)
  whatsapp: "584264519849",

  // Comision (recargas digitales)
  comPct: 10,
  comFija: 0.5
});

// Aplica la tasa y la comision en elementos visibles en cualquier pagina.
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

    // Etiquetas de comision en catalogo/carrito
    var comPct = Number((window.KISHIBE_CFG && window.KISHIBE_CFG.comPct) || 0);
    var comFija = Number((window.KISHIBE_CFG && window.KISHIBE_CFG.comFija) || 0);
    var comText = 'Comision ' + comPct + '% + $' + comFija.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    document.querySelectorAll('[data-commission-label]').forEach(function (el) { el.textContent = comText; });
    document.querySelectorAll('.svc-sum-row span, .svc-sum-mini span').forEach(function (el) {
      var t = (el.textContent || '');
      if (t.match(/Comisi[oó]n\s*\(/i)) {
        el.textContent = t.replace(/Comisi[oó]n\s*\([^\)]*\)/i, comText);
      }
    });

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

    // "Mas pedidos" (popular-price)
    document.querySelectorAll('.popular-price').forEach(function (el) {
      var usdAttr = el.getAttribute('data-usd');
      if (usdAttr) {
        el.textContent = 'DESDE Bs ' + formatBs(Number(usdAttr) * tasa);
      }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyRate);
  else applyRate();
  window.addEventListener('load', applyRate);
  window.KishibeApplyRate = applyRate;
})();
