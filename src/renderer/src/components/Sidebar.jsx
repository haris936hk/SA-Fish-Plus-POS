// Sidebar navigation for SA Fish Plus
// Implements FR-5.1 to FR-5.4
// Includes bilingual support (English/Urdu)

import { NavLink, Stack, Text, ThemeIcon } from '@mantine/core';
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
    icon: IconLayoutDashboard
  },
  {
    id: 'sales',
    labelKey: 'navigation.sales',
    icon: IconShoppingCart
  },
  {
    id: 'inventory',
    labelKey: 'navigation.inventory',
    icon: IconPackage
  },
  {
    id: 'suppliers',
    labelKey: 'navigation.suppliers',
    icon: IconTruck
  },
  {
    id: 'reports',
    labelKey: 'navigation.reports',
    icon: IconChartBar
  }
];

export default function Sidebar({ activeView, setActiveView }) {
  const { t } = useTranslation();

  return (
    <div className="pos-sidebar">
      <div className="pos-brand">
        <ThemeIcon size={40} aria-hidden="true">
          <IconFish size={23} stroke={1.8} />
        </ThemeIcon>
        <div>
          <Text component="span" className="pos-brand-name">
            {t('app.brand')}
          </Text>
          <Text component="span" className="pos-brand-type">
            {t('app.brandType')}
          </Text>
        </div>
      </div>

      <Stack component="nav" aria-label={t('navigation.label')} gap={4} className="pos-nav">
        {navItems.map(({ id, labelKey, icon: Icon }) => (
          <NavLink
            key={id}
            component="button"
            type="button"
            label={t(labelKey)}
            leftSection={<Icon size={20} stroke={1.7} aria-hidden="true" />}
            active={activeView === id}
            aria-current={activeView === id ? 'page' : undefined}
            onClick={() => setActiveView(id)}
            className="pos-nav-link"
          />
        ))}
      </Stack>

      <div className="pos-sidebar-footer">
        <LanguageSwitcher />
      </div>
    </div>
  );
}
