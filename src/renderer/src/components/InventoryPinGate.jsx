// Main-process-backed Inventory PIN Gate, Setup, Recovery, Change PIN, and Unlock Modal UI.

import { useState, useEffect, useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Code,
  Group,
  Modal,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title
} from '@mantine/core';
import { IconAlertTriangle, IconKey, IconLock } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { translateError, translateFieldErrors, isAuthRequiredError } from '../utils/errorMessages';
import { ERROR_CODES } from '../../../shared/validation/index.mjs';

export function InventoryPinGate({ onAuthorized, compact = false }) {
  const { t } = useTranslation();
  const electron = useElectron();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState('verify'); // 'setup' | 'verify' | 'recover' | 'recovery-shown'
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [issuedRecoveryKey, setIssuedRecoveryKey] = useState('');
  const [recoverySavedAck, setRecoverySavedAck] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const onAuthorizedRef = useRef(onAuthorized);
  const translateRef = useRef(t);
  onAuthorizedRef.current = onAuthorized;
  translateRef.current = t;

  useEffect(() => {
    let active = true;
    const refreshStatus = async () => {
      setLoading(true);
      try {
        const res = await electron.getInventoryAuthStatus();
        if (active && res?.success && res.data) {
          setStatus(res.data);
          if (res.data.authorized) {
            onAuthorizedRef.current();
            return;
          }
          setMode(res.data.configured ? 'verify' : 'setup');
        }
      } catch {
        if (active) setErrorMessage(translateRef.current('errors.unknownError'));
      } finally {
        if (active) setLoading(false);
      }
    };

    void refreshStatus();
    return () => {
      active = false;
    };
  }, [electron]);

  const clearInputs = () => {
    setPin('');
    setConfirmPin('');
    setRecoveryKeyInput('');
    setErrorMessage('');
    setFieldErrors({});
  };

  const handleSetupSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage('');
    setFieldErrors({});
    try {
      const res = await electron.setupInventoryPin({ pin, confirmPin });
      if (res?.success) {
        setIssuedRecoveryKey(res.data.recoveryKey);
        setRecoverySavedAck(false);
        setPin('');
        setConfirmPin('');
        setMode('recovery-shown');
      } else {
        setFieldErrors(translateFieldErrors(res?.fieldErrors, t));
        setErrorMessage(translateError(res, t));
      }
    } catch {
      setErrorMessage(t('errors.unknownError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifySubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage('');
    setFieldErrors({});
    try {
      const res = await electron.verifyInventoryPin(pin);
      if (res?.success) {
        setPin('');
        onAuthorized();
      } else {
        setPin('');
        setErrorMessage(translateError(res, t, 'inventory.pin.error'));
        const nextStatus = await electron.getInventoryAuthStatus();
        if (nextStatus?.success) setStatus(nextStatus.data);
      }
    } catch {
      setErrorMessage(t('errors.unknownError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage('');
    setFieldErrors({});
    try {
      const res = await electron.recoverInventoryPin({
        recoveryKey: recoveryKeyInput,
        newPin: pin,
        confirmPin
      });
      if (res?.success) {
        setIssuedRecoveryKey(res.data.recoveryKey);
        setRecoverySavedAck(false);
        setPin('');
        setConfirmPin('');
        setRecoveryKeyInput('');
        setMode('recovery-shown');
      } else {
        setFieldErrors(translateFieldErrors(res?.fieldErrors, t));
        setErrorMessage(translateError(res, t));
      }
    } catch {
      setErrorMessage(t('errors.unknownError'));
    } finally {
      setSubmitting(false);
    }
  };

  const card = (
    <Paper withBorder p="xl" radius="md" style={{ width: '100%', maxWidth: 440 }}>
      {loading ? (
        <Text size="sm" ta="center">
          {t('common.loading')}
        </Text>
      ) : status?.corrupted ? (
        <Stack gap="md">
          <Alert
            color="red"
            icon={<IconAlertTriangle size={18} />}
            title={t('inventory.pin.corruptedTitle')}
          >
            {t('inventory.pin.corruptedMessage')}
          </Alert>
        </Stack>
      ) : mode === 'recovery-shown' ? (
        <Stack gap="md">
          <Group gap="xs">
            <IconKey size={20} />
            <Title order={4}>{t('inventory.pin.recoveryIssuedTitle')}</Title>
          </Group>
          <Alert color="yellow" icon={<IconAlertTriangle size={18} />}>
            {t('inventory.pin.recoveryIssuedWarning')}
          </Alert>
          <Code
            block
            dir="ltr"
            style={{ fontSize: '0.95rem', textAlign: 'center', padding: '12px' }}
          >
            {issuedRecoveryKey}
          </Code>
          <Checkbox
            label={t('inventory.pin.recoveryAcknowledge')}
            checked={recoverySavedAck}
            onChange={(event) => setRecoverySavedAck(event.currentTarget.checked)}
          />
          <Button
            fullWidth
            disabled={!recoverySavedAck}
            onClick={() => {
              setIssuedRecoveryKey('');
              onAuthorized();
            }}
          >
            {t('inventory.pin.continue')}
          </Button>
        </Stack>
      ) : mode === 'setup' ? (
        <form onSubmit={handleSetupSubmit}>
          <Stack gap="md">
            <Group gap="xs">
              <IconLock size={20} />
              <Title order={4}>{t('inventory.pin.setupTitle')}</Title>
            </Group>
            <Text size="sm" c="dimmed">
              {t('inventory.pin.setupMessage')}
            </Text>
            <Text size="xs" c="dimmed">
              {t('inventory.pin.strengthHint')}
            </Text>
            {errorMessage && !Object.keys(fieldErrors).length && (
              <Alert color="red">{errorMessage}</Alert>
            )}
            <PasswordInput
              label={t('inventory.pin.label')}
              placeholder={t('inventory.pin.placeholder')}
              value={pin}
              onChange={(e) => setPin(e.currentTarget.value)}
              error={fieldErrors.pin}
              maxLength={12}
              dir="ltr"
              autoFocus
              required
            />
            <PasswordInput
              label={t('inventory.pin.confirmLabel')}
              placeholder={t('inventory.pin.confirmPlaceholder')}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.currentTarget.value)}
              error={fieldErrors.confirmPin}
              maxLength={12}
              dir="ltr"
              required
            />
            <Button type="submit" fullWidth loading={submitting}>
              {t('inventory.pin.setupButton')}
            </Button>
          </Stack>
        </form>
      ) : mode === 'recover' ? (
        <form onSubmit={handleRecoverSubmit}>
          <Stack gap="md">
            <Group gap="xs">
              <IconKey size={20} />
              <Title order={4}>{t('inventory.pin.recoverTitle')}</Title>
            </Group>
            <Text size="sm" c="dimmed">
              {t('inventory.pin.recoverMessage')}
            </Text>
            {errorMessage && !Object.keys(fieldErrors).length && (
              <Alert color="red">{errorMessage}</Alert>
            )}
            <TextInput
              label={t('inventory.pin.recoveryKeyLabel')}
              placeholder={t('inventory.pin.recoveryKeyPlaceholder')}
              value={recoveryKeyInput}
              onChange={(e) => setRecoveryKeyInput(e.currentTarget.value)}
              error={fieldErrors.recoveryKey}
              dir="ltr"
              autoFocus
              required
            />
            <PasswordInput
              label={t('inventory.pin.newLabel')}
              placeholder={t('inventory.pin.newPlaceholder')}
              value={pin}
              onChange={(e) => setPin(e.currentTarget.value)}
              error={fieldErrors.newPin}
              maxLength={12}
              dir="ltr"
              required
            />
            <PasswordInput
              label={t('inventory.pin.confirmLabel')}
              placeholder={t('inventory.pin.confirmPlaceholder')}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.currentTarget.value)}
              error={fieldErrors.confirmPin}
              maxLength={12}
              dir="ltr"
              required
            />
            <Button type="submit" fullWidth loading={submitting}>
              {t('inventory.pin.recoverButton')}
            </Button>
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                clearInputs();
                setMode('verify');
              }}
            >
              {t('inventory.pin.backToUnlock')}
            </Button>
          </Stack>
        </form>
      ) : (
        <form onSubmit={handleVerifySubmit}>
          <Stack gap="md">
            <Group gap="xs">
              <IconLock size={20} />
              <Title order={4}>{t('inventory.pin.title')}</Title>
            </Group>
            <Text size="sm" c="dimmed">
              {t('inventory.pin.message')}
            </Text>
            {errorMessage && <Alert color="red">{errorMessage}</Alert>}
            {status && !status.lockedUntil && status.remainingAttempts < 5 && (
              <Text size="xs" c="orange">
                {t('inventory.pin.remainingAttempts', { count: status.remainingAttempts })}
              </Text>
            )}
            <PasswordInput
              label={t('inventory.pin.label')}
              placeholder={t('inventory.pin.placeholder')}
              value={pin}
              onChange={(e) => setPin(e.currentTarget.value)}
              maxLength={12}
              dir="ltr"
              autoFocus
              required
            />
            <Button type="submit" fullWidth loading={submitting}>
              {t('inventory.pin.verify')}
            </Button>
            <Button
              variant="subtle"
              size="xs"
              onClick={() => {
                clearInputs();
                setMode('recover');
              }}
            >
              {t('inventory.pin.forgotLink')}
            </Button>
          </Stack>
        </form>
      )}
    </Paper>
  );

  if (compact) return card;

  return (
    <Box
      pos="relative"
      style={{
        minHeight: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px'
      }}
    >
      {card}
    </Box>
  );
}

