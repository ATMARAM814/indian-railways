// DashboardLayout.jsx
import React, { useState } from 'react';
import { Lock } from 'lucide-react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import { useTenure } from '../../context/TenureContext';
import '../../styles/dashboard.css';

const DashboardLayout = ({ children }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const { isReadOnly, selectedTenure, activeTenure, setSelectedTenure } = useTenure();

  return (
    <div className="dashboard-container">
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
      
      <div className="main-panel">
        <Topbar onToggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)} />
        {isReadOnly && selectedTenure && activeTenure && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              backgroundColor: '#FEF3C7',
              borderBottom: '1px solid #FDE68A',
              color: '#92400E',
              padding: '8px 24px',
              fontSize: '13px',
              fontWeight: 600,
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <Lock size={14} color="#B45309" />
              Viewing archived <strong>{selectedTenure.label}</strong> ({selectedTenure.periodLabel}) — Read-Only mode. Changes are disabled.
            </span>
            <button
              type="button"
              onClick={() => setSelectedTenure(activeTenure.key)}
              style={{
                backgroundColor: '#0B2341',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '6px',
                padding: '4px 12px',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Return to {activeTenure.label} (Active)
            </button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
};

export default DashboardLayout;
