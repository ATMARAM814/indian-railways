import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import apiClient from '../api/apiClient';
import { useAuth } from './AuthContext';

const TenureContext = createContext(null);

const STORAGE_YEAR_KEY = 'selected_tenure_year';
const STORAGE_PHASE_KEY = 'selected_tenure_phase';

/**
 * Computes fallback active tenure on the client using IST (Asia/Kolkata),
 * matching backend/src/utils/tenure.util.js.
 */
function computeClientActiveTenure() {
  const istMs = Date.now() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const year = ist.getUTCFullYear();
  const month = ist.getUTCMonth() + 1;
  if (month >= 7) {
    return {
      year,
      phase: 1,
      key: `${year}-P1`,
      label: `Phase 1 · ${year}`,
      periodLabel: `1 Jan ${year} – 30 Jun ${year}`,
      windowLabel: `1 Jul ${year} – 31 Dec ${year}`,
      isActive: true,
      isReadOnly: false,
    };
  }
  const prevYear = year - 1;
  return {
    year: prevYear,
    phase: 2,
    key: `${prevYear}-P2`,
    label: `Phase 2 · ${prevYear}`,
    periodLabel: `1 Jul ${prevYear} – 31 Dec ${prevYear}`,
    windowLabel: `1 Jan ${year} – 30 Jun ${year}`,
    isActive: true,
    isReadOnly: false,
  };
}

export const TenureProvider = ({ children }) => {
  const { user } = useAuth();
  const fallback = computeClientActiveTenure();

  const [activeTenure, setActiveTenure] = useState(fallback);
  const [options, setOptions] = useState([fallback]);
  const [selectedTenure, setSelectedTenureState] = useState(() => {
    try {
      const sy = sessionStorage.getItem(STORAGE_YEAR_KEY);
      const sp = sessionStorage.getItem(STORAGE_PHASE_KEY);
      if (sy && sp) {
        const y = Number(sy);
        const p = Number(sp);
        if (y === fallback.year && p === fallback.phase) return fallback;
      }
    } catch {
      // ignore storage errors
    }
    return fallback;
  });
  const [tenureVersion, setTenureVersion] = useState(0);
  const [loadingTenure, setLoadingTenure] = useState(false);

  const persistSelection = (t) => {
    try {
      if (t) {
        sessionStorage.setItem(STORAGE_YEAR_KEY, String(t.year));
        sessionStorage.setItem(STORAGE_PHASE_KEY, String(t.phase));
      }
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!user) {
      try {
        sessionStorage.removeItem(STORAGE_YEAR_KEY);
        sessionStorage.removeItem(STORAGE_PHASE_KEY);
      } catch {
        // ignore
      }
      return;
    }

    let cancelled = false;
    const loadTenureOptions = async () => {
      setLoadingTenure(true);
      try {
        const res = await apiClient.get('/tenure/options');
        if (!cancelled && res.data?.success && res.data.data) {
          const { activeTenure: srvActive, options: srvOptions } = res.data.data;
          setActiveTenure(srvActive);
          setOptions(srvOptions || [srvActive]);

          const savedYear = Number(sessionStorage.getItem(STORAGE_YEAR_KEY));
          const savedPhase = Number(sessionStorage.getItem(STORAGE_PHASE_KEY));
          const matched = (srvOptions || []).find(
            (o) => o.year === savedYear && o.phase === savedPhase
          );
          const next = matched || srvActive;
          setSelectedTenureState(next);
          persistSelection(next);
        }
      } catch {
        if (!cancelled) {
          persistSelection(fallback);
        }
      } finally {
        if (!cancelled) setLoadingTenure(false);
      }
    };

    loadTenureOptions();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const setSelectedTenure = useCallback(
    (tenureKey) => {
      const target = options.find((o) => o.key === tenureKey);
      if (!target) return;
      persistSelection(target);
      setSelectedTenureState(target);
      setTenureVersion((v) => v + 1);
    },
    [options]
  );

  const isReadOnly = Boolean(
    selectedTenure &&
      activeTenure &&
      (selectedTenure.year !== activeTenure.year ||
        selectedTenure.phase !== activeTenure.phase)
  );

  return (
    <TenureContext.Provider
      value={{
        activeTenure,
        options,
        selectedTenure,
        setSelectedTenure,
        isReadOnly,
        tenureVersion,
        loadingTenure,
      }}
    >
      {children}
    </TenureContext.Provider>
  );
};

export const useTenure = () => {
  const ctx = useContext(TenureContext);
  if (!ctx) {
    const fallback = computeClientActiveTenure();
    return {
      activeTenure: fallback,
      options: [fallback],
      selectedTenure: fallback,
      setSelectedTenure: () => {},
      isReadOnly: false,
      tenureVersion: 0,
      loadingTenure: false,
    };
  }
  return ctx;
};
