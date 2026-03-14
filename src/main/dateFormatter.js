// Date and currency formatting utilities for receipt generation (main process)
// Uses CommonJS as required by the main process

/**
 * Format a date string for receipt display.
 * Uses manual formatting to avoid ur-PK locale bugs with toLocaleString().
 *
 * @param {string} dateStr - Date string from SQLite (YYYY-MM-DD HH:MM:SS)
 * @param {string} _language - 'en' or 'ur'
 * @returns {string} Formatted date string (e.g., "28/02/2026 01:38 PM")
 */
function formatReceiptDate(dateStr, _language = 'en') {
  if (!dateStr) return '';

  // SQLite stores dates without timezone — treat as local time
  const date = new Date(dateStr.replace(' ', 'T'));
  if (isNaN(date.getTime())) return dateStr;

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();

  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const hoursStr = String(hours).padStart(2, '0');

  return `${day}/${month}/${year} ${hoursStr}:${minutes} ${ampm}`;
}

/**
 * Format currency for receipt display.
 * Uses toLocaleString for proper thousand separators.
 *
 * @param {number} amount
 * @returns {string} Formatted currency (e.g., "Rs 1,200")
 */
function formatReceiptCurrency(amount) {
  if (amount == null || isNaN(amount)) return 'Rs 0';
  return `Rs ${Math.round(amount).toLocaleString('en-PK')}`;
}

module.exports = { formatReceiptDate, formatReceiptCurrency };
