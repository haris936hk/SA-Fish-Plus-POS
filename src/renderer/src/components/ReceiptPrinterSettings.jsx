import { useRef, useState } from 'react';
import { Alert, Button, Group, Modal, NumberInput, Select, Stack, Text } from '@mantine/core';
import { IconRefresh, IconSettings } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { validateReceiptPrinterSettings } from '../utils/validation';
import { translateError } from '../utils/errorMessages';

export default function ReceiptPrinterSettings({ onOpenChange }) {
  const { t } = useTranslation();
  const { getReceiptPrinters, saveReceiptPrinter } = useElectron();
  const [opened, setOpened] = useState(false);
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const printerRequest = useRef(0);

  const loadPrinters = async (keepDraft = false) => {
    const request = ++printerRequest.current;
    setLoading(true);
    setError('');
    try {
      const result = await getReceiptPrinters();
      if (request !== printerRequest.current) return;
      if (result.success) {
        setData(result.data);
        setSettings((current) => (keepDraft && current ? current : result.data.settings));
      } else {
        setError(t('receipt.errors.printerListFailed'));
      }
    } catch (error) {
      console.error('Failed to list receipt printers:', error);
      if (request === printerRequest.current) setError(t('receipt.errors.printerListFailed'));
    } finally {
      if (request === printerRequest.current) setLoading(false);
    }
  };

  const handleOpen = () => {
    setSettings(null);
    setData(null);
    setOpened(true);
    onOpenChange?.(true);
    void loadPrinters();
  };

  const handleClose = () => {
    printerRequest.current += 1;
    setOpened(false);
    onOpenChange?.(false);
  };

  const save = async (event) => {
    event.preventDefault();
    if (!settings || saving) return;
    const normalizedSettings = {
      ...settings,
      printableWidth:
        settings.printableWidth === '' || settings.printableWidth === null
          ? undefined
          : Number(settings.printableWidth)
    };
    const preCheck = validateReceiptPrinterSettings(normalizedSettings);
    if (!preCheck.success) {
      setError(translateError(preCheck, t, 'receipt.errors.invalidSettings'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await saveReceiptPrinter(preCheck.data);
      if (result.success) {
        handleClose();
      } else {
        setError(translateError(result, t, 'receipt.errors.settingsSaveFailed'));
      }
    } catch {
      setError(t('receipt.errors.settingsSaveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const printers = data?.printers || [];
  const offline =
    settings?.deviceName && !printers.some((printer) => printer.name === settings.deviceName);
  const options = printers.map(({ name, displayName }) => ({ value: name, label: displayName }));

  return (
    <>
      <Button variant="default" leftSection={<IconSettings size={16} />} onClick={handleOpen}>
        {t('receipt.settings')}
      </Button>
      <Modal
        opened={opened}
        onClose={handleClose}
        closeOnEscape={!saving}
        closeOnClickOutside={!saving}
        withCloseButton={!saving}
        title={t('receipt.settings')}
      >
        <form onSubmit={save}>
          <Stack gap="md">
            {error && <Alert color="red">{error}</Alert>}
            {loading && !settings && <Text size="sm">{t('receipt.loadingPrinters')}</Text>}
            {settings && (
              <>
                <Select
                  label={t('receipt.printer')}
                  placeholder={t('receipt.selectPrinter')}
                  data={options}
                  value={settings.deviceName || null}
                  onChange={(value) => setSettings({ ...settings, deviceName: value || '' })}
                  disabled={loading || saving}
                  searchable
                  clearable
                />
                {offline && <Alert color="yellow">{t('receipt.errors.printerUnavailable')}</Alert>}
                {printers.length === 0 && (
                  <Text size="sm" c="dimmed">
                    {t('receipt.noPrinters')}
                  </Text>
                )}
                <Select
                  label={t('receipt.paperWidth')}
                  data={data.paperSizes.map(({ paperWidth }) => ({
                    value: String(paperWidth),
                    label: String(paperWidth)
                  }))}
                  value={String(settings.paperWidth)}
                  onChange={(value) => {
                    const size = data.paperSizes.find(
                      (paper) => String(paper.paperWidth) === value
                    );
                    if (size) setSettings({ ...settings, ...size });
                  }}
                  disabled={loading || saving}
                  allowDeselect={false}
                />
                <NumberInput
                  label={t('receipt.printableWidth')}
                  description={t('receipt.printableWidthHint')}
                  value={settings.printableWidth}
                  onChange={(value) => setSettings({ ...settings, printableWidth: value })}
                  min={40}
                  max={settings.paperWidth - 6}
                  step={0.5}
                  decimalScale={2}
                  suffix=" mm"
                  disabled={loading || saving}
                  required
                />
              </>
            )}
            <Group justify="space-between" className="pos-dialog-actions">
              <Button
                variant="subtle"
                leftSection={<IconRefresh size={16} />}
                onClick={() => loadPrinters(true)}
                disabled={loading || saving}
              >
                {t('receipt.refreshPrinters')}
              </Button>
              <Button
                type="submit"
                loading={saving}
                disabled={!settings || Boolean(offline) || loading}
              >
                {t('common.save')}
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </>
  );
}
