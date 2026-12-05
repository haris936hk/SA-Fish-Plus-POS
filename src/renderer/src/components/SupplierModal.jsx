import { useState, useEffect } from 'react';
import { Modal, Stack, TextInput, Button, Group, SimpleGrid } from '@mantine/core';
import { useForm } from '@mantine/form';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { validateSupplier } from '../utils/validation';
import { translateError, translateFieldErrors, isAuthRequiredError } from '../utils/errorMessages';

export default function SupplierModal({ opened, onClose, onSuccess, initialData, onAuthRequired }) {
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
    if (opened) {
      if (initialData) {
        form.setValues({
          name: initialData.name || '',
          mobile: initialData.mobile || '',
          shop_name: initialData.shop_name || '',
          address: initialData.address || ''
        });
      } else {
        form.reset();
      }
      form.clearErrors();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, opened]);

  const handleSubmit = async (values) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const result = initialData
        ? await electron.updateSupplier(initialData.id, values)
        : await electron.addSupplier(values);

      if (result.success) {
        showSuccess(
          initialData
            ? t('supplier.updateSuccess', 'Supplier updated successfully')
            : t('supplier.addSuccess', 'Supplier added successfully')
        );
        form.reset();
        onSuccess();
      } else if (isAuthRequiredError(result) && typeof onAuthRequired === 'function') {
        onAuthRequired(() => void handleSubmit(values));
      } else {
        if (result.fieldErrors) {
          form.setErrors(translateFieldErrors(result.fieldErrors, t));
        }
        showError(translateError(result, t, 'supplier.addFailed'));
      }
    } catch {
      showError(t('errors.unknownError', 'An unexpected error occurred'));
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
              {...form.getInputProps('name')}
            />
            <TextInput
              label={t('supplier.mobileNumber', 'Mobile Number')}
              placeholder={t('supplier.enterMobileNumber', 'Enter mobile number')}
              type="tel"
              dir="ltr"
              maxLength={25}
              {...form.getInputProps('mobile')}
            />
          </SimpleGrid>
          <TextInput
            label={t('supplier.shopName', 'Shop Name')}
            placeholder={t('supplier.enterShopName', 'Enter shop name')}
            {...form.getInputProps('shop_name')}
          />
          <TextInput
            label={t('supplier.address', 'Address')}
            placeholder={t('supplier.enterAddress', 'Enter address')}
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
