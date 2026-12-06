// English thermal receipt shared by direct printing and PDF export.

const {
  formatReceiptDate,
  toReceiptCents,
  formatReceiptAmount,
  formatReceiptCurrency
} = require('./dateFormatter');
const { getReceiptItemName, romanizeReceiptText } = require('./receipt-names');
const receiptQuantityFormatter = new Intl.NumberFormat('en-PK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
  useGrouping: false
});

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

function receiptText(value) {
  return escapeHtml(romanizeReceiptText(value));
}

function amountRow(label, cents, className = '') {
  return `<div class="amount-row ${className}"><span>${label}</span><span>${formatReceiptCurrency(cents)}</span></div>`;
}

function safeMm(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 30 && num <= 200 ? num : fallback;
}

function generateReceiptHtml(invoice, items, shop, paper) {
  const safePaperWidth = safeMm(paper?.paperWidth, 80);
  const safePrintableWidth = safeMm(paper?.printableWidth, 70);
  const itemAmounts = items.map((item) => toReceiptCents(item.total_amount));
  const subtotal = itemAmounts.reduce((sum, cents) => sum + cents, 0);
  const discount = toReceiptCents(invoice.discount || 0);
  const total = toReceiptCents(invoice.total_amount);
  const adjustment = total + discount - subtotal;
  const roundingLabel = Math.abs(adjustment) <= items.length ? 'Rounding adjustment' : 'Adjustment';
  const safeShop = shop && typeof shop === 'object' ? shop : {};
  const methods = Array.isArray(safeShop.paymentMethods) ? safeShop.paymentMethods : [];
  const paymentInfo = invoice.is_online_payment && (safeShop.accountNumber || methods.length);
  const itemRows = items
    .map(
      (item, index) => `
      <tbody class="item">
        <tr><th scope="row" class="item-name" colspan="3">${escapeHtml(getReceiptItemName(item))}</th></tr>
        <tr class="item-values">
          <td>${receiptQuantityFormatter.format(item.quantity)}</td>
          <td>${formatReceiptAmount(toReceiptCents(item.unit_price))}</td>
          <td>${formatReceiptAmount(itemAmounts[index])}</td>
        </tr>
      </tbody>`
    )
    .join('');

  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:;">
  <style>
    @page { margin: 0; }
    * { box-sizing: border-box; }
    html { font-size: 11pt; }
    body {
      inline-size: ${safePaperWidth}mm;
      margin: 0;
      color: #000;
      background: #fff;
      font-family: Arial, "Liberation Sans", sans-serif;
      font-size: .8rem;
      line-height: 1.25;
    }
    .receipt {
      inline-size: ${safePrintableWidth}mm;
      margin-inline: auto;
      padding-block: 3mm;
      overflow-wrap: anywhere;
    }
    header, footer { text-align: center; }
    h1 { margin: 0 0 1.2mm; font-size: 1.18rem; line-height: 1.1; }
    p { margin: .65mm 0; }
    .meta {
      margin-block-start: 2mm;
      border-block: 1px solid #000;
      padding-block: 1.2mm;
    }
    .amount-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, max-content);
      gap: 1.4mm;
    }
    .amount-row > :last-child { text-align: end; font-variant-numeric: tabular-nums; }
    table { inline-size: 100%; border-collapse: collapse; table-layout: fixed; }
    col.qty { inline-size: 22%; }
    col.price { inline-size: 33%; }
    col.total { inline-size: 45%; }
    thead { border-block-end: 1px solid #000; }
    thead th { padding-block: 1.1mm; font-weight: 700; text-align: end; }
    thead th:first-child, .item-values td:first-child { text-align: start; }
    .item { break-inside: avoid; border-block-end: 1px dashed #000; }
    .item-name { padding-block-start: 1.4mm; text-align: start; }
    .item-values td { padding-block: .35mm 1.25mm; text-align: end; font-variant-numeric: tabular-nums; }
    .summary { margin-block-start: 1.4mm; break-inside: avoid; }
    .summary > div { padding-block: .4mm; }
    .total-paid {
      margin-block-start: 1mm;
      border-block-start: 1px solid #000;
      font-size: .98rem;
      font-weight: 700;
    }
    .payment {
      border: 1px solid #000;
      padding: 1.3mm;
      margin-block-start: 2mm;
      break-inside: avoid;
    }
    footer { margin-block-start: 2mm; }
  </style>
</head>
<body>
  <main class="receipt">
    <header>
      <h1>${receiptText(safeShop.name) || 'SA FISH PLUS'}</h1>
      ${safeShop.address ? `<p>${receiptText(safeShop.address)}</p>` : ''}
      ${safeShop.phone ? `<p>${receiptText(safeShop.phone)}</p>` : ''}
    </header>
    <section class="meta">
      <div class="amount-row"><span>Invoice</span><strong>${receiptText(invoice.invoice_number)}</strong></div>
      <div class="amount-row"><span>Date</span><span>${escapeHtml(formatReceiptDate(invoice.created_at))}</span></div>
      <div class="amount-row"><span>Payment</span><span>${invoice.is_online_payment ? 'Online' : 'Cash'}</span></div>
    </section>
    <table aria-label="Purchased items">
      <colgroup><col class="qty"><col class="price"><col class="total"></colgroup>
      <thead><tr><th scope="col">Qty</th><th scope="col">Unit price</th><th scope="col">Amount</th></tr></thead>
      ${itemRows}
    </table>
    <section class="summary">
      <div>${items.length} ${items.length === 1 ? 'item' : 'items'}</div>
      ${discount || adjustment ? amountRow('Subtotal', subtotal) : ''}
      ${adjustment ? amountRow(roundingLabel, adjustment) : ''}
      ${discount ? amountRow('Discount', -discount) : ''}
      ${amountRow('Total paid', total, 'total-paid')}
    </section>
    ${
      paymentInfo
        ? `<section class="payment">
        <strong>Payment information</strong>
        ${safeShop.accountNumber ? `<p>${receiptText(safeShop.accountNumber)}</p>` : ''}
        ${methods.map((method) => `<p>${receiptText(method.service)} - ${receiptText(method.name)}</p>`).join('')}
      </section>`
        : ''
    }
    <footer>Thank you for your business!</footer>
  </main>
</body>
</html>`;
}

module.exports = { generateReceiptHtml, escapeHtml };
