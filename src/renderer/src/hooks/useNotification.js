// Notification hook for SA Fish Plus
// Implements FR-5.10 to FR-5.12

import { notifications } from '@mantine/notifications';
import { IconCheck, IconX, IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
import React from 'react';
import { useTranslation } from 'react-i18next';

export function useNotification() {
  const { t } = useTranslation();

  // FR-5.10: Success messages
  const showSuccess = (message, title) => {
    notifications.show({
      title: title || t('common.success', 'Success'),
      message,
      color: 'green',
      icon: React.createElement(IconCheck, { size: 18 }),
      autoClose: 4000
    });
  };

  // FR-5.11: Error messages
  const showError = (message, title) => {
    notifications.show({
      title: title || t('common.error', 'Error'),
      message,
      color: 'red',
      icon: React.createElement(IconX, { size: 18 }),
      autoClose: 6000
    });
  };

  // FR-5.12: Warning messages
  const showWarning = (message, title) => {
    notifications.show({
      title: title || t('common.warning', 'Warning'),
      message,
      color: 'yellow',
      icon: React.createElement(IconAlertTriangle, { size: 18 }),
      autoClose: 5000
    });
  };

  const showInfo = (message, title) => {
    notifications.show({
      title: title || t('common.info', 'Info'),
      message,
      color: 'blue',
      icon: React.createElement(IconInfoCircle, { size: 18 }),
      autoClose: 4000
    });
  };

  return {
    showSuccess,
    showError,
    showWarning,
    showInfo
  };
}

export default useNotification;
