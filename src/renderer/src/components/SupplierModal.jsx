import { useState, useEffect } from 'react';
import { Modal, Stack, TextInput, Button, Group, SimpleGrid } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { validateSupplier } from '../utils/validation';

export default function SupplierModal({ opened, onClose, onSuccess, initialData }) {
  const { t } = useTranslation();
  const electron = useElectron();
  const { showSuccess, showError } = useNotification();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm({
    initialValues: {
      name: '',
      mobile: '',
      shop_name: '',
      address: ''
    },
    validate: (values) => validateSupplier(values, t)
  });

  useEffect(() => {
    if (initialData && opened) {
      form.setValues({
        name: initialData.name || '',
        mobile: initialData.mobile || '',
        shop_name: initialData.shop_name || '',
        address: initialData.address || ''
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, opened]);

  const handleSubmit = async (values) => {
    setSubmitting(true);
    try {
      let result;
      if (initialData) {
        result = await electron.updateSupplier(initialData.id, values);
      } else {
        result = await electron.addSupplier(values);
      }

      if (result.success) {
        showSuccess(
          initialData
            ? t('supplier.updateSuccess', 'Supplier updated successfully')
            : t('supplier.addSuccess', 'Supplier added successfully')
        );
        form.reset();
        onSuccess();
      } else {
        showError(result.error || t('supplier.addFailed', 'Failed to save supplier'));
      }
    } catch (error) {
      showError(t('errors.unknownError', 'An unexpected error occurred'));
      console.error(error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    form.reset();
    onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={handleClose}
      title={
        initialData
          ? t('supplier.editSupplier', 'Edit Supplier')
          : t('supplier.addSupplier', 'Add New Supplier')
      }
      size="md"
    >
      <form onSubmit={form.onSubmit(handleSubmit)}>
        <Stack gap="md">
          <SimpleGrid cols={2} spacing="sm">
            <TextInput
              label={t('supplier.supplierName', 'Supplier Name')}
              placeholder={t('supplier.enterSupplierName', 'Enter supplier name')}
              required
              maxLength={100}
              {...form.getInputProps('name')}
            />
            <TextInput
              label={t('supplier.mobileNumber', 'Mobile Number')}
              placeholder={t('supplier.enterMobileNumber', 'Enter mobile number')}
              type="tel"
              dir="ltr"
              maxLength={15}
              {...form.getInputProps('mobile')}
            />
          </SimpleGrid>
          <TextInput
            label={t('supplier.shopName', 'Shop Name')}
            placeholder={t('supplier.enterShopName', 'Enter shop name')}
            maxLength={100}
            {...form.getInputProps('shop_name')}
          />
          <TextInput
            label={t('supplier.address', 'Address')}
            placeholder={t('supplier.enterAddress', 'Enter address')}
            maxLength={255}
            {...form.getInputProps('address')}
          />
          <Group justify="flex-end" className="pos-dialog-actions">
            <Button variant="default" onClick={handleClose} disabled={submitting}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t('supplier.saveSupplier', 'Save Supplier')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
