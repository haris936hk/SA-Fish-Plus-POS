// Inventory component for SA Fish Plus
// Implements FR-2.1 to FR-2.24
// Implements FR-2.1 to FR-2.24

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Text,
  Paper,
  Group,
  Stack,
  Table,
  TextInput,
  Button,
  Badge,
  ActionIcon,
  Pagination,
  Modal,
  NumberInput,
  Select,
  LoadingOverlay,
  Box,
  Tooltip
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { useDebouncedValue } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import {
  IconSearch,
  IconPlus,
  IconEdit,
  IconTrash,
  IconPackage,
  IconCubePlus
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import PageHeader from './PageHeader';
import DataTable from './DataTable';
import { getStockStatus, formatCurrency, formatQuantity } from '../utils/stockStatus';

export default function Inventory() {
  const { t } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalItems: 0 });
  const [totalValue, setTotalValue] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchQuery, 300); // FR-2.12
  const tableRef = useRef(null);
  const [modalOpened, setModalOpened] = useState(false);
  const [editingFish, setEditingFish] = useState(null);
  const [restockModalOpened, setRestockModalOpened] = useState(false);
  const [stockingFish, setStockingFish] = useState(null);
  const [restockQuantity, setRestockQuantity] = useState('');
  const [restockPurchasePrice, setRestockPurchasePrice] = useState('');
  const [restockSupplier, setRestockSupplier] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [restockSubmitting, setRestockSubmitting] = useState(false);

  const [suppliers, setSuppliers] = useState([]);

  // PIN Verification State
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const INVENTORY_PIN = '1234'; // Hardcoded PIN

  const electron = useElectron();
  const { showSuccess, showError, showWarning } = useNotification();

  useEffect(() => {
    tableRef.current?.scrollTo(0, 0);
  }, [debouncedSearch, pagination.page]);

  const form = useForm({
    initialValues: {
      name: ''
    },
    validate: (values) => {
      const errors = {};
      if (!values.name || values.name.trim() === '') {
        errors.name = t('inventory.validation.nameRequired', 'Fish name is required');
      } else if (values.name.length > 50) {
        errors.name = t('inventory.validation.nameTooLong', {
          max: 50,
          defaultValue: 'Fish name cannot exceed 50 characters'
        });
      }
      return errors;
    }
  });

  // Helper to get display name
  const getDisplayName = (item) => {
    return item.name;
  };

  // Load inventory data
  const loadInventory = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        let result;
        if (debouncedSearch) {
          // FR-2.10, FR-2.11: Search with case-insensitive matching
          result = await window.electron.searchFish(debouncedSearch, page, 50);
        } else {
          // FR-2.8, FR-2.9: Paginated list
          result = await window.electron.getAllFish(page, 50);
        }

        if (result.success) {
          setItems(result.data.items);
          setPagination(result.data.pagination);
          setTotalValue(result.data.totalValue || 0);
        } else {
          console.error(result.error || 'Failed to load inventory');
        }
      } catch (error) {
        console.error('Inventory error:', error);
      } finally {
        setLoading(false);
      }
    },
    [debouncedSearch]
  );

  const loadSuppliers = useCallback(async () => {
    try {
      const result = await window.electron.getSuppliers();
      if (result.success) {
        setSuppliers(result.data.map((s) => ({ value: s.id.toString(), label: s.name })));
      } else {
        console.error(result.error || 'Failed to load suppliers');
      }
    } catch (error) {
      console.error('Supplier load error:', error);
    }
  }, []);

  useEffect(() => {
    loadInventory(1);
    loadSuppliers();
  }, [loadInventory, loadSuppliers]);

  // FR-2.1, FR-2.2: Add new fish
  const handleAdd = () => {
    setEditingFish(null);
    form.reset();
    setModalOpened(true);
  };

  // FR-2.4: Edit fish (name only)
  const handleEdit = (fish) => {
    setEditingFish(fish);
    form.setValues({
      name: fish.name
    });
    setModalOpened(true);
  };

  // FR-2.5, FR-2.6: Delete fish with confirmation
  const handleDelete = (fish) => {
    modals.openConfirmModal({
      title: t('inventory.deleteFish'),
      children: (
        <Text size="sm">
          {t('inventory.confirmDelete')} <strong>{getDisplayName(fish)}</strong>?{' '}
          {t('inventory.deleteWarning')}
        </Text>
      ),
      labels: { confirm: t('common.delete'), cancel: t('common.cancel') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        const result = await electron.deleteFish(fish.id);
        if (result.success) {
          showSuccess(`${getDisplayName(fish)} ${t('common.success').toLowerCase()}`);
          loadInventory(pagination.page);
        } else {
          showError(result.error || t('errors.deleteFailed'));
        }
      }
    });
  };

  // Restock Handlers
  const handleRestockClick = (fish) => {
    setStockingFish(fish);
    setRestockQuantity('');
    setRestockPurchasePrice('');
    setRestockSupplier('');
    setRestockModalOpened(true);
  };

  const handleRestockSubmit = async (e) => {
    e.preventDefault();

    // Immediate precise frontend validations
    if (!stockingFish || restockSubmitting) return;

    if (!restockSupplier) {
      showWarning('Please select a supplier.');
      return;
    }

    const qty = Number(restockQuantity);
    if (isNaN(qty) || qty <= 0 || qty > 10000) {
      showWarning('Please enter a valid restock quantity (1 - 10000).');
      return;
    }

    const price = Number(restockPurchasePrice);
    if (isNaN(price) || price <= 0 || price > 100000) {
      showWarning('Please enter a valid purchase price (1 - 100000).');
      return;
    }

    try {
      setRestockSubmitting(true);
      const newQuantity = Number(stockingFish.quantity) + Number(restockQuantity);
      const result = await electron.restockFish(
        stockingFish.id,
        Number(restockQuantity),
        Number(restockPurchasePrice),
        Number(restockSupplier)
      );

      if (result.success) {
        showSuccess(
          `${t('inventory.restock')} ${getDisplayName(stockingFish)}. ${t('inventory.quantity')}: ${formatQuantity(newQuantity)}`
        );
        setRestockModalOpened(false);
        setStockingFish(null);
        setRestockQuantity('');
        setRestockPurchasePrice('');
        loadInventory(pagination.page);
      } else {
        showError(result.error || t('errors.saveFailed'));
      }
    } catch (error) {
      showError(`${t('errors.saveFailed')}: ${error.message}`);
      console.error(error);
    } finally {
      setRestockSubmitting(false);
    }
  };

  // Submit form
  const handleSubmit = async (values) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = { ...values, name: values.name.trim() };
      let result;
      if (editingFish) {
        result = await electron.updateFish(editingFish.id, payload);
      } else {
        result = await electron.addFish(payload);
      }

      if (result.success) {
        showSuccess(editingFish ? t('common.success') : t('common.success'));
        setModalOpened(false);
        form.reset();
        loadInventory(pagination.page);
      } else {
        showWarning(result.error || t('errors.saveFailed'));
      }
    } catch (error) {
      showError(t('errors.unknownError'));
      console.error('Submit error:', error);
    } finally {
      setSubmitting(false);
    }
  };

  // FR-2.13 to FR-2.17: Stock status badge
  const StockBadge = ({ quantity }) => {
    const status = getStockStatus(quantity);
    return (
      <Badge color={status.color} variant={status.variant} size="sm">
        {t(`inventory.stockStatus.${status.key}`, { defaultValue: status.label })}
      </Badge>
    );
  };

  const handlePinSubmit = (e) => {
    e.preventDefault();
    if (pinInput === INVENTORY_PIN) {
      setIsAuthorized(true);
      setPinError('');
    } else {
      setPinError(t('inventory.pin.error', 'Incorrect PIN. Please try again.'));
      setPinInput('');
    }
  };

  if (!isAuthorized) {
    return (
      <Box
        pos="relative"
        style={{
          minHeight: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center'
        }}
      >
        <Modal
          opened={true}
          onClose={() => {}}
          withCloseButton={false}
          closeOnClickOutside={false}
          closeOnEscape={false}
          title={t('inventory.pin.title', 'Inventory Access')}
        >
          <form onSubmit={handlePinSubmit}>
            <Stack>
              <Text size="sm">
                {t('inventory.pin.message', 'Please enter the PIN to access the inventory.')}
              </Text>
              <TextInput
                label={t('inventory.pin.label', 'PIN')}
                placeholder={t('inventory.pin.placeholder', 'Enter 4-digit PIN')}
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.currentTarget.value)}
                error={pinError}
                maxLength={4}
                required
                data-autofocus
              />
              <Group justify="flex-end" className="pos-dialog-actions">
                <Button variant="default" onClick={() => window.location.reload()}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit">{t('inventory.pin.verify', 'Verify')}</Button>
              </Group>
            </Stack>
          </form>
        </Modal>
      </Box>
    );
  }

  return (
    <div className="pos-page pos-workspace">
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />
      <PageHeader title={t('inventory.title')}>
        <Button leftSection={<IconPlus size={16} />} onClick={handleAdd}>
          {t('inventory.addFish')}
        </Button>
      </PageHeader>

      <Paper className="pos-panel pos-data-panel" withBorder>
        <div className="pos-toolbar">
          <TextInput
            aria-label={t('inventory.searchPlaceholder')}
            placeholder={t('inventory.searchPlaceholder')}
            leftSection={<IconSearch size={16} />}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
            maw={360}
            w="100%"
          />
          <div className="pos-toolbar-summary">
            <IconPackage size={17} aria-hidden="true" />
            <Text size="sm">
              {t('inventory.totalValue')}{' '}
              <bdi dir="ltr" className="pos-number">
                {formatCurrency(totalValue)}
              </bdi>
            </Text>
            <Text size="xs" className="pos-secondary">
              {t('inventory.itemCount', { count: pagination.totalItems })}
            </Text>
          </div>
        </div>

        <DataTable ref={tableRef} label={t('inventory.title')} className="inventory-table">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
            <col className="pos-action-column" />
          </colgroup>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col">{t('inventory.fishName')}</Table.Th>
              <Table.Th scope="col" className="pos-cell-number">
                {t('sales.avgPurchasePrice')}
              </Table.Th>
              <Table.Th scope="col" className="pos-cell-number">
                {t('inventory.quantity')}
              </Table.Th>
              <Table.Th scope="col">{t('common.status')}</Table.Th>
              <Table.Th scope="col" className="pos-cell-number">
                {t('inventory.totalValue')}
              </Table.Th>
              <Table.Th scope="col">{t('common.actions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.length === 0 ? (
              <Table.Tr>
                <Table.Td colSpan={6}>
                  <Text className="pos-empty">
                    {searchQuery ? t('inventory.noFishFound') : t('inventory.addFirstFish')}
                  </Text>
                </Table.Td>
              </Table.Tr>
            ) : (
              items.map((fish) => (
                <Table.Tr key={fish.id}>
                  <Table.Th scope="row" className="pos-row-name">
                    <bdi>{fish.name}</bdi>
                  </Table.Th>
                  <Table.Td className="pos-cell-number">
                    <bdi dir="ltr">{formatCurrency(fish.purchase_price || 0)}</bdi>
                  </Table.Td>
                  <Table.Td className="pos-cell-number">
                    <bdi dir="ltr">{Number(fish.quantity).toFixed(2)}</bdi> {t('units.kg')}
                  </Table.Td>
                  <Table.Td>
                    <StockBadge quantity={fish.quantity} />
                  </Table.Td>
                  <Table.Td className="pos-cell-number">
                    <bdi dir="ltr">{formatCurrency(fish.fifo_value)}</bdi>
                  </Table.Td>
                  <Table.Td>
                    <div className="pos-row-actions">
                      <Tooltip label={t('inventory.restock')}>
                        <ActionIcon
                          size={32}
                          variant="subtle"
                          aria-label={t('inventory.restock')}
                          onClick={() => handleRestockClick(fish)}
                        >
                          <IconCubePlus size={17} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label={t('common.edit')}>
                        <ActionIcon
                          size={32}
                          variant="subtle"
                          aria-label={t('common.edit')}
                          onClick={() => handleEdit(fish)}
                        >
                          <IconEdit size={17} />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label={t('common.delete')}>
                        <ActionIcon
                          size={32}
                          variant="subtle"
                          color="red"
                          aria-label={t('common.delete')}
                          onClick={() => handleDelete(fish)}
                        >
                          <IconTrash size={17} />
                        </ActionIcon>
                      </Tooltip>
                    </div>
                  </Table.Td>
                </Table.Tr>
              ))
            )}
          </Table.Tbody>
        </DataTable>

        {pagination.totalPages > 1 && (
          <footer className="pos-table-footer">
            <Pagination
              value={pagination.page}
              total={pagination.totalPages}
              onChange={(page) => loadInventory(page)}
            />
          </footer>
        )}
      </Paper>

      {/* Add/Edit Modal - FR-5.13, FR-5.14 */}
      <Modal
        opened={modalOpened}
        onClose={() => setModalOpened(false)}
        title={editingFish ? t('inventory.editFish') : t('inventory.addFish')}
        size="md"
      >
        <form onSubmit={form.onSubmit(handleSubmit)}>
          <Stack gap="md">
            <TextInput
              label={t('inventory.fishName')}
              placeholder={t('inventory.fishNameEnPlaceholder', 'Enter fish name')}
              required
              {...form.getInputProps('name')}
            />

            <Group justify="flex-end" className="pos-dialog-actions">
              <Button variant="default" onClick={() => setModalOpened(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={submitting}>
                {editingFish ? t('common.save') : t('common.add')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      {/* Restock Modal */}
      <Modal
        opened={restockModalOpened}
        onClose={() => setRestockModalOpened(false)}
        title={t('inventory.restockFish')}
        size="sm"
      >
        <form onSubmit={handleRestockSubmit}>
          <Stack>
            {stockingFish && (
              <div className="pos-form-context">
                <Text fw={600}>
                  <bdi>{getDisplayName(stockingFish)}</bdi>
                </Text>
                <Text size="sm" className="pos-secondary">
                  {t('inventory.currentStock')}{' '}
                  <bdi dir="ltr" className="pos-number">
                    {Number(stockingFish.quantity).toFixed(2)}
                  </bdi>{' '}
                  {t('units.kg')}
                </Text>
              </div>
            )}
            <Select
              label={t('inventory.selectSupplier', 'Select Supplier')}
              placeholder={t('inventory.chooseSupplier', 'Choose a supplier')}
              data={suppliers}
              value={restockSupplier}
              onChange={(val) => setRestockSupplier(val)}
              required
              searchable
            />
            <NumberInput
              label={t('inventory.restockAmount')}
              placeholder={t('inventory.restockAmount')}
              value={restockQuantity}
              onChange={(val) => setRestockQuantity(val)}
              min={0.1}
              max={10000}
              step={0.1}
              decimalScale={1}
              autoFocus
              required
            />
            <NumberInput
              label={t('inventory.purchasePricePerKg')}
              placeholder={t('inventory.enterPricePerKg', 'Enter price per KG')}
              value={restockPurchasePrice}
              onChange={(val) => setRestockPurchasePrice(val)}
              min={1}
              allowDecimal={false}
              prefix={t('common.currencyPrefix', 'PKR ')}
              required
            />
            <Group justify="flex-end" className="pos-dialog-actions">
              <Button variant="default" onClick={() => setRestockModalOpened(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={restockSubmitting}>
                {t('inventory.restock')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </div>
  );
}
