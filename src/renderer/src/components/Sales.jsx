// Sales component for SA Fish Plus
// Implements Shopping Cart, Search, and Transactions
// Implements Shopping Cart, Search, and Transactions

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import Fuse from 'fuse.js';
import { getTransliterations } from '../utils/fishTransliterations';
import {
  Title,
  Text,
  Group,
  Stack,
  Button,
  Table,
  LoadingOverlay,
  ActionIcon,
  Modal,
  Alert,
  Badge,
  Paper,
  TextInput,
  UnstyledButton,
  Kbd,
  NumberInput
} from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import {
  IconShoppingCart,
  IconSearch,
  IconPlus,
  IconTrash,
  IconX,
  IconCash,
  IconDeviceMobile,
  IconPrinter,
  IconFileTypePdf
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { useReceiptActions } from '../hooks/useReceiptActions';
import { useValidationConfig } from '../hooks/useValidationConfig';
import { formatCurrency } from '../utils/stockStatus';
import { validateTransactionPayload } from '../utils/validation';
import { translateError } from '../utils/errorMessages';
import {
  fromPaisa,
  multiplyUnitsByPaisa,
  toPaisa,
  toQuantityUnits
} from '../../../shared/validation/index.mjs';
import PageHeader from './PageHeader';
import DataTable from './DataTable';
import ReceiptPrinterSettings from './ReceiptPrinterSettings';

function makeRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sale-${Date.now()}-${Math.random().toString(16).slice(2, 12)}`;
}

export default function Sales() {
  const { t } = useTranslation();

  // ==================== STATE ====================
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  // Data
  const [fishList, setFishList] = useState([]);
  const [cart, setCart] = useState([]);
  const hasCartItems = cart.length > 0;
  const [discount, setDiscount] = useState(0);

  // Search
  const [searchQuery, setSearchQuery] = useState('');
  const catalogRef = useRef(null);
  const cartTableRef = useRef(null);

  // UI
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [clearCartModalOpen, setClearCartModalOpen] = useState(false);
  const [printerSettingsOpen, setPrinterSettingsOpen] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [receiptError, setReceiptError] = useState('');
  const searchInputRef = useRef(null);
  const dialogOpen = checkoutModalOpen || clearCartModalOpen || printerSettingsOpen;

  const electron = useElectron();
  const validationConfig = useValidationConfig();
  const { showSuccess, showError, showWarning } = useNotification();
  const { pending: receiptPending, runReceiptAction } = useReceiptActions();
  const checkoutRequestIdRef = useRef(null);

  useEffect(() => {
    // Invalidate pending checkout requestId whenever cart or discount is edited
    checkoutRequestIdRef.current = null;
  }, [cart, discount]);

  // ==================== CHECKOUT HANDLER (defined early for useHotkeys) ====================
  const handleCheckoutClick = useCallback(() => {
    if (cart.length === 0 || submitting || receiptPending) return;

    const zeroPriceItems = cart.filter(
      (item) => item.selling_price === '' || Number(item.selling_price) <= 0
    );
    if (zeroPriceItems.length > 0) {
      const names = zeroPriceItems.map((item) => item.name).join(', ');
      showWarning(
        t('sales.priceRequired', {
          names
        })
      );
      return;
    }

    const unitMap = new Map(cart.map((item) => [item.id, item.unit_type || 'kg']));
    const validationResult = validateTransactionPayload(
      {
        items: cart.map((item) => ({
          fish_id: item.id,
          quantity: Number(item.quantity),
          selling_price: Number(item.selling_price)
        })),
        isOnlinePayment: false,
        discount: Number(discount) || 0
      },
      validationConfig,
      { unitTypesByFishId: unitMap }
    );
    if (!validationResult.success) {
      showWarning(translateError(validationResult, t));
      return;
    }

    if (!checkoutRequestIdRef.current) {
      checkoutRequestIdRef.current = makeRequestId();
    }
    setCheckoutModalOpen(true);
  }, [cart, discount, submitting, receiptPending, showWarning, t, validationConfig]);

  // Use ref to always get latest function in useHotkeys
  const handleCheckoutRef = useRef(handleCheckoutClick);
  handleCheckoutRef.current = handleCheckoutClick;

  // ==================== KEYBOARD SHORTCUTS ====================
  // Pass empty array as 2nd arg to NOT ignore hotkeys when input is focused
  useHotkeys(
    [
      [
        'F1',
        (e) => {
          if (dialogOpen) return;
          e.preventDefault();
          searchInputRef.current?.focus({ preventScroll: true });
        }
      ],
      [
        'F10',
        (e) => {
          if (dialogOpen) return;
          e.preventDefault();
          handleCheckoutRef.current();
        }
      ],
      [
        'Escape',
        () => {
          if (dialogOpen) return;
          setSearchQuery('');
          searchInputRef.current?.focus({ preventScroll: true });
        }
      ]
      // 'Enter' logic handled in Input onKeyDown
    ],
    []
  );

  // ==================== DATA LOADING ====================
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const fishResult = await electron.getFishList();
      if (fishResult.success) {
        setFishList(fishResult.data);
      } else {
        showError(translateError(fishResult, t, 'errors.loadFailed'));
      }
    } catch {
      showError(t('errors.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [electron, showError, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!loading) searchInputRef.current?.focus({ preventScroll: true });
  }, [loading]);

  useEffect(() => {
    catalogRef.current?.scrollTo(0, 0);
  }, [searchQuery]);

  const keepCartInputVisible = useCallback(() => {
    const table = cartTableRef.current;
    const focusedInput = document.activeElement;
    if (!focusedInput?.matches('input') || !table?.contains(focusedInput)) return;

    const inputRect = focusedInput.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    const visibleTop = tableRect.top + table.querySelector('thead').offsetHeight;
    if (inputRect.top < visibleTop) {
      table.scrollTop += inputRect.top - visibleTop;
    } else if (inputRect.bottom > tableRect.bottom) {
      table.scrollTop += Math.ceil(inputRect.bottom - tableRect.bottom);
    }
  }, []);

  useEffect(() => {
    if (!hasCartItems) return;

    const observer = new ResizeObserver(keepCartInputVisible);
    observer.observe(cartTableRef.current);
    return () => observer.disconnect();
  }, [hasCartItems, keepCartInputVisible]);

  // ==================== HELPERS ====================
  const getDisplayName = (item) => {
    return item.name;
  };

  // Memoized lookup map: O(1) per cart item instead of O(n) fishList.find()
  const fishMap = useMemo(() => {
    const map = new Map();
    for (const f of fishList) {
      map.set(f.id, f);
    }
    return map;
  }, [fishList]);

  // ==================== CART LOGIC ====================

  // Fuse.js instance — re-created only when fishList changes
  const fuse = useMemo(
    () => new Fuse(fishList, { keys: ['name'], threshold: 0.4, distance: 100 }),
    [fishList]
  );

  // Filtered search results (fuzzy + transliteration)
  const filteredFish = useMemo(() => {
    if (!searchQuery) return [];
    const lowerQuery = searchQuery.toLowerCase().trim();

    // Priority: exact ID match
    const idMatch = fishList.find((f) => f.id.toString() === lowerQuery);
    if (idMatch) return [idMatch];

    // Fuzzy search on the original query
    let results = fuse.search(searchQuery).map((r) => r.item);

    // Transliteration: also search mapped alternative names
    const alternatives = getTransliterations(lowerQuery);
    if (alternatives.length > 0) {
      const existingIds = new Set(results.map((r) => r.id));
      for (const alt of alternatives) {
        const transResults = fuse.search(alt).map((r) => r.item);
        for (const item of transResults) {
          if (!existingIds.has(item.id)) {
            results.push(item);
            existingIds.add(item.id);
          }
        }
      }
    }

    return results.slice(0, 10);
  }, [fishList, searchQuery, fuse]);

  const addToCart = (fish) => {
    // Block adding fish with no stock
    if (fish.quantity <= 0) {
      showWarning(t('sales.noStock', { name: getDisplayName(fish) }));
      return;
    }

    const existingItem = cart.find((item) => item.id === fish.id);
    const currentQtyInCart = existingItem ? Number(existingItem.quantity) || 0 : 0;
    const remainingStock = Number((fish.quantity - currentQtyInCart).toFixed(3));

    if (remainingStock <= 0) {
      showWarning(t('sales.insufficientStock', { name: getDisplayName(fish), max: fish.quantity }));
      return;
    }

    const increment = Math.min(1, remainingStock);

    setCart((prevCart) => {
      const existingIndex = prevCart.findIndex((item) => item.id === fish.id);
      if (existingIndex >= 0) {
        const prevQty = Number(prevCart[existingIndex].quantity) || 0;
        const nextQty = Number(Math.min(fish.quantity, prevQty + increment).toFixed(3));
        if (nextQty <= prevQty) return prevCart;
        const newCart = [...prevCart];
        newCart[existingIndex] = { ...newCart[existingIndex], quantity: nextQty };
        return newCart;
      }

      return [
        ...prevCart,
        {
          ...fish,
          selling_price: '',
          quantity: increment
        }
      ];
    });
    setSearchQuery('');
    searchInputRef.current?.focus({ preventScroll: true });
  };

  const removeFromCart = (id) => {
    if (cart.length === 1) setDiscount(0);
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const setItemQuantity = (id, quantity) => {
    const fish = fishMap.get(id);
    let clampedWarningName = null;

    if (typeof quantity === 'number' && !isNaN(quantity) && fish && quantity > fish.quantity) {
      const existing = cart.find((item) => item.id === id);
      clampedWarningName = existing ? getDisplayName(existing) : getDisplayName(fish);
    }

    if (clampedWarningName) {
      showWarning(
        t('sales.maxStockReached', {
          name: clampedWarningName,
          available: fish.quantity
        })
      );
    }

    setCart((prevCart) => {
      return prevCart.map((item) => {
        if (item.id === id) {
          // Allow intermediate decimal typing states (including leading '0' for '0.5')
          let newQty = quantity;

          if (typeof newQty === 'number' && !isNaN(newQty)) {
            if (newQty < 0) {
              newQty = 0;
            } else if (fish && newQty > fish.quantity) {
              newQty = fish.quantity;
            }
          }

          return { ...item, quantity: newQty };
        }
        return item;
      });
    });
  };

  const normalizeItemQuantity = (id) => {
    const fish = fishMap.get(id);
    setCart((prevCart) =>
      prevCart.map((item) => {
        if (item.id !== id) return item;
        const parsed = Number(item.quantity);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          return { ...item, quantity: fish ? Math.min(1, fish.quantity) : 1 };
        }
        if (fish && parsed > fish.quantity) {
          return { ...item, quantity: fish.quantity };
        }
        return item;
      })
    );
  };

  const setItemPrice = (id, val) => {
    const num = Number(val);
    const sellingPrice = val === '' || !Number.isFinite(num) ? '' : Math.max(0, num);
    setCart((prevCart) =>
      prevCart.map((item) => (item.id === id ? { ...item, selling_price: sellingPrice } : item))
    );
  };

  const clearCart = () => {
    setClearCartModalOpen(true);
  };

  const confirmClearCart = () => {
    setCart([]);
    setDiscount(0);
    setClearCartModalOpen(false);
    // Use timeout to ensure modal closing animation doesn't steal focus back
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  };

  // ==================== CALCULATIONS ====================
  const totals = useMemo(() => {
    const lineTotals = new Map();
    let subtotalPaisa = 0;
    for (const item of cart) {
      const quantity = Number(item.quantity);
      const price = Number(item.selling_price);
      const unitType = item.unit_type || 'kg';
      const linePaisa =
        quantity <= validationConfig.maxQuantity && price <= validationConfig.maxPrice
          ? multiplyUnitsByPaisa(toQuantityUnits(quantity, unitType), toPaisa(price), unitType)
          : 0;
      lineTotals.set(item.id, fromPaisa(linePaisa));
      subtotalPaisa += linePaisa;
    }

    const discountPaisa = Math.min(Math.max(toPaisa(discount), 0), subtotalPaisa);
    return {
      lineTotals,
      subtotal: fromPaisa(subtotalPaisa),
      discount: fromPaisa(discountPaisa),
      grandTotal: fromPaisa(subtotalPaisa - discountPaisa)
    };
  }, [cart, discount, validationConfig]);

  useEffect(() => {
    const numericDiscount = Number(discount);
    if (discount !== '' && Number.isFinite(numericDiscount) && numericDiscount > totals.subtotal) {
      setDiscount(Math.floor(totals.subtotal));
    }
  }, [discount, totals.subtotal]);

  const handleDiscountChange = (val) => {
    if (val === '') {
      setDiscount('');
      return;
    }
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    setDiscount(Math.min(Math.max(0, num), Math.floor(totals.subtotal)));
  };

  // ==================== CHECKOUT ====================

  const handleReceipt = async (invoiceId, action, announce = true) => {
    const result = await runReceiptAction(invoiceId, action);
    if (action === 'print') setReceiptError(result.success ? '' : result.message);
    if (!result.success && action === 'pdf') showError(result.message);
    if (result.success && !result.canceled && announce) {
      showSuccess(t(action === 'print' ? 'receipt.sentToPrinter' : 'receipt.pdfSaved'));
    }
  };

  const confirmCheckout = async (isOnline) => {
    if (submittingRef.current || cart.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      if (!checkoutRequestIdRef.current) {
        checkoutRequestIdRef.current = makeRequestId();
      }

      const saleItems = cart.map((item) => ({
        fish_id: item.id,
        quantity: Number(item.quantity),
        selling_price: Number(item.selling_price) || 0
      }));

      const result = await electron.recordTransaction({
        items: saleItems,
        isOnlinePayment: Boolean(isOnline),
        discount: Number(discount) || 0,
        requestId: checkoutRequestIdRef.current
      });

      if (result.success) {
        checkoutRequestIdRef.current = null;
        showSuccess(
          `${t('sales.saleComplete')} ${t('common.total')}: ${formatCurrency(result.data.totalRecall)}`
        );
        setCart([]);
        setDiscount(0);
        setCheckoutModalOpen(false);

        setLastReceipt({ id: result.data.invoiceId, number: result.data.invoiceNumber });
        setReceiptError('');
        void handleReceipt(result.data.invoiceId, 'print', false);
        loadData(); // Refresh stock
      } else {
        showError(translateError(result, t, 'errors.saveFailed'));
      }
    } catch {
      showError(t('errors.saveFailed'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
      searchInputRef.current?.focus();
    }
  };

  const products = searchQuery.trim() ? filteredFish : fishList;
  const quantityLabel = t('sales.quantityLabel');
  const priceLabel = t('sales.priceLabel');

  const handleCatalogKey = (event) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

    const buttons = Array.from(catalogRef.current.querySelectorAll('button:enabled'));
    const currentIndex = buttons.indexOf(event.target);
    if (currentIndex < 0 && event.key === 'ArrowUp') return;

    const nextIndex = currentIndex + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    if (nextIndex < 0) {
      searchInputRef.current?.focus({ preventScroll: true });
    } else {
      buttons[nextIndex]?.focus();
    }
  };

  const handleSearchKey = (event) => {
    if (event.key !== 'Enter') {
      handleCatalogKey(event);
      return;
    }

    event.preventDefault();
    const firstInStock = filteredFish.find((fish) => fish.quantity > 0);
    if (firstInStock) {
      addToCart(firstInStock);
    } else if (filteredFish.length > 0) {
      showWarning(t('sales.noStock', { name: filteredFish[0].name }));
    } else {
      showWarning(t('sales.noProductFound'));
    }
  };

  return (
    <div className="pos-page pos-workspace">
      <LoadingOverlay visible={loading} />
      <PageHeader title={t('sales.title')}>
        <Group gap="xs">
          {lastReceipt && (
            <>
              <Button
                variant="default"
                leftSection={<IconPrinter size={17} />}
                onClick={() => handleReceipt(lastReceipt.id, 'print')}
                loading={receiptPending?.action === 'print'}
                disabled={Boolean(receiptPending)}
              >
                {t('receipt.reprint')}
              </Button>
              <Button
                variant="default"
                leftSection={<IconFileTypePdf size={17} />}
                onClick={() => handleReceipt(lastReceipt.id, 'pdf')}
                loading={receiptPending?.action === 'pdf'}
                disabled={Boolean(receiptPending)}
              >
                {t('receipt.savePdf')}
              </Button>
            </>
          )}
          <ReceiptPrinterSettings onOpenChange={setPrinterSettingsOpen} />
        </Group>
      </PageHeader>
      {receiptError && lastReceipt && (
        <Alert
          color="orange"
          title={t('receipt.saleSaved', { invoice: lastReceipt.number })}
          role="status"
        >
          {receiptError}
        </Alert>
      )}
      <div className="sales-layout">
        <Paper component="section" className="pos-panel sales-catalog" withBorder>
          <header className="pos-panel-header">
            <Title order={2}>{t('sales.catalog')}</Title>
            <Text className="sales-key-hint" size="xs">
              <Kbd size="xs">Enter</Kbd> {t('sales.addItemShortcut')}
            </Text>
          </header>
          <div className="sales-search">
            <TextInput
              ref={searchInputRef}
              size="md"
              aria-label={t('sales.productSearch')}
              placeholder={t('sales.productSearch')}
              autoComplete="off"
              leftSection={<IconSearch size={18} />}
              rightSection={<Kbd size="xs">F1</Kbd>}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.currentTarget.value)}
              onKeyDown={handleSearchKey}
            />
          </div>
          <div className="sales-catalog-labels" aria-hidden="true">
            <span>{t('sales.product')}</span>
            <span>{t('sales.stock')}</span>
          </div>
          <div className="sales-catalog-scroll" ref={catalogRef}>
            {products.length === 0 ? (
              <Text className="pos-empty">{t('sales.noProductFound')}</Text>
            ) : (
              <ul className="sales-product-list">
                {products.map((item) => (
                  <li key={item.id}>
                    <UnstyledButton
                      type="button"
                      className="sales-product"
                      disabled={item.quantity <= 0}
                      onClick={() => addToCart(item)}
                      onKeyDown={handleCatalogKey}
                    >
                      <span className="sales-product-details">
                        <bdi className="sales-product-name" title={item.name}>
                          {item.name}
                        </bdi>
                        <Text component="span" className="sales-product-meta">
                          {t('sales.avgPurchasePrice')}{' '}
                          <bdi dir="ltr" className="pos-number">
                            {formatCurrency(item.purchase_price || 0)}
                          </bdi>
                        </Text>
                      </span>
                      <span className="sales-product-stock">
                        {item.quantity > 0 ? (
                          <>
                            <span className="pos-number">
                              <bdi dir="ltr">{Number(item.quantity).toFixed(2)}</bdi>{' '}
                              {t('units.kg')}
                            </span>
                            <IconPlus size={17} stroke={2} aria-hidden="true" />
                          </>
                        ) : (
                          <Badge color="red" variant="light">
                            {t('sales.outOfStock')}
                          </Badge>
                        )}
                      </span>
                    </UnstyledButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Paper>

        <Paper
          component="section"
          className="pos-panel sales-cart"
          withBorder
          onFocus={keepCartInputVisible}
        >
          <header className="pos-panel-header">
            <Title order={2}>
              <IconShoppingCart size={20} stroke={1.7} aria-hidden="true" />
              {t('sales.currentCart')} {t('sales.itemsInCart', { count: cart.length })}
            </Title>
            {cart.length > 0 && (
              <Button
                variant="subtle"
                color="red"
                size="compact-sm"
                leftSection={<IconTrash size={15} />}
                onClick={clearCart}
              >
                {t('sales.clearCart')}
              </Button>
            )}
          </header>

          {cart.length === 0 ? (
            <div className="sales-cart-empty">
              <IconShoppingCart size={32} stroke={1.5} aria-hidden="true" />
              <Text fw={600}>{t('sales.emptyCart')}</Text>
              <Text size="sm">{t('sales.addItemsToCart')}</Text>
            </div>
          ) : (
            <DataTable
              ref={cartTableRef}
              label={t('sales.currentCart')}
              className="sales-cart-table"
            >
              <colgroup>
                <col />
                <col className="sales-input-column" />
                <col className="sales-input-column" />
                <col className="sales-amount-column" />
                <col className="sales-remove-column" />
              </colgroup>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th scope="col">{t('sales.product')}</Table.Th>
                  <Table.Th scope="col" className="pos-cell-center">
                    {priceLabel}
                  </Table.Th>
                  <Table.Th scope="col" className="pos-cell-center">
                    {quantityLabel}
                  </Table.Th>
                  <Table.Th scope="col" className="pos-cell-number">
                    {t('common.total')}
                  </Table.Th>
                  <Table.Th
                    scope="col"
                    className="pos-cell-center"
                    aria-label={t('common.actions')}
                  />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {cart.map((item) => (
                  <Table.Tr key={item.id}>
                    <Table.Th scope="row">
                      <bdi className="sales-product-name" title={item.name}>
                        {item.name}
                      </bdi>
                      <Text component="div" className="sales-product-meta">
                        {t('sales.stock')}{' '}
                        <bdi dir="ltr" className="pos-number">
                          {Number(fishMap.get(item.id)?.quantity ?? 0).toFixed(2)}
                        </bdi>{' '}
                        {t('units.kg')}
                      </Text>
                    </Table.Th>
                    <Table.Td className="pos-cell-center sales-edit-cell">
                      <NumberInput
                        value={item.selling_price}
                        onChange={(value) => setItemPrice(item.id, value)}
                        aria-label={priceLabel + ' · ' + item.name}
                        size="sm"
                        min={0}
                        allowDecimal={false}
                        allowNegative={false}
                        hideControls
                        className="input-center sales-cart-input"
                      />
                      <Text className="sales-product-meta">
                        {t('sales.avgPurchasePrice')}{' '}
                        <bdi dir="ltr" className="pos-number">
                          {formatCurrency(
                            fishMap.get(item.id)?.purchase_price || item.purchase_price || 0
                          )}
                        </bdi>
                      </Text>
                    </Table.Td>
                    <Table.Td className="pos-cell-center sales-edit-cell">
                      <NumberInput
                        value={item.quantity}
                        onChange={(value) => setItemQuantity(item.id, value)}
                        onBlur={() => normalizeItemQuantity(item.id)}
                        aria-label={quantityLabel + ' · ' + item.name}
                        size="sm"
                        min={validationConfig.minQuantity}
                        step={0.1}
                        decimalScale={3}
                        max={validationConfig.maxQuantity}
                        allowDecimal
                        allowNegative={false}
                        hideControls
                        className="input-center sales-cart-input"
                      />
                    </Table.Td>
                    <Table.Td className="pos-cell-number" fw={700}>
                      <bdi dir="ltr" className="pos-number">
                        {formatCurrency(totals.lineTotals.get(item.id))}
                      </bdi>
                    </Table.Td>
                    <Table.Td className="pos-cell-center">
                      <ActionIcon
                        color="red"
                        variant="subtle"
                        size={34}
                        aria-label={t('sales.removeItem') + ' · ' + item.name}
                        onClick={() => removeFromCart(item.id)}
                      >
                        <IconX size={17} stroke={1.8} />
                      </ActionIcon>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </DataTable>
          )}

          <footer className="sales-summary">
            <div className="sales-summary-details">
              <div className="sales-summary-line">
                <Text size="sm">{t('sales.subtotal')}</Text>
                <Text size="sm" fw={600}>
                  <bdi dir="ltr" className="pos-number">
                    {formatCurrency(totals.subtotal)}
                  </bdi>
                </Text>
              </div>
              <div className="sales-summary-line">
                <Text component="label" size="sm" htmlFor="sales-discount">
                  {t('sales.discount')}
                </Text>
                <NumberInput
                  id="sales-discount"
                  value={discount}
                  onChange={handleDiscountChange}
                  size="sm"
                  min={0}
                  max={totals.subtotal}
                  allowDecimal={false}
                  allowNegative={false}
                  hideControls
                  w={96}
                  placeholder="0"
                  className="input-center"
                />
              </div>
            </div>
            <div className="sales-payment-row">
              <div className="sales-total">
                <Text size="sm" fw={600}>
                  {t('sales.totalDue')}
                </Text>
                <Text className="sales-total-value">
                  <bdi dir="ltr" className="pos-number">
                    {formatCurrency(totals.grandTotal)}
                  </bdi>
                </Text>
              </div>
              <Button
                size="lg"
                className="sales-checkout"
                disabled={cart.length === 0 || Boolean(receiptPending)}
                onClick={handleCheckoutClick}
                rightSection={<Kbd size="xs">F10</Kbd>}
              >
                {t('sales.checkout')}
              </Button>
            </div>
          </footer>
        </Paper>
      </div>

      <Modal
        opened={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        title={t('sales.confirmCheckout')}
        size="md"
      >
        <Stack gap="md">
          <Text size="sm">{t('sales.confirmCheckoutItems', { count: cart.length })}</Text>
          <div className="sales-confirm-totals">
            <div className="sales-summary-line">
              <Text size="sm">{t('sales.subtotal')}</Text>
              <Text size="sm">
                <bdi dir="ltr" className="pos-number">
                  {formatCurrency(totals.subtotal)}
                </bdi>
              </Text>
            </div>
            {totals.discount > 0 && (
              <div className="sales-summary-line">
                <Text size="sm">{t('sales.discount')}</Text>
                <Text size="sm">
                  <bdi dir="ltr" className="pos-number">
                    {formatCurrency(-totals.discount)}
                  </bdi>
                </Text>
              </div>
            )}
            <div className="sales-summary-line sales-confirm-due">
              <Text fw={600}>{t('sales.totalDue')}</Text>
              <Text className="sales-total-value">
                <bdi dir="ltr" className="pos-number">
                  {formatCurrency(totals.grandTotal)}
                </bdi>
              </Text>
            </div>
          </div>

          <div className="sales-payment-options">
            <Button
              variant="filled"
              leftSection={<IconCash size={19} />}
              onClick={() => confirmCheckout(false)}
              loading={submitting}
            >
              {t('sales.cashAndPrint')}
            </Button>
            <Button
              variant="outline"
              leftSection={<IconDeviceMobile size={19} />}
              onClick={() => confirmCheckout(true)}
              loading={submitting}
            >
              {t('sales.onlineAndPrint')}
            </Button>
          </div>
          <Group justify="flex-end" className="pos-dialog-actions">
            <Button variant="default" onClick={() => setCheckoutModalOpen(false)}>
              {t('common.cancel')}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={clearCartModalOpen}
        onClose={() => setClearCartModalOpen(false)}
        title={t('sales.clearCartTitle')}
      >
        <Stack>
          <Text>{t('sales.confirmRemoveAll')}</Text>
          <Group justify="flex-end" className="pos-dialog-actions">
            <Button variant="default" onClick={() => setClearCartModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button color="red" onClick={confirmClearCart}>
              {t('sales.clearCart')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  );
}
