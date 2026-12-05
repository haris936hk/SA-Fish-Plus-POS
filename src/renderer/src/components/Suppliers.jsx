// Suppliers component for SA Fish Plus
// Displays and manages suppliers

import { useState, useEffect, useCallback } from 'react';
import { Text, Paper, Table, Button, LoadingOverlay, ActionIcon, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { IconPlus, IconBuildingStore, IconEdit, IconTrash } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { formatCurrency, formatDateTime } from '../utils/stockStatus';
import SupplierModal from './SupplierModal';
import PageHeader from './PageHeader';
import DataTable from './DataTable';

export default function Suppliers() {
  const { t } = useTranslation();
  const electron = useElectron();
  const { showSuccess, showError } = useNotification();
  const [loading, setLoading] = useState(true);
  const [suppliers, setSuppliers] = useState([]);
  const [supplierModalOpened, setSupplierModalOpened] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);

  const loadSuppliers = useCallback(async () => {
    setLoading(true);
    try {
      const result = await window.electron.getSuppliers();
      if (result.success) {
        setSuppliers(result.data);
      } else {
        console.error(result.error || 'Failed to load suppliers');
      }
    } catch (error) {
      console.error('Supplier load error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  const handleAdd = () => {
    setEditingSupplier(null);
    setSupplierModalOpened(true);
  };

  const handleEdit = (supplier) => {
    setEditingSupplier(supplier);
    setSupplierModalOpened(true);
  };

  const handleDelete = (supplier) => {
    modals.openConfirmModal({
      title: t('supplier.deleteSupplier', 'Delete Supplier'),
      children: (
        <Text size="sm">
          {t('supplier.deleteConfirm', 'Are you sure you want to delete this supplier?')}{' '}
          <strong>{supplier.name}</strong>
        </Text>
      ),
      labels: { confirm: t('common.delete', 'Delete'), cancel: t('common.cancel', 'Cancel') },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        const result = await electron.deleteSupplier(supplier.id);
        if (result.success) {
          showSuccess(t('supplier.deleteSuccess', 'Supplier deleted successfully'));
          loadSuppliers();
        } else {
          showError(result.error || t('errors.deleteFailed'));
        }
      }
    });
  };

  return (
    <div className="pos-page pos-workspace">
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />
      <PageHeader title={t('suppliers.title', 'Suppliers')}>
        <Button leftSection={<IconPlus size={16} />} onClick={handleAdd}>
          {t('supplier.addSupplier')}
        </Button>
      </PageHeader>

      <Paper className="pos-panel pos-data-panel" withBorder>
        <div className="pos-toolbar">
          <div className="pos-toolbar-summary">
            <IconBuildingStore size={17} aria-hidden="true" />
            <Text size="sm">
              {t('supplier.totalSuppliers')}{' '}
              <bdi dir="ltr" className="pos-number">
                {suppliers.length}
              </bdi>
            </Text>
          </div>
        </div>
        <DataTable label={t('suppliers.title', 'Suppliers')} className="suppliers-table">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
            <col />
            <col />
            <col />
          </colgroup>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col">{t('supplier.supplierName')}</Table.Th>
              <Table.Th scope="col">{t('supplier.mobileNumber')}</Table.Th>
              <Table.Th scope="col">{t('supplier.shopName')}</Table.Th>
              <Table.Th scope="col">{t('supplier.address')}</Table.Th>
              <Table.Th scope="col" className="pos-cell-number">
                {t('supplier.restocksColumn')}
              </Table.Th>
              <Table.Th scope="col" className="pos-cell-number">
                {t('supplier.totalSpent')}
              </Table.Th>
              <Table.Th scope="col">{t('supplier.lastRestock')}</Table.Th>
              <Table.Th scope="col">{t('common.actions')}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {suppliers.length === 0 ? (
              <Table.Tr>
                <Table.Td colSpan={8}>
                  <Text className="pos-empty">{t('common.noData')}</Text>
                </Table.Td>
              </Table.Tr>
            ) : (
              suppliers.map((supplier) => (
                <Table.Tr key={supplier.id}>
                  <Table.Th scope="row" className="pos-row-name">
                    <bdi>{supplier.name}</bdi>
                  </Table.Th>
                  <Table.Td>
                    <bdi dir="ltr" className="pos-number">
                      {supplier.mobile || '—'}
                    </bdi>
                  </Table.Td>
                  <Table.Td className="pos-row-name">
                    <bdi>{supplier.shop_name || '—'}</bdi>
                  </Table.Td>
                  <Table.Td className="pos-row-name">
                    <bdi>{supplier.address || '—'}</bdi>
                  </Table.Td>
                  <Table.Td className="pos-cell-number">
                    <bdi dir="ltr">{supplier.total_restocks || 0}</bdi>
                  </Table.Td>
                  <Table.Td className="pos-cell-number" fw={600}>
                    <bdi dir="ltr">{formatCurrency(supplier.total_spent || 0)}</bdi>
                  </Table.Td>
                  <Table.Td>
                    <bdi dir="ltr">
                      {supplier.last_restock_date
                        ? formatDateTime(supplier.last_restock_date)
                        : '—'}
                    </bdi>
                  </Table.Td>
                  <Table.Td>
                    <div className="pos-row-actions">
                      <Tooltip label={t('common.edit')}>
                        <ActionIcon
                          size={32}
                          variant="subtle"
                          aria-label={t('common.edit')}
                          onClick={() => handleEdit(supplier)}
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
                          onClick={() => handleDelete(supplier)}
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
      </Paper>

      <SupplierModal
        opened={supplierModalOpened}
        onClose={() => setSupplierModalOpened(false)}
        onSuccess={() => {
          setSupplierModalOpened(false);
          loadSuppliers();
        }}
        initialData={editingSupplier}
      />
    </div>
  );
}
