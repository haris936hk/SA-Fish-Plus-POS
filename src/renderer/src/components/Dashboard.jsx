// Dashboard component for SA Fish Plus
// Implements FR-1.1 to FR-1.9
// Includes bilingual support (English/Urdu)

import { useState, useEffect, useCallback } from 'react';
import { Title, Text, Paper, SimpleGrid, Badge, LoadingOverlay, ThemeIcon } from '@mantine/core';
import {
  IconFish,
  IconCurrencyDollar,
  IconReceipt,
  IconShoppingCart,
  IconAlertTriangle,
  IconPackage,
  IconPlus,
  IconEdit,
  IconTrash,
  IconCash,
  IconTruck
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { formatCurrency, formatDateTime } from '../utils/stockStatus';
import { translateError } from '../utils/errorMessages';

import PageHeader from './PageHeader';
import MetricCard from './MetricCard';

const activityIcons = {
  ADD_FISH: IconPlus,
  UPDATE_FISH: IconEdit,
  DELETE_FISH: IconTrash,
  SALE: IconCash,
  EXPORT: IconReceipt,
  RESTOCK: IconPackage,
  ADD_SUPPLIER: IconTruck,
  UPDATE_SUPPLIER: IconEdit,
  DELETE_SUPPLIER: IconTrash
};

// Activity action translation keys
const activityActionKeys = {
  ADD_FISH: 'addFish',
  UPDATE_FISH: 'updateFish',
  DELETE_FISH: 'deleteFish',
  SALE: 'sale',
  EXPORT: 'export',
  RESTOCK: 'restock',
  ADD_SUPPLIER: 'addSupplier',
  UPDATE_SUPPLIER: 'updateSupplier',
  DELETE_SUPPLIER: 'deleteSupplier'
};

export default function Dashboard() {
  const { t } = useTranslation();
  const electron = useElectron();
  const { showError } = useNotification();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    fishTypeCount: 0,
    inventoryValue: 0,
    todayRevenue: 0,
    todayTransactions: 0
  });
  const [lowStockItems, setLowStockItems] = useState([]);
  const [activities, setActivities] = useState([]);

  // FR-1.9: Auto-refresh on mount
  const loadDashboardData = useCallback(async () => {
    setLoading(true);
    try {
      const [statsResult, lowStockResult, activityResult] = await Promise.all([
        electron.getDashboardStats(),
        electron.getLowStockItems(),
        electron.getRecentActivity()
      ]);

      if (statsResult.success) {
        setStats(statsResult.data);
      } else {
        showError(translateError(statsResult, t, 'errors.loadFailed'));
      }

      if (lowStockResult.success) {
        setLowStockItems(lowStockResult.data);
      }

      if (activityResult.success) {
        setActivities(activityResult.data);
      }
    } catch {
      showError(t('errors.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [electron, showError, t]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  return (
    <div className="pos-page">
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />
      <PageHeader title={t('dashboard.title')} />

      <SimpleGrid cols={{ base: 2, lg: 4 }} spacing={16}>
        <MetricCard title={t('dashboard.fishTypes')} value={stats.fishTypeCount} icon={IconFish} />
        <MetricCard
          title={t('dashboard.inventoryValue')}
          value={formatCurrency(stats.inventoryValue)}
          icon={IconPackage}
        />
        <MetricCard
          title={t('dashboard.todayRevenue')}
          value={formatCurrency(stats.todayRevenue)}
          icon={IconCurrencyDollar}
        />
        <MetricCard
          title={t('dashboard.todaySales')}
          value={stats.todayTransactions}
          icon={IconShoppingCart}
        />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing={16}>
        <Paper component="section" className="pos-panel dashboard-panel" withBorder>
          <header className="pos-panel-header">
            <Title order={2}>
              <IconAlertTriangle size={19} stroke={1.7} aria-hidden="true" />
              {t('dashboard.lowStockAlerts')}
            </Title>
          </header>
          {lowStockItems.length === 0 ? (
            <Text className="pos-empty">{t('dashboard.noLowStock')}</Text>
          ) : (
            <ul className="dashboard-list">
              {lowStockItems.slice(0, 5).map((item) => {
                const critical = item.alert_level === 'critical';
                return (
                  <li key={item.id} className="dashboard-row">
                    <div>
                      <Text size="sm" fw={600}>
                        <bdi>{item.name}</bdi>
                      </Text>
                      <Text size="xs" className="pos-secondary">
                        {t('inventory.currentStock')}{' '}
                        <bdi dir="ltr" className="pos-number">
                          {Number(item.quantity).toFixed(2)}
                        </bdi>{' '}
                        {t('units.kg')}
                      </Text>
                    </div>
                    <Badge color={critical ? 'red' : 'orange'} variant="light">
                      {t(critical ? 'dashboard.criticalStock' : 'dashboard.warningStock')}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
          {lowStockItems.length > 5 && (
            <Text size="xs" className="dashboard-list-footer pos-secondary">
              +{lowStockItems.length - 5} {t('dashboard.lowStockAlerts').toLowerCase()}
            </Text>
          )}
        </Paper>

        <Paper component="section" className="pos-panel dashboard-panel" withBorder>
          <header className="pos-panel-header">
            <Title order={2}>
              <IconReceipt size={19} stroke={1.7} aria-hidden="true" />
              {t('dashboard.recentActivity')}
            </Title>
          </header>
          {activities.length === 0 ? (
            <Text className="pos-empty">{t('dashboard.noActivity')}</Text>
          ) : (
            <ul className="dashboard-list">
              {activities.slice(0, 5).map((activity) => {
                const ActivityIcon = activityIcons[activity.action] || IconReceipt;
                let descriptionText = activity.description;
                try {
                  const parsed = JSON.parse(activity.description);
                  if (parsed?.key) descriptionText = t(parsed.key, parsed.params);
                } catch {
                  descriptionText = activity.description.replace(/\.00/g, '');
                }
                return (
                  <li key={activity.id} className="dashboard-row">
                    <div className="dashboard-activity">
                      <ThemeIcon size={28} variant="light">
                        <ActivityIcon size={15} stroke={1.7} />
                      </ThemeIcon>
                      <div>
                        <Text size="sm" fw={600}>
                          {t(
                            `dashboard.action.${activityActionKeys[activity.action]}`,
                            activity.action.replace('_', ' ')
                          )}
                        </Text>
                        <Text size="xs" className="pos-secondary">
                          {descriptionText}
                        </Text>
                      </div>
                    </div>
                    <Text size="xs" className="dashboard-timestamp pos-secondary">
                      <bdi dir="ltr">{formatDateTime(activity.created_at)}</bdi>
                    </Text>
                  </li>
                );
              })}
            </ul>
          )}
        </Paper>
      </SimpleGrid>
    </div>
  );
}
