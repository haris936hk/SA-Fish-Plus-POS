// Sidebar navigation for SA Fish Plus
// Implements FR-5.1 to FR-5.4
// Includes bilingual support (English/Urdu)

import { NavLink, Stack, Title, Box, Divider, Text, Group, ThemeIcon } from '@mantine/core';
import {
  IconLayoutDashboard,
  IconPackage,
  IconShoppingCart,
  IconChartBar,
  IconFish,
  IconTruck
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import LanguageSwitcher from './LanguageSwitcher';

// Navigation item IDs with their icons
const navItems = [
  {
    id: 'dashboard',
    labelKey: 'navigation.dashboard',
    descKey: 'navigation.dashboardDesc',
    icon: IconLayoutDashboard
  },
  {
    id: 'inventory',
    labelKey: 'navigation.inventory',
    descKey: 'navigation.inventoryDesc',
    icon: IconPackage
  },
  {
    id: 'sales',
    labelKey: 'navigation.sales',
    descKey: 'navigation.salesDesc',
    icon: IconShoppingCart
  },
  {
    id: 'suppliers',
    labelKey: 'navigation.suppliers',
    descKey: 'navigation.suppliersDesc',
    icon: IconTruck
  },
  {
    id: 'reports',
    labelKey: 'navigation.reports',
    descKey: 'navigation.reportsDesc',
    icon: IconChartBar
  }
];

export default function Sidebar({ activeView, setActiveView }) {
  const { t } = useTranslation();

  return (
    <Stack p="md" gap="xs" h="100%">
      {/* App Logo/Title */}
      <Box mb="md">
        <Group gap="sm" mb="xs">
          <ThemeIcon
            size="lg"
            radius="md"
            variant="gradient"
            gradient={{ from: 'cyan', to: 'blue' }}
          >
            <IconFish size={20} />
          </ThemeIcon>
          <Box>
            <Title order={4} style={{ lineHeight: 1.2 }}>
              {t('app.title')}
            </Title>
            {t('app.subtitle') ? (
              <Text size="xs" c="dimmed">
                {t('app.subtitle')}
              </Text>
            ) : null}
          </Box>
        </Group>
      </Box>

      <Divider mb="sm" />

      {/* FR-5.1, FR-5.2: Navigation menu */}
      <Stack gap={4}>
        {navItems.map(({ id, labelKey, descKey, icon: Icon }) => (
          <NavLink
            key={id}
            label={t(labelKey)}
            description={t(descKey)}
            leftSection={<Icon size={20} stroke={1.5} />}
            active={activeView === id} // FR-5.3: Highlight active
            onClick={() => setActiveView(id)} // FR-5.4: Navigation triggers refresh in parent
            variant="light"
            style={{ borderRadius: 'var(--mantine-radius-md)' }}
          />
        ))}
      </Stack>

      {/* Language Switcher */}
      <Box mt="auto" pt="md">
        <Divider mb="sm" />
        <LanguageSwitcher />
      </Box>

      {/* Footer */}
      <Box pt="sm">
        <Text size="xs" c="dimmed" ta="center">
          {t('app.version')}
        </Text>
      </Box>
    </Stack>
  );
}
