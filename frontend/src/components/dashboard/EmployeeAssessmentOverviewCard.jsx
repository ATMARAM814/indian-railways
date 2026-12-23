import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { getEmployeeAssessmentOverview } from '../../api/dashboardApi';
import { useTenure } from '../../context/TenureContext';
import { cleanDesignationText } from '../../utils/dashboardMappers';
import {
  Users,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Search,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  AlertCircle,
  UserCheck,
  UserCog,
  Compass,
  Building2
} from 'lucide-react';

const STATUS_BADGE_MAP = {
  approved: { label: 'Approved', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' },
  pending_approval: { label: 'Pending Approval', bg: '#DBEAFE', color: '#1D4ED8', border: '#93C5FD' },
  rejected: { label: 'Rejected', bg: '#FEE2E2', color: '#DC2626', border: '#FCA5A5' },
  completed: { label: 'Completed', bg: '#E0F2FE', color: '#0369A1', border: '#7DD3FC' },
  mcq_submitted: { label: 'Evaluation Pending', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  mcq_access_sent: { label: 'MCQ Pending', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  mcq_pending: { label: 'MCQ Pending', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  created: { label: 'MCQ Pending', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  scheduled: { label: 'Scheduled', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' },
  not_started: { label: 'Not Assessed', bg: '#F1F5F9', color: '#475569', border: '#CBD5E1' },
};

const ROLE_ICON_MAP = {
  PM: <Users size={18} />,
  'Shunting Master': <UserCog size={18} />,
  'Cabin Master': <Users size={18} />,
  SM: <UserCheck size={18} />,
  SS: <Building2 size={18} />,
  TM: <UserCog size={18} />,
  SMS: <Users size={18} />,
  TI: <Compass size={18} />,
};

const ROLE_ACCENT_MAP = {
  PM: '#0284C7',
  'Shunting Master': '#7C3AED',
  'Cabin Master': '#0D9488',
  SM: '#1D4ED8',
  SS: '#4338CA',
  TM: '#D97706',
  SMS: '#0F766E',
  TI: '#0B2341',
};

const getAssessmentBadge = (row) => {
  if (row.isApproved) return STATUS_BADGE_MAP.approved;
  if (row.isPendingApproval) return STATUS_BADGE_MAP.pending_approval;
  if (row.isRejected) return STATUS_BADGE_MAP.rejected;
  if (row.isCompleted) return STATUS_BADGE_MAP.completed;
  if (row.assessmentStatus && STATUS_BADGE_MAP[row.assessmentStatus]) {
    return STATUS_BADGE_MAP[row.assessmentStatus];
  }
  return STATUS_BADGE_MAP.not_started;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const EmployeeAssessmentOverviewCard = ({
  title = 'All Employees Assessment Status',
  subtitle = 'Dashboard-matched summary and role-wise employee breakdown',
  pageSize = 25,
  showFullPageButton = false,
}) => {
  const navigate = useNavigate();
  const { tenureVersion } = useTenure();

  const [rows, setRows] = useState([]);
  const [roleSummary, setRoleSummary] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    completed: 0,
    approved: 0,
    pending: 0,
    pendingApproval: 0,
    inProgress: 0,
    notStarted: 0,
    dashboardCompleted: 0,
    dashboardPending: 0,
    dashboardPendingApprovals: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'completed' | 'approved' | 'pending'
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stationFilter, setStationFilter] = useState('');
  const [page, setPage] = useState(1);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getEmployeeAssessmentOverview();
      if (res?.success && res.data) {
        setRows(res.data.rows || []);
        setRoleSummary(res.data.roleSummary || []);
        setSummary(
          res.data.summary || {
            total: 0,
            completed: 0,
            approved: 0,
            pending: 0,
            pendingApproval: 0,
            inProgress: 0,
            notStarted: 0,
            dashboardCompleted: 0,
            dashboardPending: 0,
            dashboardPendingApprovals: 0,
          }
        );
      } else {
        setError(res?.message || 'Failed to load employee assessment status.');
      }
    } catch (err) {
      console.error('Failed to fetch employee assessment overview:', err);
      setError(err.response?.data?.message || err.message || 'Error connecting to server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData, tenureVersion]);

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchTerm, roleFilter, categoryFilter, stationFilter]);

  const roleOptions = useMemo(() => {
    const roles = new Set(rows.map((r) => r.role).filter(Boolean));
    return ['ALL', ...Array.from(roles).sort()];
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const stQ = stationFilter.trim().toLowerCase();

    return rows.filter((row) => {
      if (activeTab === 'completed' && !row.isCompleted) return false;
      if (activeTab === 'approved' && !row.isApproved) return false;
      if (activeTab === 'pending' && row.isApproved) return false;

      if (roleFilter !== 'ALL' && row.role !== roleFilter) return false;

      if (categoryFilter === 'NONE') {
        if (row.category) return false;
      } else if (categoryFilter !== 'ALL') {
        if ((row.category || '').toUpperCase() !== categoryFilter) return false;
      }

      if (stQ) {
        const matchesStation =
          (row.stationName || '').toLowerCase().includes(stQ) ||
          (row.stationCode || '').toLowerCase().includes(stQ);
        if (!matchesStation) return false;
      }

      if (q) {
        const matchesQuery =
          (row.fullName || '').toLowerCase().includes(q) ||
          (row.hrmsId || '').toLowerCase().includes(q) ||
          (row.role || '').toLowerCase().includes(q) ||
          (row.designation || '').toLowerCase().includes(q);
        if (!matchesQuery) return false;
      }

      return true;
    });
  }, [rows, activeTab, roleFilter, categoryFilter, stationFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const paginatedRows = useMemo(
    () => filteredRows.slice((page - 1) * pageSize, page * pageSize),
    [filteredRows, page, pageSize]
  );

  const handleExportExcel = () => {
    if (filteredRows.length === 0) return;

    const exportData = filteredRows.map((row) => {
      const badge = getAssessmentBadge(row);
      return {
        'Employee Name': row.fullName || '-',
        'HRMS ID': row.hrmsId || '-',
        'Role': row.role || '-',
        'Designation': cleanDesignationText(row.designation) || '-',
        'Station Code': row.stationCode || '-',
        'Station Name': row.stationName || '-',
        'Safety Category': row.category ? `Category ${row.category}` : 'Not Categorized',
        'Latest Score': row.latestScore !== null ? `${row.latestScore.toFixed(1)}%` : '-',
        'Assessment Status': badge.label,
        'Approval Status': row.approvalStatus || '-',
        'Assessment Cycle': row.assessmentCycle || '-',
        'Last Assessed Date': formatDate(row.evaluatedAt || row.approvedAt),
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Employee Status');
    const roleTag = roleFilter === 'ALL' ? 'AllRoles' : roleFilter.replace(/\s+/g, '_');
    const tabLabel = activeTab === 'all' ? 'All' : activeTab.charAt(0).toUpperCase() + activeTab.slice(1);
    XLSX.writeFile(workbook, `All_Employees_${roleTag}_${tabLabel}.xlsx`);
  };

  const tabs = [
    {
      key: 'all',
      label: 'Total Employees',
      value: summary.total,
      sub: 'Exact active staff count',
      icon: <Users size={18} />,
      accent: '#0B2341',
      bg: '#F8FAFC',
      border: '#CBD5E1',
      activeBg: '#EFF6FF',
      activeBorder: '#0B2341',
    },
    {
      key: 'completed',
      label: 'Assessment Completed',
      value: summary.dashboardCompleted,
      sub: `${summary.completed} unique employees done`,
      icon: <ClipboardCheck size={18} />,
      accent: '#0369A1',
      bg: '#F8FAFC',
      border: '#CBD5E1',
      activeBg: '#E0F2FE',
      activeBorder: '#0284C7',
    },
    {
      key: 'approved',
      label: 'Approved',
      value: summary.approved,
      sub: `${summary.dashboardPendingApprovals} awaiting approval`,
      icon: <CheckCircle2 size={18} />,
      accent: '#15803D',
      bg: '#F8FAFC',
      border: '#CBD5E1',
      activeBg: '#DCFCE7',
      activeBorder: '#16A34A',
    },
    {
      key: 'pending',
      label: 'Assessment Pending',
      value: summary.dashboardPending,
      sub: `${summary.pending} total pending (${summary.notStarted} not started)`,
      icon: <Clock size={18} />,
      accent: '#B45309',
      bg: '#F8FAFC',
      border: '#CBD5E1',
      activeBg: '#FEF3C7',
      activeBorder: '#D97706',
    },
  ];

  const handleRoleCardClick = (roleName) => {
    setRoleFilter((prev) => (prev === roleName ? 'ALL' : roleName));
  };

  const handleRoleStatClick = (e, roleName, tabKey) => {
    e.stopPropagation();
    setRoleFilter(roleName);
    setActiveTab(tabKey);
  };

  const selectedRoleLabel =
    roleFilter === 'ALL'
      ? 'All Roles'
      : roleSummary.find((r) => r.role === roleFilter)?.label || roleFilter;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', width: '100%' }}>
      {/* Top KPI Cards (Matched to Dashboard) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: '14px',
        }}
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              style={{
                textAlign: 'left',
                padding: '18px 20px',
                borderRadius: '14px',
                border: `1.5px solid ${isActive ? tab.activeBorder : tab.border}`,
                backgroundColor: isActive ? tab.activeBg : '#FFFFFF',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '10px',
                boxShadow: isActive ? '0 4px 12px rgba(15,23,42,0.08)' : '0 2px 6px rgba(15,23,42,0.04)',
              }}
            >
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {tab.label}
                </div>
                <div style={{ fontSize: '30px', fontWeight: 800, color: tab.accent, lineHeight: 1.2, marginTop: '6px' }}>
                  {tab.value}
                </div>
                <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '6px' }}>
                  {tab.sub}
                </div>
              </div>
              <div
                style={{
                  color: tab.accent,
                  backgroundColor: isActive ? '#FFFFFF' : '#F1F5F9',
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid #E2E8F0',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {tab.icon}
              </div>
            </button>
          );
        })}
      </div>

      {/* Role-Wise Employee Cards */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #D7E3EF',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
          padding: '20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '14px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0B2341' }}>
              Role-Wise Employee Status
            </h3>
            <p style={{ margin: '2px 0 0 0', fontSize: '12.5px', color: '#64748B' }}>
              Click any role card — or Done / Approved / Pending pill — to view those employees below
            </p>
          </div>
          {roleFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => setRoleFilter('ALL')}
              style={{
                padding: '6px 12px',
                fontSize: '12px',
                fontWeight: 600,
                color: '#0B2341',
                backgroundColor: '#EFF6FF',
                border: '1px solid #BFDBFE',
                borderRadius: '8px',
                cursor: 'pointer',
              }}
            >
              Show All Roles
            </button>
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
            gap: '14px',
          }}
        >
          {roleSummary.map((r) => {
            const isSelected = roleFilter === r.role;
            const accent = ROLE_ACCENT_MAP[r.role] || '#0B2341';
            const icon = ROLE_ICON_MAP[r.role] || <Users size={18} />;

            return (
              <div
                key={r.role}
                role="button"
                tabIndex={0}
                onClick={() => handleRoleCardClick(r.role)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') handleRoleCardClick(r.role);
                }}
                style={{
                  padding: '16px',
                  borderRadius: '12px',
                  border: `1.5px solid ${isSelected ? accent : '#D7E3EF'}`,
                  borderLeft: `4px solid ${accent}`,
                  backgroundColor: isSelected ? '#F0F9FF' : '#FFFFFF',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  boxShadow: isSelected ? '0 4px 12px rgba(15,23,42,0.08)' : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                      {r.label}
                    </div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#0F172A', lineHeight: 1.2, marginTop: '4px' }}>
                      {r.total}
                    </div>
                  </div>
                  <div
                    style={{
                      color: accent,
                      backgroundColor: '#F1F5F9',
                      padding: '8px',
                      borderRadius: '8px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {icon}
                  </div>
                </div>

                {/* Clickable Done / Approved / Pending breakdown */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={(e) => handleRoleStatClick(e, r.role, 'completed')}
                    style={{
                      padding: '6px 4px',
                      borderRadius: '7px',
                      border: '1px solid #BAE6FD',
                      backgroundColor: isSelected && activeTab === 'completed' ? '#0284C7' : '#F0F9FF',
                      color: isSelected && activeTab === 'completed' ? '#FFFFFF' : '#0369A1',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                    title={`View completed ${r.label}`}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>{r.completed}</div>
                    <div style={{ fontSize: '10px', fontWeight: 600 }}>Done</div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleRoleStatClick(e, r.role, 'approved')}
                    style={{
                      padding: '6px 4px',
                      borderRadius: '7px',
                      border: '1px solid #BBF7D0',
                      backgroundColor: isSelected && activeTab === 'approved' ? '#16A34A' : '#F0FDF4',
                      color: isSelected && activeTab === 'approved' ? '#FFFFFF' : '#15803D',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                    title={`View approved ${r.label}`}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>{r.approved}</div>
                    <div style={{ fontSize: '10px', fontWeight: 600 }}>Approved</div>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => handleRoleStatClick(e, r.role, 'pending')}
                    style={{
                      padding: '6px 4px',
                      borderRadius: '7px',
                      border: '1px solid #FDE68A',
                      backgroundColor: isSelected && activeTab === 'pending' ? '#D97706' : '#FFFBEB',
                      color: isSelected && activeTab === 'pending' ? '#FFFFFF' : '#B45309',
                      cursor: 'pointer',
                      textAlign: 'center',
                    }}
                    title={`View pending ${r.label}`}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 800 }}>{r.pending}</div>
                    <div style={{ fontSize: '10px', fontWeight: 600 }}>Pending</div>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Employee List Card */}
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '14px',
          border: '1px solid #D7E3EF',
          boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
          padding: '20px',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
            flexWrap: 'wrap',
            marginBottom: '16px',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#0B2341' }}>
              {selectedRoleLabel} — {activeTab === 'all' ? 'All Employees' : activeTab === 'completed' ? 'Completed' : activeTab === 'approved' ? 'Approved' : 'Pending'} ({filteredRows.length})
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: '#64748B' }}>
              {subtitle}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={fetchData}
              disabled={loading}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 12px',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#334155',
                backgroundColor: '#F8FAFC',
                border: '1px solid #CBD5E1',
                borderRadius: '8px',
                cursor: loading ? 'not-allowed' : 'pointer',
              }}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={loading || filteredRows.length === 0}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 14px',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#FFFFFF',
                backgroundColor: filteredRows.length === 0 ? '#94A3B8' : '#15803D',
                border: 'none',
                borderRadius: '8px',
                cursor: filteredRows.length === 0 ? 'not-allowed' : 'pointer',
              }}
            >
              <Download size={14} /> Export Excel
            </button>
            {showFullPageButton && (
              <button
                type="button"
                onClick={() => navigate('/workforce/assessment-overview')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  backgroundColor: '#0B2341',
                  border: 'none',
                  borderRadius: '8px',
                  cursor: 'pointer',
                }}
              >
                <ExternalLink size={14} /> View Full Screen
              </button>
            )}
          </div>
        </div>

        {/* Filters Row */}
        <div
          style={{
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            alignItems: 'center',
            marginBottom: '16px',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '200px' }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94A3B8' }}
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name, HRMS ID, role..."
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                fontSize: '13px',
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>
          <input
            type="text"
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
            placeholder="Filter station name / code..."
            style={{
              flex: '0 1 200px',
              minWidth: '170px',
              padding: '9px 12px',
              fontSize: '13px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            style={{
              flex: '0 1 180px',
              minWidth: '150px',
              padding: '9px 12px',
              fontSize: '13px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            {roleOptions.map((r) => (
              <option key={r} value={r}>
                {r === 'ALL' ? 'All Roles' : r}
              </option>
            ))}
          </select>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            style={{
              flex: '0 1 180px',
              minWidth: '150px',
              padding: '9px 12px',
              fontSize: '13px',
              borderRadius: '8px',
              border: '1px solid #CBD5E1',
              backgroundColor: '#FFFFFF',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Categories</option>
            <option value="A">Category A</option>
            <option value="B">Category B</option>
            <option value="C">Category C</option>
            <option value="D">Category D</option>
            <option value="NONE">Not Categorized</option>
          </select>
          {(searchTerm || stationFilter || roleFilter !== 'ALL' || categoryFilter !== 'ALL' || activeTab !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setStationFilter('');
                setRoleFilter('ALL');
                setCategoryFilter('ALL');
                setActiveTab('all');
              }}
              style={{
                padding: '9px 14px',
                fontSize: '12.5px',
                fontWeight: 600,
                color: '#DC2626',
                backgroundColor: '#FEF2F2',
                border: '1px solid #FECACA',
                borderRadius: '8px',
                cursor: 'pointer',
              }}
            >
              Reset Filters
            </button>
          )}
        </div>

        {/* Table Content */}
        {loading ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: '#64748B' }}>
            <Loader2 size={24} className="animate-spin" style={{ margin: '0 auto 8px auto', display: 'block' }} />
            Loading all employee assessment records...
          </div>
        ) : error ? (
          <div
            style={{
              padding: '20px',
              borderRadius: '10px',
              backgroundColor: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#991B1B',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              fontSize: '13.5px',
            }}
          >
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        ) : (
          <>
            <div className="staff-table-wrapper" style={{ width: '100%', overflowX: 'auto' }}>
              <table className="staff-table" style={{ width: '100%', minWidth: '880px' }}>
                <thead>
                  <tr>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase' }}>Employee</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase' }}>Role</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase' }}>Station</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', textAlign: 'center' }}>Category</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', textAlign: 'center' }}>Latest Score</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', textAlign: 'center' }}>Approval</th>
                    <th style={{ padding: '11px 14px', fontSize: '11px', textTransform: 'uppercase', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedRows.length === 0 ? (
                    <tr>
                      <td colSpan="8" style={{ textAlign: 'center', padding: '32px 0', color: '#64748B', fontSize: '14px' }}>
                        No employees match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    paginatedRows.map((row) => {
                      const badge = getAssessmentBadge(row);
                      return (
                        <tr key={row.userId}>
                          <td style={{ padding: '11px 14px' }}>
                            <div style={{ fontWeight: 600, color: '#0F172A', fontSize: '13.5px' }}>
                              {row.fullName || 'N/A'}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                              HRMS: {row.hrmsId || '-'}
                            </div>
                          </td>
                          <td style={{ padding: '11px 14px', fontSize: '13px', color: '#334155', fontWeight: 500 }}>
                            {row.role || '-'}
                          </td>
                          <td style={{ padding: '11px 14px' }}>
                            <div style={{ fontWeight: 600, fontSize: '13px', color: '#334155' }}>
                              {row.stationCode}
                            </div>
                            <div style={{ fontSize: '11.5px', color: '#64748B' }}>
                              {row.stationName}
                            </div>
                          </td>
                          <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                            {row.category ? (
                              <span className={`category-tag cat-${row.category}`}>
                                Category {row.category}
                              </span>
                            ) : (
                              <span className="category-tag cat-none">Not Categorized</span>
                            )}
                          </td>
                          <td style={{ padding: '11px 14px', textAlign: 'center', fontWeight: 600, fontSize: '13px', color: '#0F172A' }}>
                            {row.latestScore !== null ? `${row.latestScore.toFixed(1)}%` : '-'}
                          </td>
                          <td style={{ padding: '11px 14px', textAlign: 'center' }}>
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '4px 10px',
                                borderRadius: '9999px',
                                fontSize: '11px',
                                fontWeight: 700,
                                backgroundColor: badge.bg,
                                color: badge.color,
                                border: `1px solid ${badge.border}`,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td style={{ padding: '11px 14px', textAlign: 'center', fontWeight: 600, fontSize: '12.5px', color: row.approvalStatus === 'Approved' ? '#15803D' : '#64748B' }}>
                            {row.approvalStatus}
                          </td>
                          <td style={{ padding: '11px 14px', textAlign: 'right' }}>
                            <button
                              type="button"
                              onClick={() => navigate(`/workforce/profile/${row.userId}`)}
                              className="staff-link-btn"
                              style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                fontWeight: 600,
                                fontSize: '12.5px',
                                padding: 0,
                              }}
                            >
                              View Profile
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {filteredRows.length > 0 && (
              <div
                className="pagination-responsive-bar"
                style={{
                  marginTop: '14px',
                  borderRadius: '8px',
                  border: '1px solid #D7E3EF',
                }}
              >
                <span className="pagination-info-text">
                  Showing <strong style={{ color: '#0F172A' }}>{(page - 1) * pageSize + 1}</strong> to{' '}
                  <strong style={{ color: '#0F172A' }}>{Math.min(page * pageSize, filteredRows.length)}</strong> of{' '}
                  <strong style={{ color: '#0F172A' }}>{filteredRows.length}</strong> employees
                </span>
                <div className="pagination-controls-group">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page === 1}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: page === 1 ? '#94A3B8' : '#475569',
                      backgroundColor: page === 1 ? '#F8FAFC' : '#F1F5F9',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      cursor: page === 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <ChevronLeft size={15} /> Prev
                  </button>
                  <span style={{ fontSize: '12.5px', color: '#475569', fontWeight: 600, padding: '0 6px' }}>
                    Page {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page === totalPages}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: page === totalPages ? '#94A3B8' : '#475569',
                      backgroundColor: page === totalPages ? '#F8FAFC' : '#F1F5F9',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      cursor: page === totalPages ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    Next <ChevronRight size={15} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default EmployeeAssessmentOverviewCard;
