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
  Card,
  LoadingOverlay,
  Divider,
  ActionIcon,
  ScrollArea,
  Modal,
  Combobox,
  useCombobox,
  Badge,
  Grid,
  Input,
  Kbd,
  NumberInput
} from '@mantine/core';
import { useHotkeys } from '@mantine/hooks';
import {
  IconShoppingCart,
  IconSearch,
  IconTrash,
  IconX,
  IconCash,
  IconDeviceMobile
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { formatCurrency } from '../utils/stockStatus';
import { buildPrintOpts } from '../utils/receiptHelpers';

export default function Sales() {
  const { t, i18n } = useTranslation();

  // ==================== STATE ====================
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Data
  const [fishList, setFishList] = useState([]);
  const [cart, setCart] = useState([]);
  const [discount, setDiscount] = useState(0);

  // Search
  const [searchQuery, setSearchQuery] = useState('');
  const combobox = useCombobox({
    onDropdownClose: () => combobox.resetSelectedOption()
  });

  // UI
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [clearCartModalOpen, setClearCartModalOpen] = useState(false);
  const searchInputRef = useRef(null);

  const electron = useElectron();
  const { showSuccess, showError, showWarning } = useNotification();

  // ==================== CHECKOUT HANDLER (defined early for useHotkeys) ====================
  const handleCheckoutClick = useCallback(() => {
    if (cart.length === 0 || submitting) return;

    // Validate: every item must have a selling price > 0
    const zeroPriceItems = cart.filter(
      (item) => !item.selling_price || Number(item.selling_price) <= 0
    );
    if (zeroPriceItems.length > 0) {
      const names = zeroPriceItems.map((item) => item.name).join(', ');
      showWarning(
        t('sales.priceRequired', {
          names,
          defaultValue: `Please enter a selling price for: ${names}`
        })
      );
      return;
    }

    setCheckoutModalOpen(true);
  }, [cart, submitting, showWarning, t]);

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
          e.preventDefault();
          searchInputRef.current?.focus();
        }
      ],
      [
        'F10',
        (e) => {
          e.preventDefault();
          handleCheckoutRef.current();
        }
      ],
      [
        'Escape',
        () => {
          setSearchQuery('');
          searchInputRef.current?.focus();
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
      const fishResult = await window.electron.getFishList();
      if (fishResult.success) {
        setFishList(fishResult.data);
      }
    } catch (error) {
      console.error('Sales load error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    // Auto-focus search on load and after cart interactions
    searchInputRef.current?.focus();
  }, [cart.length, loading]);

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

    setCart((prevCart) => {
      const existingIndex = prevCart.findIndex((item) => item.id === fish.id);

      // Check Stock Limit
      const currentQtyInCart = existingIndex >= 0 ? prevCart[existingIndex].quantity : 0;
      if (currentQtyInCart + 1 > fish.quantity) {
        showWarning(
          t('sales.insufficientStock', { name: getDisplayName(fish), max: fish.quantity })
        );
        return prevCart;
      }

      if (existingIndex >= 0) {
        const newCart = [...prevCart];
        const activePrice =
          newCart[existingIndex].selling_price === ''
            ? 0
            : Number(newCart[existingIndex].selling_price);
        newCart[existingIndex] = {
          ...newCart[existingIndex],
          quantity: newCart[existingIndex].quantity + 1,
          total: (newCart[existingIndex].quantity + 1) * activePrice
        };
        return newCart;
      } else {
        return [
          ...prevCart,
          {
            ...fish,
            selling_price: '',
            quantity: 1,
            total: 0
          }
        ];
      }
    });
    setSearchQuery('');
    combobox.closeDropdown();
  };

  const removeFromCart = (id) => {
    setCart((prev) => prev.filter((item) => item.id !== id));
  };

  const setItemQuantity = (id, quantity) => {
    setCart((prevCart) => {
      return prevCart.map((item) => {
        if (item.id === id) {
          // Allow intermediate decimal typing states by ignoring strict parses temporarily
          let newQty = quantity;

          // Only enforce bounds if it's a valid number
          if (typeof newQty === 'number' && !isNaN(newQty)) {
            if (newQty <= 0) newQty = 1; // Minimum 1

            // Validate against stock
            const fish = fishMap.get(id); // O(1) lookup

            // If we have the fish info, check limit
            if (fish) {
              if (newQty > fish.quantity) {
                showWarning(
                  t('sales.maxStockReached', {
                    name: getDisplayName(item),
                    available: fish.quantity
                  })
                );
                newQty = fish.quantity;
              }
            }
          }

          const activePrice = item.selling_price === '' ? 0 : Number(item.selling_price);

          // We only update total if it's a real number
          const validQty = typeof newQty === 'number' && !isNaN(newQty) ? newQty : item.quantity;

          // Fallback positive check (double safety)
          if (validQty <= 0) {
            return item;
          }

          return {
            ...item,
            quantity: newQty,
            total: validQty * activePrice
          };
        }
        return item;
      });
    });
  };

  const setItemPrice = (id, val) => {
    setCart((prevCart) => {
      return prevCart.map((item) => {
        if (item.id === id) {
          const parsedPrice = val === '' ? '' : Math.max(0, Number(val));
          const activePrice = parsedPrice === '' ? 0 : parsedPrice;

          if (parsedPrice < 0) return item;

          return {
            ...item,
            selling_price: parsedPrice,
            total: item.quantity * activePrice
          };
        }
        return item;
      });
    });
  };

  const clearCart = () => {
    setClearCartModalOpen(true);
  };

  const confirmClearCart = () => {
    setCart([]);
    setClearCartModalOpen(false);
    // Use timeout to ensure modal closing animation doesn't steal focus back
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
  };

  // ==================== CALCULATIONS ====================
  const totals = useMemo(() => {
    const subtotal = cart.reduce((sum, item) => sum + item.total, 0);
    const safeDiscount = Math.min(Math.max(Number(discount) || 0, 0), subtotal);
    return { subtotal, discount: safeDiscount, grandTotal: subtotal - safeDiscount };
  }, [cart, discount]);

  // ==================== CHECKOUT ====================

  const confirmCheckout = async (isOnline) => {
    setSubmitting(true);
    try {
      const saleItems = cart.map((item) => ({
        fish_id: item.id,
        quantity: item.quantity,
        selling_price: Number(item.selling_price) || 0
      }));

      const result = await electron.recordTransaction({
        items: saleItems,
        isOnlinePayment: isOnline,
        discount: Math.max(0, Math.min(totals.discount, totals.subtotal))
      });

      if (result.success) {
        showSuccess(
          `${t('sales.saleComplete')} ${t('common.total')}: ${formatCurrency(result.data.totalRecall)}`
        );
        setCart([]);
        setDiscount(0);
        setCheckoutModalOpen(false);

        // Print receipt
        try {
          if (result.data && result.data.invoiceId) {
            const config = await electron.getConfig();
            const printOpts = buildPrintOpts(t, i18n, config.data?.shop);
            printOpts.showPaymentInfo = isOnline;
            await electron.printReceipt(result.data.invoiceId, printOpts);
          }
        } catch (printError) {
          console.log('Print failed:', printError);
        }

        loadData(); // Refresh stock
      } else {
        showError(result.error);
      }
    } catch (error) {
      console.error(error);
      showError(t('errors.saveFailed'));
    } finally {
      setSubmitting(false);
      searchInputRef.current?.focus();
    }
  };

  // ==================== RENDER ====================
  return (
    <Grid gutter="md" h="100%">
      <LoadingOverlay visible={loading} />

      {/* LEFT: Search & Cart */}
      <Grid.Col span={8} h="100%">
        <Stack h="100%">
          {/* Search Bar */}
          <Card shadow="sm" p="sm" radius="md" withBorder>
            <Combobox
              store={combobox}
              onOptionSubmit={(val) => {
                const fish = fishList.find((f) => f.id.toString() === val);
                if (fish) addToCart(fish);
              }}
            >
              <Combobox.Target>
                <Input
                  ref={searchInputRef}
                  size="lg"
                  placeholder={t('sales.searchPlaceholder')}
                  leftSection={<IconSearch size={20} />}
                  rightSection={<Kbd>F1</Kbd>}
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.currentTarget.value);
                    combobox.openDropdown();
                  }}
                  onClick={() => combobox.openDropdown()}
                  onFocus={() => combobox.openDropdown()}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      // Find first in-stock fish for Enter key
                      const firstInStock = filteredFish.find((f) => f.quantity > 0);
                      if (firstInStock) {
                        addToCart(firstInStock);
                      } else if (filteredFish.length > 0) {
                        showWarning(t('sales.noStock', { name: getDisplayName(filteredFish[0]) }));
                      } else {
                        showWarning(t('sales.noProductFound'));
                      }
                    }
                  }}
                />
              </Combobox.Target>

              {filteredFish.length > 0 && (
                <Combobox.Dropdown>
                  <Combobox.Options>
                    {filteredFish.map((item) => {
                      const outOfStock = item.quantity <= 0;
                      return (
                        <Combobox.Option
                          value={item.id.toString()}
                          key={item.id}
                          disabled={outOfStock}
                          style={outOfStock ? { opacity: 0.5 } : undefined}
                        >
                          <Group justify="space-between" w="100%">
                            <Text fw={500} c={outOfStock ? 'dimmed' : undefined}>
                              {item.name}
                            </Text>
                            <Group gap="xs">
                              {outOfStock ? (
                                <Badge color="red" variant="light">
                                  {t('sales.outOfStock', 'No Stock')}
                                </Badge>
                              ) : (
                                <>
                                  <Badge color="blue" variant="light">
                                    {parseFloat(item.quantity).toFixed(2)} KG
                                  </Badge>
                                  <Text fw={700}>
                                    APP: {formatCurrency(item.purchase_price || 0)}
                                  </Text>
                                </>
                              )}
                            </Group>
                          </Group>
                        </Combobox.Option>
                      );
                    })}
                  </Combobox.Options>
                </Combobox.Dropdown>
              )}
            </Combobox>
          </Card>

          {/* Cart List */}
          <Card
            shadow="sm"
            radius="md"
            withBorder
            flex={1}
            style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
          >
            <Group justify="space-between" mb="md" px="xs">
              <Group>
                <IconShoppingCart size={20} />
                <Title order={4}>
                  {t('sales.currentCart')} {t('sales.itemsInCart', { count: cart.length })}
                </Title>
              </Group>
              {cart.length > 0 && (
                <Button
                  variant="subtle"
                  color="red"
                  size="xs"
                  leftSection={<IconTrash size={14} />}
                  onClick={clearCart}
                >
                  {t('sales.clearCart')}
                </Button>
              )}
            </Group>
            <Divider mb="xs" />

            <ScrollArea style={{ flex: 1 }}>
              {cart.length === 0 ? (
                <Stack align="center" justify="center" h={200} opacity={0.5}>
                  <IconShoppingCart size={48} />
                  <Text>{t('sales.scanToBegin')}</Text>
                </Stack>
              ) : (
                <Table
                  striped
                  highlightOnHover
                  verticalSpacing="xs"
                  style={{ tableLayout: 'fixed', width: '100%' }}
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th style={{ width: '30%' }}>{t('sales.product')}</Table.Th>
                      <Table.Th style={{ textAlign: 'center', width: '22%' }}>
                        {t('sales.priceLabel')}
                      </Table.Th>
                      <Table.Th style={{ textAlign: 'center', width: '14%' }}>
                        {t('sales.quantityLabel')}
                      </Table.Th>
                      <Table.Th style={{ textAlign: 'center', width: '26%' }}>
                        {t('common.total')}
                      </Table.Th>
                      <Table.Th style={{ width: '8%' }}></Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {cart.map((item) => (
                      <Table.Tr key={item.id}>
                        <Table.Td>
                          <Stack gap={2}>
                            <Text fw={500}>{item.name}</Text>
                            <Text size="xs" c="dimmed">
                              {t('sales.stock')}:{' '}
                              {parseFloat(fishMap.get(item.id)?.quantity ?? 0).toFixed(2)}{' '}
                              {t('units.kg', 'KG')}
                            </Text>
                          </Stack>
                        </Table.Td>
                        <Table.Td align="center">
                          <Stack gap={2} align="center">
                            <NumberInput
                              value={item.selling_price}
                              onChange={(val) => setItemPrice(item.id, val)}
                              size="xs"
                              min={0}
                              allowDecimal={false}
                              hideControls
                              w={85}
                              className="input-center"
                            />
                            <Text size="xs" c="dimmed">
                              {t('sales.avgPurchasePrice', 'APP')}:{' '}
                              {formatCurrency(
                                fishMap.get(item.id)?.purchase_price || item.purchase_price || 0
                              )}
                            </Text>
                          </Stack>
                        </Table.Td>
                        <Table.Td align="center">
                          <NumberInput
                            value={item.quantity}
                            onChange={(val) => setItemQuantity(item.id, val)}
                            size="xs"
                            min={0.1}
                            step={0.1}
                            decimalScale={2}
                            max={10000}
                            allowDecimal={true}
                            hideControls
                            w={65}
                            className="input-center"
                          />
                        </Table.Td>
                        <Table.Td align="center" fw={700}>
                          {formatCurrency(item.total)}
                        </Table.Td>
                        <Table.Td align="center">
                          <ActionIcon
                            color="red"
                            variant="subtle"
                            onClick={() => removeFromCart(item.id)}
                          >
                            <IconX size={16} />
                          </ActionIcon>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              )}
            </ScrollArea>
          </Card>
        </Stack>
      </Grid.Col>

      {/* RIGHT: Totals & Actions */}
      <Grid.Col span={4} h="100%">
        <Stack h="100%">
          {/* Available Stock Table */}
          <Card
            shadow="sm"
            radius="md"
            withBorder
            p="sm"
            style={{
              height: 'calc(100vh - 480px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
          >
            <Title order={6} mb="sm" c="dimmed" tt="uppercase">
              {t('sales.quickStock', 'Quick Stock')}
            </Title>
            <ScrollArea style={{ flex: 1 }}>
              <Table striped highlightOnHover size="xs" verticalSpacing="xs">
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>{t('sales.product')}</Table.Th>
                    <Table.Th style={{ textAlign: 'right' }}>{t('sales.stock')}</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {fishList.map((item) => (
                    <Table.Tr key={item.id}>
                      <Table.Td>
                        <Text size="sm" fw={500}>
                          {item.name}
                        </Text>
                      </Table.Td>
                      <Table.Td align="right">
                        <Badge color={item.quantity > 0 ? 'blue' : 'red'} variant="light">
                          {parseFloat(item.quantity).toFixed(2)} {t('units.kg', 'KG')}
                        </Badge>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                  {fishList.length === 0 && (
                    <Table.Tr>
                      <Table.Td colSpan={2}>
                        <Text c="dimmed" size="xs" ta="center" py="sm">
                          {t('sales.noProductFound', 'No product found')}
                        </Text>
                      </Table.Td>
                    </Table.Tr>
                  )}
                </Table.Tbody>
              </Table>
            </ScrollArea>
          </Card>

          <Card shadow="sm" radius="md" withBorder p="lg">
            <Group justify="space-between" align="center">
              <Text size="xl" fw={700}>
                {t('sales.subtotal')}
              </Text>
              <Text size="xl" fw={900} c="blue" style={{ fontSize: '2rem' }}>
                {formatCurrency(totals.subtotal)}
              </Text>
            </Group>

            {/* Discount input */}
            <Group justify="space-between" align="center" mt="xs">
              <Text size="sm" fw={500} c="dimmed">
                {t('sales.discount', 'Discount')}
              </Text>
              <NumberInput
                value={discount}
                onChange={setDiscount}
                size="sm"
                min={0}
                max={totals.subtotal}
                allowDecimal={false}
                hideControls
                w={120}
                placeholder="0"
                className="input-center"
              />
            </Group>

            {totals.discount > 0 && (
              <Group justify="space-between" align="center" mt="xs">
                <Text size="lg" fw={700} c="green">
                  {t('sales.afterDiscount', 'After Discount')}
                </Text>
                <Text size="lg" fw={900} c="green" style={{ fontSize: '1.5rem' }}>
                  {formatCurrency(totals.grandTotal)}
                </Text>
              </Group>
            )}

            <Divider my="xl" />

            <Button
              size="xl"
              fullWidth
              color="green"
              h={60}
              disabled={cart.length === 0}
              onClick={handleCheckoutClick}
              rightSection={
                <Kbd
                  style={{
                    color: 'white',
                    background: 'rgba(255,255,255,0.2)',
                    borderColor: 'transparent'
                  }}
                >
                  F10
                </Kbd>
              }
            >
              {t('sales.checkout')}
            </Button>
          </Card>

          {/* Keypad hints or Recent transactions could go here */}
          <Card shadow="sm" radius="md" withBorder>
            <Text size="xs" fw={700} c="dimmed" tt="uppercase" mb="xs">
              {t('sales.keyboardShortcuts')}
            </Text>
            <Group gap="xs">
              <Badge variant="outline" color="gray">
                <Kbd>F1</Kbd> {t('sales.searchShortcut')}
              </Badge>
              <Badge variant="outline" color="gray">
                <Kbd>Enter</Kbd> {t('sales.addItemShortcut')}
              </Badge>
              <Badge variant="outline" color="gray">
                <Kbd>F10</Kbd> {t('sales.checkoutShortcut')}
              </Badge>
              <Badge variant="outline" color="gray">
                <Kbd>Esc</Kbd> {t('sales.cancelShortcut')}
              </Badge>
            </Group>
          </Card>
        </Stack>
      </Grid.Col>

      {/* Checkout Confirmation Modal */}
      <Modal
        opened={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        title={t('sales.confirmCheckout')}
      >
        <Stack>
          <Text>{t('sales.confirmCheckoutItems', { count: cart.length })}</Text>
          <Text size="xl" fw={700} ta="center">
            {formatCurrency(totals.subtotal)}
          </Text>
          {totals.discount > 0 && (
            <>
              <Text size="sm" c="dimmed" ta="center">
                {t('sales.discount')}: -{formatCurrency(totals.discount)}
              </Text>
              <Text size="lg" fw={700} ta="center" c="green">
                {t('sales.afterDiscount')}: {formatCurrency(totals.grandTotal)}
              </Text>
            </>
          )}

          <Divider my="xs" />

          <Group grow mt="xs">
            <Button
              size="lg"
              color="green"
              variant="filled"
              leftSection={<IconCash size={20} />}
              onClick={() => confirmCheckout(false)}
              loading={submitting}
              h={56}
            >
              {t('sales.cashAndPrint')}
            </Button>
            <Button
              size="lg"
              color="blue"
              variant="filled"
              leftSection={<IconDeviceMobile size={20} />}
              onClick={() => confirmCheckout(true)}
              loading={submitting}
              h={56}
            >
              {t('sales.onlineAndPrint')}
            </Button>
          </Group>

          <Button variant="subtle" color="gray" onClick={() => setCheckoutModalOpen(false)} mt="xs">
            {t('common.cancel')}
          </Button>
        </Stack>
      </Modal>

      {/* Clear Cart Confirmation Modal */}
      <Modal
        opened={clearCartModalOpen}
        onClose={() => setClearCartModalOpen(false)}
        title={t('sales.clearCartTitle')}
      >
        <Stack>
          <Text>{t('sales.confirmRemoveAll')}</Text>
          <Group justify="flex-end" mt="md">
            <Button variant="default" onClick={() => setClearCartModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button color="red" onClick={confirmClearCart}>
              {t('sales.clearCart')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Grid>
  );
}
