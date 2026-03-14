// Validation utilities for SA Fish Plus
// Implements FR-2.19 to FR-2.24

// Default validation config (can be overridden)
const DEFAULT_CONFIG = {
  minPrice: 0.01,
  maxPrice: 100000,
  minQuantity: 0,
  maxQuantity: 10000,
  maxNameLength: 50
};

export function validateName(name, t, maxLength = DEFAULT_CONFIG.maxNameLength) {
  if (!name || name.trim() === '') {
    return t
      ? t('inventory.validation.nameRequired', 'Fish name is required')
      : 'Fish name is required';
  }
  if (name.length > maxLength) {
    return t
      ? t('inventory.validation.nameTooLong', {
          max: maxLength,
          defaultValue: `Fish name cannot exceed ${maxLength} characters`
        })
      : `Fish name cannot exceed ${maxLength} characters`;
  }
  return null;
}

export function validatePrice(price, fieldName = 'Price', t, config = DEFAULT_CONFIG) {
  const priceNum = parseFloat(price);
  if (isNaN(priceNum)) {
    return t
      ? t('inventory.validation.invalidNumber', {
          field: fieldName,
          defaultValue: `${fieldName} must be a valid number`
        })
      : `${fieldName} must be a valid number`;
  }
  if (priceNum < config.minPrice) {
    return t
      ? t('inventory.validation.priceInvalid', {
          field: fieldName,
          min: config.minPrice,
          max: config.maxPrice,
          defaultValue: `${fieldName} must be at least ${config.minPrice}`
        })
      : `${fieldName} must be at least ${config.minPrice}`;
  }
  if (priceNum > config.maxPrice) {
    return t
      ? t('inventory.validation.priceInvalid', {
          field: fieldName,
          min: config.minPrice,
          max: config.maxPrice,
          defaultValue: `${fieldName} cannot exceed ${config.maxPrice}`
        })
      : `${fieldName} cannot exceed ${config.maxPrice}`;
  }
  return null;
}

export function validateQuantity(quantity, t, config = DEFAULT_CONFIG) {
  const quantityNum = parseFloat(quantity);
  if (isNaN(quantityNum)) {
    return t
      ? t('inventory.validation.quantityRequired', 'Quantity must be a valid number')
      : 'Quantity must be a valid number';
  }
  if (quantityNum < config.minQuantity) {
    return t
      ? t('inventory.validation.quantityInvalid', {
          min: config.minQuantity,
          max: config.maxQuantity,
          defaultValue: `Quantity must be at least ${config.minQuantity}`
        })
      : `Quantity must be at least ${config.minQuantity}`;
  }
  if (quantityNum > config.maxQuantity) {
    return t
      ? t('inventory.validation.quantityInvalid', {
          min: config.minQuantity,
          max: config.maxQuantity,
          defaultValue: `Quantity cannot exceed ${config.maxQuantity}`
        })
      : `Quantity cannot exceed ${config.maxQuantity}`;
  }
  return null;
}

export function validateSaleQuantity(quantity, availableStock, t) {
  const quantityNum = parseFloat(quantity);
  if (isNaN(quantityNum) || quantityNum <= 0) {
    return t
      ? t('inventory.validation.quantityRequired', 'Quantity must be greater than 0')
      : 'Quantity must be greater than 0';
  }
  if (quantityNum > availableStock) {
    const unit = t ? t('units.kg', 'KG') : 'KG';
    return t
      ? t('sales.insufficientStock', {
          available: availableStock,
          unit: unit,
          defaultValue: `Insufficient stock. Available: ${availableStock} ${unit}`
        })
      : `Insufficient stock. Available: ${availableStock} ${unit}`;
  }
  return null;
}

export function validateSupplier(values, t) {
  return {
    name: validateName(values.name, t, 100),
    mobile:
      values.mobile && !/^[+]?[0-9]{8,15}$/.test(values.mobile.replace(/[\s-()]/g, ''))
        ? t
          ? t(
              'supplier.validation.mobileInvalid',
              'Mobile must be a valid phone number (8-15 digits)'
            )
          : 'Mobile must be a valid phone number (8-15 digits)'
        : null,
    shop_name:
      values.shop_name && values.shop_name.length > 100
        ? t
          ? t('supplier.validation.shopNameTooLong', 'Shop Name cannot exceed 100 characters')
          : 'Shop Name cannot exceed 100 characters'
        : null,
    address:
      values.address && values.address.length > 255
        ? t
          ? t('supplier.validation.addressTooLong', 'Address cannot exceed 255 characters')
          : 'Address cannot exceed 255 characters'
        : null
  };
}

export function validateFishForm(values, t, config = DEFAULT_CONFIG) {
  return {
    name: validateName(values.name, t, config.maxNameLength)
  };
}

export function hasErrors(errors) {
  return Object.values(errors).some((error) => error !== null);
}
