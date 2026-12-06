// React entry point for SA Fish Plus
// Sets up Mantine provider with modals and notifications
// Includes i18n for bilingual (English/Urdu) support

import React from 'react';
import ReactDOM from 'react-dom/client';
import { MantineProvider, createTheme, DirectionProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { DatesProvider } from '@mantine/dates';
import { I18nextProvider } from 'react-i18next';
import i18n from './i18n';
import App from './App';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@mantine/dates/styles.css';
import './styles/index.css';
import './styles/pos.css';

// Get initial direction from i18n and sync document attributes before first paint
const initialDirection = i18n.dir(i18n.language);
document.documentElement.dir = initialDirection;
document.documentElement.lang = i18n.resolvedLanguage || i18n.language;

// Custom theme for professional appearance
// Font family is set dynamically based on language direction
const theme = createTheme({
  primaryColor: 'teal',
  primaryShade: 8,
  colors: {
    teal: [
      '#e8f6f2',
      '#d2ebe4',
      '#addbd0',
      '#85cbbd',
      '#60b9aa',
      '#3da596',
      '#238f82',
      '#117f73',
      '#08766b',
      '#075f58'
    ]
  },
  fontFamily:
    'Inter, "Noto Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  headings: {
    fontFamily:
      'Inter, "Noto Sans Arabic", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
  },
  defaultRadius: 'md',
  components: {
    Button: {
      defaultProps: {
        radius: 'md'
      }
    },
    Paper: {
      defaultProps: {
        radius: 'md'
      }
    },
    Card: {
      defaultProps: {
        radius: 'md'
      }
    },
    Modal: {
      defaultProps: {
        radius: 'md',
        centered: true
      },
      classNames: {
        header: 'pos-dialog-header',
        title: 'pos-dialog-title',
        body: 'pos-dialog-body'
      }
    }
  }
});

// Root component that handles direction changes
// eslint-disable-next-line react-refresh/only-export-components
function Root() {
  const [direction, setDirection] = React.useState(initialDirection);

  React.useEffect(() => {
    // Listen for language changes
    const handleLanguageChange = (lng) => {
      const newDir = i18n.dir(lng);
      setDirection(newDir);
      document.documentElement.dir = newDir;
      document.documentElement.lang = i18n.resolvedLanguage || lng;
    };

    i18n.on('languageChanged', handleLanguageChange);

    return () => {
      i18n.off('languageChanged', handleLanguageChange);
    };
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <DirectionProvider initialDirection={initialDirection}>
        <MantineProvider theme={theme} defaultColorScheme="light">
          <DatesProvider>
            <ModalsProvider modalProps={{ centered: true }}>
              <Notifications position={direction === 'rtl' ? 'top-left' : 'top-right'} />
              <App />
            </ModalsProvider>
          </DatesProvider>
        </MantineProvider>
      </DirectionProvider>
    </I18nextProvider>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
