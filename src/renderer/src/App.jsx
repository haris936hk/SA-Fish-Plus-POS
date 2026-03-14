// Main App component for SA Fish Plus
// Implements FR-5.1 to FR-5.4: Navigation and page refresh

import { AppShell, Box, LoadingOverlay } from '@mantine/core';
import { useState, useCallback, Suspense, lazy } from 'react';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';

// Lazy-load heavy components for faster initial render
const Inventory = lazy(() => import('./components/Inventory'));
const Sales = lazy(() => import('./components/Sales'));
const Reports = lazy(() => import('./components/Reports'));
const Suppliers = lazy(() => import('./components/Suppliers'));

function App() {
  const [activeView, setActiveView] = useState('dashboard');

  // FR-5.4: Navigate without full remount — components fetch their own data
  const handleViewChange = useCallback((view) => {
    setActiveView(view);
  }, []);

  const renderView = () => {
    switch (activeView) {
      case 'dashboard':
        return <Dashboard />;
      case 'inventory':
        return <Inventory />;
      case 'sales':
        return <Sales />;
      case 'suppliers':
        return <Suppliers />;
      case 'reports':
        return <Reports />;
      default:
        return <Dashboard />;
    }
  };

  return (
    <AppShell
      navbar={{ width: 260, breakpoint: 'sm' }}
      padding="md"
      styles={{
        main: {
          backgroundColor: 'var(--mantine-color-gray-0)',
          minHeight: '100vh'
        }
      }}
    >
      <AppShell.Navbar>
        <Sidebar activeView={activeView} setActiveView={handleViewChange} />
      </AppShell.Navbar>
      <AppShell.Main>
        <Box p="md">
          <Suspense fallback={<LoadingOverlay visible zIndex={1000} overlayProps={{ blur: 2 }} />}>
            {renderView()}
          </Suspense>
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}

export default App;
