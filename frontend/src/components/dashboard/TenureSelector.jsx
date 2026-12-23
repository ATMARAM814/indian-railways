import React from 'react';
import { Calendar, Lock } from 'lucide-react';
import { useTenure } from '../../context/TenureContext';

const TenureSelector = ({ compact = false }) => {
  const { options, selectedTenure, setSelectedTenure, isReadOnly } = useTenure();

  if (!selectedTenure) return null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: compact ? 'flex-end' : 'flex-end',
        gap: '6px',
      }}
    >
      <div
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          backgroundColor: isReadOnly ? '#FFFBEB' : '#FFFFFF',
          border: `1.5px solid ${isReadOnly ? '#F59E0B' : '#CBD5E1'}`,
          borderRadius: '10px',
          padding: '6px 12px',
          boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06)',
        }}
      >
        {isReadOnly ? (
          <Lock size={15} color="#B45309" />
        ) : (
          <Calendar size={15} color="#0B2341" />
        )}
        <span
          style={{
            fontSize: '11.5px',
            fontWeight: 700,
            color: isReadOnly ? '#92400E' : '#475569',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
          }}
        >
          Tenure:
        </span>
        <select
          value={selectedTenure.key}
          onChange={(e) => setSelectedTenure(e.target.value)}
          aria-label="Select Assessment Tenure Phase"
          style={{
            border: 'none',
            background: 'transparent',
            fontSize: '13px',
            fontWeight: 700,
            color: isReadOnly ? '#92400E' : '#0B2341',
            cursor: 'pointer',
            outline: 'none',
            paddingRight: '4px',
          }}
        >
          {options.map((opt) => (
            <option key={opt.key} value={opt.key}>
              {opt.label} ({opt.periodLabel}){opt.isActive ? ' — Active' : ' — Read-Only'}
            </option>
          ))}
        </select>
      </div>

      {isReadOnly && (
        <div
          style={{
            fontSize: '11.5px',
            fontWeight: 600,
            color: '#92400E',
            backgroundColor: '#FEF3C7',
            border: '1px solid #FDE68A',
            borderRadius: '6px',
            padding: '2px 8px',
          }}
        >
          Viewing archived {selectedTenure.label} data (Read-Only)
        </div>
      )}
    </div>
  );
};

export default TenureSelector;
