// Inventory component for SA Fish Plus
// Uses main-process Inventory PIN authorization, live validation config, idempotent restocks, and localized EN/UR errors.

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
  IconCubePlus,
  IconKey,
  IconLock
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { useValidationConfig } from '../hooks/useValidationConfig';
import PageHeader from './PageHeader';
import DataTable from './DataTable';
import { InventoryPinGate, ChangePinModal } from './InventoryPinGate';
import { getStockStatus, formatCurrency, formatQuantity } from '../utils/stockStatus';
import { validateFishForm, validateRestockForm } from '../utils/validation';
import { translateError, translateFieldErrors, isAuthRequiredError } from '../utils/errorMessages';
import { ERROR_CODES, getUnitQuantitySpec } from '../../../shared/validation/index.mjs';

function makeRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(16).slice(2, 12)}`;
}

export default function Inventory() {
  const { t } = useTranslation();
  const validationConfig = useValidationConfig();

  const [isAuthorized, setIsAuthorized] = useState(false);
  const [changePinOpened, setChangePinOpened] = useState(false);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, totalItems: 0 });
  const [totalValue, setTotalValue] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch] = useDebouncedValue(searchQuery, 300);
  const tableRef = useRef(null);
  const inventoryRequestRef = useRef(0);
  const [modalOpened, setModalOpened] = useState(false);
  const [editingFish, setEditingFish] = useState(null);
  const [restockModalOpened, setRestockModalOpened] = useState(false);
  const [stockingFish, setStockingFish] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [restockSubmitting, setRestockSubmitting] = useState(false);
  const restockRequestIdRef = useRef(null);
  const [suppliers, setSuppliers] = useState([]);

  const electron = useElectron();
  const { showSuccess, showError, showWarning, showInfo } = useNotification();

  useEffect(() => {
    tableRef.current?.scrollTo(0, 0);
  }, [debouncedSearch, pagination.page]);

  const form = useForm({
    initialValues: { name: '' },
    validate: (values) => validateFishForm(values, t, validationConfig)
  });

  const restockForm = useForm({
    initialValues: {
      supplierId: '',
      amount: '',
      purchasePrice: ''
    },
    validate: (values) =>
      validateRestockForm(
        { ...values, fishId: stockingFish?.id || 1 },
        t,
        validationConfig,
        stockingFish?.unit_type || 'kg'
      )
  });

  const getDisplayName = (item) => item.name;

  const resetLockState = useCallback(() => {
    inventoryRequestRef.current += 1;
    restockRequestIdRef.current = null;
    setLoading(false);
    setIsAuthorized(false);
    setItems([]);
    setModalOpened(false);
    setEditingFish(null);
    setRestockModalOpened(false);
    setStockingFish(null);
    setChangePinOpened(false);
  }, []);

  const handleSessionInvalidated = useCallback(
    (result) => {
      resetLockState();
      showWarning(translateError(result, t));
    },
    [resetLockState, showWarning, t]
  );

  const handleAuthFailure = useCallback(
    (result) => {
      if (isAuthRequiredError(result)) {
        handleSessionInvalidated(result);
        return true;
      }
      return false;
    },
    [handleSessionInvalidated]
  );

  const loadSuppliers = useCallback(async () => {
    try {
      const result = await electron.getSuppliers();
      if (result.success) {
        setSuppliers(result.data.map((s) => ({ value: s.id.toString(), label: s.name })));
      } else {
        showError(translateError(result, t, 'errors.loadFailed'));
      }
    } catch {
      showError(t('errors.loadFailed'));
    }
  }, [electron, showError, t]);

  const loadInventory = useCallback(
    async (page = 1) => {
      if (!isAuthorized) return;
      const requestId = ++inventoryRequestRef.current;
      setLoading(true);
      try {
        const trimmedSearch = debouncedSearch.trim();
        const fetchPage = (pageNumber) =>
          trimmedSearch
            ? electron.searchFish(trimmedSearch, pageNumber, 50)
            : electron.getAllFish(pageNumber, 50);

        let result = await fetchPage(page);
        if (requestId !== inventoryRequestRef.current) return;
        if (result.success) {
          const lastPage = Math.max(1, result.data.pagination.totalPages);
          if (page > lastPage) {
            result = await fetchPage(lastPage);
            if (requestId !== inventoryRequestRef.current) return;
          }
        }
        if (result.success) {
          setItems(result.data.items);
          setPagination(result.data.pagination);
          setTotalValue(result.data.totalValue || 0);
        } else if (!handleAuthFailure(result)) {
          showError(translateError(result, t, 'errors.loadFailed'));
        }
      } catch {
        if (requestId === inventoryRequestRef.current) showError(t('errors.loadFailed'));
      } finally {
        if (requestId === inventoryRequestRef.current) setLoading(false);
      }
    },
    [debouncedSearch, electron, handleAuthFailure, isAuthorized, showError, t]
  );

  // Only fetch protected inventory data AFTER authorization succeeds
  useEffect(() => {
    if (!isAuthorized) return;
    void loadInventory(1);
    void loadSuppliers();
  }, [isAuthorized, loadInventory, loadSuppliers]);

  const handleLock = async () => {
    await electron.lockInventory();
    resetLockState();
    showInfo(t('inventory.pin.lockedNotice'));
  };

  const handleAdd = () => {
    setEditingFish(null);
    form.reset();
    setModalOpened(true);
  };

  const handleEdit = (fish) => {
    setEditingFish(fish);
    form.setValues({ name: fish.name });
    form.clearErrors();
    setModalOpened(true);
  };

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
          void loadInventory(pagination.page);
        } else if (!handleAuthFailure(result)) {
          showError(translateError(result, t, 'errors.deleteFailed'));
        }
      }
    });
  };

  const handleRestockClick = (fish) => {
    setStockingFish(fish);
    restockForm.reset();
    restockRequestIdRef.current = makeRequestId();
    void loadSuppliers();
    setRestockModalOpened(true);
  };

  const handleRestockSubmit = async (values) => {
    if (!stockingFish || restockSubmitting) return;
    if (!restockRequestIdRef.current) {
      restockRequestIdRef.current = makeRequestId();
    }

    try {
      setRestockSubmitting(true);
      const amountNum = Number(values.amount);
      const priceNum = Number(values.purchasePrice);
      const supplierIdNum = Number(values.supplierId);

      const result = await electron.restockFish(
        stockingFish.id,
        amountNum,
        priceNum,
        supplierIdNum,
        restockRequestIdRef.current
      );

      if (result.success) {
        const updatedQty = result.data?.newQuantity ?? Number(stockingFish.quantity) + amountNum;
        showSuccess(
          `${t('inventory.restock')} ${getDisplayName(stockingFish)}. ${t('inventory.quantity')}: ${formatQuantity(updatedQty)}`
        );
        restockRequestIdRef.current = null;
        setRestockModalOpened(false);
        setStockingFish(null);
        restockForm.reset();
        void loadInventory(pagination.page);
      } else if (!handleAuthFailure(result)) {
        if (result.fieldErrors) {
          restockForm.setErrors(translateFieldErrors(result.fieldErrors, t));
        }
        if (result.code === ERROR_CODES.SUPPLIER_NOT_FOUND) {
          void loadSuppliers();
          restockForm.setFieldValue('supplierId', '');
        }
        showError(translateError(result, t, 'errors.saveFailed'));
      }
    } catch {
      showError(t('errors.saveFailed'));
    } finally {
      setRestockSubmitting(false);
    }
  };

  const handleSubmit = async (values) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const payload = { name: values.name.trim() };
      const result = editingFish
        ? await electron.updateFish(editingFish.id, payload)
        : await electron.addFish(payload);

      if (result.success) {
        showSuccess(t('common.success'));
        setModalOpened(false);
        form.reset();
        void loadInventory(pagination.page);
      } else if (!handleAuthFailure(result)) {
        if (result.fieldErrors) {
          form.setErrors(translateFieldErrors(result.fieldErrors, t));
        }
        showWarning(translateError(result, t, 'errors.saveFailed'));
      }
    } catch {
      showError(t('errors.unknownError'));
    } finally {
      setSubmitting(false);
    }
  };

  const StockBadge = ({ quantity, status: reportStatus }) => {
    const status = getStockStatus(quantity, reportStatus);
    return (
      <Badge color={status.color} variant={status.variant} size="sm">
        {t(`inventory.stockStatus.${status.key}`, { defaultValue: status.label })}
      </Badge>
    );
  };

  if (!isAuthorized) {
    return <InventoryPinGate onAuthorized={() => setIsAuthorized(true)} />;
  }

  const restockUnitSpec = getUnitQuantitySpec(stockingFish?.unit_type || 'kg');

  return (
    <div className="pos-page pos-workspace">
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />
      <PageHeader title={t('inventory.title')}>
        <Group gap="xs">
          <Button
            variant="default"
            size="sm"
            leftSection={<IconKey size={15} />}
            onClick={() => setChangePinOpened(true)}
          >
            {t('inventory.pin.changeButton')}
          </Button>
          <Button
            variant="subtle"
            color="gray"
            size="sm"
            leftSection={<IconLock size={15} />}
            onClick={handleLock}
          >
            {t('inventory.pin.lockButton')}
          </Button>
          <Button leftSection={<IconPlus size={16} />} onClick={handleAdd}>
            {t('inventory.addFish')}
          </Button>
        </Group>
      </PageHeader>

      <Paper className="pos-panel pos-data-panel" withBorder>
        <div className="pos-toolbar">
          <TextInput
            aria-label={t('inventory.searchPlaceholder')}
            placeholder={t('inventory.searchPlaceholder')}
            leftSection={<IconSearch size={16} />}
            value={searchQuery}
            maxLength={100}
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
                    <StockBadge quantity={fish.quantity} status={fish.stock_status} />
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
              onChange={(page) => void loadInventory(page)}
            />
          </footer>
        )}
      </Paper>

      {/* Add/Edit Fish Modal */}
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
        onClose={() => {
          restockRequestIdRef.current = null;
          setRestockModalOpened(false);
        }}
        title={t('inventory.restockFish')}
        size="sm"
      >
        <form onSubmit={restockForm.onSubmit(handleRestockSubmit)}>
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
              required
              searchable
              value={restockForm.values.supplierId}
              error={restockForm.errors.supplierId}
              onChange={(val) => {
                restockRequestIdRef.current = makeRequestId();
                restockForm.setFieldValue('supplierId', val || '');
              }}
            />
            <NumberInput
              label={t('inventory.restockAmount')}
              placeholder={t('inventory.restockAmount')}
              min={restockUnitSpec.discrete ? 1 : validationConfig.minQuantity}
              max={validationConfig.maxQuantity}
              step={restockUnitSpec.discrete ? 1 : 0.1}
              decimalScale={restockUnitSpec.decimals}
              allowDecimal={!restockUnitSpec.discrete}
              autoFocus
              required
              value={restockForm.values.amount}
              error={restockForm.errors.amount}
              onChange={(val) => {
                restockRequestIdRef.current = makeRequestId();
                restockForm.setFieldValue('amount', val);
              }}
            />
            <NumberInput
              label={t('inventory.purchasePricePerKg')}
              placeholder={t('inventory.enterPricePerKg', 'Enter price per KG')}
              min={validationConfig.minPrice}
              max={validationConfig.maxPrice}
              decimalScale={2}
              prefix={t('common.currencyPrefix', 'PKR ')}
              required
              value={restockForm.values.purchasePrice}
              error={restockForm.errors.purchasePrice}
              onChange={(val) => {
                restockRequestIdRef.current = makeRequestId();
                restockForm.setFieldValue('purchasePrice', val);
              }}
            />
            <Group justify="flex-end" className="pos-dialog-actions">
              <Button
                variant="default"
                onClick={() => {
                  restockRequestIdRef.current = null;
                  setRestockModalOpened(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={restockSubmitting}>
                {t('inventory.restock')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>

      <ChangePinModal
        opened={changePinOpened}
        onClose={() => setChangePinOpened(false)}
        onSessionInvalidated={handleSessionInvalidated}
      />
    </div>
  );
}
