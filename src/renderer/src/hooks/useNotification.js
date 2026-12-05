// Notification hook for SA Fish Plus (memoized for stable React hook dependencies)
// Implements FR-5.10 to FR-5.12

import { notifications } from '@mantine/notifications';
import { IconCheck, IconX, IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
import React, { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

export function useNotification() {
  const { t } = useTranslation();

  // FR-5.10: Success messages
  const showSuccess = useCallback(
    (message, title) => {
      notifications.show({
        title: title || t('common.success', 'Success'),
        message,
        color: 'green',
        icon: React.createElement(IconCheck, { size: 18 }),
        autoClose: 4000
      });
    },
    [t]
  );

  // FR-5.11: Error messages
  const showError = useCallback(
    (message, title) => {
      notifications.show({
        title: title || t('common.error', 'Error'),
        message,
        color: 'red',
        icon: React.createElement(IconX, { size: 18 }),
        autoClose: 6000
      });
    },
    [t]
  );

  // FR-5.12: Warning messages
  const showWarning = useCallback(
    (message, title) => {
      notifications.show({
        title: title || t('common.warning', 'Warning'),
        message,
        color: 'yellow',
        icon: React.createElement(IconAlertTriangle, { size: 18 }),
        autoClose: 5000
      });
    },
    [t]
  );

  const showInfo = useCallback(
    (message, title) => {
      notifications.show({
        title: title || t('common.info', 'Info'),
        message,
        color: 'blue',
        icon: React.createElement(IconInfoCircle, { size: 18 }),
        autoClose: 4000
      });
    },
    [t]
  );

  return useMemo(
    () => ({
      showSuccess,
      showError,
      showWarning,
      showInfo
    }),
    [showSuccess, showError, showWarning, showInfo]
  );
}

export default useNotification;
