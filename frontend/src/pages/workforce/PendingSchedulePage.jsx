// PendingSchedulePage.jsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../../components/layout/DashboardLayout';
import { useAuth } from '../../context/AuthContext';
import { getPendingScheduleStaff } from '../../api/dashboardApi';
import {
  ArrowLeft,
  Search,
  Building2,
  CalendarClock,
  RefreshCw,
  Users,
  AlertCircle,
  User,
  Loader2
} from 'lucide-react';

const PendingSchedulePage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const userRole = (user?.role || '').toUpperCase();

  const [staffList, setStaffList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [stationFilter, setStationFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'Not Scheduled' | 'Cancelled (Not Rescheduled)'

  const fetchPendingScheduleStaff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getPendingScheduleStaff();
      if (res && res.success) {
        setStaffList(res.data || []);
      } else {
        setError(res?.message || 'Failed to retrieve pending schedule employee records.');
      }
    } catch (err) {
      console.error('Error fetching pending schedule staff:', err);
      setError(err.response?.data?.message || err.message || 'Error connecting to the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPendingScheduleStaff();
  }, [fetchPendingScheduleStaff]);

  const roleOptions = useMemo(() => {
    const roles = new Set(staffList.map((s) => s.role).filter(Boolean));
    return ['ALL', ...Array.from(roles).sort()];
  }, [staffList]);

  const filteredStaff = useMemo(() => {
    return staffList.filter((item) => {
      const matchesSearch =
        !searchTerm ||
        (item.fullName && item.fullName.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (item.hrmsId && item.hrmsId.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (item.role && item.role.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchesStation =
        !stationFilter ||
        (item.stationName && item.stationName.toLowerCase().includes(stationFilter.toLowerCase())) ||
        (item.stationCode && item.stationCode.toLowerCase().includes(stationFilter.toLowerCase()));

      const matchesRole = roleFilter === 'ALL' || item.role === roleFilter;
      const matchesStatus = statusFilter === 'ALL' || item.scheduleStatus === statusFilter;

      return matchesSearch && matchesStation && matchesRole && matchesStatus;
    });
  }, [staffList, searchTerm, stationFilter, roleFilter, statusFilter]);

  const totalCount = staffList.length;
  const neverScheduledCount = staffList.filter((s) => s.scheduleStatus === 'Not Scheduled').length;
  const cancelledOnlyCount = staffList.filter((s) => s.scheduleStatus === 'Cancelled (Not Rescheduled)').length;

  const pageTitle = userRole.includes('TI')
    ? 'TI Pending Schedule Staff'
    : userRole.includes('AOM')
    ? 'Division Pending Schedule Staff'
    : 'System-Wide Pending Schedule Staff';

  const pageSubtitle = userRole.includes('TI')
    ? 'Employees within your TI stations whose assessment has not been scheduled yet.'
    : userRole.includes('AOM')
    ? 'Employees within your division whose assessment has not been scheduled yet.'
    : 'All active employees across the division whose assessment has not been scheduled yet.';

  return (
    <DashboardLayout>
      <div
        style={{
          padding: '24px',
          fontFamily: "'Poppins', 'Inter', sans-serif",
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
          maxWidth: '1440px',
          margin: '0 auto',
          width: '100%',
          boxSizing: 'border-box'
        }}
      >
        {/* Header with Back Button and Title */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <button
              onClick={() => navigate(-1)}
              title="Back"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#FFFFFF',
                border: '1px solid #D7E3EF',
                borderRadius: '8px',
                width: '38px',
                height: '38px',
                cursor: 'pointer',
                color: '#475569',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                transition: 'all 0.2s'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F1F5F9')}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <h1 style={{ fontSize: '22px', fontWeight: 700, color: '#0B2341', margin: 0 }}>
                  {pageTitle}
                </h1>
                <span
                  style={{
                    backgroundColor: '#FEF3C7',
                    color: '#B45309',
                    fontSize: '12px',
                    fontWeight: 700,
                    padding: '2px 10px',
                    borderRadius: '12px'
                  }}
                >
                  {totalCount} PENDING SCHEDULE
                </span>
              </div>
              <p style={{ fontSize: '13px', color: '#64748B', margin: '4px 0 0 0' }}>
                {pageSubtitle}
              </p>
            </div>
          </div>

          <button
            onClick={fetchPendingScheduleStaff}
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #CBD5E1',
              borderRadius: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: '#334155',
              cursor: 'pointer',
              transition: 'all 0.2s'
            }}
            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#F8FAFC')}
            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#FFFFFF')}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        {/* Summary Cards */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px'
          }}
        >
          <div
            onClick={() => setStatusFilter('ALL')}
            style={{
              backgroundColor: '#FFFFFF',
              border: statusFilter === 'ALL' ? '1.5px solid #0B2341' : '1px solid #E2E8F0',
              borderRadius: '12px',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
            }}
          >
            <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#FEF3C7', color: '#B45309', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <CalendarClock size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>Total Pending Schedule</div>
              <div style={{ fontSize: '22px', fontWeight: 700, color: '#0B2341' }}>{totalCount}</div>
            </div>
          </div>

          <div
            onClick={() => setStatusFilter('Not Scheduled')}
            style={{
              backgroundColor: '#FFFFFF',
              border: statusFilter === 'Not Scheduled' ? '1.5px solid #0B2341' : '1px solid #E2E8F0',
              borderRadius: '12px',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
            }}
          >
            <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#E0F2FE', color: '#0369A1', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Users size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>Never Scheduled</div>
              <div style={{ fontSize: '22px', fontWeight: 700, color: '#0B2341' }}>{neverScheduledCount}</div>
            </div>
          </div>

          <div
            onClick={() => setStatusFilter('Cancelled (Not Rescheduled)')}
            style={{
              backgroundColor: '#FFFFFF',
              border: statusFilter === 'Cancelled (Not Rescheduled)' ? '1.5px solid #0B2341' : '1px solid #E2E8F0',
              borderRadius: '12px',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px',
              cursor: 'pointer',
              boxShadow: '0 1px 3px rgba(0,0,0,0.03)'
            }}
          >
            <div style={{ width: '42px', height: '42px', borderRadius: '10px', backgroundColor: '#FEE2E2', color: '#DC2626', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <AlertCircle size={20} />
            </div>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>Cancelled (Not Rescheduled)</div>
              <div style={{ fontSize: '22px', fontWeight: 700, color: '#0B2341' }}>{cancelledOnlyCount}</div>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '12px',
            border: '1px solid #E2E8F0',
            padding: '16px 20px',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
          }}
        >
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: '#94A3B8' }} />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by Name or HRMS ID..."
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                fontSize: '13.5px',
                border: '1px solid #CBD5E1',
                borderRadius: '8px',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          <div style={{ position: 'relative' }}>
            <Building2 size={16} style={{ position: 'absolute', left: '12px', top: '12px', color: '#94A3B8' }} />
            <input
              type="text"
              value={stationFilter}
              onChange={(e) => setStationFilter(e.target.value)}
              placeholder="Filter by Station Name / Code..."
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                fontSize: '13.5px',
                border: '1px solid #CBD5E1',
                borderRadius: '8px',
                outline: 'none',
                boxSizing: 'border-box'
              }}
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            style={{
              width: '100%',
              padding: '9px 12px',
              fontSize: '13.5px',
              border: '1px solid #CBD5E1',
              borderRadius: '8px',
              outline: 'none',
              backgroundColor: '#FFFFFF',
              color: '#1E293B',
              boxSizing: 'border-box'
            }}
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r === 'ALL' ? 'All Roles' : r}
              </option>
            ))}
          </select>
        </div>

        {/* Data Table */}
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '12px',
            border: '1px solid #E2E8F0',
            overflow: 'hidden',
            boxShadow: '0 1px 3px rgba(0,0,0,0.04)'
          }}
        >
          {loading ? (
            <div style={{ padding: '48px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', color: '#64748B' }}>
              <Loader2 size={28} className="animate-spin" style={{ color: '#0B2341' }} />
              <span style={{ fontSize: '14px', fontWeight: 500 }}>Loading unscheduled staff records...</span>
            </div>
          ) : error ? (
            <div style={{ padding: '32px', textAlign: 'center', color: '#DC2626', fontSize: '14px', fontWeight: 500 }}>
              {error}
            </div>
          ) : filteredStaff.length === 0 ? (
            <div style={{ padding: '48px', textAlign: 'center', color: '#64748B' }}>
              <CalendarClock size={32} style={{ margin: '0 auto 10px', opacity: 0.4 }} />
              <div style={{ fontSize: '15px', fontWeight: 600, color: '#0F172A' }}>No pending schedule employees found</div>
              <div style={{ fontSize: '13px', marginTop: '4px' }}>All active staff matching your filters already have an assessment scheduled or completed.</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="staff-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>#</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Employee Name</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>HRMS ID</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Role</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Station</th>
                    <th style={{ padding: '12px 16px', textAlign: 'center', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Category</th>
                    <th style={{ padding: '12px 16px', textAlign: 'left', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Schedule Status</th>
                    <th style={{ padding: '12px 16px', textAlign: 'right', fontSize: '12px', fontWeight: 700, color: '#475569' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((emp, idx) => {
                    const isCancelled = emp.scheduleStatus === 'Cancelled (Not Rescheduled)';
                    return (
                      <tr key={emp.userId} style={{ borderBottom: '1px solid #EEF2F6' }}>
                        <td style={{ padding: '12px 16px', fontSize: '13px', color: '#64748B', fontWeight: 600 }}>{idx + 1}</td>
                        <td style={{ padding: '12px 16px', fontSize: '13.5px', fontWeight: 700, color: '#0B2341' }}>
                          {emp.fullName}
                        </td>
                        <td className="notranslate" style={{ padding: '12px 16px', fontSize: '13px', fontWeight: 600, color: '#475569' }}>
                          {emp.hrmsId || '—'}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span className="notranslate" style={{ backgroundColor: '#F1F5F9', color: '#334155', padding: '3px 8px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 700 }}>
                            {emp.role}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', fontSize: '13px', color: '#334155', fontWeight: 500 }}>
                          {emp.stationName ? `${emp.stationName}${emp.stationCode ? ` (${emp.stationCode})` : ''}` : 'N/A'}
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                          <span style={{ backgroundColor: '#F1F5F9', color: '#475569', padding: '3px 8px', borderRadius: '6px', fontSize: '11.5px', fontWeight: 700 }}>
                            {emp.category ? `Cat ${emp.category}` : 'Not Categorized'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '4px 10px',
                              borderRadius: '9999px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              backgroundColor: isCancelled ? '#FEE2E2' : '#FEF3C7',
                              color: isCancelled ? '#DC2626' : '#B45309'
                            }}
                          >
                            {emp.scheduleStatus}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <button
                            onClick={() => navigate(`/workforce/profile/${emp.userId}`)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 12px',
                              backgroundColor: '#0B2341',
                              color: '#FFFFFF',
                              border: 'none',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer'
                            }}
                          >
                            <User size={13} />
                            View Employee
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
};

export default PendingSchedulePage;
