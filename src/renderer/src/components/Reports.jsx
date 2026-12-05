// Reports component for SA Fish Plus
// Implements FR-4.1 to FR-4.14
// Implements FR-4.1 to FR-4.14

import { useState, useEffect, useCallback } from 'react';
import {
  Title,
  Text,
  Group,
  Stack,
  Card,
  Table,
  Button,
  Tabs,
  Badge,
  LoadingOverlay,
  Box,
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

import PageHeader from './PageHeader';
import DataTable from './DataTable';
import MetricCard from './MetricCard';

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
    return {
      ...status,
      label: t(`inventory.stockStatus.${status.key}`, status.label)
    };
  };

  return (
    <Box className="pos-page pos-workspace reports-page">
      <LoadingOverlay visible={loading} zIndex={1000} overlayProps={{ radius: 'sm', blur: 2 }} />

      <Stack gap={16} className="reports-layout">
        <PageHeader title={t('reports.title')}>
          <Button
            leftSection={<IconFileExport size={16} />}
            onClick={handleExport}
            loading={exporting}
            variant="default"
            disabled={
              !['daily', 'inventory', 'supplier', 'lifetime', 'performance'].includes(activeTab)
            }
          >
            {t('reports.exportCSV')}
          </Button>
        </PageHeader>

        <Tabs className="reports-tabs" value={activeTab} onChange={setActiveTab}>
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
          <Tabs.Panel value="daily" pt={16} className="report-table-page">
            <Stack gap={16} className="report-content">
              {/* FR-4.6: Date picker */}
              <Group className="report-filters">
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
                    <MetricCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(dailyReport.totalRevenue)}
                      icon={IconCurrencyDollar}
                    />
                    <MetricCard
                      title={t('reports.transactionCount')}
                      value={dailyReport.transactionCount}
                      icon={IconReceipt}
                    />
                    <MetricCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(dailyReport.totalProfit)}
                      icon={IconTrendingUp}
                    />
                  </SimpleGrid>

                  {/* Invoice-wise breakdown */}
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.invoiceWiseSales', 'Invoice Wise Sales')}
                    </Title>

                    <DataTable
                      label={t('reports.invoiceWiseSales', 'Invoice Wise Sales')}
                      className="report-invoice-table"
                    >
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">{t('reports.time', 'Time')}</Table.Th>
                          <Table.Th scope="col">{t('reports.invoiceNumber', 'Invoice #')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('common.total')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.discount', 'Discount')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.profit')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-center">
                            {t('reports.onlinePayment', 'Online')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-center">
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
                              <Table.Td>
                                <bdi dir="ltr">{formatDateTime(invoice.created_at)}</bdi>
                              </Table.Td>
                              <Table.Th scope="row">
                                <bdi dir="ltr" className="pos-number">
                                  {invoice.invoice_number}
                                </bdi>
                              </Table.Th>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr" className="pos-number">
                                  {formatCurrency(invoice.total_amount)}
                                </bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                {invoice.discount > 0 ? (
                                  <bdi dir="ltr" className="pos-number report-discount">
                                    {formatCurrency(-invoice.discount)}
                                  </bdi>
                                ) : (
                                  <Text size="sm" c="dimmed">
                                    —
                                  </Text>
                                )}
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr" className="pos-number">
                                  {formatCurrency(invoice.total_profit)}
                                </bdi>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  {invoice.is_online_payment ? (
                                    <IconCheck size={18} color="var(--pos-accent)" stroke={3} />
                                  ) : null}
                                </div>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  <ActionIcon
                                    variant="subtle"
                                    size={32}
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
                    </DataTable>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Lifetime Sales Report */}
          <Tabs.Panel value="lifetime" pt={16} className="report-table-page">
            <Stack gap={16} className="report-content">
              <Group className="report-filters">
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
                    <MetricCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(salesReport.totalRevenue)}
                      icon={IconCurrencyDollar}
                    />
                    <MetricCard
                      title={t('reports.transactionCount')}
                      value={salesReport.transactionCount}
                      icon={IconReceipt}
                    />
                    <MetricCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(salesReport.totalProfit)}
                      icon={IconTrendingUp}
                    />
                  </SimpleGrid>

                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.salesHistory')}
                    </Title>

                    <DataTable label={t('reports.salesHistory')} className="report-invoice-table">
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">{t('reports.saleDate')}</Table.Th>
                          <Table.Th scope="col">{t('reports.invoiceNumber', 'Invoice #')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('common.total')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.discount', 'Discount')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.profit')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-center">
                            {t('reports.onlinePayment', 'Online')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-center">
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
                              <Table.Td>
                                <bdi dir="ltr">{formatDateTime(sale.sale_date)}</bdi>
                              </Table.Td>
                              <Table.Th scope="row">
                                <bdi dir="ltr" className="pos-number">
                                  {sale.invoice_number}
                                </bdi>
                              </Table.Th>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr" className="pos-number">
                                  {formatCurrency(sale.total_amount)}
                                </bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                {sale.discount > 0 ? (
                                  <bdi dir="ltr" className="pos-number report-discount">
                                    {formatCurrency(-sale.discount)}
                                  </bdi>
                                ) : (
                                  <Text size="sm" c="dimmed">
                                    —
                                  </Text>
                                )}
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr" className="pos-number">
                                  {formatCurrency(sale.profit)}
                                </bdi>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  {sale.is_online_payment ? (
                                    <IconCheck size={18} color="var(--pos-accent)" stroke={3} />
                                  ) : null}
                                </div>
                              </Table.Td>
                              <Table.Td>
                                <div style={{ display: 'flex', justifyContent: 'center' }}>
                                  <ActionIcon
                                    variant="subtle"
                                    size={32}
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
                    </DataTable>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Inventory Report - FR-4.8 to FR-4.11 */}
          <Tabs.Panel value="inventory" pt={16} className="report-multi-page">
            {inventoryReport && (
              <Stack gap={16}>
                {/* Summary stats - FR-4.9, FR-4.10 */}
                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                  <MetricCard
                    title={t('reports.inventoryValue')}
                    value={formatCurrency(inventoryReport.totalValue)}
                    icon={IconCurrencyDollar}
                  />
                  <MetricCard
                    title={t('inventory.quantity')}
                    value={inventoryReport.totalQuantity.toFixed(2)}
                    icon={IconPackage}
                  />
                  <MetricCard
                    title={t('reports.totalItems')}
                    value={inventoryReport.itemCount}
                    icon={IconReceipt}
                  />
                </SimpleGrid>

                {/* FR-4.11: Low stock items */}
                {inventoryReport.lowStockItems.length > 0 && (
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      <IconAlertTriangle
                        size={19}
                        color="var(--mantine-color-orange-7)"
                        aria-hidden="true"
                      />
                      {t('reports.lowStockItems')} ({inventoryReport.lowStockItems.length})
                    </Title>

                    <DataTable label={t('reports.lowStockItems')}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">{t('inventory.fishName')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('inventory.currentStock')}
                          </Table.Th>
                          <Table.Th scope="col">{t('common.status')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('inventory.totalValue')}
                          </Table.Th>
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
                              <Table.Td className="pos-cell-number">
                                {parseFloat(item.quantity).toFixed(2)} {t(`units.kg`, 'KG')}
                              </Table.Td>
                              <Table.Td>
                                <Badge color={status.color} variant={status.variant}>
                                  {status.label}
                                </Badge>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(item.item_value)}</bdi>
                              </Table.Td>
                            </Table.Tr>
                          );
                        })}
                      </Table.Tbody>
                    </DataTable>
                  </Card>
                )}

                {/* Full inventory list */}
                <Card className="pos-panel report-panel" padding={0} withBorder>
                  <Title order={2} className="report-panel-title">
                    {t('reports.inventoryReport')}
                  </Title>

                  <DataTable label={t('reports.inventoryReport')}>
                    <Table.Thead>
                      <Table.Tr>
                        <Table.Th scope="col">{t('inventory.fishName')}</Table.Th>
                        <Table.Th scope="col" className="pos-cell-number">
                          {t('inventory.quantity')}
                        </Table.Th>
                        <Table.Th scope="col">{t('inventory.unit')}</Table.Th>
                        <Table.Th scope="col" className="pos-cell-number">
                          {t('inventory.purchasePrice')}
                        </Table.Th>
                        <Table.Th scope="col" className="pos-cell-number">
                          {t('inventory.totalValue')}
                        </Table.Th>
                        <Table.Th scope="col">{t('common.status')}</Table.Th>
                      </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                      {inventoryReport.items.length === 0 ? (
                        <Table.Tr>
                          <Table.Td colSpan={6}>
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
                              <Table.Td className="pos-cell-number">
                                {parseFloat(item.quantity).toFixed(2)}
                              </Table.Td>
                              <Table.Td>{t(`units.kg`, 'KG')}</Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(item.purchase_price)}</bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(item.item_value)}</bdi>
                              </Table.Td>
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
                  </DataTable>
                </Card>
              </Stack>
            )}
          </Tabs.Panel>

          {/* Product Performance Tab */}
          <Tabs.Panel value="performance" pt={16} className="report-table-page">
            <Stack gap={16} className="report-content">
              <Group className="report-filters">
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
                    <MetricCard
                      title={t('reports.totalItems')}
                      value={performanceData.summary.unique_products_sold}
                      icon={IconPackage}
                    />
                    <MetricCard
                      title={t('reports.totalRevenue')}
                      value={formatCurrency(performanceData.summary.total_revenue)}
                      icon={IconCurrencyDollar}
                    />
                    <MetricCard
                      title={t('reports.totalProfit')}
                      value={formatCurrency(performanceData.summary.total_profit)}
                      icon={IconTrendingUp}
                    />
                    <MetricCard
                      title={t('reports.transactionCount')}
                      value={performanceData.summary.total_transactions}
                      icon={IconReceipt}
                    />
                  </SimpleGrid>

                  {/* Product performance table */}
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.productPerformance')}
                    </Title>
                    <DataTable label={t('reports.productPerformance')}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">{t('sales.product')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.quantitySold')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.revenue')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.profit')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.averageTransaction')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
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
                              <Table.Td className="pos-cell-number">
                                {product.total_quantity_sold?.toFixed(2)}
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(product.total_revenue)}</bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(product.total_profit)}</bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                {product.avg_quantity_per_sale?.toFixed(2)}
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                {product.transaction_count}
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </DataTable>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Sales Trends Tab */}
          <Tabs.Panel value="trends" pt={16} className="report-multi-page">
            <Stack gap={16}>
              <Group className="report-filters">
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
                    <MetricCard
                      title={t('reports.revenue')}
                      value={formatCurrency(trendsData.currentPeriod.revenue)}
                      icon={IconCurrencyDollar}
                    />
                    <MetricCard
                      title={t('reports.profit')}
                      value={formatCurrency(trendsData.currentPeriod.profit)}
                      icon={IconTrendingUp}
                    />
                    <MetricCard
                      title={t('reports.transactionCount')}
                      value={trendsData.currentPeriod.transactions}
                      icon={IconReceipt}
                    />
                  </SimpleGrid>

                  {/* Revenue & Profit Chart */}
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.revenue')} & {t('reports.profit')}
                    </Title>
                    {trendsData.dailyTrends.length === 0 ? (
                      <Text c="dimmed" ta="center" py="xl">
                        {t('reports.noSalesData')}
                      </Text>
                    ) : (
                      <ResponsiveContainer className="report-chart" width="100%" height={300}>
                        <LineChart data={trendsData.dailyTrends}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip formatter={(value) => formatCurrency(value)} />
                          <Legend />
                          <Line
                            type="monotone"
                            dataKey="revenue"
                            stroke="#08766b"
                            name={t('reports.revenue')}
                            strokeWidth={2}
                          />
                          <Line
                            type="monotone"
                            dataKey="profit"
                            stroke="#516d9b"
                            name={t('reports.profit')}
                            strokeWidth={2}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    )}
                  </Card>

                  {/* Daily Transactions Chart */}
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.transactionCount')}
                    </Title>
                    {trendsData.dailyTrends.length === 0 ? (
                      <Text c="dimmed" ta="center" py="xl">
                        {t('reports.noSalesData')}
                      </Text>
                    ) : (
                      <ResponsiveContainer className="report-chart" width="100%" height={250}>
                        <BarChart data={trendsData.dailyTrends}>
                          <CartesianGrid strokeDasharray="3 3" />
                          <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                          <YAxis tick={{ fontSize: 12 }} />
                          <Tooltip />
                          <Legend />
                          <Bar
                            dataKey="transactions"
                            fill="#08766b"
                            name={t('reports.transactionCount')}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </Card>

                  {/* Top Products */}
                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.topSelling')}
                    </Title>
                    <DataTable label={t('reports.topSelling')}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">#</Table.Th>
                          <Table.Th scope="col">{t('sales.product')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.revenue')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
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
                                <bdi dir="ltr" className="pos-number">
                                  #{idx + 1}
                                </bdi>
                              </Table.Td>
                              <Table.Td fw={500}>{getDisplayName(product)}</Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr">{formatCurrency(product.revenue)}</bdi>
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                {product.quantity_sold?.toFixed(2)}
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </DataTable>
                  </Card>
                </>
              )}
            </Stack>
          </Tabs.Panel>

          {/* Supplier Restock Report Tab */}
          <Tabs.Panel value="supplier" pt={16} className="report-table-page">
            <Stack gap={16} className="report-content">
              <Group className="report-filters">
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
                    <MetricCard
                      title={t('reports.restockSpend', 'Total Restock Spend')}
                      value={formatCurrency(supplierReport.totalSpend)}
                      icon={IconCurrencyDollar}
                    />
                    <MetricCard
                      title={t('reports.restockCount', 'Restock Count')}
                      value={supplierReport.restockCount}
                      icon={IconTruck}
                    />
                  </SimpleGrid>

                  <Card className="pos-panel report-panel" padding={0} withBorder>
                    <Title order={2} className="report-panel-title">
                      {t('reports.supplierData', 'Supplier Restock Data')}
                    </Title>

                    <DataTable label={t('reports.supplierReport')}>
                      <Table.Thead>
                        <Table.Tr>
                          <Table.Th scope="col">
                            {t('reports.restockDate', 'Restock Date')}
                          </Table.Th>
                          <Table.Th scope="col">
                            {t('supplier.supplierName', 'Supplier Name')}
                          </Table.Th>
                          <Table.Th scope="col">{t('reports.fishName')}</Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('inventory.quantity')}
                          </Table.Th>
                          <Table.Th scope="col" className="pos-cell-number">
                            {t('reports.purchaseAmount', 'Purchase Amount')}
                          </Table.Th>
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
                              <Table.Td>
                                <bdi dir="ltr">{formatDateTime(restock.restock_date)}</bdi>
                              </Table.Td>
                              <Table.Td fw={500}>{restock.supplier_name || 'N/A'}</Table.Td>
                              <Table.Td>{restock.fish_name}</Table.Td>
                              <Table.Td className="pos-cell-number">
                                {parseFloat(restock.quantity).toFixed(2)}
                              </Table.Td>
                              <Table.Td className="pos-cell-number">
                                <bdi dir="ltr" className="pos-number">
                                  {formatCurrency(restock.total_amount)}
                                </bdi>
                              </Table.Td>
                            </Table.Tr>
                          ))
                        )}
                      </Table.Tbody>
                    </DataTable>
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
