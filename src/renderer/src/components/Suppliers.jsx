// Suppliers component for SA Fish Plus
// Displays and manages suppliers

import { useState, useEffect, useCallback } from 'react';
import {
  Title,
  Text,
  Paper,
  Group,
  Stack,
  Table,
  Button,
  LoadingOverlay,
  Box,
  Card,
  ActionIcon,
  Tooltip,
  Badge
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  IconPlus,
  IconTruck,
  IconBuildingStore,
  IconEdit,
  IconTrash,
  IconCalendarEvent
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { formatCurrency, formatDateTime } from '../utils/stockStatus';
import SupplierModal from './SupplierModal';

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
    <Box pos="relative" style={{ minHeight: '100%' }}>
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />

      <Stack gap="lg">
        <Group justify="space-between" align="center">
          <Group gap="sm">
            <IconTruck size={28} color="var(--mantine-color-blue-6)" />
            <Title order={2}>{t('suppliers.title', 'Suppliers')}</Title>
          </Group>
          <Button leftSection={<IconPlus size={16} />} onClick={handleAdd}>
            {t('supplier.addSupplier', 'Add Supplier')}
          </Button>
        </Group>

        <Card shadow="xs" padding="xs" radius="md" withBorder>
          <Group gap="xs">
            <IconBuildingStore size={18} />
            <Text size="sm" fw={500}>
              {t('supplier.totalSuppliers', 'Total Suppliers')}: {suppliers.length}
            </Text>
          </Group>
        </Card>

        <Paper shadow="sm" radius="md" withBorder>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{t('supplier.supplierName', 'Supplier Name')}</Table.Th>
                <Table.Th>{t('supplier.mobileNumber', 'Mobile Number')}</Table.Th>
                <Table.Th>{t('supplier.shopName', 'Shop Name')}</Table.Th>
                <Table.Th>{t('supplier.address', 'Address')}</Table.Th>
                <Table.Th style={{ textAlign: 'center' }}>
                  {t('supplier.totalRestocks', 'Total Restocks')}
                </Table.Th>
                <Table.Th style={{ textAlign: 'right' }}>
                  {t('supplier.totalSpent', 'Total Spent')}
                </Table.Th>
                <Table.Th>{t('supplier.lastRestock', 'Last Restock')}</Table.Th>
                <Table.Th style={{ width: 100 }}>{t('common.actions', 'Actions')}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {suppliers.length === 0 ? (
                <Table.Tr>
                  <Table.Td colSpan={8}>
                    <Text c="dimmed" ta="center" py="xl">
                      {t('common.noData', 'No data available')}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ) : (
                suppliers.map((supplier) => (
                  <Table.Tr key={supplier.id}>
                    <Table.Td fw={500}>{supplier.name}</Table.Td>
                    <Table.Td>
                      {supplier.mobile || (
                        <Text c="dimmed" size="sm">
                          -
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {supplier.shop_name ? (
                        <Badge color="blue" variant="light">
                          {supplier.shop_name}
                        </Badge>
                      ) : (
                        <Text c="dimmed" size="sm">
                          -
                        </Text>
                      )}
                    </Table.Td>
                    <Table.Td>
                      {supplier.address || (
                        <Text c="dimmed" size="sm">
                          -
                        </Text>
                      )}
                    </Table.Td>

                    <Table.Td align="center">
                      {supplier.total_restocks > 0 ? (
                        <Badge color="teal" variant="dot">
                          {supplier.total_restocks}
                        </Badge>
                      ) : (
                        <Text c="dimmed" size="sm">
                          0
                        </Text>
                      )}
                    </Table.Td>

                    <Table.Td align="right">
                      <Text fw={600} c={supplier.total_spent > 0 ? 'blue' : 'dimmed'}>
                        {formatCurrency(supplier.total_spent || 0)}
                      </Text>
                    </Table.Td>

                    <Table.Td>
                      {supplier.last_restock_date ? (
                        <Group gap={4} wrap="nowrap">
                          <IconCalendarEvent size={14} color="gray" />
                          <Text size="sm">{formatDateTime(supplier.last_restock_date)}</Text>
                        </Group>
                      ) : (
                        <Text c="dimmed" size="sm">
                          -
                        </Text>
                      )}
                    </Table.Td>

                    <Table.Td>
                      <Group gap={4}>
                        <Tooltip label={t('common.edit', 'Edit')}>
                          <ActionIcon
                            variant="subtle"
                            color="blue"
                            onClick={() => handleEdit(supplier)}
                          >
                            <IconEdit size={16} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label={t('common.delete', 'Delete')}>
                          <ActionIcon
                            variant="subtle"
                            color="red"
                            onClick={() => handleDelete(supplier)}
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
      </Stack>

      <SupplierModal
        opened={supplierModalOpened}
        onClose={() => setSupplierModalOpened(false)}
        onSuccess={() => {
          setSupplierModalOpened(false);
          loadSuppliers();
        }}
        initialData={editingSupplier}
      />
    </Box>
  );
}
