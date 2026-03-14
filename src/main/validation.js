const { getConfig } = require('./config');

/**
 * Validates that an ID is a positive integer.
 * @param {*} id - The value to validate.
 * @param {string} fieldName - Field name for error message.
 * @returns {string|null} - Error message or null if valid.
 */
function validateId(id, fieldName = 'ID') {
  if (id === undefined || id === null) {
    return `${fieldName} is required.`;
  }
  const num = Number(id);
  if (!Number.isInteger(num) || num <= 0) {
    return `${fieldName} must be a positive integer.`;
  }
  return null;
}

/**
 * Validates a date string matches YYYY-MM-DD format and is a real date.
 * @param {*} dateStr - The date string to validate.
 * @param {string} fieldName - Field name for error message.
 * @returns {string|null} - Error message or null if valid.
 */
function validateDate(dateStr, fieldName = 'Date') {
  if (!dateStr || typeof dateStr !== 'string') {
    return `${fieldName} is required.`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return `${fieldName} must be in YYYY-MM-DD format.`;
  }
  const parsed = new Date(dateStr + 'T00:00:00');
  if (isNaN(parsed.getTime())) {
    return `${fieldName} is not a valid date.`;
  }
  return null;
}

/**
 * Validates a number is within specific bounds.
 * @param {number|string} value - The value to validate.
 * @param {number} min - Minimum allowed value.
 * @param {number} max - Maximum allowed value.
 * @param {string} fieldName - Field name for error message.
 * @returns {string|null} - Error message or null if valid.
 */
function validateNumber(value, min, max, fieldName) {
  const num = parseFloat(value);
  if (isNaN(num)) {
    return `${fieldName} must be a valid number.`;
  }
  if (num < min) {
    return `${fieldName} cannot be less than ${min}.`;
  }
  if (num > max) {
    return `${fieldName} cannot be greater than ${max}.`;
  }
  return null;
}

/**
 * Validates a string is present and within length limits.
 * @param {string} value - The string to validate.
 * @param {number} maxLength - Maximum allowed characters.
 * @param {string} fieldName - Field name for error message.
 * @param {boolean} required - Whether the field can be empty.
 * @returns {string|null} - Error message or null if valid.
 */
function validateString(value, maxLength, fieldName, required = true) {
  if (required && (!value || value.trim() === '')) {
    return `${fieldName} is required.`;
  }
  if (value && value.length > maxLength) {
    return `${fieldName} cannot exceed ${maxLength} characters.`;
  }
  return null;
}

/**
 * Validates incoming fish data.
 * @param {Object} data - Processed form data for adding/editing fish.
 * @returns {Promise<string|null>} - Returns error message string or null if entirely valid.
 */
async function validateFishData(data) {
  try {
    const configData = getConfig();
    const config = configData.data
      ? configData.data.validation
      : {
          maxNameLength: 50
        };

    const nameErr = validateString(data.name, config.maxNameLength || 50, 'Fish Name');
    if (nameErr) return nameErr;

    return null;
  } catch (e) {
    return `Validation configuration error: ${e.message}`;
  }
}

/**
 * Validates incoming supplier data.
 * @param {Object} data - Processed form data for adding/editing suppliers.
 * @returns {string|null} - Returns error message string or null if valid.
 */
function validateSupplierData(data) {
  const nameErr = validateString(data.name, 100, 'Supplier Name');
  if (nameErr) return nameErr;

  if (data.mobile) {
    const cleanMobile = data.mobile.replace(/[\s-()]/g, '');
    if (!/^[+]?[0-9]{8,15}$/.test(cleanMobile)) {
      return 'Mobile must be a valid phone number (8-15 digits).';
    }
  }

  if (data.shop_name) {
    const shopErr = validateString(data.shop_name, 100, 'Shop Name', false);
    if (shopErr) return shopErr;
  }

  if (data.address) {
    const addrErr = validateString(data.address, 255, 'Address', false);
    if (addrErr) return addrErr;
  }

  return null;
}

/**
 * Validates invoice transaction data.
 * @param {Object} data - Transaction payload array of items.
 * @returns {Promise<string|null>} - Returns error message string or null if valid.
 */
async function validateTransactionData(data) {
  if (!data || !data.items || !Array.isArray(data.items) || data.items.length === 0) {
    return 'Transaction must contain at least one valid item.';
  }

  try {
    const configData = getConfig();
    const config = configData.data
      ? configData.data.validation
      : {
          minQuantity: 0.01,
          maxQuantity: 10000
        };

    for (let i = 0; i < data.items.length; i++) {
      const item = data.items[i];
      if (!item.fish_id) return `Item at row ${i + 1} is missing a Fish ID.`;

      const qtyErr = validateNumber(
        item.quantity,
        config.minQuantity,
        config.maxQuantity,
        `Quantity at row ${i + 1}`
      );
      if (qtyErr) return qtyErr;

      // Sale price is dynamic — must be provided per item and must be > 0
      // The sales table has CHECK(unit_price > 0), so 0 would crash the DB
      const priceErr = validateNumber(
        item.selling_price,
        0.01,
        100000,
        `Selling price at row ${i + 1}`
      );
      if (priceErr) return priceErr;
    }

    // Validate per-invoice discount if provided
    if (data.discount !== undefined && data.discount !== null) {
      const discountErr = validateNumber(data.discount, 0, 1000000, 'Discount');
      if (discountErr) return discountErr;
    }

    return null; // Validated
  } catch (e) {
    return `Validation configuration error: ${e.message}`;
  }
}

module.exports = {
  validateFishData,
  validateSupplierData,
  validateTransactionData,
  validateNumber,
  validateString,
  validateId,
  validateDate
};
