// Inventory component for SA Fish Plus
// Implements FR-2.1 to FR-2.24
// Implements FR-2.1 to FR-2.24

import { useState, useEffect, useCallback } from 'react';
import {
  Title,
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
  Card,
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
import { getStockStatus, formatCurrency, formatQuantity } from '../utils/stockStatus';

export default function Inventory() {
  const { t } = useTranslation();

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalItems: 0 });
  const [totalValue, setTotalValue] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchQuery, 300); // FR-2.12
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
    const statusKey = status.label.toLowerCase().replace(' ', '');
    return (
      <Badge color={status.color} variant={status.variant} size="sm">
        {t(`inventory.stockStatus.${statusKey}`, { defaultValue: status.label })}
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
              <Group justify="flex-end" mt="md">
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
    <Box pos="relative" style={{ minHeight: '100%' }}>
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />

      <Stack gap="lg">
        <Group justify="space-between" align="center">
          <Title order={2}>{t('inventory.title')}</Title>
          <Group>
            <Button leftSection={<IconPlus size={16} />} onClick={handleAdd}>
              {t('inventory.addFish')}
            </Button>
          </Group>
        </Group>

        {/* Search and stats */}
        <Group justify="space-between">
          <TextInput
            placeholder={t('inventory.searchPlaceholder')}
            leftSection={<IconSearch size={16} />}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.currentTarget.value)}
            style={{ width: 300 }}
          />
          {/* FR-2.18: Total inventory value */}
          <Card shadow="xs" padding="xs" radius="md" withBorder>
            <Group gap="xs">
              <IconPackage size={18} />
              <Text size="sm" fw={500}>
                {t('inventory.totalValue')}: {formatCurrency(totalValue)}
              </Text>
              <Text size="xs" c="dimmed">
                ({t('inventory.itemCount', { count: pagination.totalItems })})
              </Text>
            </Group>
          </Card>
        </Group>

        {/* Inventory table */}
        <Paper shadow="sm" radius="md" withBorder>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('inventory.fishName')}</Table.Th>
                <Table.Th>APP</Table.Th>
                <Table.Th>{t('inventory.quantity')}</Table.Th>
                <Table.Th>{t('common.status')}</Table.Th>
                <Table.Th>{t('inventory.totalValue')}</Table.Th>
                <Table.Th style={{ width: 100 }}>{t('common.actions')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {items.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={8}>
                    <Text c="dimmed" ta="center" py="xl">
                      {searchQuery ? t('inventory.noFishFound') : t('inventory.addFirstFish')}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                items.map((fish) => (
                  <Table.Tr key={fish.id}>
                    <Table.Td fw={500}>
                      <Text size="sm">{fish.name}</Text>
                    </Table.Td>
                    <Table.Td>{formatCurrency(fish.purchase_price || 0)}</Table.Td>
                    <Table.Td>{formatQuantity(fish.quantity)}</Table.Td>
                    <Table.Td>
                      <StockBadge quantity={fish.quantity} />
                    </Table.Td>
                    <Table.Td>{formatCurrency(fish.fifo_value)}</Table.Td>
                    <Table.Td>
                      <Group gap={4}>
                        <Tooltip label={t('inventory.restock')}>
                          <ActionIcon
                            variant="subtle"
                            color="green"
                            onClick={() => handleRestockClick(fish)}
                          >
                            <IconCubePlus size={16} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label={t('common.edit')}>
                          <ActionIcon
                            variant="subtle"
                            color="blue"
                            onClick={() => handleEdit(fish)}
                          >
                            <IconEdit size={16} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label={t('common.delete')}>
                          <ActionIcon
                            variant="subtle"
                            color="red"
                            onClick={() => handleDelete(fish)}
                          >
                            <IconTrash size={16} />
                          </ActionIcon>
                        </Tooltip>
                      </Group>
                    </Table.Td>
                  </Table.Tr>
                ))
              )}
            </Table.Tbody>
          </Table>
        </Paper>

        {/* Pagination */}
        {pagination.totalPages > 1 && (
          <Group justify="center">
            <Pagination
              value={pagination.page}
              total={pagination.totalPages}
              onChange={(page) => loadInventory(page)}
            />
          </Group>
        )}
      </Stack>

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

            <Group justify="flex-end" mt="md">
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
        title={`${t('inventory.restockFish')} ${stockingFish ? getDisplayName(stockingFish) : ''}`}
        size="sm"
      >
        <form onSubmit={handleRestockSubmit}>
          <Stack>
            <Text size="sm">
              {t('inventory.currentStock')}:{' '}
              {stockingFish ? formatQuantity(stockingFish.quantity) : ''}
            </Text>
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
              label={`${t('inventory.purchasePrice')} (per KG)`}
              placeholder={t('inventory.enterPricePerKg', 'Enter price per KG')}
              value={restockPurchasePrice}
              onChange={(val) => setRestockPurchasePrice(val)}
              min={1}
              allowDecimal={false}
              prefix={t('common.currencyPrefix', 'PKR ')}
              required
            />
            <Group justify="flex-end" mt="md">
              <Button variant="default" onClick={() => setRestockModalOpened(false)}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" color="green" loading={restockSubmitting}>
                {t('inventory.restock')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Box>
  );
}