export function ChangePinModal({ opened, onClose, onSessionInvalidated }) {
  const { t } = useTranslation();
  const electron = useElectron();
  const { showSuccess } = useNotification();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const reset = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setErrorMessage('');
    setFieldErrors({});
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage('');
    setFieldErrors({});
    try {
      const res = await electron.changeInventoryPin({ currentPin, newPin, confirmPin });
      if (res?.success) {
        showSuccess(t('inventory.pin.changeSuccess'));
        handleClose();
      } else if (
        typeof onSessionInvalidated === 'function' &&
        (isAuthRequiredError(res) || res?.code === ERROR_CODES.PIN_RATE_LIMITED)
      ) {
        handleClose();
        onSessionInvalidated(res);
      } else {
        setFieldErrors(translateFieldErrors(res?.fieldErrors, t));
        setErrorMessage(translateError(res, t));
      }
    } catch {
      setErrorMessage(t('errors.unknownError'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal opened={opened} onClose={handleClose} title={t('inventory.pin.changeTitle')} size="sm">
      <form onSubmit={handleSubmit}>
        <Stack gap="md">
          <Text size="xs" c="dimmed">
            {t('inventory.pin.strengthHint')}
          </Text>
          {errorMessage && !Object.keys(fieldErrors).length && (
            <Alert color="red">{errorMessage}</Alert>
          )}
          <PasswordInput
            label={t('inventory.pin.currentLabel')}
            placeholder={t('inventory.pin.currentPlaceholder')}
            value={currentPin}
            onChange={(e) => setCurrentPin(e.currentTarget.value)}
            error={fieldErrors.currentPin}
            maxLength={12}
            dir="ltr"
            required
          />
          <PasswordInput
            label={t('inventory.pin.newLabel')}
            placeholder={t('inventory.pin.newPlaceholder')}
            value={newPin}
            onChange={(e) => setNewPin(e.currentTarget.value)}
            error={fieldErrors.newPin}
            maxLength={12}
            dir="ltr"
            required
          />
          <PasswordInput
            label={t('inventory.pin.confirmLabel')}
            placeholder={t('inventory.pin.confirmPlaceholder')}
            value={confirmPin}
            onChange={(e) => setConfirmPin(e.currentTarget.value)}
            error={fieldErrors.confirmPin}
            maxLength={12}
            dir="ltr"
            required
          />
          <Group justify="flex-end" className="pos-dialog-actions">
            <Button variant="default" onClick={handleClose} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={submitting}>
              {t('common.save')}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function PinUnlockModal({ opened, onClose, onUnlocked }) {
  const { t } = useTranslation();
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t('auth.unlockRequiredTitle')}
      size="md"
      centered
    >
      {opened && (
        <InventoryPinGate
          compact
          onAuthorized={() => {
            onUnlocked();
          }}
        />
      )}
    </Modal>
  );
}

export default InventoryPinGate;
