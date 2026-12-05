// Shared hook keeping renderer validation bounds synchronized with live config.json.

import { useState, useEffect } from 'react';
import { DEFAULT_CONFIG } from '../../../shared/validation/index.mjs';
import { useElectron } from './useElectron';

const CONFIG_REFRESH_EVENT = 'safish:config-updated';

export function notifyConfigUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CONFIG_REFRESH_EVENT));
  }
}

export function useValidationConfig() {
  const electron = useElectron();
  const [validationConfig, setValidationConfig] = useState(DEFAULT_CONFIG.validation);

  useEffect(() => {
    let active = true;

    const fetchConfig = async () => {
      try {
        const res = await electron.getConfig();
        if (active && res?.success && res.data?.validation) {
          setValidationConfig({
            ...DEFAULT_CONFIG.validation,
            ...res.data.validation
          });
        }
      } catch {
        // Keep default validation bounds on fetch failure
      }
    };

    void fetchConfig();
    const onRefresh = () => {
      void fetchConfig();
    };
    window.addEventListener(CONFIG_REFRESH_EVENT, onRefresh);
    return () => {
      active = false;
      window.removeEventListener(CONFIG_REFRESH_EVENT, onRefresh);
    };
  }, [electron]);

  return validationConfig;
}
