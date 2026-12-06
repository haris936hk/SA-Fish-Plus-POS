// Date and currency formatting utilities for receipts in the main process.

const receiptDateFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Karachi'
});

const receiptAmountFormatter = new Intl.NumberFormat('en-PK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  trailingZeroDisplay: 'stripIfInteger'
});

function formatReceiptDate(dateStr) {
  if (!dateStr) return '';

  const date = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr)
    ? new Date(dateStr.replace(' ', 'T') + 'Z')
    : new Date(dateStr);

  return Number.isNaN(date.getTime()) ? dateStr : receiptDateFormatter.format(date).toUpperCase();
}

function toReceiptCents(amount) {
  const value = Number(amount);
  const magnitude = Math.abs(value);
  return Math.sign(value) * Math.round((magnitude + magnitude * Number.EPSILON) * 100);
}

function formatReceiptAmount(cents) {
  return receiptAmountFormatter.format(cents / 100);
}

function formatReceiptCurrency(cents) {
  const amount = formatReceiptAmount(Math.abs(cents));
  return `${cents < 0 ? '-' : ''}Rs ${amount}`;
}

module.exports = { formatReceiptDate, toReceiptCents, formatReceiptAmount, formatReceiptCurrency };
