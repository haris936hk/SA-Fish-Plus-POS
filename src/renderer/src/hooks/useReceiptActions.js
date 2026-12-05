import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useElectron } from './useElectron';

export function useReceiptActions() {
  const { t } = useTranslation();
  const { printReceipt, saveReceiptPdf } = useElectron();
  const busy = useRef(false);
  const [pending, setPending] = useState(null);

  const runReceiptAction = async (invoiceId, action) => {
    if (busy.current) {
      return { success: false, message: t('receipt.errors.alreadyPrinting') };
    }

    busy.current = true;
    setPending({ invoiceId, action });
    const fallback = action === 'print' ? 'printFailed' : 'pdfFailed';

    try {
      const result = await (action === 'print'
        ? printReceipt(invoiceId)
        : saveReceiptPdf(invoiceId));
      if (result.success) return result;
      return {
        ...result,
        message: t(`receipt.errors.${result.code || fallback}`, t(`receipt.errors.${fallback}`))
      };
    } catch (error) {
      console.error('Receipt action failed:', error);
      return { success: false, message: t(`receipt.errors.${fallback}`) };
    } finally {
      busy.current = false;
      setPending(null);
    }
  };

  return { pending, runReceiptAction };
}
