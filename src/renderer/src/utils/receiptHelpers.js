/**
 * Build the print options object for receipt printing.
 * Uses shop data from config and i18n translations.
 * Centralizes receipt label construction — used by both Sales.jsx and Reports.jsx.
 *
 * @param {Function} t - i18next translation function
 * @param {Object} i18n - i18next instance
 * @param {Object} shopConfig - Shop config from electron.getConfig().data.shop
 * @returns {Object} printOpts for electron.printReceipt()
 */
export function buildPrintOpts(t, i18n, shopConfig = {}) {
  return {
    language: i18n.language,
    shop: {
      name: shopConfig.name || 'SA FISH PLUS',
      address: shopConfig.address || '',
      phone: shopConfig.phone || '',
      accountNumber: shopConfig.accountNumber || '',
      paymentMethods: shopConfig.paymentMethods || []
    },
    labels: {
      invoiceNo: t('invoice.invoiceNo', 'Invoice No.'),
      date: t('invoice.date', 'Date'),
      item: t('invoice.item', 'Item'),
      qty: t('invoice.qty', 'Qty'),
      price: t('invoice.price', 'Price'),
      total: t('invoice.total', 'Total'),
      subtotal: t('invoice.subtotal', 'Subtotal'),
      discount: t('invoice.discount', 'Discount'),
      grandTotal: t('invoice.grandTotal', 'Grand Total'),
      itemCount: t('invoice.itemCount', 'items'),
      paymentInfo: t('invoice.paymentInfo', 'Payment Information'),
      thankYou: t('invoice.thankYou', 'Thank you for your business!')
    }
  };
}
