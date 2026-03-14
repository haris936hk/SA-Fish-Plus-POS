// Receipt HTML template generator for SA Fish Plus
// Generates a self-contained HTML document for printing via hidden BrowserWindow.
// Chromium handles all font rendering, BiDi/RTL, and CSS layout natively.

const { formatReceiptDate, formatReceiptCurrency } = require('./dateFormatter');
const path = require('path');
const fs = require('fs');

/**
 * Generate a self-contained HTML receipt string.
 * CSS direction: rtl automatically handles column order and text alignment.
 *
 * @param {Object} invoiceData - Invoice record from DB
 * @param {Array}  items       - Sale items with fish_name, quantity, unit_price, total_amount
 * @param {Object} opts        - { language, shop, labels }
 * @returns {string} Complete HTML document
 */
function generateReceiptHtml(invoiceData, items, opts = {}) {
    const isUrdu = opts.language === 'ur';
    const dir = isUrdu ? 'rtl' : 'ltr';
    const labels = opts.labels || {};
    const shop = opts.shop || {};

    // Load logo as base64 data URI for embedding in receipt HTML
    let logoDataUri = '';
    try {
        const logoPath = path.join(__dirname, '..', '..', 'resources', 'icon.png');
        const logoBuffer = fs.readFileSync(logoPath);
        logoDataUri = `data:image/png;base64,${logoBuffer.toString('base64')}`;
    } catch {
        // Logo not found — receipt will render without it
    }

    const formattedDate = formatReceiptDate(invoiceData.created_at, opts.language);
    const totalItems = items.length;

    // Build item rows — no currency prefix in table cells, just plain numbers
    const itemRows = items
        .map((item) => {
            const name = item.fish_name;
            return `
            <tr>
                <td class="col-item">${escapeHtml(name)}</td>
                <td class="col-qty">${parseFloat(item.quantity).toFixed(2)}</td>
                <td class="col-price">${Math.round(item.unit_price).toLocaleString('en-PK')}</td>
                <td class="col-total">${Math.round(item.total_amount).toLocaleString('en-PK')}</td>
            </tr>`;
        })
        .join('\n');

    // Discount calculations
    const discountAmount = Number(invoiceData.discount) || 0;
    const subtotalBeforeDiscount = invoiceData.total_amount + discountAmount;
    const hasDiscount = discountAmount > 0;

    // Calculate page height dynamically: base + per-item + optional payment section + optional discount
    // Base covers: header(12) + meta(10) + table-header(5) + summary(12) + footer(8) + padding(3) = ~50mm
    const hasPaymentInfo =
        opts.showPaymentInfo &&
        (shop.accountNumber || (shop.paymentMethods && shop.paymentMethods.length));
    const baseHeightMm = 60 + (hasPaymentInfo ? 20 : 0) + (hasDiscount ? 10 : 0);
    const perItemMm = 5;
    const pageHeightMm = baseHeightMm + totalItems * perItemMm;

    return `<!DOCTYPE html>
<html lang="${isUrdu ? 'ur' : 'en'}" dir="${dir}">
<head>
    <meta charset="UTF-8">
    <style>
        @page {
            size: 80mm ${pageHeightMm}mm;
            margin: 0;
        }

        @font-face {
            font-family: 'NotoArabic';
            src: local('Noto Sans Arabic'), local('Segoe UI'), local('Tahoma');
            unicode-range: U+0600-06FF, U+0750-077F, U+FB50-FDFF, U+FE70-FEFF;
        }

        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            width: 80mm;
            font-family: 'Noto Sans Arabic', 'Segoe UI', 'Tahoma', 'Arial', 'Helvetica Neue', sans-serif;
            font-size: 10px;
            color: #000;
            direction: ${dir};
            padding: 6px 10px;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }

        /* ===== HEADER ===== */
        .header {
            text-align: center;
            margin-bottom: 6px;
        }

        .shop-logo {
            width: 40px;
            height: 40px;
            margin: 0 auto 4px auto;
            display: block;
        }

        .shop-name {
            font-size: 11px;
            font-weight: 700;
            margin-bottom: 3px;
            letter-spacing: 0.5px;
        }

        .shop-detail {
            font-size: 9px;
            color: #444;
            margin-bottom: 1px;
        }

        /* Force LTR direction for phone numbers and addresses to prevent BiDi reordering */
        .ltr-text {
            direction: ltr;
            unicode-bidi: isolate;
        }

        /* ===== DIVIDER ===== */
        .divider {
            border: none;
            border-top: 1px dashed #000;
            margin: 5px 0;
        }

        /* ===== INVOICE META ===== */
        .meta-row {
            display: flex;
            justify-content: space-between;
            font-size: 9px;
            margin-bottom: 2px;
        }

        .meta-label {
            font-weight: 700;
        }

        .invoice-number {
            font-size: 10px;
            font-weight: 700;
        }

        /* ===== ITEMS TABLE ===== */
        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 9px;
        }

        thead th {
            font-weight: 700;
            padding: 3px 2px;
            border-bottom: 1px dashed #000;
        }

        tbody td {
            padding: 2px 2px;
        }

        tbody tr:last-child td {
            border-bottom: 1px dashed #000;
            padding-bottom: 3px;
        }

        /* Column sizing and alignment — CSS direction:rtl auto-flips start/end */
        .col-item  { text-align: start; width: 45%; }
        .col-qty   { text-align: center; width: 12%; }
        .col-price { text-align: center; width: 20%; }
        .col-total { text-align: end; width: 23%; }

        th.col-item  { text-align: start; }
        th.col-qty   { text-align: center; }
        th.col-price { text-align: center; }
        th.col-total { text-align: end; }

        /* ===== ITEM COUNT + SUBTOTAL ===== */
        .summary-section {
            margin-top: 2px;
        }

        .item-count {
            font-size: 9px;
            color: #555;
            text-align: start;
            margin-bottom: 2px;
        }

        .subtotal-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-top: 2px;
        }

        .subtotal-label {
            font-size: 11px;
            font-weight: 700;
        }

        .subtotal-amount {
            font-size: 12px;
            font-weight: 700;
        }

        /* ===== PAYMENT INFO ===== */
        .payment-box {
            border: 1px dashed #999;
            padding: 5px 6px;
            margin-top: 8px;
        }

        /* ===== DISCOUNT & GRAND TOTAL ===== */
        .discount-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-top: 1px;
        }

        .discount-label {
            font-size: 9px;
            color: #555;
        }

        .discount-amount {
            font-size: 9px;
            color: #555;
        }

        .grand-total-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding-top: 3px;
            border-top: 1px dashed #000;
            margin-top: 2px;
        }

        .grand-total-label {
            font-size: 11px;
            font-weight: 700;
        }

        .grand-total-amount {
            font-size: 13px;
            font-weight: 700;
        }

        .payment-title {
            font-size: 8px;
            font-weight: 700;
            color: #333;
            margin-bottom: 4px;
            text-align: center;
        }

        .payment-account {
            font-size: 11px;
            font-weight: 700;
            text-align: center;
            margin-bottom: 4px;
            letter-spacing: 1px;
            direction: ltr;
            unicode-bidi: isolate;
        }

        .payment-method {
            font-size: 8px;
            color: #444;
            text-align: center;
            margin-bottom: 1px;
        }

        /* ===== FOOTER ===== */
        .footer {
            text-align: center;
            margin-top: 8px;
            font-size: 9px;
            font-style: italic;
        }
    </style>
</head>
<body>
    <!-- Shop Header -->
    <div class="header">
        ${logoDataUri ? `<img class="shop-logo" src="${logoDataUri}" alt="Logo">` : ''}
        <div class="shop-name">${escapeHtml(shop.name || '')}</div>
        <div class="shop-detail"><span class="ltr-text">${escapeHtml(shop.address || '')}</span></div>
        <div class="shop-detail"><span class="ltr-text">${escapeHtml(shop.phone || '')}</span></div>
    </div>

    <hr class="divider">

    <!-- Invoice Metadata -->
    <div class="meta-row">
        <span class="meta-label">${escapeHtml(labels.invoiceNo || 'Invoice No.')}</span>
        <span class="invoice-number ltr-text">${escapeHtml(invoiceData.invoice_number || '')}</span>
    </div>
    <div class="meta-row">
        <span class="meta-label">${escapeHtml(labels.date || 'Date')}</span>
        <span class="ltr-text">${escapeHtml(formattedDate)}</span>
    </div>

    <hr class="divider">

    <!-- Items Table -->
    <table>
        <thead>
            <tr>
                <th class="col-item">${escapeHtml(labels.item || 'Item')}</th>
                <th class="col-qty">${escapeHtml(labels.qty || 'Qty')}</th>
                <th class="col-price">${escapeHtml(labels.price || 'Price')}</th>
                <th class="col-total">${escapeHtml(labels.total || 'Total')}</th>
            </tr>
        </thead>
        <tbody>
            ${itemRows}
        </tbody>
    </table>

    <!-- Item Count + Subtotal -->
    <div class="summary-section">
        <div class="item-count"><span dir="ltr">${totalItems}</span> ${escapeHtml(labels.itemCount || (totalItems === 1 ? 'item' : 'items'))}</div>
        ${discountAmount > 0
            ? `
        <div class="subtotal-row">
            <span class="subtotal-label">${escapeHtml(labels.subtotal || 'Subtotal')}</span>
            <span class="subtotal-amount">${formatReceiptCurrency(subtotalBeforeDiscount)}</span>
        </div>
        <div class="discount-row">
            <span class="discount-label">${escapeHtml(labels.discount || 'Discount')}</span>
            <span class="discount-amount">- ${formatReceiptCurrency(discountAmount)}</span>
        </div>
        <div class="grand-total-row">
            <span class="grand-total-label">${escapeHtml(labels.grandTotal || 'Grand Total')}</span>
            <span class="grand-total-amount">${formatReceiptCurrency(invoiceData.total_amount)}</span>
        </div>
        `
            : `
        <div class="subtotal-row">
            <span class="subtotal-label">${escapeHtml(labels.subtotal || 'Subtotal')}</span>
            <span class="subtotal-amount">${formatReceiptCurrency(invoiceData.total_amount)}</span>
        </div>
        `
        }
    </div>

    <!-- Payment Info (only shown for online payments) -->
    ${opts.showPaymentInfo &&
            (shop.accountNumber || (shop.paymentMethods && shop.paymentMethods.length))
            ? `
    <div class="payment-box">
        <div class="payment-title">${escapeHtml(labels.paymentInfo || 'Payment Information')}</div>
        ${shop.accountNumber ? `<div class="payment-account">${escapeHtml(shop.accountNumber)}</div>` : ''}
        ${(shop.paymentMethods || []).map((m) => `<div class="payment-method">${escapeHtml(m.service)} &mdash; ${escapeHtml(m.name)}</div>`).join('\n        ')}
    </div>`
            : ''
        }

    <!-- Footer -->
    <div class="footer">${escapeHtml(labels.thankYou || 'Thank you!')}</div>
</body>
</html>`;
}

/**
 * Escape HTML special characters to prevent XSS.
 * @param {string} text
 * @returns {string}
 */
function escapeHtml(text) {
    if (!text) return '';
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

module.exports = { generateReceiptHtml };
