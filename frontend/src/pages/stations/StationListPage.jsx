// StationListPage.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import DashboardLayout from '../../components/layout/DashboardLayout';
import LoadingState from '../../components/dashboard/LoadingState';
import ErrorState from '../../components/dashboard/ErrorState';
import { getScopedStations, createStation, updateStation } from '../../services/stationIntelligence.service';
import { getWorkforceList, getDivisionsList } from '../../services/workforce.service';
import { useAuth } from '../../context/AuthContext';
import { Building, Search, PlusCircle, LayoutGrid, ChevronLeft, ChevronRight, X, Edit3, Download, Layers, Eye } from 'lucide-react';
import '../../styles/station-intelligence.css';
import { downloadStationsExcel, downloadAllStationsEmployeesExcel } from '../../utils/excelExport';

const StationListPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [stations, setStations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  // Search filter states
  const [filters, setFilters] = useState({
    stationName: '',
    stationCode: '',
    assignedTI: '',
  });

  // Create Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newStationName, setNewStationName] = useState('');
  const [newStationCode, setNewStationCode] = useState('');
  const [newDivisionId, setNewDivisionId] = useState('');
  const [assignedSMId, setAssignedSMId] = useState('');
  const [assignedTIId, setAssignedTIId] = useState('');
  const [divisions, setDivisions] = useState([]);
  const [stationMasters, setStationMasters] = useState([]);
  const [trafficInspectors, setTrafficInspectors] = useState([]);
  const [modalError, setModalError] = useState(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);
  const [excelDownloading, setExcelDownloading] = useState(false);

  // Edit Modal state
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingStation, setEditingStation] = useState(null);
  const [editStationName, setEditStationName] = useState('');
  const [editStationCode, setEditStationCode] = useState('');
  const [editDivisionId, setEditDivisionId] = useState('');
  const [editAssignedSMId, setEditAssignedSMId] = useState('');
  const [editAssignedSMIds, setEditAssignedSMIds] = useState([]);
  const [assignedSMIds, setAssignedSMIds] = useState([]);
  const [editAssignedTIId, setEditAssignedTIId] = useState('');

  const openCreateModal = async () => {
    setIsModalOpen(true);
    setModalError(null);
    setNewStationName('');
    setNewStationCode('');
    setNewDivisionId('');
    setAssignedSMId('');
    setAssignedSMIds([]);
    setAssignedTIId('');

    try {
      const divRes = await getDivisionsList();
      if (divRes.success) {
        setDivisions(divRes.data);
      }

      const smRes = await getWorkforceList({ role: 'SM', limit: 100 });
      const ssRes = await getWorkforceList({ role: 'SS', limit: 100 });
      let sms = [];
      if (smRes.success && smRes.data.users) {
        sms = [...smRes.data.users];
      }
      if (ssRes.success && ssRes.data.users) {
        sms = [...sms, ...ssRes.data.users];
      }
      setStationMasters(sms);

      if (['AOM', 'SUPER_ADMIN'].includes(user?.role)) {
        const tiRes = await getWorkforceList({ role: 'TI', limit: 100 });
        if (tiRes.success && tiRes.data.users) {
          setTrafficInspectors(tiRes.data.users);
        }
      }
    } catch (err) {
      console.error("Failed to load options for new station:", err);
      setModalError("Failed to load division or employee list.");
    }
  };

  const handleCreateStation = async (e) => {
    e.preventDefault();
    if (!newStationName.trim() || !newStationCode.trim()) {
      setModalError("Station Name and Code are required.");
      return;
    }
    if (user?.role !== 'TI' && !newDivisionId) {
      setModalError("Please select a Division.");
      return;
    }

    setModalSubmitting(true);
    setModalError(null);

    try {
      const payload = {
        stationName: newStationName.trim(),
        stationCode: newStationCode.trim().toUpperCase(),
        divisionId: newDivisionId || undefined,
        assignedSMIds: assignedSMIds,
        assignedSMId: assignedSMIds[0] || assignedSMId || undefined,
        assignedTIId: assignedTIId || undefined
      };

      const res = await createStation(payload);
      if (res.success) {
        setIsModalOpen(false);
        loadStations(filters);
      } else {
        setModalError(res.message || "Failed to create station.");
      }
    } catch (err) {
      console.error(err);
      setModalError(err.response?.data?.message || err.message || "An error occurred.");
    } finally {
      setModalSubmitting(false);
    }
  };

  const openEditModal = async (station) => {
    setEditingStation(station);
    setIsEditModalOpen(true);
    setModalError(null);
    setEditStationName(station.stationName || '');
    setEditStationCode(station.stationCode || '');
    setEditDivisionId(station.divisionId || '');
    const initialSMIds = Array.isArray(station.assignedSMIds) && station.assignedSMIds.length > 0
      ? station.assignedSMIds
      : (station.assignedSMId ? [station.assignedSMId] : []);
    setEditAssignedSMIds(initialSMIds);
    setEditAssignedSMId(station.assignedSMId || '');
    setEditAssignedTIId(station.assignedTiId || '');

    try {
      const divRes = await getDivisionsList();
      if (divRes.success) {
        setDivisions(divRes.data);
      }

      const smRes = await getWorkforceList({ role: 'SM', limit: 100 });
      const ssRes = await getWorkforceList({ role: 'SS', limit: 100 });
      let sms = [];
      if (smRes.success && smRes.data.users) {
        sms = [...smRes.data.users];
      }
      if (ssRes.success && ssRes.data.users) {
        sms = [...sms, ...ssRes.data.users];
      }
      setStationMasters(sms);

      if (['AOM', 'SUPER_ADMIN'].includes(user?.role)) {
        const tiRes = await getWorkforceList({ role: 'TI', limit: 100 });
        if (tiRes.success && tiRes.data.users) {
          setTrafficInspectors(tiRes.data.users);
        }
      }
    } catch (err) {
      console.error("Failed to load options for editing station:", err);
      setModalError("Failed to load division or employee list.");
    }
  };

  const handleUpdateStation = async (e) => {
    e.preventDefault();
    if (!editStationName.trim() || !editStationCode.trim()) {
      setModalError("Station Name and Code are required.");
      return;
    }
    if (user?.role !== 'TI' && !editDivisionId) {
      setModalError("Please select a Division.");
      return;
    }

    setModalSubmitting(true);
    setModalError(null);

    try {
      const payload = {
        stationName: editStationName.trim(),
        stationCode: editStationCode.trim().toUpperCase(),
        divisionId: editDivisionId || undefined,
        assignedSMIds: editAssignedSMIds,
        assignedSMId: editAssignedSMIds[0] || undefined,
        assignedTIId: editAssignedTIId || undefined
      };

      const res = await updateStation(editingStation.stationId, payload);
      if (res.success) {
        setIsEditModalOpen(false);
        loadStations(filters);
      } else {
        setModalError(res.message || "Failed to update station.");
      }
    } catch (err) {
      console.error(err);
      setModalError(err.response?.data?.message || err.message || "An error occurred.");
    } finally {
      setModalSubmitting(false);
    }
  };

  const loadStations = async (currentFilters = {}) => {
    setLoading(true);
    setError(null);
    try {
      const res = await getScopedStations(currentFilters);
      if (res.success) {
        setStations(res.data);
      } else {
        setError(res.message || 'Failed to load station list.');
      }
    } catch (err) {
      console.error(err);
      setError(err.response?.data?.message || err.message || 'An error occurred while loading stations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStations();
  }, []);

  const handleFilterChange = (name, value) => {
    const nextFilters = { ...filters, [name]: value };
    setFilters(nextFilters);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setCurrentPage(1);
    loadStations(filters);
  };

  const handleResetFilters = () => {
    const cleared = { stationName: '', stationCode: '', assignedTI: '' };
    setFilters(cleared);
    setCurrentPage(1);
    loadStations(cleared);
  };

  // Render compliance badge
  const renderComplianceValue = (val) => {
    const num = Number(val || 0);
    let className = 'low-compliance';
    if (num >= 80) className = 'high-compliance';
    else if (num >= 50) className = 'medium-compliance';

    return (
      <span className={`compliance-text ${className}`}>
        {num}%
      </span>
    );
  };

  const totalRecords = stations.length;
  const totalPages = Math.ceil(totalRecords / itemsPerPage);
  const paginatedStations = stations.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <DashboardLayout>
      <div className="station-intelligence-container">

        {/* Hero Header Banner */}
        <div className="station-intelligence-banner">
          <div className="station-intelligence-info">
            <h1 className="station-intelligence-title">Station Intelligence Registry</h1>
            <span className="station-intelligence-subtitle">
              Monitor operational visibility, safety compliance, and workforce readiness across all stations.
            </span>
          </div>
          <div style={{
            backgroundColor: 'rgba(255, 255, 255, 0.1)',
            padding: '12px',
            borderRadius: '12px',
            color: '#FFFFFF'
          }}>
            <Building size={24} />
          </div>
        </div>

        {/* Search Filters form */}
        <form onSubmit={handleSearchSubmit} className="unified-filters-bar">
          <div className="filter-input-block">
            <span className="filter-input-label">Station Name</span>
            <input
              type="text"
              placeholder="Search station name..."
              className="filter-text-input"
              value={filters.stationName}
              onChange={(e) => handleFilterChange('stationName', e.target.value)}
            />
          </div>

          <div className="filter-input-block">
            <span className="filter-input-label">Station Code</span>
            <input
              type="text"
              placeholder="Search station code..."
              className="filter-text-input"
              value={filters.stationCode}
              onChange={(e) => handleFilterChange('stationCode', e.target.value)}
            />
          </div>

          <div className="filter-input-block">
            <span className="filter-input-label">Assigned TI</span>
            <input
              type="text"
              placeholder="Search inspector..."
              className="filter-text-input"
              value={filters.assignedTI}
              onChange={(e) => handleFilterChange('assignedTI', e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: '8px', alignSelf: 'flex-end', height: '40px' }}>
            <button type="submit" className="btn-open-intel" style={{ height: '40px', gap: '4px' }}>
              <Search size={16} /> Search
            </button>
            <button type="button" className="reset-filters-btn" onClick={handleResetFilters}>
              Reset
            </button>
          </div>
        </form>

        {/* Stations Table */}
        {loading ? (
          <div style={{ padding: '48px', display: 'flex', justifyContent: 'center' }}>
            <LoadingState message="Scanning station metrics and safety data..." />
          </div>
        ) : error ? (
          <ErrorState title="Error Loading Stations" message={error} />
        ) : (
          <div className="staff-table-card">
            <div className="staff-table-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <h3 className="staff-table-title">Operational Stations Roll</h3>
                <span className="staff-table-badge">Active Stations: {stations.length}</span>
              </div>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                {/* Download Stations List Excel */}
                <button
                  type="button"
                  disabled={excelDownloading}
                  title="Download station list as Excel"
                  onClick={() => downloadStationsExcel(
                    stations,
                    `Stations_List_${new Date().toISOString().split('T')[0]}.xlsx`
                  )}
                  style={{
                    padding: '8px 14px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#16A34A',
                    backgroundColor: '#F0FDF4',
                    border: '1.5px solid #86EFAC',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.2s'
                  }}
                  onMouseOver={(e) => { e.currentTarget.style.backgroundColor = '#DCFCE7'; e.currentTarget.style.borderColor = '#4ADE80'; }}
                  onMouseOut={(e) => { e.currentTarget.style.backgroundColor = '#F0FDF4'; e.currentTarget.style.borderColor = '#86EFAC'; }}
                >
                  <Download size={14} /> Download Stations (Excel)
                </button>

                {/* Download Station-wise Employees Excel */}
                <button
                  type="button"
                  disabled={excelDownloading}
                  title="Download all employees grouped by station as Excel"
                  onClick={() =>
                    downloadAllStationsEmployeesExcel(
                      stations,
                      getWorkforceList,
                      setExcelDownloading
                    )
                  }
                  style={{
                    padding: '8px 14px',
                    fontSize: '13px',
                    fontWeight: 600,
                    color: '#0369A1',
                    backgroundColor: '#F0F9FF',
                    border: '1.5px solid #7DD3FC',
                    borderRadius: '8px',
                    cursor: excelDownloading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.2s',
                    opacity: excelDownloading ? 0.65 : 1
                  }}
                  onMouseOver={(e) => { if (!excelDownloading) { e.currentTarget.style.backgroundColor = '#E0F2FE'; e.currentTarget.style.borderColor = '#38BDF8'; } }}
                  onMouseOut={(e) => { e.currentTarget.style.backgroundColor = '#F0F9FF'; e.currentTarget.style.borderColor = '#7DD3FC'; }}
                >
                  <Layers size={14} /> {excelDownloading ? 'Downloading...' : 'Station-wise Employees (Excel)'}
                </button>

                {/* Add New Station */}
                {user?.role !== 'TI' && (
                  <button
                    type="button"
                    className="btn-open-intel"
                    style={{ backgroundColor: '#2B5CE6', color: '#FFFFFF', gap: '6px' }}
                    onClick={openCreateModal}
                  >
                    <PlusCircle size={16} /> Add New Station
                  </button>
                )}
              </div>
            </div>

            <div className="staff-table-wrapper">
              <table className="staff-table">
                <thead>
                  <tr>
                    <th>Station Name</th>
                    <th>Station Code</th>
                    <th>Assigned TI</th>
                    <th>Total Staff</th>
                    <th>Safety Compliance %</th>
                    <th>Pending Assessments</th>
                    <th className="text-right" style={{ minWidth: '200px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedStations.map((row) => (
                    <tr key={row.stationId} className="hover-row">
                      <td style={{ fontWeight: 700, color: '#0B2341' }}>
                        {row.stationName}
                      </td>
                      <td style={{ fontWeight: 600, fontFamily: 'monospace', color: '#475569' }}>
                        {row.stationCode}
                      </td>
                      <td>
                        {row.assignedTI ? (
                          <span style={{ fontWeight: 500, color: '#1E293B' }}>{row.assignedTI}</span>
                        ) : (
                          <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>Unassigned</span>
                        )}
                      </td>
                      <td style={{ fontWeight: 600, color: '#0F172A' }}>
                        {row.totalStaff || 0}
                      </td>
                      <td>
                        {renderComplianceValue(row.safetyCompliance)}
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {row.pendingAssessments > 0 ? (
                          <span style={{ color: '#D97706' }}>{row.pendingAssessments} Pending</span>
                        ) : (
                          <span style={{ color: '#94A3B8' }}>0 Pending</span>
                        )}
                      </td>
                      <td className="text-right" style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center', whiteSpace: 'nowrap' }}>
                        {user?.role !== 'TI' && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '6px 12px',
                              fontSize: '12px',
                              fontWeight: 600,
                              borderRadius: '6px',
                              backgroundColor: '#F59E0B',
                              color: '#FFFFFF',
                              border: 'none',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              lineHeight: '1.2',
                              transition: 'all 0.15s ease'
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#D97706'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#F59E0B'; }}
                            title="Edit Station Details"
                          >
                            <Edit3 size={13} />
                            <span>Edit</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/stations/${row.stationId}`)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '6px 12px',
                            fontSize: '12px',
                            fontWeight: 600,
                            borderRadius: '6px',
                            backgroundColor: '#2563EB',
                            color: '#FFFFFF',
                            border: 'none',
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                            lineHeight: '1.2',
                            transition: 'all 0.15s ease'
                          }}
                          onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#1D4ED8'; }}
                          onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = '#2563EB'; }}
                          title="View Station Details & Intelligence"
                        >
                          <Eye size={13} />
                          <span>View Detail</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                  {paginatedStations.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', color: '#94A3B8', padding: '48px', fontSize: '14px', fontWeight: 500 }}>
                        No stations match the search filters or are within your authorized scoping.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="pagination-responsive-bar" style={{
                borderRadius: '0 0 12px 12px',
                borderTop: '1px solid #E2E8F0'
              }}>
                <span className="pagination-info-text">
                  Showing <strong style={{ color: '#0F172A' }}>{((currentPage - 1) * itemsPerPage) + 1}</strong> to <strong style={{ color: '#0F172A' }}>{Math.min(currentPage * itemsPerPage, totalRecords)}</strong> of <strong style={{ color: '#0F172A' }}>{totalRecords}</strong> stations
                </span>
                <div className="pagination-controls-group">
                  <button
                    type="button"
                    onClick={() => setCurrentPage(currentPage - 1)}
                    disabled={currentPage === 1}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: currentPage === 1 ? '#94A3B8' : '#475569',
                      backgroundColor: currentPage === 1 ? '#F8FAFC' : '#F1F5F9',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    <ChevronLeft size={16} /> Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage(currentPage + 1)}
                    disabled={currentPage === totalPages}
                    style={{
                      padding: '6px 12px',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: currentPage === totalPages ? '#94A3B8' : '#475569',
                      backgroundColor: currentPage === totalPages ? '#F8FAFC' : '#F1F5F9',
                      border: '1px solid #E2E8F0',
                      borderRadius: '6px',
                      cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px'
                    }}
                  >
                    Next <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Create Station Modal */}
        {user?.role !== 'TI' && isModalOpen && (
          <div className="modal-overlay" onClick={() => setIsModalOpen(false)}>
            <div className="staff-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '550px', width: '90%' }}>
              <div className="staff-modal-header">
                <h3 className="staff-modal-title">Add New Operational Station</h3>
                <button className="staff-modal-close-icon-btn" onClick={() => setIsModalOpen(false)} aria-label="Close modal">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleCreateStation}>
                <div className="staff-modal-body" style={{ padding: '24px', maxHeight: '70vh', overflowY: 'auto' }}>
                  {modalError && (
                    <div style={{
                      padding: '12px 16px',
                      backgroundColor: '#FEE2E2',
                      color: '#991B1B',
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: 500,
                      marginBottom: '16px',
                      border: '1px solid #FCA5A5'
                    }}>
                      {modalError}
                    </div>
                  )}

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>STATION NAME</label>
                    <input
                      type="text"
                      className="filter-text-input"
                      style={{ width: '100%', boxSizing: 'border-box' }}
                      placeholder="e.g. Bhopal Junction"
                      value={newStationName}
                      onChange={(e) => setNewStationName(e.target.value)}
                      required
                    />
                  </div>

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>STATION CODE</label>
                    <input
                      type="text"
                      className="filter-text-input"
                      style={{ width: '100%', boxSizing: 'border-box' }}
                      placeholder="e.g. BPL"
                      value={newStationCode}
                      onChange={(e) => setNewStationCode(e.target.value)}
                      required
                    />
                  </div>

                  {user?.role !== 'TI' && (
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>DIVISION</label>
                      <select
                        className="filter-text-input"
                        style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                        value={newDivisionId}
                        onChange={(e) => setNewDivisionId(e.target.value)}
                        required
                      >
                        <option value="">Select Division</option>
                        {divisions.map(d => (
                          <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {['AOM', 'SUPER_ADMIN'].includes(user?.role) && (
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>ASSIGN TRAFFIC INSPECTOR</label>
                      <select
                        className="filter-text-input"
                        style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                        value={assignedTIId}
                        onChange={(e) => setAssignedTIId(e.target.value)}
                      >
                        <option value="">Select Traffic Inspector</option>
                        {trafficInspectors.map(ti => (
                          <option key={ti.id} value={ti.id}>{ti.full_name} ({ti.hrms_id})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Assign Station Master(s) - Supports multiple */}
                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>
                      ASSIGN STATION MASTER(S)
                    </label>
                    <select
                      className="filter-text-input"
                      style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && !assignedSMIds.includes(val)) {
                          setAssignedSMIds(prev => [...prev, val]);
                        }
                      }}
                    >
                      <option value="">Select Station Master to Add...</option>
                      {stationMasters
                        .filter(sm => !assignedSMIds.includes(sm.id))
                        .map(sm => (
                          <option key={sm.id} value={sm.id}>
                            {sm.full_name || sm.fullName} ({sm.hrms_id || sm.hrmsId}) - {sm.role}
                          </option>
                        ))}
                    </select>

                    {assignedSMIds.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                        {assignedSMIds.map(id => {
                          const smObj = stationMasters.find(s => s.id === id);
                          const name = smObj ? (smObj.full_name || smObj.fullName) : id;
                          const hrms = smObj ? (smObj.hrms_id || smObj.hrmsId) : '';
                          const role = smObj ? smObj.role : 'SM';
                          return (
                            <span
                              key={id}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '4px 10px',
                                backgroundColor: '#EFF6FF',
                                color: '#1D4ED8',
                                border: '1px solid #BFDBFE',
                                borderRadius: '6px',
                                fontSize: '12.5px',
                                fontWeight: 600
                              }}
                            >
                              <span>{name} {hrms ? `(${hrms})` : ''} <span style={{ fontSize: '11px', color: '#64748B' }}>[{role}]</span></span>
                              <button
                                type="button"
                                onClick={() => setAssignedSMIds(prev => prev.filter(x => x !== id))}
                                style={{
                                  border: 'none',
                                  background: 'none',
                                  cursor: 'pointer',
                                  color: '#64748B',
                                  padding: '0 2px',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.color = '#DC2626'}
                                onMouseLeave={(e) => e.currentTarget.style.color = '#64748B'}
                                title="Remove"
                              >
                                <X size={14} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span style={{ fontSize: '12px', color: '#94A3B8', fontStyle: 'italic', display: 'block', marginTop: '6px' }}>
                        No Station Master assigned yet. Select from the dropdown to add.
                      </span>
                    )}
                  </div>
                </div>

                <div 
                  className="staff-modal-footer" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'flex-end', 
                    alignItems: 'center', 
                    gap: '12px', 
                    padding: '16px 24px',
                    borderTop: '1px solid #E2E8F0',
                    backgroundColor: '#FFFFFF',
                    borderBottomLeftRadius: '16px',
                    borderBottomRightRadius: '16px'
                  }}
                >
                  <button 
                    type="button" 
                    onClick={() => setIsModalOpen(false)} 
                    style={{ 
                      padding: '9px 18px', 
                      borderRadius: '8px', 
                      backgroundColor: '#F8FAFC', 
                      border: '1px solid #CBD5E1', 
                      color: '#475569', 
                      fontWeight: 600, 
                      fontSize: '13.5px',
                      cursor: 'pointer',
                      margin: 0,
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#F1F5F9'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#F8FAFC'}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={modalSubmitting}
                    style={{ 
                      padding: '9px 22px', 
                      borderRadius: '8px', 
                      backgroundColor: '#2563EB', 
                      border: 'none', 
                      color: '#FFFFFF', 
                      fontWeight: 600, 
                      fontSize: '13.5px',
                      cursor: modalSubmitting ? 'not-allowed' : 'pointer',
                      margin: 0,
                      boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => !modalSubmitting && (e.currentTarget.style.backgroundColor = '#1D4ED8')}
                    onMouseLeave={(e) => !modalSubmitting && (e.currentTarget.style.backgroundColor = '#2563EB')}
                  >
                    {modalSubmitting ? "Creating..." : "Create Station"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Edit Station Modal */}
        {user?.role !== 'TI' && isEditModalOpen && (
          <div className="modal-overlay" onClick={() => setIsEditModalOpen(false)}>
            <div className="staff-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '550px', width: '90%' }}>
              <div className="staff-modal-header">
                <h3 className="staff-modal-title">Edit Station Information</h3>
                <button className="staff-modal-close-icon-btn" onClick={() => setIsEditModalOpen(false)} aria-label="Close modal">
                  <X size={20} />
                </button>
              </div>

              <form onSubmit={handleUpdateStation}>
                <div className="staff-modal-body" style={{ padding: '24px', maxHeight: '70vh', overflowY: 'auto' }}>
                  {modalError && (
                    <div style={{
                      padding: '12px 16px',
                      backgroundColor: '#FEE2E2',
                      color: '#991B1B',
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: 500,
                      marginBottom: '16px',
                      border: '1px solid #FCA5A5'
                    }}>
                      {modalError}
                    </div>
                  )}

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>STATION NAME</label>
                    <input
                      type="text"
                      className="filter-text-input"
                      style={{ width: '100%', boxSizing: 'border-box' }}
                      placeholder="e.g. Bhopal Junction"
                      value={editStationName}
                      onChange={(e) => setEditStationName(e.target.value)}
                      required
                    />
                  </div>

                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>STATION CODE</label>
                    <input
                      type="text"
                      className="filter-text-input"
                      style={{ width: '100%', boxSizing: 'border-box' }}
                      placeholder="e.g. BPL"
                      value={editStationCode}
                      onChange={(e) => setEditStationCode(e.target.value)}
                      required
                    />
                  </div>

                  {user?.role !== 'TI' && (
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>DIVISION</label>
                      <select
                        className="filter-text-input"
                        style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                        value={editDivisionId}
                        onChange={(e) => setEditDivisionId(e.target.value)}
                        required
                      >
                        <option value="">Select Division</option>
                        {divisions.map(d => (
                          <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {['AOM', 'SUPER_ADMIN'].includes(user?.role) && (
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>ASSIGN TRAFFIC INSPECTOR</label>
                      <select
                        className="filter-text-input"
                        style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                        value={editAssignedTIId}
                        onChange={(e) => setEditAssignedTIId(e.target.value)}
                      >
                        <option value="">Select Traffic Inspector</option>
                        {trafficInspectors.map(ti => (
                          <option key={ti.id} value={ti.id}>{ti.full_name} ({ti.hrms_id})</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Assign Station Master(s) - Supports multiple */}
                  <div style={{ marginBottom: '16px' }}>
                    <label style={{ display: 'block', marginBottom: '6px', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>
                      ASSIGN STATION MASTER(S)
                    </label>
                    <select
                      className="filter-text-input"
                      style={{ width: '100%', height: '40px', boxSizing: 'border-box' }}
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val && !editAssignedSMIds.includes(val)) {
                          setEditAssignedSMIds(prev => [...prev, val]);
                        }
                      }}
                    >
                      <option value="">Select Station Master to Add...</option>
                      {stationMasters
                        .filter(sm => !editAssignedSMIds.includes(sm.id))
                        .map(sm => (
                          <option key={sm.id} value={sm.id}>
                            {sm.full_name || sm.fullName} ({sm.hrms_id || sm.hrmsId}) - {sm.role}
                          </option>
                        ))}
                    </select>

                    {editAssignedSMIds.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                        {editAssignedSMIds.map(id => {
                          const smObj = stationMasters.find(s => s.id === id);
                          const name = smObj ? (smObj.full_name || smObj.fullName) : id;
                          const hrms = smObj ? (smObj.hrms_id || smObj.hrmsId) : '';
                          const role = smObj ? smObj.role : 'SM';
                          return (
                            <span
                              key={id}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '4px 10px',
                                backgroundColor: '#EFF6FF',
                                color: '#1D4ED8',
                                border: '1px solid #BFDBFE',
                                borderRadius: '6px',
                                fontSize: '12.5px',
                                fontWeight: 600
                              }}
                            >
                              <span>{name} {hrms ? `(${hrms})` : ''} <span style={{ fontSize: '11px', color: '#64748B' }}>[{role}]</span></span>
                              <button
                                type="button"
                                onClick={() => setEditAssignedSMIds(prev => prev.filter(x => x !== id))}
                                style={{
                                  border: 'none',
                                  background: 'none',
                                  cursor: 'pointer',
                                  color: '#64748B',
                                  padding: '0 2px',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.color = '#DC2626'}
                                onMouseLeave={(e) => e.currentTarget.style.color = '#64748B'}
                                title="Remove"
                              >
                                <X size={14} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <span style={{ fontSize: '12px', color: '#94A3B8', fontStyle: 'italic', display: 'block', marginTop: '6px' }}>
                        No Station Master assigned yet. Select from the dropdown to add.
                      </span>
                    )}
                  </div>
                </div>

                <div 
                  className="staff-modal-footer" 
                  style={{ 
                    display: 'flex', 
                    justifyContent: 'flex-end', 
                    alignItems: 'center', 
                    gap: '12px', 
                    padding: '16px 24px',
                    borderTop: '1px solid #E2E8F0',
                    backgroundColor: '#FFFFFF',
                    borderBottomLeftRadius: '16px',
                    borderBottomRightRadius: '16px'
                  }}
                >
                  <button 
                    type="button" 
                    onClick={() => setIsEditModalOpen(false)} 
                    style={{ 
                      padding: '9px 18px', 
                      borderRadius: '8px', 
                      backgroundColor: '#F8FAFC', 
                      border: '1px solid #CBD5E1', 
                      color: '#475569', 
                      fontWeight: 600, 
                      fontSize: '13.5px',
                      cursor: 'pointer',
                      margin: 0,
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#F1F5F9'}
                    onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#F8FAFC'}
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    disabled={modalSubmitting}
                    style={{ 
                      padding: '9px 22px', 
                      borderRadius: '8px', 
                      backgroundColor: '#2563EB', 
                      border: 'none', 
                      color: '#FFFFFF', 
                      fontWeight: 600, 
                      fontSize: '13.5px',
                      cursor: modalSubmitting ? 'not-allowed' : 'pointer',
                      margin: 0,
                      boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)',
                      transition: 'all 0.15s ease'
                    }}
                    onMouseEnter={(e) => !modalSubmitting && (e.currentTarget.style.backgroundColor = '#1D4ED8')}
                    onMouseLeave={(e) => !modalSubmitting && (e.currentTarget.style.backgroundColor = '#2563EB')}
                  >
                    {modalSubmitting ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      </div>
    </DashboardLayout>
  );
};

export default StationListPage;
