// Main-process validation adapter wiring centralized shared schemas to live config.json bounds.

const { getValidationConfig } = require('./config');
const shared = require('../shared/validation/index.mjs');

function getLiveBounds() {
  try {
    return getValidationConfig();
  } catch {
    return shared.DEFAULT_CONFIG.validation;
  }
}

function validateFishData(data) {
  return shared.validateFishPayload(data, getLiveBounds());
}

function validateSupplierData(data) {
  return shared.validateSupplierPayload(data);
}

function validateRestockData(input, options = {}) {
  return shared.validateRestockInput(input, getLiveBounds(), options);
}

function validateTransactionData(data, options = {}) {
  return shared.validateTransactionPayload(data, getLiveBounds(), options);
}

function validateId(id, fieldName = 'ID') {
  const res = shared.validatePositiveId(id, { field: fieldName });
  if (!res.ok) {
    return shared.createValidationFailure({ id: res.issue });
  }
  return { success: true, data: res.value };
}

function validateDate(dateStr, fieldName = 'Date', options = {}) {
  const res = shared.validateCalendarDate(dateStr, {
    field: fieldName,
    allowFuture: options.allowFuture === true,
    now: options.now
  });
  if (!res.ok) {
    return shared.createValidationFailure({ date: res.issue });
  }
  return { success: true, data: res.value };
}

module.exports = {
  ...shared,
  getLiveBounds,
  validateFishData,
  validateSupplierData,
  validateRestockData,
  validateTransactionData,
  validateId,
  validateDate
};
