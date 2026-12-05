// Stock status utilities for SA Fish Plus
// Implements FR-2.13 to FR-2.17

/**
 * Get stock status based on quantity
 * FR-2.14: Out of Stock when quantity = 0
 * FR-2.15: Low Stock when quantity < 10
 * FR-2.16: Adequate when quantity 10-49
 * FR-2.17: Good when quantity >= 50
 */
export function getStockStatus(quantity) {
  if (quantity === 0) {
    return {
      key: 'outOfStock',
      label: 'Out of Stock',
      color: 'red',
      variant: 'filled'
    };
  }
  if (quantity < 10) {
    return {
      key: 'low',
      label: 'Low Stock',
      color: 'orange',
      variant: 'filled'
    };
  }
  if (quantity < 50) {
    return {
      key: 'adequate',
      label: 'Adequate',
      color: 'gray',
      variant: 'light'
    };
  }
  return {
    key: 'good',
    label: 'Good',
    color: 'teal',
    variant: 'light'
  };
}

/**
 * Get alert level for low stock items (dashboard)
 */
export function getAlertLevel(quantity, thresholds = { warning: 10, critical: 5 }) {
  if (quantity === 0) {
    return {
      level: 'out_of_stock',
      color: 'red',
      title: 'Out of Stock',
      icon: 'alert-circle'
    };
  }
  if (quantity <= thresholds.critical) {
    return {
      level: 'critical',
      color: 'red',
      title: 'Critical Stock Level',
      icon: 'alert-triangle'
    };
  }
  if (quantity <= thresholds.warning) {
    return {
      level: 'warning',
      color: 'orange',
      title: 'Low Stock Warning',
      icon: 'alert-circle'
    };
  }
  return {
    level: 'ok',
    color: 'green',
    title: 'Stock OK',
    icon: 'check-circle'
  };
}

/**
 * Format currency value
 */
export function formatCurrency(value, currency = 'PKR') {
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  }).format(value);
}

/**
 * Format quantity with unit
 */
export function formatQuantity(quantity) {
  const formatted = parseFloat(quantity).toFixed(2);
  return `${formatted} KG`;
}

/**
 * Helper to parse date string ensuring UTC interpretation for SQLite dates
 */
function parseDate(dateString) {
  if (!dateString) return new Date();

  // Check for SQLite format "YYYY-MM-DD HH:MM:SS" (no T, no Z)
  // and convert to "YYYY-MM-DDTHH:MM:SSZ" to ensure UTC interpretation
  if (typeof dateString === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateString)) {
    return new Date(dateString.replace(' ', 'T') + 'Z');
  }
  return new Date(dateString);
}

/**
 * Format date for display
 */
export function formatDate(dateString) {
  const formatted = parseDate(dateString).toLocaleDateString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  });
  return `\u200E${formatted}`;
}

/**
 * Format date and time for display
 */
export function formatDateTime(dateString) {
  const formatted = parseDate(dateString).toLocaleString('en-GB', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  return `\u200E${formatted}`;
}
