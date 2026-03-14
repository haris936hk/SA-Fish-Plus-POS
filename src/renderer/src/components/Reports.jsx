// Reports component for SA Fish Plus
// Implements FR-4.1 to FR-4.14
// Implements FR-4.1 to FR-4.14

import { useState, useEffect, useCallback, memo } from 'react';
import {
  Title,
  Text,
  Paper,
  Group,
  Stack,
  Card,
  Table,
  Button,
  Tabs,
  Badge,
  LoadingOverlay,
  Box,
  Divider,
  SimpleGrid,
  Select,
  ActionIcon
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import {
  ResponsiveContainer,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Line,
  BarChart,
  Bar
} from 'recharts';
import {
  IconCalendar,
  IconFileExport,
  IconChartBar,
  IconPackage,
  IconAlertTriangle,
  IconReceipt,
  IconCurrencyDollar,
  IconTrendingUp,
  IconHistory,
  IconFilter,
  IconChartLine,
  IconReportAnalytics,
  IconTruck,
  IconPrinter,
  IconCheck
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useElectron } from '../hooks/useElectron';
import { useNotification } from '../hooks/useNotification';
import { notifications } from '@mantine/notifications';
import { formatCurrency, getStockStatus, formatDateTime } from '../utils/stockStatus';
import { buildPrintOpts } from '../utils/receiptHelpers';

// Stat card for reports
const ReportStatCard = memo(function ReportStatCard({ title, value, icon: Icon, color }) {
  return (
    <Paper shadow="xs" p="md" radius="md" withBorder>
      <Group gap="xs">
        <Icon size={24} color={`var(--mantine-color-${color}-6)`} />
        <Box>
          <Text size="xs" c="dimmed" tt="uppercase">
            {title}
          </Text>
          <Text size="lg" fw={700}>
            {value}
          </Text>
        </Box>
      </Group>
    </Paper>
  );
});

export default function Reports() {
  const { t, i18n } = useTranslation();

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [dailyReport, setDailyReport] = useState(null);
  const [inventoryReport, setInventoryReport] = useState(null);
  const [salesReport, setSalesReport] = useState(null);
  const [salesFilter, setSalesFilter] = useState('all');
  const [supplierReport, setSupplierReport] = useState(null);
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [activeTab, setActiveTab] = useState('daily');

  // Performance & Trends state
  const [performanceData, setPerformanceData] = useState(null);
  const [performanceFilter, setPerformanceFilter] = useState('all');
  const [trendsData, setTrendsData] = useState(null);
  const [trendsPeriod, setTrendsPeriod] = useState('30');

  const electron = useElectron();
  const { showSuccess, showError, showWarning } = useNotification();

  // Helper to get display name
  const getDisplayName = (item, nameField = 'fish_name') => {
    return item[nameField] || item.name || '';
  };

  // FR-4.1 to FR-4.7: Load daily report
  const loadDailyReport = useCallback(async (dateStr) => {
    setLoading(true);
    try {
      const result = await window.electron.getDailyReport(dateStr);
      if (result.success) {
        setDailyReport(result.data);
      } else {
        console.error(result.error || 'Failed to load daily report');
      }
    } catch (error) {
      console.error('Daily report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // FR-4.8 to FR-4.11: Load inventory report
  const loadInventoryReport = useCallback(async () => {
    setLoading(true);
    try {
      const result = await window.electron.getInventoryReport();
      if (result.success) {
        setInventoryReport(result.data);
      } else {
        console.error(result.error || 'Failed to load inventory report');
      }
    } catch (error) {
      console.error('Inventory report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // New Feature: Load lifetime sales report
  const loadSalesReport = useCallback(async (filter) => {
    setLoading(true);
    try {
      const result = await window.electron.getSalesReport(filter);
      if (result.success) {
        setSalesReport(result.data);
      } else {
        console.error(result.error || 'Failed to load sales report');
      }
    } catch (error) {
      console.error('Sales report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // New Feature: Load supplier restock report
  const loadSupplierReport = useCallback(async (filter) => {
    setLoading(true);
    try {
      const result = await window.electron.getSupplierReport(filter);
      if (result.success) {
        setSupplierReport(result.data);
      } else {
        console.error(result.error || 'Failed to load supplier report');
      }
    } catch (error) {
      console.error('Supplier report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load product performance data
  const loadProductPerformance = useCallback(async (filter) => {
    setLoading(true);
    try {
      const result = await window.electron.getProductPerformance(filter);
      if (result.success) {
        setPerformanceData(result.data);
      } else {
        console.error(result.error || 'Failed to load performance data');
      }
    } catch (error) {
      console.error('Performance report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load sales trends data
  const loadSalesTrends = useCallback(async (period) => {
    setLoading(true);
    try {
      const result = await window.electron.getSalesTrends(period);
      if (result.success) {
        setTrendsData(result.data);
      } else {
        console.error(result.error || 'Failed to load trends data');
      }
    } catch (error) {
      console.error('Trends report error:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'daily') {
      loadDailyReport(selectedDate);
    } else if (activeTab === 'inventory') {
      loadInventoryReport();
    } else if (activeTab === 'lifetime') {
      loadSalesReport(salesFilter);
    } else if (activeTab === 'supplier') {
      loadSupplierReport(supplierFilter);
    } else if (activeTab === 'performance') {
      loadProductPerformance(performanceFilter);
    } else if (activeTab === 'trends') {
      loadSalesTrends(trendsPeriod);
    }
  }, [
    activeTab,
    selectedDate,
    salesFilter,
    supplierFilter,
    performanceFilter,
    trendsPeriod,
    loadDailyReport,
    loadInventoryReport,
    loadSalesReport,
    loadSupplierReport,
    loadProductPerformance,
    loadSalesTrends
  ]);

  // FR-4.6: Handle date change
  const handleDateChange = (dateStr) => {
    if (dateStr) {
      // FR-4.7: Validate date range (not in future)
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      if (dateStr > todayStr) {
        showWarning(t('reports.futureDateError', 'Cannot select a future date'));
        return;
      }
      setSelectedDate(dateStr);
    }
  };

  // FR-4.12 to FR-4.14: Export to CSV
  const handleExport = async () => {
    setExporting(true);
    try {
      // Map tab to export type and filter
      let type, filter;
      if (activeTab === 'daily') {
        type = 'daily';
        filter = null;
      } else if (activeTab === 'lifetime') {
        type = 'lifetime';
        filter = salesFilter;
      } else if (activeTab === 'supplier') {
        type = 'supplier';
        filter = supplierFilter;
      } else if (activeTab === 'performance') {
        type = 'performance';
        filter = performanceFilter;
      } else {
        type = 'inventory';
        filter = null;
      }

      const result = await electron.exportCsv(type, selectedDate, filter);
      if (result.success) {
        const filePath = result.data.filePath;
        const fileName = filePath.split(/[\\/]/).pop();
        notifications.show({
          title: t('common.success', 'Success'),
          message: (
            <Group justify="space-between" align="center" wrap="nowrap" gap="xs">
              <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>
                {fileName}
              </Text>
              <Button size="compact-xs" variant="light" onClick={() => electron.openFile(filePath)}>
                {t('common.open', 'Open')}
              </Button>
            </Group>
          ),
          color: 'green',
          icon: <IconCheck size={18} />,
          autoClose: 8000
        });
      } else {
        if (result.error !== 'Export cancelled') {
          showError(result.error || t('errors.saveFailed'));
        }
      }
    } catch (error) {
      showError(t('errors.saveFailed'));
      console.error('Export error:', error);
    } finally {
      setExporting(false);
    }
  };

  // Translate stock status
  const getTranslatedStatus = (status) => {
    const statusKey = `inventory.stockStatus.${status.label.toLowerCase().replace(' ', '')}`;
    return {
      ...status,
      label: t(statusKey, status.label)
    };
  };

  return (
    <Box pos="relative" style={{ minHeight: '100%' }}>
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />

      <Stack gap="lg">
        <Group justify="space-between" align="center">
          <Title order={2}>{t('reports.title')}</Title>
          <Button
            leftSection={<IconFileExport size={16} />}
            onClick={handleExport}
            loading={exporting}
            variant="light"
            disabled={
              !['daily', 'inventory', 'supplier', 'lifetime', 'performance'].includes(activeTab)
            }
          >
            {t('reports.exportCSV')}
          </Button>
        </Group>

        <Tabs value={activeTab} onChange={setActiveTab}>
          <Tabs.List>
            <Tabs.Tab value="daily" leftSection={<IconChartBar size={16} />}>
              {t('reports.dailySales')}
            </Tabs.Tab>
            <Tabs.Tab value="lifetime" leftSection={<IconHistory size={16} />}>
              {t('reports.salesHistory')}
            </Tabs.Tab>
            <Tabs.Tab value="performance" leftSection={<IconReportAnalytics size={16} />}>
              {t('reports.productPerformance')}
            </Tabs.Tab>
            <Tabs.Tab value="trends" leftSection={<IconChartLine size={16} />}>
              {t('reports.trends', 'Trends')}
            </Tabs.Tab>
            <Tabs.Tab value="inventory" leftSection={<IconPackage size={16} />}>
              {t('reports.inventoryReport')}
            </Tabs.Tab>
            <Tabs.Tab value="supplier" leftSection={<IconTruck size={16} />}>
              {t('reports.supplierReport', 'Supplier Report')}
            </Tabs.Tab>
          </Tabs.List>

          {/* Daily Sales Report - FR-4.1 to FR-4.7 */}
          <Tabs.Panel value="daily" pt="xl">
            <Stack gap="lg">
              {/* FR-4.6: Date picker */}
              <Group>
                <DateInput
                  label={t('reports.selectDate')}
                  placeholder={t('reports.selectDate')}
                  value={selectedDate}
                  onChange={handleDateChange}
                  valueFormat="YYYY-MM-DD"
                  maxDate={new Date()}
                  leftSection={<IconCalendar size={16} />}
                  style={{ width: 200 }}
                />
              </Group>

              {dailyReport && (
                <>
                  {/* Summary stats - FR-4.2 to FR-4.4 */}
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                    <ReportStatCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(dailyReport.totalRevenue)}
                      icon={IconCurrencyDollar}
                      color="teal"
                    />
                    <ReportStatCard
                      title={t('reports.transactionCount')}
                      value={dailyReport.transactionCount}
                      icon={IconReceipt}
                      color="blue"
                    />
                    <ReportStatCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(dailyReport.totalProfit)}
                      icon={IconTrendingUp}
                      color="green"
                    />
                  </SimpleGrid>

                  {/* Invoice-wise breakdown */}
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.invoiceWiseSales', 'Invoice Wise Sales')}
                    </Title>
                    <Divider mb="md" />

                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('reports.time', 'Time')}</Table.Th>
                          <Table.Th>{t('reports.invoiceNumber', 'Invoice #')}</Table.Th>
                          <Table.Th>{t('common.total')}</Table.Th>
                          <Table.Th>{t('reports.discount', 'Discount')}</Table.Th>
                          <Table.Th>{t('reports.profit')}</Table.Th>
                          <Table.Th style={{ textAlign: 'center' }}>
                            {t('reports.onlinePayment', 'Online')}
                          </Table.Th>
                          <Table.Th style={{ textAlign: 'center' }}>
                            {t('common.actions', 'Actions')}
                          </Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {!dailyReport.invoices || dailyReport.invoices.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={7}>
                              <Text c="dimmed" ta="center" py="xl">
                                {t('reports.noSalesData')}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          dailyReport.invoices.map((invoice, index) => (
                            <Table.Tr key={index}>
                              <Table.Td>{formatDateTime(invoice.created_at)}</Table.Td>
                              <Table.Td fw={500}>{invoice.invoice_number}</Table.Td>
                              <Table.Td>
                                <Badge color="teal" variant="light">
                                  {formatCurrency(invoice.total_amount)}
                                </Badge>
                              </Table.Td>
                              <Table.Td>
                                {invoice.discount > 0 ? (
                                  <Badge color="orange" variant="light">
                                    -{formatCurrency(invoice.discount)}
                                  </Badge>
                                ) : (
                                  <Text size="sm" c="dimmed">
                                    —
                                  </Text>
                                )}
                              </Table.Td>
                              <Table.Td>
                                <Badge color="green" variant="light">
                                  {formatCurrency(invoice.total_profit)}
                                </Badge>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  {invoice.is_online_payment ? (
                                    <IconCheck size={18} color="green" stroke={3} />
                                  ) : null}
                                </div>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  <ActionIcon
                                    variant="subtle"
                                    color="blue"
                                    onClick={async () => {
                                      try {
                                        const config = await electron.getConfig();
                                        const printOpts = buildPrintOpts(
                                          t,
                                          i18n,
                                          config.data?.shop
                                        );
                                        printOpts.showPaymentInfo = !!invoice.is_online_payment;
                                        const result = await electron.printReceipt(
                                          invoice.id,
                                          printOpts
                                        );
                                        if (!result.success) {
                                          showError(
                                            result.error ||
                                            t('errors.printFailed', 'Failed to print receipt')
                                          );
                                        } else {
                                          showSuccess(
                                            t(
                                              'sales.receiptSaved',
                                              'Receipt Generated Successfully'
                                            )
                                          );
                                        }
                                      } catch (error) {
                                        console.error('Print Error:', error);
                                        showError(
                                          t('errors.printFailed', 'Failed to print receipt')
                                        );
                                      }
                                    }}
                                    title={t('common.print', 'Print')}
                                  >
                                    <IconPrinter size={16} />
                                  </ActionIcon>
                                </div>
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </Table>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Lifetime Sales Report */}
          <Tabs.Panel value="lifetime" pt="xl">
            <Stack gap="lg">
              <Group>
                <Select
                  label={t('reports.dateRange')}
                  leftSection={<IconFilter size={16} />}
                  data={[
                    { value: 'all', label: t('reports.allTime') },
                    { value: 'year', label: t('reports.thisYear') },
                    { value: 'month', label: t('reports.thisMonth') },
                    { value: 'week', label: t('reports.thisWeek') }
                  ]}
                  value={salesFilter}
                  onChange={setSalesFilter}
                  allowDeselect={false}
                  style={{ width: 200 }}
                />
              </Group>

              {salesReport && (
                <>
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                    <ReportStatCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(salesReport.totalRevenue)}
                      icon={IconCurrencyDollar}
                      color="teal"
                    />
                    <ReportStatCard
                      title={t('reports.transactionCount')}
                      value={salesReport.transactionCount}
                      icon={IconReceipt}
                      color="blue"
                    />
                    <ReportStatCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(salesReport.totalProfit)}
                      icon={IconTrendingUp}
                      color="green"
                    />
                  </SimpleGrid>

                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.salesHistory')}
                    </Title>
                    <Divider mb="md" />

                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('reports.saleDate')}</Table.Th>
                          <Table.Th>{t('reports.invoiceNumber', 'Invoice #')}</Table.Th>
                          <Table.Th>{t('common.total')}</Table.Th>
                          <Table.Th>{t('reports.discount', 'Discount')}</Table.Th>
                          <Table.Th>{t('reports.profit')}</Table.Th>
                          <Table.Th style={{ textAlign: 'center' }}>
                            {t('reports.onlinePayment', 'Online')}
                          </Table.Th>
                          <Table.Th style={{ textAlign: 'center' }}>
                            {t('common.actions', 'Actions')}
                          </Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {salesReport.sales.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={7}>
                              <Text c="dimmed" ta="center" py="xl">
                                {t('reports.noSalesData')}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          salesReport.sales.map((sale) => (
                            <Table.Tr key={sale.id}>
                              <Table.Td>{formatDateTime(sale.sale_date)}</Table.Td>
                              <Table.Td fw={500}>{sale.invoice_number}</Table.Td>
                              <Table.Td>
                                <Badge color="teal" variant="light">
                                  {formatCurrency(sale.total_amount)}
                                </Badge>
                              </Table.Td>
                              <Table.Td>
                                {sale.discount > 0 ? (
                                  <Badge color="orange" variant="light">
                                    -{formatCurrency(sale.discount)}
                                  </Badge>
                                ) : (
                                  <Text size="sm" c="dimmed">
                                    —
                                  </Text>
                                )}
                              </Table.Td>
                              <Table.Td>
                                <Badge color="green" variant="light">
                                  {formatCurrency(sale.profit)}
                                </Badge>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  {sale.is_online_payment ? (
                                    <IconCheck size={18} color="green" stroke={3} />
                                  ) : null}
                                </div>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  <ActionIcon
                                    variant="subtle"
                                    color="blue"
                                    onClick={async () => {
                                      try {
                                        const config = await electron.getConfig();
                                        const printOpts = buildPrintOpts(
                                          t,
                                          i18n,
                                          config.data?.shop
                                        );
                                        printOpts.showPaymentInfo = !!sale.is_online_payment;
                                        const result = await electron.printReceipt(
                                          sale.id,
                                          printOpts
                                        );
                                        if (!result.success) {
                                          showError(
                                            result.error ||
                                            t('errors.printFailed', 'Failed to print receipt')
                                          );
                                        } else {
                                          showSuccess(
                                            t(
                                              'sales.receiptSaved',
                                              'Receipt Generated Successfully'
                                            )
                                          );
                                        }
                                      } catch (error) {
                                        console.error('Print Error:', error);
                                        showError(
                                          t('errors.printFailed', 'Failed to print receipt')
                                        );
                                      }
                                    }}
                                    title={t('common.print', 'Print')}
                                  >
                                    <IconPrinter size={16} />
                                  </ActionIcon>
                                </div>
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </Table>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Inventory Report - FR-4.8 to FR-4.11 */}
          <Tabs.Panel value="inventory" pt="xl">
            {inventoryReport && (
              <Stack gap="lg">
                {/* Summary stats - FR-4.9, FR-4.10 */}
                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                  <ReportStatCard
                    title={t('reports.inventoryValue')}
                    value={formatCurrency(inventoryReport.totalValue)}
                    icon={IconCurrencyDollar}
                    color="green"
                  />
                  <ReportStatCard
                    title={t('inventory.quantity')}
                    value={inventoryReport.totalQuantity.toFixed(2)}
                    icon={IconPackage}
                    color="blue"
                  />
                  <ReportStatCard
                    title={t('reports.totalItems')}
                    value={inventoryReport.itemCount}
                    icon={IconReceipt}
                    color="grape"
                  />
                </SimpleGrid>

                {/* FR-4.11: Low stock items */}
                {inventoryReport.lowStockItems.length > 0 && (
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      <Group gap="xs">
                        <IconAlertTriangle size={20} color="var(--mantine-color-orange-6)" />
                        {t('reports.lowStockItems')} ({inventoryReport.lowStockItems.length})
                      </Group>
                    </Title>
                    <Divider mb="md" />

                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('inventory.fishName')}</Table.Th>
                          <Table.Th>{t('inventory.currentStock')}</Table.Th>
                          <Table.Th>{t('common.status')}</Table.Th>
                          <Table.Th>{t('inventory.totalValue')}</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {inventoryReport.lowStockItems.map((item) => {
                          const status = getTranslatedStatus(getStockStatus(item.quantity));
                          return (
                            <Table.Tr key={item.id}>
                              <Table.Td fw={500}>
                                <Text>{item.name}</Text>
                              </Table.Td>
                              <Table.Td>
                                {parseFloat(item.quantity).toFixed(2)} {t(`units.kg`, 'KG')}
                              </Table.Td>
                              <Table.Td>
                                <Badge color={status.color} variant={status.variant}>
                                  {status.label}
                                </Badge>
                              </Table.Td>
                              <Table.Td>{formatCurrency(item.item_value)}</Table.Td>
                            </Table.Tr>
                          );
                        })}
                      </Table.Tbody>
                    </Table>
                  </Card>
                )}

                {/* Full inventory list */}
                <Card shadow="sm" radius="md" withBorder>
                  <Title order={4} mb="md">
                    {t('reports.inventoryReport')}
                  </Title>
                  <Divider mb="md" />

                  <Table striped highlightOnHover>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th>{t('inventory.fishName')}</Table.Th>
                        <Table.Th>{t('inventory.quantity')}</Table.Th>
                        <Table.Th>{t('inventory.unit')}</Table.Th>
                        <Table.Th>{t('inventory.purchasePrice')}</Table.Th>
                        <Table.Th>{t('inventory.totalValue')}</Table.Th>
                        <Table.Th>{t('common.status')}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {inventoryReport.items.length === 0 ? (
                        <Table.Tr>
                          <Table.Td colSpan={7}>
                            <Text c="dimmed" ta="center" py="xl">
                              {t('common.noData')}
                            </Text>
                          </Table.Td>
                        </Table.Tr>
                      ) : (
                        inventoryReport.items.map((item) => {
                          const status = getTranslatedStatus(getStockStatus(item.quantity));
                          return (
                            <Table.Tr key={item.id}>
                              <Table.Td fw={500}>
                                <Text>{item.name}</Text>
                              </Table.Td>
                              <Table.Td>{parseFloat(item.quantity).toFixed(2)}</Table.Td>
                              <Table.Td>{t(`units.kg`, 'KG')}</Table.Td>
                              <Table.Td>{formatCurrency(item.purchase_price)}</Table.Td>
                              <Table.Td>{formatCurrency(item.item_value)}</Table.Td>
                              <Table.Td>
                                <Badge color={status.color} variant={status.variant} size="sm">
                                  {status.label}
                                </Badge>
                              </Table.Td>
                            </Table.Tr>
                          );
                        })
                      )}
                    </Table.Tbody>
                  </Table>
                </Card>
              </Stack>
            )}
          </Tabs.Panel>

          {/* Product Performance Tab */}
          <Tabs.Panel value="performance" pt="xl">
            <Stack gap="lg">
              <Group>
                <Select
                  label={t('reports.dateRange')}
                  placeholder={t('reports.selectDate')}
                  value={performanceFilter}
                  onChange={setPerformanceFilter}
                  data={[
                    { value: 'all', label: t('reports.allTime') },
                    { value: 'year', label: t('reports.thisYear') },
                    { value: 'month', label: t('reports.thisMonth') },
                    { value: 'week', label: t('reports.thisWeek') }
                  ]}
                  allowDeselect={false}
                  style={{ width: 200 }}
                />
              </Group>

              {performanceData && (
                <>
                  {/* Summary stats */}
                  <SimpleGrid cols={{ base: 1, sm: 4 }} spacing="md">
                    <ReportStatCard
                      title={t('reports.totalItems')}
                      value={performanceData.summary.unique_products_sold}
                      icon={IconPackage}
                      color="blue"
                    />
                    <ReportStatCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(performanceData.summary.total_revenue)}
                      icon={IconCurrencyDollar}
                      color="green"
                    />
                    <ReportStatCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(performanceData.summary.total_profit)}
                      icon={IconTrendingUp}
                      color="teal"
                    />
                    <ReportStatCard
                      title={t('reports.transactionCount')}
                      value={performanceData.summary.total_transactions}
                      icon={IconReceipt}
                      color="violet"
                    />
                  </SimpleGrid>

                  {/* Product performance table */}
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.productPerformance')}
                    </Title>
                    <Divider mb="md" />
                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('sales.product')}</Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>
                            {t('reports.quantitySold')}
                          </Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>{t('reports.revenue')}</Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>{t('reports.profit')}</Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>
                            {t('reports.averageTransaction')}
                          </Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>
                            {t('reports.transactionCount')}
                          </Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {performanceData.products.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={6}>
                              <Text c="dimmed" ta="center" py="xl">
                                {t('reports.noSalesData')}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          performanceData.products.map((product, idx) => (
                            <Table.Tr key={product.fish_id}>
                              <Table.Td>
                                <Group gap="xs">
                                  {idx < 3 && (
                                    <Badge
                                      color={idx === 0 ? 'gold' : idx === 1 ? 'gray' : 'orange'}
                                      size="xs"
                                    >
                                      #{idx + 1}
                                    </Badge>
                                  )}
                                  <Text fw={500}>{getDisplayName(product)}</Text>
                                </Group>
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {product.total_quantity_sold?.toFixed(2)}
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {formatCurrency(product.total_revenue)}
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {formatCurrency(product.total_profit)}
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {product.avg_quantity_per_sale?.toFixed(2)}
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {product.transaction_count}
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </Table>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Sales Trends Tab */}
          <Tabs.Panel value="trends" pt="xl">
            <Stack gap="lg">
              <Group>
                <Select
                  label={t('reports.dateRange')}
                  placeholder={t('reports.selectDate')}
                  value={trendsPeriod}
                  onChange={setTrendsPeriod}
                  data={[
                    { value: '7', label: t('reports.thisWeek') },
                    { value: '30', label: t('reports.thisMonth') },
                    { value: '90', label: t('reports.lastQuarter', 'Last 90 Days') },
                    { value: '365', label: t('reports.thisYear') }
                  ]}
                  allowDeselect={false}
                  style={{ width: 200 }}
                />
              </Group>

              {trendsData && (
                <>
                  {/* Summary comparison */}
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                    <ReportStatCard
                      title={t('reports.revenue')}
                      value={formatCurrency(trendsData.currentPeriod.revenue)}
                      icon={IconCurrencyDollar}
                      color="green"
                    />
                    <ReportStatCard
                      title={t('reports.profit')}
                      value={formatCurrency(trendsData.currentPeriod.profit)}
                      icon={IconTrendingUp}
                      color="teal"
                    />
                    <ReportStatCard
                      title={t('reports.transactionCount')}
                      value={trendsData.currentPeriod.transactions}
                      icon={IconReceipt}
                      color="blue"
                    />
                  </SimpleGrid>

                  {/* Revenue & Profit Chart */}
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.revenue')} & {t('reports.profit')}
                    </Title>
                    <Divider mb="md" />
                    {trendsData.dailyTrends.length === 0 ? (
                      <Text c="dimmed" ta="center" py="xl">
                        {t('reports.noSalesData')}
                      </Text>
                    ) : (
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={trendsData.dailyTrends}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                          <Legend />
                          <Line
                            type="monotone"
                            dataKey="revenue"
                            stroke="#228be6"
                            name={t('reports.revenue')}
                            strokeWidth={2}
                          />
                          <Line
                            type="monotone"
                            dataKey="profit"
                            stroke="#40c057"
                            name={t('reports.profit')}
                            strokeWidth={2}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </Card>

                  {/* Daily Transactions Chart */}
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.transactionCount')}
                    </Title>
                    <Divider mb="md" />
                    {trendsData.dailyTrends.length === 0 ? (
                      <Text c="dimmed" ta="center" py="xl">
                        {t('reports.noSalesData')}
                      </Text>
                    ) : (
                      <ResponsiveContainer width="100%" height={250}>
                        <BarChart data={trendsData.dailyTrends}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Legend />
                          <Bar
                            dataKey="transactions"
                            fill="#7950f2"
                            name={t('reports.transactionCount')}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </Card>

                  {/* Top Products */}
                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.topSelling')}
                    </Title>
                    <Divider mb="md" />
                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>#</Table.Th>
                          <Table.Th>{t('sales.product')}</Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>{t('reports.revenue')}</Table.Th>
                          <Table.Th style={{ textAlign: 'right' }}>
                            {t('reports.quantitySold')}
                          </Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {trendsData.topProducts.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={4}>
                              <Text c="dimmed" ta="center" py="md">
                                {t('reports.noSalesData')}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          trendsData.topProducts.map((product, idx) => (
                            <Table.Tr key={idx}>
                              <Table.Td>
                                <Badge color={idx === 0 ? 'gold' : idx === 1 ? 'gray' : 'orange'}>
                                  #{idx + 1}
                                </Badge>
                              </Table.Td>
                              <Table.Td fw={500}>{getDisplayName(product)}</Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {formatCurrency(product.revenue)}
                              </Table.Td>
                              <Table.Td style={{ textAlign: 'right' }}>
                                {product.quantity_sold?.toFixed(2)}
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </Table>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Supplier Restock Report Tab */}
          <Tabs.Panel value="supplier" pt="xl">
            <Stack gap="lg">
              <Group>
                <Select
                  label={t('reports.dateRange')}
                  leftSection={<IconFilter size={16} />}
                  data={[
                    { value: 'all', label: t('reports.allTime') },
                    { value: 'year', label: t('reports.thisYear') },
                    { value: 'month', label: t('reports.thisMonth') },
                    { value: 'week', label: t('reports.thisWeek') }
                  ]}
                  value={supplierFilter}
                  onChange={setSupplierFilter}
                  allowDeselect={false}
                  style={{ width: 200 }}
                />
              </Group>

              {supplierReport && (
                <>
                  <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                    <ReportStatCard
                      title={t('reports.restockSpend', 'Total Restock Spend')}
                      value={formatCurrency(supplierReport.totalSpend)}
                      icon={IconCurrencyDollar}
                      color="red"
                    />
                    <ReportStatCard
                      title={t('reports.restockCount', 'Restock Count')}
                      value={supplierReport.restockCount}
                      icon={IconTruck}
                      color="orange"
                    />
                  </SimpleGrid>

                  <Card shadow="sm" radius="md" withBorder>
                    <Title order={4} mb="md">
                      {t('reports.supplierData', 'Supplier Restock Data')}
                    </Title>
                    <Divider mb="md" />

                    <Table striped highlightOnHover>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th>{t('reports.restockDate', 'Restock Date')}</Table.Th>
                          <Table.Th>{t('supplier.supplierName', 'Supplier Name')}</Table.Th>
                          <Table.Th>{t('reports.fishName')}</Table.Th>
                          <Table.Th>{t('inventory.quantity')}</Table.Th>
                          <Table.Th>{t('reports.purchaseAmount', 'Purchase Amount')}</Table.Th>
                        </Table.Tr>
                      </Table.Thead>
                      <Table.Tbody>
                        {supplierReport.restocks.length === 0 ? (
                          <Table.Tr>
                            <Table.Td colSpan={5}>
                              <Text c="dimmed" ta="center" py="xl">
                                {t('reports.noSupplierData', 'No restock data for selected period')}
                              </Text>
                            </Table.Td>
                          </Table.Tr>
                        ) : (
                          supplierReport.restocks.map((restock) => (
                            <Table.Tr key={restock.id}>
                              <Table.Td>{formatDateTime(restock.restock_date)}</Table.Td>
                              <Table.Td fw={500}>{restock.supplier_name || 'N/A'}</Table.Td>
                              <Table.Td>{restock.fish_name}</Table.Td>
                              <Table.Td>{parseFloat(restock.quantity).toFixed(2)}</Table.Td>
                              <Table.Td>
                                <Badge color="red" variant="light">
                                  {formatCurrency(restock.total_amount)}
                                </Badge>
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </Table>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Box>
  );
}
