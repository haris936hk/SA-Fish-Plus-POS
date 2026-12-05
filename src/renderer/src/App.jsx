// Main App component for SA Fish Plus
// Implements FR-5.1 to FR-5.4: Navigation and page refresh

import { AppShell, Box, LoadingOverlay } from '@mantine/core';
import { useState, useCallback, useRef, Suspense, lazy } from 'react';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';

// Lazy-load heavy components for faster initial render
const Inventory = lazy(() => import('./components/Inventory'));
const Sales = lazy(() => import('./components/Sales'));
const Reports = lazy(() => import('./components/Reports'));
const Suppliers = lazy(() => import('./components/Suppliers'));

function App() {
  const [activeView, setActiveView] = useState('dashboard');
  const mainRef = useRef(null);

  // FR-5.4: Navigate without full remount — components fetch their own data
  const handleViewChange = useCallback((view) => {
    mainRef.current?.scrollTo(0, 0);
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
    <AppShell navbar={{ width: { base: 196, md: 216, xl: 224 }, breakpoint: 0 }} padding={0}>
      <AppShell.Navbar className="pos-navbar">
        <Sidebar activeView={activeView} setActiveView={handleViewChange} />
      </AppShell.Navbar>
      <AppShell.Main className="pos-main" ref={mainRef}>
        <Box className="pos-content">
          <Suspense fallback={<LoadingOverlay visible zIndex={1000} overlayProps={{ blur: 2 }} />}>
            {renderView()}
          </Suspense>
        </Box>
      </AppShell.Main>
    </AppShell>
  );
}

export default App;
