// Renderer validation utilities — thin wrapper over centralized src/shared/validation/ schemas.
// Eliminates duplicated business validation logic between main and renderer.

import {
  DEFAULT_CONFIG,
  validateFishPayload,
  validateSupplierPayload,
  validateRestockInput,
  validateTransactionPayload,
  validateReceiptPrinterSettings,
  validateNormalizedString,
  parseStrictDecimal
} from '../../../shared/validation/index.mjs';
import { translateFieldErrors, translateIssue } from './errorMessages';

export function validateName(name, t, maxLength = DEFAULT_CONFIG.validation.maxNameLength) {
  const res = validateNormalizedString(name, {
    field: 'Fish Name',
    required: true,
    maxLength
  });
  return res.ok ? null : translateIssue(res.issue, t);
}

export function validatePrice(price, fieldName = 'Price', t, config = DEFAULT_CONFIG.validation) {
  const res = parseStrictDecimal(price, {
    maxDecimals: 2,
    min: config.minPrice,
    max: config.maxPrice,
    allowString: true,
    field: fieldName
  });
  return res.ok ? null : translateIssue(res.issue, t);
}

export function validateQuantity(quantity, t, config = DEFAULT_CONFIG.validation) {
  const res = parseStrictDecimal(quantity, {
    maxDecimals: 3,
    min: config.minQuantity,
    max: config.maxQuantity,
    allowString: true,
    field: 'Quantity'
  });
  return res.ok ? null : translateIssue(res.issue, t);
}

export function validateSaleQuantity(
  quantity,
  availableStock,
  t,
  config = DEFAULT_CONFIG.validation
) {
  const baseErr = validateQuantity(quantity, t, config);
  if (baseErr) return baseErr;
  const num = Number(quantity);
  if (num > availableStock) {
    const unit = t ? t('units.kg', 'kg') : 'kg';
    return t
      ? t('sales.insufficientStock', {
          available: availableStock,
          max: availableStock,
          unit,
          defaultValue: `Insufficient stock. Available: ${availableStock} ${unit}`
        })
      : `Insufficient stock. Available: ${availableStock} ${unit}`;
  }
  return null;
}

export function validateSupplier(values, t) {
  const res = validateSupplierPayload({
    name: values?.name ?? '',
    mobile: values?.mobile ?? '',
    shop_name: values?.shop_name ?? '',
    address: values?.address ?? ''
  });
  if (res.success) {
    return { name: null, mobile: null, shop_name: null, address: null };
  }
  const translated = translateFieldErrors(res.fieldErrors, t);
  return {
    name: translated.name || null,
    mobile: translated.mobile || null,
    shop_name: translated.shop_name || null,
    address: translated.address || null
  };
}

export function validateFishForm(values, t, config = DEFAULT_CONFIG.validation) {
  const res = validateFishPayload({ name: values?.name ?? '' }, config);
  if (res.success) return { name: null };
  const translated = translateFieldErrors(res.fieldErrors, t);
  return { name: translated.name || null };
}

export function validateRestockForm(
  values,
  t,
  config = DEFAULT_CONFIG.validation,
  unitType = 'kg'
) {
  const res = validateRestockInput(
    {
      fishId: values.fishId,
      supplierId: values.supplierId ? Number(values.supplierId) : null,
      amount: values.amount === '' ? undefined : Number(values.amount),
      purchasePrice: values.purchasePrice === '' ? undefined : Number(values.purchasePrice)
    },
    config,
    { unitType }
  );
  if (res.success) {
    return { supplierId: null, amount: null, purchasePrice: null };
  }
  const translated = translateFieldErrors(res.fieldErrors, t);
  return {
    supplierId: translated.supplierId || null,
    amount: translated.amount || null,
    purchasePrice: translated.purchasePrice || null
  };
}

export function hasErrors(errors) {
  return Object.values(errors).some((error) => error !== null && error !== undefined);
}

export { validateTransactionPayload, validateReceiptPrinterSettings };
