// Dashboard component for SA Fish Plus
// Implements FR-1.1 to FR-1.9
// Includes bilingual support (English/Urdu)

import { useState, useEffect, useCallback, memo } from 'react';
import {
  Title,
  Text,
  Paper,
  Group,
  Stack,
  SimpleGrid,
  Badge,
  Timeline,
  LoadingOverlay,
  ThemeIcon,
  Card,
  Divider,
  Box,
  Alert
} from '@mantine/core';
import {
  IconFish,
  IconCurrencyDollar,
  IconReceipt,
  IconShoppingCart,
  IconAlertTriangle,
  IconAlertCircle,
  IconPackage,
  IconPlus,
  IconEdit,
  IconTrash,
  IconCash,
  IconTruck
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { formatCurrency, formatDateTime } from '../utils/stockStatus';

// Stat card component
const StatCard = memo(function StatCard({ title, value, icon: Icon, color, subtitle }) {
  return (
    <Paper shadow="sm" p="lg" radius="md" withBorder>
      <Group justify="space-between" align="flex-start">
        <Box>
          <Text size="xs" tt="uppercase" fw={700} c="dimmed">
            {title}
          </Text>
          <Text size="xl" fw={700} mt={4}>
            {value}
          </Text>
          {subtitle && (
            <Text size="xs" c="dimmed" mt={4}>
              {subtitle}
            </Text>
          )}
        </Box>
        <ThemeIcon color={color} size={48} radius="md" variant="light">
          <Icon size={28} />
        </ThemeIcon>
      </Group>
    </Paper>
  );
});

// Activity icon mapping
const activityIcons = {
  ADD_FISH: { icon: IconPlus, color: 'green' },
  UPDATE_FISH: { icon: IconEdit, color: 'blue' },
  DELETE_FISH: { icon: IconTrash, color: 'red' },
  SALE: { icon: IconCash, color: 'teal' },
  EXPORT: { icon: IconReceipt, color: 'grape' },
  RESTOCK: { icon: IconPackage, color: 'indigo' },
  ADD_SUPPLIER: { icon: IconTruck, color: 'green' },
  UPDATE_SUPPLIER: { icon: IconEdit, color: 'blue' },
  DELETE_SUPPLIER: { icon: IconTrash, color: 'red' }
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
      // FR-1.1 to FR-1.4: Dashboard statistics
      const statsResult = await window.electron.getDashboardStats();
      if (statsResult.success) {
        setStats(statsResult.data);
      } else {
        console.error(statsResult.error || 'Failed to load statistics');
      }

      // FR-1.6 to FR-1.8: Low stock items
      const lowStockResult = await window.electron.getLowStockItems();
      if (lowStockResult.success) {
        setLowStockItems(lowStockResult.data);
      }

      // FR-1.5: Recent activity
      const activityResult = await window.electron.getRecentActivity();
      if (activityResult.success) {
        setActivities(activityResult.data);
      }
    } catch (error) {
      console.error('Dashboard error:', error);
    } finally {
      setLoading(false);
    }
  }, []); // Empty dependency array - only run on mount

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  // Helper to get display name
  const getDisplayName = (item) => {
    return item.name;
  };

  return (
    <Box pos="relative" style={{ minHeight: '100%' }}>
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />

      <Stack gap="lg">
        <Title order={2}>{t('dashboard.title')}</Title>

        {/* Stats Grid - FR-1.1 to FR-1.4 */}
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="md">
          <StatCard
            title={t('dashboard.fishTypes')}
            value={stats.fishTypeCount}
            icon={IconFish}
            color="blue"
          />
          <StatCard
            title={t('dashboard.inventoryValue')}
            value={formatCurrency(stats.inventoryValue)}
            icon={IconPackage}
            color="green"
          />
          <StatCard
            title={t('dashboard.todayRevenue')}
            value={formatCurrency(stats.todayRevenue)}
            icon={IconCurrencyDollar}
            color="teal"
          />
          <StatCard
            title={t('dashboard.todaySales')}
            value={stats.todayTransactions}
            icon={IconShoppingCart}
            color="grape"
            subtitle={t('dashboard.transactions')}
          />
        </SimpleGrid>

        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
          {/* Low Stock Alerts - FR-1.6 to FR-1.8 */}
          <Card shadow="sm" radius="md" withBorder>
            <Title order={4} mb="md">
              <Group gap="xs">
                <IconAlertTriangle size={20} />
                {t('dashboard.lowStockAlerts')}
              </Group>
            </Title>
            <Divider mb="md" />

            {lowStockItems.length === 0 ? (
              <Text c="dimmed" ta="center" py="xl">
                {t('dashboard.noLowStock')}
              </Text>
            ) : (
              <Stack gap="sm">
                {lowStockItems.slice(0, 5).map((item) => (
                  <Alert
                    key={item.id}
                    color={item.alert_level === 'critical' ? 'red' : 'orange'}
                    icon={
                      item.alert_level === 'critical' ? (
                        <IconAlertCircle size={16} />
                      ) : (
                        <IconAlertTriangle size={16} />
                      )
                    }
                    title={getDisplayName(item)}
                    variant="light"
                  >
                    <Group justify="space-between">
                      <Text size="sm">
                        {t('inventory.currentStock')}: {parseFloat(item.quantity).toFixed(2)}{' '}
                        {t('units.kg', 'KG')}
                      </Text>
                      <Badge color={item.alert_level === 'critical' ? 'red' : 'orange'}>
                        {item.alert_level === 'critical'
                          ? t('dashboard.criticalStock')
                          : t('dashboard.warningStock')}
                      </Badge>
                    </Group>
                  </Alert>
                ))}
                {lowStockItems.length > 5 && (
                  <Text size="sm" c="dimmed" ta="center">
                    +{lowStockItems.length - 5} {t('dashboard.lowStockAlerts').toLowerCase()}
                  </Text>
                )}
              </Stack>
            )}
          </Card>

          {/* Recent Activity - FR-1.5 */}
          <Card shadow="sm" radius="md" withBorder>
            <Title order={4} mb="md">
              <Group gap="xs">
                <IconReceipt size={20} />
                {t('dashboard.recentActivity')}
              </Group>
            </Title>
            <Divider mb="md" />

            {activities.length === 0 ? (
              <Text c="dimmed" ta="center" py="xl">
                {t('dashboard.noActivity')}
              </Text>
            ) : (
              <Timeline active={-1} bulletSize={24} lineWidth={2}>
                {activities.slice(0, 5).map((activity) => {
                  const { icon: ActivityIcon, color } = activityIcons[activity.action] || {
                    icon: IconReceipt,
                    color: 'gray'
                  };

                  let descriptionText = activity.description;
                  try {
                    const parsed = JSON.parse(activity.description);
                    if (parsed && parsed.key) {
                      descriptionText = t(parsed.key, parsed.params);
                    }
                  } catch {
                    descriptionText = activity.description.replace(/\.00/g, '');
                  }

                  return (
                    <Timeline.Item
                      key={activity.id}
                      bullet={<ActivityIcon size={12} />}
                      color={color}
                      title={t(
                        `dashboard.action.${activityActionKeys[activity.action]}`,
                        activity.action.replace('_', ' ')
                      )}
                    >
                      <Text c="dimmed" size="sm">
                        {descriptionText}
                      </Text>
                      <Text size="xs" c="dimmed" mt={4}>
                        {formatDateTime(activity.created_at)}
                      </Text>
                    </Timeline.Item>
                  );
                })}
              </Timeline>
            )}
          </Card>
        </SimpleGrid>
      </Stack>
    </Box>
  );
}
