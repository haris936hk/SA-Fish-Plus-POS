// Language Switcher component for SA Fish Plus
// Allows users to toggle between English and Urdu

import { SegmentedControl, Group, Text, Box } from '@mantine/core';
import { IconLanguage } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

export default function LanguageSwitcher() {
  const { i18n, t } = useTranslation();

  const handleLanguageChange = (value) => {
    i18n.changeLanguage(value);
  };

  return (
    <Box>
      <Group gap="xs" mb={4}>
        <IconLanguage size={16} stroke={1.5} />
        <Text size="xs" fw={500} c="dimmed">
          {t('language.switchLanguage')}
        </Text>
      </Group>
      <SegmentedControl
        fullWidth
        size="xs"
        value={i18n.language}
        onChange={handleLanguageChange}
        data={[
          { label: 'English', value: 'en' },
          { label: 'اردو', value: 'ur' }
        ]}
        styles={{
          root: {
            backgroundColor: 'var(--mantine-color-gray-1)'
          },
          label: {
            fontWeight: 500
          }
        }}
      />
    </Box>
  );
}
