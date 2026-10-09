"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useGame } from '@/store/gameContext';
import {
  saveTeamsToDatabase,
  saveSingleTeamToDatabase,
  loadTeamsFromDatabase,
  saveRoundPlansToDatabase,
  isSupabaseConfigured,
  SUPABASE_SQL_SCHEMA,
} from '@/lib/supabase';
import { downloadTeamSlipsPdf } from '@/lib/pdfGenerator';
import type { ConnectedDevice } from '@/store/gameStore';

type AdminTab = 'setup' | 'planner' | 'startup' | 'live';

// ─── Auth Gate ───────────────────────────────────────────────────────────────

const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin1234';

function AuthGate() {
  const { loginAdmin } = useGame();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      username.trim().toLowerCase() === ADMIN_USERNAME.toLowerCase() &&
      password === ADMIN_PASSWORD
    ) {
      loginAdmin(username.trim(), password);
    } else {
      setError('Invalid username or password. Default demo: admin / admin1234');
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="w-12 h-12 bg-gray-900 rounded-2xl flex items-center justify-center mx-auto mb-4 shadow-sm">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V7a5 5 0 0 1 10 0v4" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Admin Sign In</h1>
          <p className="text-sm text-gray-500 mt-1">Sign in to manage teams, round planner & live rounds.</p>
        </div>
        <form onSubmit={handleSubmit} className="bg-white border border-gray-200 rounded-2xl p-6 space-y-4 shadow-sm">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-1.5">
              Username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setError('');
              }}
              placeholder="admin"
              autoFocus
              className="w-full border border-gray-200 rounded-lg px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-1.5">
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError('');
              }}
              placeholder="••••••••"
              className="w-full border border-gray-200 rounded-lg px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 focus:border-transparent transition"
            />
          </div>
          {error && (
            <div className="p-2.5 bg-red-50 border border-red-100 rounded-lg text-xs text-red-600">
              {error}
            </div>
          )}
          <button
            type="submit"
            className="w-full bg-gray-900 text-white rounded-lg px-4 py-2.5 text-sm font-semibold hover:bg-gray-800 active:scale-[0.99] transition-all cursor-pointer"
          >
            Sign In to Panel
          </button>
          <div className="pt-2 border-t border-gray-100 text-center">
            <p className="text-[11px] text-gray-400">
              Credentials: <span className="font-mono text-gray-600 font-semibold">admin</span> / <span className="font-mono text-gray-600 font-semibold">admin1234</span>
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── SQL Schema Modal ─────────────────────────────────────────────────────────

function SqlSchemaModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  if (!isOpen) return null;

  const copySql = () => {
    navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-gray-200 rounded-2xl max-w-lg w-full p-6 shadow-xl relative animate-in fade-in duration-150">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 text-xl font-bold p-1 leading-none cursor-pointer"
        >
          ×
        </button>
        <h3 className="text-base font-bold text-gray-900 mb-1">Supabase Database Tables SQL</h3>
        <p className="text-xs text-gray-500 mb-3">
          Run this script in your Supabase SQL Editor to create the separate tables for Teams and Round Planner:
        </p>
        <div className="bg-gray-900 text-gray-100 font-mono text-xs p-3.5 rounded-xl overflow-x-auto max-h-60 mb-4 select-all">
          <pre>{SUPABASE_SQL_SCHEMA}</pre>
        </div>
        <div className="flex justify-end gap-2">
          <button
            onClick={copySql}
            className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-4 py-2 rounded-lg transition cursor-pointer"
          >
            {copied ? 'Copied ✓' : 'Copy SQL'}
          </button>
          <button
            onClick={onClose}
            className="border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold px-4 py-2 rounded-lg transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Connected Devices Modal ──────────────────────────────────────────────────

function ConnectedDevicesModal({
  isOpen,
  onClose,
  devices,
  onRefresh,
}: {
  isOpen: boolean;
  onClose: () => void;
  devices: ConnectedDevice[];
  onRefresh: () => void;
}) {
  const [filterRole, setFilterRole] = useState<'all' | 'participant' | 'display' | 'admin' | 'guest'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  if (!isOpen) return null;

  const totalCount = devices.length;
  const participantCount = devices.filter((d) => d.role === 'participant').length;
  const displayCount = devices.filter((d) => d.role === 'display').length;
  const adminCount = devices.filter((d) => d.role === 'admin').length;
  const guestCount = devices.filter((d) => d.role === 'guest').length;

  const filteredDevices = devices.filter((d) => {
    if (filterRole !== 'all' && d.role !== filterRole) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const matchTable = d.tableNumber !== undefined && d.tableNumber !== null && String(d.tableNumber).includes(q);
      const matchId = d.deviceId.toLowerCase().includes(q);
      const matchPage = d.page.toLowerCase().includes(q);
      const matchRole = d.role.toLowerCase().includes(q);
      return matchTable || matchId || matchPage || matchRole;
    }
    return true;
  });

  const handleCopy = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleRefreshClick = () => {
    setIsRefreshing(true);
    onRefresh();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  const formatUptime = (onlineAt: number) => {
    const diffSec = Math.max(0, Math.floor((Date.now() - onlineAt) / 1000));
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    return `${Math.floor(diffMin / 60)}h ago`;
  };

  const getRoleBadge = (role: ConnectedDevice['role'], tableNumber?: number | null) => {
    switch (role) {
      case 'participant':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-green-50 text-green-700 border border-green-200">
            <span>📱</span> Table {tableNumber ?? '?'}
          </span>
        );
      case 'display':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
            <span>📺</span> Projector Display
          </span>
        );
      case 'admin':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
            <span>💻</span> Admin Console
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-200">
            <span>🌐</span> Lobby / Visitor
          </span>
        );
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white border border-gray-200 rounded-2xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl relative flex flex-col max-h-[90vh] animate-in fade-in duration-150">
        {/* Header */}
        <div className="flex items-start justify-between pb-4 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
              </span>
              <h3 className="text-base sm:text-lg font-bold text-gray-900">Connected Hardware &amp; Devices</h3>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Live socket presence via Supabase Realtime across participant phones, projector screens, and admin laptops.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-700 text-2xl font-bold p-1 leading-none rounded-lg hover:bg-gray-100 transition cursor-pointer"
          >
            ×
          </button>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-4 pb-3">
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-center">
            <span className="block text-[10px] uppercase font-bold text-gray-400">Total Online</span>
            <span className="text-lg font-black text-gray-900">{totalCount}</span>
          </div>
          <div className="bg-green-50/60 border border-green-200 rounded-xl p-2.5 text-center">
            <span className="block text-[10px] uppercase font-bold text-green-700">Players</span>
            <span className="text-lg font-black text-green-800">{participantCount}</span>
          </div>
          <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-2.5 text-center">
            <span className="block text-[10px] uppercase font-bold text-amber-700">Displays</span>
            <span className="text-lg font-black text-amber-800">{displayCount}</span>
          </div>
          <div className="bg-purple-50/60 border border-purple-200 rounded-xl p-2.5 text-center">
            <span className="block text-[10px] uppercase font-bold text-purple-700">Admins</span>
            <span className="text-lg font-black text-purple-800">{adminCount}</span>
          </div>
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-2.5 text-center col-span-2 sm:col-span-1">
            <span className="block text-[10px] uppercase font-bold text-gray-500">Guests</span>
            <span className="text-lg font-black text-gray-700">{guestCount}</span>
          </div>
        </div>

        {/* Filters and Search Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 py-3 border-y border-gray-100">
          <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0 text-xs">
            <button
              type="button"
              onClick={() => setFilterRole('all')}
              className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer ${
                filterRole === 'all'
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              All ({totalCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('participant')}
              className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer ${
                filterRole === 'participant'
                  ? 'bg-green-700 text-white'
                  : 'bg-green-50 text-green-700 hover:bg-green-100'
              }`}
            >
              📱 Players ({participantCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('display')}
              className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer ${
                filterRole === 'display'
                  ? 'bg-amber-700 text-white'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              📺 Displays ({displayCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('admin')}
              className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer ${
                filterRole === 'admin'
                  ? 'bg-purple-700 text-white'
                  : 'bg-purple-50 text-purple-700 hover:bg-purple-100'
              }`}
            >
              💻 Admins ({adminCount})
            </button>
            <button
              type="button"
              onClick={() => setFilterRole('guest')}
              className={`px-2.5 py-1 rounded-lg font-bold transition whitespace-nowrap cursor-pointer ${
                filterRole === 'guest'
                  ? 'bg-gray-700 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              🌐 Guests ({guestCount})
            </button>
          </div>

          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search table, ID or page..."
              className="w-full sm:w-48 text-xs border border-gray-200 rounded-lg px-3 py-1.5 focus:outline-none focus:ring-1 focus:ring-gray-900 bg-gray-50/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1.5 text-gray-400 hover:text-gray-600 text-xs font-bold cursor-pointer"
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Devices Scroll Area */}
        <div className="overflow-y-auto flex-1 my-3 pr-1 space-y-2 max-h-72">
          {filteredDevices.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-xs bg-gray-50/60 rounded-xl border border-dashed border-gray-200">
              No devices found matching current filter or search criteria.
            </div>
          ) : (
            filteredDevices.map((dev) => (
              <div
                key={dev.deviceId}
                className="border border-gray-200 hover:border-gray-300 rounded-xl p-3 bg-white hover:bg-gray-50/60 transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-3">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" title="Connected &amp; Active" />
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {getRoleBadge(dev.role, dev.tableNumber)}
                      <span className="font-mono text-[11px] text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                        {dev.deviceId.length > 16 ? `${dev.deviceId.slice(0, 14)}...` : dev.deviceId}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(dev.deviceId)}
                        className="text-[10px] text-gray-400 hover:text-gray-700 cursor-pointer"
                        title="Copy full Device ID"
                      >
                        {copiedId === dev.deviceId ? 'Copied ✓' : '📋'}
                      </button>
                    </div>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Route: <span className="font-mono text-gray-600 font-medium">{dev.page || '/'}</span>
                    </p>
                  </div>
                </div>

                <div className="flex sm:flex-col items-center sm:items-end justify-between w-full sm:w-auto text-xs shrink-0">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Active
                  </span>
                  <span className="text-[10px] text-gray-400 mt-0.5">
                    {formatUptime(dev.onlineAt)}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-3 text-xs">
          <p className="text-[11px] text-gray-400 hidden sm:block">
            Sockets automatically disconnect within seconds of tab closing.
          </p>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={handleRefreshClick}
              disabled={isRefreshing}
              className="bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1"
            >
              <span>{isRefreshing ? '⟳ Refreshing...' : '⟳ Ping Sockets'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-4 py-1.5 rounded-lg transition cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── TAB 1: Game Setup (Team Setup) ──────────────────────────────────────────

function TeamSetupTab() {
  const { state, setNumTeams, updateTeamCode, regenerateAllCodes, setGeneratedTeams } = useGame();
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ loading: boolean; message: string; success?: boolean } | null>(null);
  const [loginUrl, setLoginUrl] = useState<string>(
    process.env.NEXT_PUBLIC_LOGIN_URL || ''
  );
  const [dbSavedCodes, setDbSavedCodes] = useState<Record<number, string>>({});
  const [loadingFromDb, setLoadingFromDb] = useState(false);
  const [savingTeamNumber, setSavingTeamNumber] = useState<number | null>(null);

  // 1. Fetch runtime login URL
  useEffect(() => {
    fetch('/api/config')
      .then((res) => res.json())
      .then((data) => {
        if (data?.loginUrl) {
          setLoginUrl(data.loginUrl);
        }
      })
      .catch(() => { });
  }, []);

  // 2. Fetch teams and codes from Supabase on mount
  useEffect(() => {
    let isMounted = true;
    if (!isSupabaseConfigured) return;

    loadTeamsFromDatabase().then((res) => {
      if (!isMounted) return;
      if (res.success && res.data.length > 0) {
        const codeMap: Record<number, string> = {};
        res.data.forEach((t) => {
          codeMap[t.teamNumber] = t.teamCode;
        });
        setDbSavedCodes(codeMap);

        // Sync database teams to the game store only if game is not running
        if (!state.isGameRunning && state.currentRound === 0) {
          setGeneratedTeams(
            res.data.map((t) => ({
              teamNumber: t.teamNumber,
              teamCode: t.teamCode,
              teamName: t.teamName,
              pairedWithTeam: t.pairedWithTeam,
            }))
          );
        }
      }
    });

    return () => {
      isMounted = false;
    };
  }, [setGeneratedTeams, state.isGameRunning, state.currentRound]);

  // Manual trigger when user clicks "Sync from DB"
  const handleManualSync = async () => {
    if (!isSupabaseConfigured) return;
    setLoadingFromDb(true);
    const res = await loadTeamsFromDatabase();
    if (res.success && res.data.length > 0) {
      const codeMap: Record<number, string> = {};
      res.data.forEach((t) => {
        codeMap[t.teamNumber] = t.teamCode;
      });
      setDbSavedCodes(codeMap);

      setGeneratedTeams(
        res.data.map((t) => ({
          teamNumber: t.teamNumber,
          teamCode: t.teamCode,
          teamName: t.teamName,
          pairedWithTeam: t.pairedWithTeam,
        }))
      );
      setSaveStatus({
        loading: false,
        message: `Loaded ${res.data.length} teams from Supabase database!`,
        success: true,
      });
      setTimeout(() => setSaveStatus(null), 3500);
    } else if (!res.success) {
      setSaveStatus({
        loading: false,
        message: res.message || 'Could not load from Supabase',
        success: false,
      });
      setTimeout(() => setSaveStatus(null), 3500);
    }
    setLoadingFromDb(false);
  };

  // Check which teams currently differ from the database
  const changedTeams = state.generatedTeams.filter((t) => {
    const dbCode = dbSavedCodes[t.teamNumber];
    return Boolean(dbCode && dbCode !== t.teamCode);
  });

  // Check how many groups were removed if state.numTeams was reduced
  const removedGroupsCount = Object.keys(dbSavedCodes).filter(
    (key) => Number(key) > state.numTeams
  ).length;

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadTeamSlipsPdf(state.generatedTeams, loginUrl);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
    } finally {
      setTimeout(() => setDownloadingPdf(false), 1000);
    }
  };

  // Save all teams to Supabase (and delete any removed groups)
  const handleSaveToSupabase = async () => {
    setSaveStatus({ loading: true, message: 'Saving teams to Supabase...' });
    const res = await saveTeamsToDatabase(state.generatedTeams);
    if (res.success) {
      // Re-map dbSavedCodes strictly to current active teams
      const newMap: Record<number, string> = {};
      state.generatedTeams.forEach((t) => {
        newMap[t.teamNumber] = t.teamCode.toUpperCase();
      });
      setDbSavedCodes(newMap);
    }
    setSaveStatus({
      loading: false,
      message: res.message,
      success: res.success,
    });
    setTimeout(() => {
      setSaveStatus(null);
    }, 4500);
  };

  // Save a single team's changed code to Supabase
  const handleSaveSingleTeam = async (team: { teamNumber: number; teamCode: string; teamName: string }) => {
    setSavingTeamNumber(team.teamNumber);
    const res = await saveSingleTeamToDatabase(team);
    if (res.success) {
      setDbSavedCodes((prev) => ({
        ...prev,
        [team.teamNumber]: team.teamCode.toUpperCase(),
      }));
    }
    setSavingTeamNumber(null);
    setSaveStatus({
      loading: false,
      message: res.message,
      success: res.success,
    });
    setTimeout(() => setSaveStatus(null), 3500);
  };

  // Reset a single team's code back to what is saved in DB
  const handleResetTeam = (teamNumber: number) => {
    const originalCode = dbSavedCodes[teamNumber];
    if (originalCode) {
      updateTeamCode(teamNumber, originalCode);
    }
  };

  // Reset all changed teams back to DB values
  const handleResetAllToDb = () => {
    state.generatedTeams.forEach((t) => {
      const originalCode = dbSavedCodes[t.teamNumber];
      if (originalCode && originalCode !== t.teamCode) {
        updateTeamCode(t.teamNumber, originalCode);
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* Configuration Header Card */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900">Game Setup &amp; Teams</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Set the number of teams, generate login codes, download print-ready PDF slips, and sync with Supabase.
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowSqlModal(true)}
              title="View Supabase SQL schema"
              className="bg-white border border-gray-200 hover:bg-gray-50 active:scale-95 text-gray-700 text-xs font-semibold px-3 py-2 rounded-lg flex items-center gap-1.5 transition shadow-xs cursor-pointer"
            >
              <span>📋</span>
              <span>View SQL</span>
            </button>
            <button
              type="button"
              onClick={handleManualSync}
              disabled={loadingFromDb || !isSupabaseConfigured}
              title="Fetch existing codes from Supabase"
              className="bg-white border border-gray-200 hover:bg-gray-50 active:scale-95 text-gray-700 text-xs font-semibold px-3 py-2 rounded-lg flex items-center gap-1.5 transition shadow-xs cursor-pointer disabled:opacity-40"
            >
              <span>{loadingFromDb ? '⏳' : '🔄'}</span>
              <span>{loadingFromDb ? 'Syncing...' : 'Sync from DB'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-xs font-semibold px-4 py-2 rounded-lg flex items-center gap-1.5 transition shadow-xs cursor-pointer disabled:bg-blue-400"
            >
              <span>{downloadingPdf ? '⏳' : '📥'}</span>
              <span>{downloadingPdf ? 'Generating PDF...' : 'Download Slips (PDF)'}</span>
            </button>
            <button
              onClick={handleSaveToSupabase}
              disabled={saveStatus?.loading}
              className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-3.5 py-2 rounded-lg transition shadow-xs cursor-pointer disabled:bg-gray-400"
            >
              {saveStatus?.loading ? 'Saving...' : 'Save to Supabase ☁️'}
            </button>
          </div>
        </div>

        {/* Slip Login URL Config Banner */}
        <div className="mt-3 py-2 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-700">Slip Login URL:</span>
            <code className="bg-white border border-slate-200 text-blue-700 font-mono font-medium px-2 py-0.5 rounded text-[11px]">
              {loginUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000')}
            </code>
          </div>
          <span className="text-[11px] text-slate-400">
            🔒 Managed via <span className="font-mono text-slate-600">.env</span> / Google Cloud Secret Manager
          </span>
        </div>

        {/* Save Status Banner */}
        {saveStatus && (
          <div
            className={`mt-3 p-3 rounded-xl text-xs font-medium flex items-center justify-between ${saveStatus.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
          >
            <span>{saveStatus.message}</span>
          </div>
        )}

        {/* Warning: Groups Reduced (Will be deleted from Supabase upon saving) */}
        {removedGroupsCount > 0 && (
          <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="text-base">🗑️</span>
              <span>
                <strong>{removedGroupsCount} group(s) removed:</strong> Group count was reduced from {state.numTeams + removedGroupsCount} to {state.numTeams}. Removed teams ({Object.keys(dbSavedCodes).filter(k => Number(k) > state.numTeams).map(k => '#' + k).join(', ')}) will be deleted from Supabase when saved.
              </span>
            </div>
            <button
              type="button"
              onClick={handleSaveToSupabase}
              disabled={saveStatus?.loading}
              className="bg-rose-600 hover:bg-rose-700 text-white font-semibold px-3 py-1.5 rounded-lg text-xs shadow-xs cursor-pointer shrink-0"
            >
              Save &amp; Delete Removed Groups
            </button>
          </div>
        )}

        {/* Warning: Codes Modified Banner */}
        {changedTeams.length > 0 && (
          <div className="mt-3 p-3.5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5">
              <span className="text-lg">⚠️</span>
              <div>
                <span className="font-bold">
                  {changedTeams.length} {changedTeams.length === 1 ? 'team code has' : 'team codes have'} changed:
                </span>
                <span className="ml-1 text-amber-800">
                  {changedTeams.map((t) => `Team #${t.teamNumber} (${t.teamCode})`).join(', ')} differs from database.
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSaveToSupabase}
                disabled={saveStatus?.loading}
                className="bg-amber-600 hover:bg-amber-700 active:scale-95 text-white font-semibold px-3 py-1.5 rounded-lg text-xs shadow-xs cursor-pointer"
              >
                Save Changes to DB 💾
              </button>
              <button
                type="button"
                onClick={handleResetAllToDb}
                className="bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 font-semibold px-3 py-1.5 rounded-lg text-xs transition cursor-pointer"
              >
                Reset All to DB ↺
              </button>
            </div>
          </div>
        )}

        {/* Number of Teams Adjuster */}
        <div className="pt-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-1">
              Number of Teams: <span className="text-gray-900 font-bold">{state.numTeams}</span>
            </label>
            <p className="text-xs text-gray-400">Choose between 2 to 50 participating teams.</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setNumTeams(state.numTeams - 1)}
                disabled={state.numTeams <= 2}
                className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-base font-bold disabled:opacity-30 cursor-pointer"
              >
                −
              </button>
              <span className="w-10 text-center font-bold text-sm text-gray-900">{state.numTeams}</span>
              <button
                type="button"
                onClick={() => setNumTeams(state.numTeams + 1)}
                disabled={state.numTeams >= 50}
                className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-base font-bold disabled:opacity-30 cursor-pointer"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={regenerateAllCodes}
              className="text-xs font-semibold text-gray-600 hover:text-gray-900 px-3 py-2 border border-gray-200 rounded-lg bg-gray-50 hover:bg-gray-100 transition cursor-pointer"
            >
              🎲 Regenerate All Codes
            </button>
          </div>
        </div>
      </div>

      {/* Generated Teams Grid */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-bold text-gray-900">
            Generated Teams &amp; Login Codes ({state.generatedTeams.length})
          </h3>
          <span className="text-[11px] text-gray-400">
            {isSupabaseConfigured ? '🟢 Connected to Supabase' : '🟡 Local Mode (Add Supabase env for cloud sync)'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {state.generatedTeams.map((team) => {
            const dbCode = dbSavedCodes[team.teamNumber];
            const isChanged = Boolean(dbCode && dbCode !== team.teamCode);
            const isNew = Boolean(!dbCode);

            return (
              <div
                key={team.teamNumber}
                className={`border rounded-xl p-3.5 transition ${isChanged
                  ? 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-300/60 shadow-xs'
                  : isNew
                    ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
                    : 'border-gray-200 bg-gray-50/60 hover:bg-white hover:border-gray-300'
                  }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-6 h-6 rounded-md font-bold text-xs flex items-center justify-center ${isChanged ? 'bg-amber-600 text-white' : 'bg-gray-900 text-white'
                        }`}
                    >
                      {team.teamNumber}
                    </span>
                    <span className="text-[11px] font-bold text-gray-700">{team.teamName}</span>
                  </div>

                  {isChanged ? (
                    <span className="text-[10px] bg-amber-200 text-amber-900 font-bold px-1.5 py-0.5 rounded">
                      Modified
                    </span>
                  ) : isNew ? (
                    <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-1.5 py-0.5 rounded">
                      New
                    </span>
                  ) : (
                    <span className="text-[10px] text-emerald-700 font-medium flex items-center gap-0.5">
                      ✓ DB
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold block">
                    Team Code
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      maxLength={6}
                      value={team.teamCode}
                      onChange={(e) => updateTeamCode(team.teamNumber, e.target.value)}
                      className={`w-full font-mono font-bold uppercase text-center text-sm border rounded-lg py-1 px-1 focus:outline-none focus:ring-1 ${isChanged
                        ? 'border-amber-400 bg-white text-amber-950 focus:ring-amber-500'
                        : 'border-gray-300 bg-white text-gray-900 focus:ring-gray-900'
                        }`}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateTeamCode(
                          team.teamNumber,
                          Math.random().toString(36).substring(2, 6).toUpperCase()
                        )
                      }
                      title="Regenerate single code"
                      className="px-2 py-1 bg-gray-200 hover:bg-gray-300 rounded text-xs text-gray-700 cursor-pointer"
                    >
                      🎲
                    </button>
                  </div>
                </div>

                {/* Modified Code Prompt: Save or Reset */}
                {isChanged && (
                  <div className="mt-2.5 pt-2 border-t border-amber-200/90 flex items-center justify-between text-[11px]">
                    <span className="text-amber-900 text-[10px]">
                      DB: <span className="font-mono font-bold">{dbCode}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSaveSingleTeam(team)}
                        disabled={savingTeamNumber === team.teamNumber}
                        className="px-2.5 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded text-[10px] font-semibold transition shadow-2xs cursor-pointer disabled:opacity-50"
                      >
                        {savingTeamNumber === team.teamNumber ? '...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetTeam(team.teamNumber)}
                        className="px-2.5 py-0.5 bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 rounded text-[10px] font-semibold transition cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  </div>
                )}

                {/* New Team Unsaved Prompt */}
                {isNew && (
                  <div className="mt-2.5 pt-2 border-t border-blue-200 text-[10px] text-blue-700 flex items-center justify-between">
                    <span>Unsaved</span>
                    <button
                      type="button"
                      onClick={() => handleSaveSingleTeam(team)}
                      disabled={savingTeamNumber === team.teamNumber}
                      className="px-2.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      {savingTeamNumber === team.teamNumber ? '...' : 'Save'}
                    </button>
                  </div>
                )}

              </div>
            );
          })}
        </div>
      </div>

      {/* SQL Schema Modal */}
      <SqlSchemaModal isOpen={showSqlModal} onClose={() => setShowSqlModal(false)} />
    </div>
  );
}

// ─── TAB 2: Round Planner ────────────────────────────────────────────────────

function EyeIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}

function RoundPlannerTab() {
  const { state, setNumRounds, updateRoundPlanItem } = useGame();
  const [saveStatus, setSaveStatus] = useState<{ loading: boolean; message: string; success?: boolean } | null>(null);
  // Default: hidden for all rounds
  const [visibleRounds, setVisibleRounds] = useState<Record<number, boolean>>({});

  const toggleRoundVisibility = (roundNumber: number) => {
    setVisibleRounds((prev) => ({
      ...prev,
      [roundNumber]: !prev[roundNumber],
    }));
  };

  const allRevealed = state.roundPlans.length > 0 && state.roundPlans.every((r) => !!visibleRounds[r.roundNumber]);

  const toggleAllVisibility = () => {
    if (allRevealed) {
      setVisibleRounds({});
    } else {
      const next: Record<number, boolean> = {};
      state.roundPlans.forEach((r) => {
        next[r.roundNumber] = true;
      });
      setVisibleRounds(next);
    }
  };

  const handleSaveToSupabase = async () => {
    setSaveStatus({ loading: true, message: 'Saving round plans to Supabase table "round_plans"...' });
    const res = await saveRoundPlansToDatabase(state.roundPlans);
    setSaveStatus({
      loading: false,
      message: res.message,
      success: res.success,
    });
    setTimeout(() => {
      setSaveStatus(null);
    }, 4500);
  };

  return (
    <div className="space-y-5">
      {/* Header Card */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900">Round Planner</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Plan secret words, clues, and number of imposters. Stored as a separate Supabase table (&quot;round_plans&quot;).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleAllVisibility}
              className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 transition shadow-xs cursor-pointer"
              title={allRevealed ? "Hide all rounds" : "Reveal all rounds"}
            >
              {allRevealed ? (
                <>
                  <EyeOffIcon className="w-3.5 h-3.5 text-gray-500" />
                  <span>Hide All</span>
                </>
              ) : (
                <>
                  <EyeIcon className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Reveal All</span>
                </>
              )}
            </button>
            <button
              onClick={handleSaveToSupabase}
              disabled={saveStatus?.loading}
              className="bg-gray-900 hover:bg-gray-800 text-white text-xs font-semibold px-4 py-2 rounded-lg transition shadow-xs cursor-pointer disabled:bg-gray-400"
            >
              {saveStatus?.loading ? 'Saving...' : 'Save Rounds to Supabase ☁️'}
            </button>
          </div>
        </div>

        {/* Save Status Notification */}
        {saveStatus && (
          <div
            className={`mt-3 p-3 rounded-xl text-xs font-medium ${saveStatus.success
              ? 'bg-green-50 text-green-800 border border-green-200'
              : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
          >
            {saveStatus.message}
          </div>
        )}

        {/* Number of Rounds Adjuster */}
        <div className="pt-4 flex items-center justify-between flex-wrap gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-gray-600 mb-1">
              Number of Rounds: <span className="text-gray-900 font-bold">{state.totalRounds}</span>
            </label>
            <p className="text-xs text-gray-400">Total planned game rounds (1 to 10 rounds).</p>
          </div>
          <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => setNumRounds(state.totalRounds - 1)}
              disabled={state.totalRounds <= 1}
              className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-base font-bold disabled:opacity-30 cursor-pointer"
            >
              −
            </button>
            <span className="w-10 text-center font-bold text-sm text-gray-900">{state.totalRounds}</span>
            <button
              type="button"
              onClick={() => setNumRounds(state.totalRounds + 1)}
              disabled={state.totalRounds >= 10}
              className="w-9 h-9 flex items-center justify-center text-gray-600 hover:bg-gray-50 text-base font-bold disabled:opacity-30 cursor-pointer"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {/* Rounds List */}
      <div className="space-y-3">
        {state.roundPlans.map((roundItem, idx) => {
          const isVisible = !!visibleRounds[roundItem.roundNumber];

          return (
            <div
              key={roundItem.roundNumber}
              className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-gray-100">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-gray-900 text-white font-bold text-xs flex items-center justify-center">
                    R{roundItem.roundNumber}
                  </span>
                  <span className="font-bold text-sm text-gray-900">Round {roundItem.roundNumber}</span>
                  {!isVisible && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                      🔒 Hidden
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  {/* Imposters Count */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-gray-500 font-medium">Imposters:</span>
                    <div className="flex items-center border border-gray-200 rounded-lg overflow-hidden bg-white">
                      <button
                        type="button"
                        onClick={() => updateRoundPlanItem(idx, { numImposters: Math.max(1, roundItem.numImposters - 1) })}
                        disabled={!isVisible || roundItem.numImposters <= 1}
                        className="w-7 h-7 flex items-center justify-center text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-30 cursor-pointer"
                        title={!isVisible ? "Reveal round to adjust imposter count" : "Decrease imposters"}
                      >
                        −
                      </button>
                      <span className="w-7 text-center font-bold text-xs text-gray-900 font-mono select-none">
                        {isVisible ? roundItem.numImposters : '••'}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateRoundPlanItem(idx, { numImposters: Math.min(3, roundItem.numImposters + 1) })}
                        disabled={!isVisible || roundItem.numImposters >= 3}
                        className="w-7 h-7 flex items-center justify-center text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-30 cursor-pointer"
                        title={!isVisible ? "Reveal round to adjust imposter count" : "Increase imposters"}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Eye Toggle Button */}
                  <button
                    type="button"
                    onClick={() => toggleRoundVisibility(roundItem.roundNumber)}
                    className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition cursor-pointer ${
                      isVisible
                        ? 'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200'
                        : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                    }`}
                    title={isVisible ? "Hide secret word, hint and imposter number" : "Show secret word, hint and imposter number"}
                  >
                    {isVisible ? (
                      <>
                        <EyeOffIcon className="w-3.5 h-3.5 text-gray-600" />
                        <span>Hide</span>
                      </>
                    ) : (
                      <>
                        <EyeIcon className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Show</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-gray-600">
                      Secret Word (for Hunters)
                    </label>
                    {!isVisible && (
                      <span className="text-[10px] text-gray-400 font-mono">Hidden</span>
                    )}
                  </div>
                  <input
                    type={isVisible ? "text" : "password"}
                    value={roundItem.word}
                    onChange={(e) => updateRoundPlanItem(idx, { word: e.target.value.toUpperCase() })}
                    placeholder={isVisible ? "e.g. MICROCONTROLLER" : "••••••••••••"}
                    className="w-full font-mono uppercase font-bold text-sm border border-gray-200 text-gray-800 rounded-lg px-3 py-2 bg-gray-50/50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-gray-600">
                      Imposter Hint (only imposter receives this)
                    </label>
                    {!isVisible && (
                      <span className="text-[10px] text-gray-400 font-mono">Hidden</span>
                    )}
                  </div>
                  <input
                    type={isVisible ? "text" : "password"}
                    value={roundItem.hint}
                    onChange={(e) => updateRoundPlanItem(idx, { hint: e.target.value })}
                    placeholder={isVisible ? "e.g. It controls small things intelligently" : "••••••••••••"}
                    className="w-full text-sm border text-gray-800 border-gray-200 rounded-lg px-3 py-2 bg-gray-50/50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-gray-900"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

    </div>
  );
}

// ─── TAB 3: Game Startup & Live Monitoring ───────────────────────────────────

function GameStartupTab({ onGameStarted }: { onGameStarted: () => void }) {
  const { state, simulateParticipantJoin, clearParticipants, removeParticipant, startGameWithActiveTeams, connectedDevices, requestSync } = useGame();
  const [errorMsg, setErrorMsg] = useState('');
  const [showDevicesModal, setShowDevicesModal] = useState(false);

  // Map participant presence to teamNumber
  const loggedInTeamNumbers = new Set(state.participants.map((p) => p.teamNumber));
  const activeTeamsCount = loggedInTeamNumbers.size;
  const totalTeamsCount = state.generatedTeams.length;
  const inactiveTeamsCount = totalTeamsCount - activeTeamsCount;

  const handleStartGame = () => {
    const res = startGameWithActiveTeams();
    if (!res.success) {
      setErrorMsg(res.message);
      return;
    }
    setErrorMsg('');
    onGameStarted();
  };

  return (
    <div className="space-y-5">
      {/* Overview Banner */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
          <div>
            <h2 className="text-base font-bold text-gray-900">Game Startup &amp; Player Check-In</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Monitor teams logging in live. Teams without logged-in members will be eliminated when you start.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={requestSync}
              className="text-xs text-gray-700 hover:text-black px-3 py-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 font-medium transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
              title="Force sync state and participants across cloud and tabs"
            >
              <span>🔄</span> Sync Cloud
            </button>
            {state.participants.length > 0 && (
              <button
                type="button"
                onClick={clearParticipants}
                className="text-xs text-red-600 hover:text-red-700 px-3 py-2 rounded-lg border border-red-200 hover:bg-red-50 font-medium transition cursor-pointer"
              >
                Clear Logged In
              </button>
            )}
            <button
              type="button"
              onClick={handleStartGame}
              className="bg-amber-400 hover:bg-amber-300 text-gray-950 font-extrabold text-xs uppercase tracking-wider px-5 py-2.5 rounded-xl transition shadow-sm active:scale-95 cursor-pointer flex items-center gap-2"
            >
              <span>🚀</span> Start Game (Round 1)
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 font-semibold">
            {errorMsg}
          </div>
        )}

        {/* Live Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4">
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Logged-In Players</p>
            <p className="text-2xl font-black text-gray-900 mt-1">{state.participants.length}</p>
            <p className="text-[11px] text-green-600 font-semibold">Live connected</p>
          </div>
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Qualified Active Teams</p>
            <p className="text-2xl font-black text-green-700 mt-1">{activeTeamsCount}</p>
            <p className="text-[11px] text-gray-500">Will advance to Round 1</p>
          </div>
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Unclaimed / Eliminated</p>
            <p className="text-2xl font-black text-amber-600 mt-1">{inactiveTeamsCount}</p>
            <p className="text-[11px] text-gray-500">Will be ignored on start</p>
          </div>
        </div>

        {/* Notice rule box */}
        <div className="mt-4 p-3 bg-blue-50/70 border border-blue-200/80 rounded-xl text-xs text-blue-900 flex items-start gap-2">
          <span className="text-base leading-none">ℹ️</span>
          <p>
            <strong>Elimination Rule:</strong> Any team with 0 logged-in participants will be ignored and eliminated.
            The game will begin with only the teams that have logged in.
          </p>
        </div>
      </div>

      {/* Connected Devices & Hardware Telemetry Widget */}
      <div className="bg-gradient-to-r from-emerald-50/70 via-teal-50/40 to-cyan-50/50 border border-emerald-200/90 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-3 border-b border-emerald-100">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <div>
              <h3 className="text-sm font-bold text-emerald-950">Live Connected Hardware &amp; Devices ({connectedDevices.length})</h3>
              <p className="text-[11px] text-emerald-800/80">
                Real-time socket presence across phones, projector displays, and consoles.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDevicesModal(true)}
            className="text-xs font-bold text-emerald-900 bg-white hover:bg-emerald-50 border border-emerald-300 px-3 py-1.5 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span>Inspect All Devices ({connectedDevices.length})</span>
            <span>↗</span>
          </button>
        </div>

        {/* Telemetry Breakdown */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white/90 border border-emerald-100 rounded-xl p-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase text-emerald-700">Total Sockets</span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            </div>
            <p className="text-xl font-black text-emerald-950 mt-1">{connectedDevices.length}</p>
            <p className="text-[10px] text-emerald-700 font-medium">Physical devices</p>
          </div>
          <div className="bg-white/90 border border-emerald-100 rounded-xl p-3 shadow-2xs">
            <span className="text-[10px] font-bold uppercase text-gray-500">Player Phones</span>
            <p className="text-xl font-black text-gray-900 mt-1">
              {connectedDevices.filter((d) => d.role === 'participant').length}
            </p>
            <p className="text-[10px] text-gray-500 font-medium">At checked-in tables</p>
          </div>
          <div className="bg-white/90 border border-emerald-100 rounded-xl p-3 shadow-2xs">
            <span className="text-[10px] font-bold uppercase text-gray-500">Projector Displays</span>
            <p className="text-xl font-black text-gray-900 mt-1">
              {connectedDevices.filter((d) => d.role === 'display').length}
            </p>
            <p className="text-[10px] text-gray-500 font-medium">Hall display screens</p>
          </div>
          <div className="bg-white/90 border border-emerald-100 rounded-xl p-3 shadow-2xs">
            <span className="text-[10px] font-bold uppercase text-gray-500">Admin Panels</span>
            <p className="text-xl font-black text-gray-900 mt-1">
              {connectedDevices.filter((d) => d.role === 'admin').length}
            </p>
            <p className="text-[10px] text-gray-500 font-medium">Host control consoles</p>
          </div>
        </div>

        {/* Active Tables Presence Pills */}
        <div className="pt-1 flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-emerald-900 mr-1">Active Table Devices:</span>
          {Array.from(new Set(connectedDevices.filter((d) => d.role === 'participant' && d.tableNumber).map((d) => d.tableNumber!)))
            .sort((a, b) => a - b)
            .map((tableNum) => {
              const devCount = connectedDevices.filter((d) => d.role === 'participant' && d.tableNumber === tableNum).length;
              return (
                <span
                  key={tableNum}
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white text-emerald-900 border border-emerald-200 shadow-2xs"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Table {tableNum} ({devCount} {devCount === 1 ? 'device' : 'devices'})
                </span>
              );
            })}
          {connectedDevices.filter((d) => d.role === 'participant').length === 0 && (
            <span className="text-[11px] text-emerald-800/70 italic">
              No participant devices detected yet. Sockets update live as participants open their phones.
            </span>
          )}
        </div>
      </div>

      {/* Teams Live Status Cards */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <h3 className="text-sm font-bold text-gray-900 mb-3">Live Team Status</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {state.generatedTeams.map((team) => {
            const teamParticipants = state.participants.filter((p) => p.teamNumber === team.teamNumber);
            const isLogged = teamParticipants.length > 0;

            return (
              <div
                key={team.teamNumber}
                className={`border rounded-xl p-4 transition ${isLogged
                  ? 'border-green-300 bg-green-50/40 shadow-xs'
                  : 'border-gray-200 bg-gray-50/50 opacity-80'
                  }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-7 h-7 rounded-lg text-white font-bold text-xs flex items-center justify-center ${isLogged ? 'bg-green-600 shadow-2xs' : 'bg-gray-400'
                        }`}
                    >
                      {team.teamNumber}
                    </span>
                    <div>
                      <p className="font-bold text-xs text-gray-900">{team.teamName}</p>
                      <p className="text-[10px] font-mono text-gray-400">Code: {team.teamCode}</p>
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${isLogged ? 'bg-green-100 text-green-700 border border-green-200' : 'bg-gray-200 text-gray-600'
                      }`}
                  >
                    {isLogged && <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />}
                    {isLogged ? `${teamParticipants.length} Joined` : 'Empty'}
                  </span>
                </div>

                {/* Visual list of who has logged in for this table */}
                {isLogged ? (
                  <div className="my-2.5 pt-2 border-t border-green-200/70 space-y-1.5">
                    <div className="flex items-center justify-between text-[10px] font-bold text-green-900 uppercase tracking-wider">
                      <span>Logged-in Members ({teamParticipants.length}):</span>
                      <span className="text-[9px] text-green-700 font-mono">Table #{team.teamNumber}</span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {teamParticipants.map((p, pIdx) => {
                        const timeStr = p.joinedAt ? new Date(p.joinedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Joined';
                        return (
                          <div
                            key={p.id || pIdx}
                            className="flex items-center justify-between bg-white border border-green-200/90 rounded-lg px-2.5 py-1.5 text-xs shadow-2xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-5 h-5 rounded-full bg-emerald-600 text-white font-black text-[10px] flex items-center justify-center shrink-0 shadow-2xs">
                                {pIdx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="font-extrabold text-gray-900 text-xs truncate">
                                  {p.playerName || `Member ${pIdx + 1}`}
                                </p>
                                <div className="flex items-center gap-1.5 text-[9px] text-gray-500 font-mono">
                                  <span>📱 {p.deviceId ? p.deviceId.slice(0, 11) + '...' : 'Device'}</span>
                                  <span>•</span>
                                  <span>{timeStr}</span>
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeParticipant(p.id)}
                              className="text-gray-400 hover:text-red-600 p-1 rounded hover:bg-red-50 transition cursor-pointer shrink-0 ml-1"
                              title={`Remove ${p.playerName} from Table ${team.teamNumber}`}
                            >
                              ✕
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="my-2.5 pt-2 border-t border-gray-100 flex items-center gap-1.5 text-[11px] text-gray-400 italic">
                    <span className="w-1.5 h-1.5 rounded-full bg-gray-300"></span>
                    <span>No members logged in yet</span>
                  </div>
                )}

                <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
                  <span className={`text-[11px] font-medium ${isLogged ? 'text-green-700 font-bold' : 'text-amber-600'}`}>
                    {isLogged ? '✓ Qualified for Round 1' : '⚠️ Will be eliminated'}
                  </span>
                  <button
                    type="button"
                    onClick={() => simulateParticipantJoin(team.teamNumber)}
                    className="text-[10px] font-semibold text-gray-600 hover:text-black bg-white border border-gray-200 px-2 py-0.5 rounded hover:bg-gray-50 cursor-pointer"
                  >
                    + Sim Login
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Connected Devices Detail Modal */}
      {showDevicesModal && (
        <ConnectedDevicesModal
          isOpen={showDevicesModal}
          onClose={() => setShowDevicesModal(false)}
          devices={connectedDevices}
          onRefresh={requestSync}
        />
      )}
    </div>
  );
}

// ─── TAB 4: Live Status & Game Control ───────────────────────────────────────

function LiveStatusTab({ onResetGame }: { onResetGame: () => void }) {
  const {
    state,
    openVotingPhase,
    setCurrentCollection,
    advanceToNextCollection,
    revealRoundResults,
    advanceToNextRound,
    revealWinnerAndFinish,
    connectedDevices,
  } = useGame();

  const [wordVisible, setWordVisible] = useState(false);
  const [confirmNextRound, setConfirmNextRound] = useState(false);
  const [confirmRevealWinner, setConfirmRevealWinner] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const currentRound = state.rounds[state.currentRound - 1];
  const isVotingPhase = state.phase === 'voting';
  const isRevealPhase = state.phase === 'reveal';
  const isFinished = state.phase === 'finished';

  const loggedInTeamNumbers = useMemo(
    () => new Set(state.participants.map((p) => p.teamNumber)),
    [state.participants]
  );

  const activeTeams = useMemo(() => {
    if ((state.isGameRunning || state.currentRound > 0) && loggedInTeamNumbers.size > 0) {
      return state.teams.filter((t) => loggedInTeamNumbers.has(t.id));
    }
    return state.teams;
  }, [state.isGameRunning, state.currentRound, state.teams, loggedInTeamNumbers]);

  return (
    <div className="space-y-5">
      {/* Top Banner: Round & Secret Word / Hint Header */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-gray-900 text-white font-bold text-sm flex items-center justify-center">
              R{state.currentRound}
            </span>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Live Round {state.currentRound} of {state.totalRounds}
              </h2>
              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                  Phase: {state.phase}
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {connectedDevices.length} Online ({connectedDevices.filter((d) => d.role === 'participant').length} Players)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWordVisible((v) => !v)}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 text-gray-700 transition cursor-pointer"
            >
              {wordVisible ? '🙈 Hide Secret Word' : '👁️ Show Secret Word'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition cursor-pointer"
            >
              Reset Game
            </button>
          </div>
        </div>

        {/* Word and Hint Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-4">
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Secret Word (Hunters)</p>
            <p className="font-mono text-xl font-bold text-gray-900 mt-1">
              {wordVisible ? currentRound?.word : '••••••••••••'}
            </p>
          </div>
          <div className="bg-orange-50 border border-orange-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-orange-400 tracking-wider">Imposter Hint</p>
            <p className="text-sm font-semibold text-orange-950 mt-1 italic">
              {wordVisible ? `“${currentRound?.hint}”` : '••••••••••••'}
            </p>
          </div>
          <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5">
            <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">Imposter Count</p>
            <p className="text-xl font-bold text-gray-900 mt-1">
              {currentRound?.imposterTeamIds.length ?? 1} Imposter Team
            </p>
          </div>
        </div>
      </div>

      {/* WORD GATHERING / MULTI-COLLECTION MODERATOR CONTROLS */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-purple-700 bg-purple-100 px-2.5 py-0.5 rounded-full">
                Word Collection Process
              </span>
              <span className="text-[11px] font-medium text-gray-500">
                Max 3 words per clue
              </span>
            </div>
            <h3 className="text-base font-extrabold text-gray-900 mt-1">
              Active Moderation: <span className="text-purple-700">Collection {state.currentCollection}</span> of 3
            </h3>
            <p className="text-xs text-gray-400">
              Each round has 3 word-gathering loops. Select a collection below or advance to the next loop when ready.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {state.currentCollection < 3 ? (
              <button
                type="button"
                onClick={() => advanceToNextCollection()}
                className="bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs px-4 py-2 rounded-xl transition shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <span>Advance to Collection {state.currentCollection + 1}</span>
                <span>→</span>
              </button>
            ) : (
              <span className="text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 px-3 py-1.5 rounded-lg">
                ✓ Collection 3 (Final Loop)
              </span>
            )}
          </div>
        </div>

        {/* Collection Selector Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[1, 2, 3].map((colNum) => {
            const isActive = state.currentCollection === colNum;
            const subsForCol = state.submissions.filter(
              (s) => s.roundNumber === state.currentRound && s.collectionNumber === colNum
            );
            const isComplete = activeTeams.length > 0 && subsForCol.length >= activeTeams.length;

            return (
              <button
                key={colNum}
                type="button"
                onClick={() => setCurrentCollection(colNum)}
                className={`p-3.5 rounded-xl border text-left transition flex items-center justify-between cursor-pointer ${
                  isActive
                    ? 'border-purple-600 bg-purple-50/80 shadow-xs ring-2 ring-purple-600/20'
                    : 'border-gray-200 hover:border-gray-300 bg-gray-50/60 hover:bg-gray-100/60'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`w-8 h-8 rounded-lg text-xs font-black flex items-center justify-center ${
                      isActive ? 'bg-purple-600 text-white shadow-xs' : 'bg-gray-200 text-gray-700'
                    }`}
                  >
                    {colNum}
                  </span>
                  <div>
                    <p className={`text-xs font-bold ${isActive ? 'text-purple-950 font-black' : 'text-gray-800'}`}>
                      Collection {colNum}
                    </p>
                    <p className="text-[10px] text-gray-500 font-mono">
                      {subsForCol.length} / {activeTeams.length} submitted
                    </p>
                  </div>
                </div>

                <div>
                  {isActive ? (
                    <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-200 text-purple-800">
                      Active
                    </span>
                  ) : isComplete ? (
                    <span className="text-[10px] font-bold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">
                      ✓ Done
                    </span>
                  ) : subsForCol.length > 0 ? (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                      {subsForCol.length} subs
                    </span>
                  ) : (
                    <span className="text-[10px] text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">
                      Pending
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>


      {/* TEAM CLUE SUBMISSIONS ACROSS COLLECTIONS (NO IMPOSTER REVEALED HERE!) */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-bold text-gray-900">Team Clue Submissions (Collections 1 – 3)</h3>
            <p className="text-xs text-gray-400">
              Live updates of teams and their respective clues (up to 3 words) with timestamps. Imposters remain strictly hidden here.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold bg-purple-100 text-purple-800 px-3 py-1 rounded-full">
              Collection {state.currentCollection}: {
                state.submissions.filter(
                  (s) => s.roundNumber === state.currentRound && s.collectionNumber === state.currentCollection
                ).length
              } / {activeTeams.length} submitted
            </span>
          </div>
        </div>

        {activeTeams.length === 0 ? (
          <p className="text-xs text-gray-400 italic py-4">No active teams.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Team Number</th>
                  <th className={`py-2.5 px-3 ${state.currentCollection === 1 ? 'bg-purple-50 text-purple-900 font-bold' : ''}`}>
                    Collection 1
                  </th>
                  <th className={`py-2.5 px-3 ${state.currentCollection === 2 ? 'bg-purple-50 text-purple-900 font-bold' : ''}`}>
                    Collection 2
                  </th>
                  <th className={`py-2.5 px-3 ${state.currentCollection === 3 ? 'bg-purple-50 text-purple-900 font-bold' : ''}`}>
                    Collection 3
                  </th>
                  <th className="py-2.5 px-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {activeTeams.map((team) => {
                  const sub1 = state.submissions.find(
                    (s) => s.teamNumber === team.id && s.roundNumber === state.currentRound && s.collectionNumber === 1
                  );
                  const sub2 = state.submissions.find(
                    (s) => s.teamNumber === team.id && s.roundNumber === state.currentRound && s.collectionNumber === 2
                  );
                  const sub3 = state.submissions.find(
                    (s) => s.teamNumber === team.id && s.roundNumber === state.currentRound && s.collectionNumber === 3
                  );

                  const activeSub =
                    state.currentCollection === 1 ? sub1 : state.currentCollection === 2 ? sub2 : sub3;

                  return (
                    <tr key={team.id} className="hover:bg-gray-50/50">
                      <td className="py-3 px-3 font-bold text-gray-900 whitespace-nowrap">
                        <span className="w-6 h-6 inline-flex items-center justify-center bg-gray-900 text-white rounded-md text-[11px] mr-2">
                          {team.id}
                        </span>
                        {team.name}
                      </td>

                      {/* Collection 1 Clue */}
                      <td className={`py-3 px-3 ${state.currentCollection === 1 ? 'bg-purple-50/40' : ''}`}>
                        {sub1 ? (
                          <div>
                            <span className="font-mono font-bold text-gray-900 block">{sub1.answer}</span>
                            <span className="text-[10px] font-mono text-gray-400">{sub1.timeFormatted}</span>
                          </div>
                        ) : (
                          <span className="text-gray-300 font-normal italic">—</span>
                        )}
                      </td>

                      {/* Collection 2 Clue */}
                      <td className={`py-3 px-3 ${state.currentCollection === 2 ? 'bg-purple-50/40' : ''}`}>
                        {sub2 ? (
                          <div>
                            <span className="font-mono font-bold text-gray-900 block">{sub2.answer}</span>
                            <span className="text-[10px] font-mono text-gray-400">{sub2.timeFormatted}</span>
                          </div>
                        ) : (
                          <span className="text-gray-300 font-normal italic">—</span>
                        )}
                      </td>

                      {/* Collection 3 Clue */}
                      <td className={`py-3 px-3 ${state.currentCollection === 3 ? 'bg-purple-50/40' : ''}`}>
                        {sub3 ? (
                          <div>
                            <span className="font-mono font-bold text-gray-900 block">{sub3.answer}</span>
                            <span className="text-[10px] font-mono text-gray-400">{sub3.timeFormatted}</span>
                          </div>
                        ) : (
                          <span className="text-gray-300 font-normal italic">—</span>
                        )}
                      </td>

                      {/* Active Status */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {activeSub ? (
                          <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded-full font-bold text-[10px]">
                            ✓ Submitted
                          </span>
                        ) : (
                          <span className="bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full font-medium text-[10px]">
                            ⏳ Pending
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* DECISION: OPEN VOTING PANEL (Placed below collection input table) */}
      {!isVotingPhase && !isFinished && (
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-blue-700 bg-blue-100 px-2.5 py-0.5 rounded-full">
                Voting Decision
              </span>
              <span className="text-[11px] text-blue-800 font-medium">
                Round {state.currentRound}
              </span>
            </div>
            <h3 className="text-base font-extrabold text-blue-950 mt-1">Open Voting Panel for Participants</h3>
            <p className="text-xs text-blue-700 mt-0.5">
              Ready to find the imposter? Click below to open the voting panel on all participant screens.
            </p>
          </div>
          <button
            type="button"
            onClick={openVotingPhase}
            className="bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-sm uppercase tracking-wider px-6 py-3 rounded-xl transition shadow-md cursor-pointer shrink-0"
          >
            🗳️ Open Voting Panel →
          </button>
        </div>
      )}

      {isVotingPhase && (
        <div className="bg-green-50 border border-green-200 rounded-2xl p-5 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-green-100 text-green-700 text-xl flex items-center justify-center font-bold">
              🗳️
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-green-950">Voting Panel is Currently Open</h3>
              <p className="text-xs text-green-700">
                All participant devices are now in the voting phase. Votes are updating live.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row items-end sm:items-center gap-3">
            <span className="text-xs font-bold bg-green-200 text-green-900 px-3.5 py-1.5 rounded-full whitespace-nowrap">
              {activeTeams.filter((t) => t.votedFor !== null && t.votedFor !== undefined).length} / {activeTeams.length} tables voted
            </span>
            <button
              type="button"
              onClick={revealRoundResults}
              className="bg-purple-600 hover:bg-purple-700 active:scale-95 text-white font-black text-xs uppercase tracking-wider px-5 py-2.5 rounded-xl transition shadow-md cursor-pointer whitespace-nowrap flex items-center gap-2"
            >
              <span>🕵️ Reveal Round {state.currentRound} Imposter &amp; Scores →</span>
            </button>
          </div>
        </div>
      )}

      {/* ROUND REVEAL SUMMARY CARD (Shown when in reveal phase) */}
      {isRevealPhase && currentRound && (
        <div className="bg-gradient-to-r from-purple-50 via-amber-50/50 to-blue-50 border-2 border-purple-300 rounded-2xl p-6 shadow-sm space-y-5 animate-in fade-in duration-300">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-purple-200/60 pb-4">
            <div className="flex items-center gap-3">
              <span className="w-12 h-12 rounded-xl bg-purple-600 text-white text-2xl flex items-center justify-center shadow-xs">
                🕵️
              </span>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider bg-purple-200 text-purple-900 px-2.5 py-0.5 rounded-full">
                  Round {state.currentRound} Reveal
                </span>
                <h3 className="text-xl font-black text-gray-900 mt-1">
                  {currentRound.winner === 'hunters'
                    ? '🎉 Hunters Caught the Imposter!'
                    : '🤫 The Imposter Escaped Undetected!'}
                </h3>
              </div>
            </div>

            {/* High score spotlight after this round */}
            <div className="bg-white/80 border border-purple-200 rounded-xl px-4 py-2 text-right shadow-xs">
              <p className="text-[10px] font-mono uppercase text-gray-500 font-bold">Round {state.currentRound} High Score</p>
              <p className="text-lg font-black text-purple-900">
                {currentRound.highestScoreAfterRound ?? 0} pts
                {currentRound.topTeamIdsAfterRound && currentRound.topTeamIdsAfterRound.length > 0 && (
                  <span className="text-xs font-semibold text-purple-600 ml-1.5">
                    (Table {currentRound.topTeamIdsAfterRound.join(', ')})
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Imposter, Word, Hint & Winner Breakdown Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Imposter Identity */}
            <div className="bg-white border border-red-200 rounded-xl p-4 shadow-xs">
              <p className="text-[10px] font-mono uppercase font-bold text-red-600 tracking-wider">Imposter Table</p>
              <p className="text-2xl font-black text-red-600 mt-1">
                Table {currentRound.imposterTeamId}
              </p>
              <p className="text-xs text-gray-500 mt-1">
                {currentRound.winner === 'imposters' ? 'Surviving Bonus: +3 points' : 'Eliminated by Hunters'}
              </p>
            </div>

            {/* Secret Word & Hint */}
            <div className="bg-white border border-blue-200 rounded-xl p-4 shadow-xs">
              <p className="text-[10px] font-mono uppercase font-bold text-blue-600 tracking-wider">Secret Word &amp; Hint</p>
              <p className="font-mono text-xl font-black text-blue-900 mt-1">
                {currentRound.word}
              </p>
              <p className="text-xs text-gray-500 italic mt-1">
                &quot;{currentRound.hint}&quot;
              </p>
            </div>

            {/* First Correct Hunter Vote */}
            <div className="bg-white border border-amber-200 rounded-xl p-4 shadow-xs">
              <p className="text-[10px] font-mono uppercase font-bold text-amber-700 tracking-wider">Fastest Correct Hunter</p>
              {currentRound.firstCorrectTeamId ? (
                <>
                  <p className="text-2xl font-black text-amber-700 mt-1">
                    Table {currentRound.firstCorrectTeamId}
                  </p>
                  <p className="text-xs text-gray-500 mt-1">
                    ⚡ First to vote correctly (+2 pts bonus)
                  </p>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold text-gray-400 mt-1">None</p>
                  <p className="text-xs text-gray-400 mt-1">No hunter correctly identified the imposter</p>
                </>
              )}
            </div>
          </div>

          {/* Points Awarded This Round */}
          {currentRound.roundScoresAwarded && Object.keys(currentRound.roundScoresAwarded).length > 0 && (
            <div className="bg-white/80 border border-purple-100 rounded-xl p-3.5 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-gray-700 mr-2">Points Awarded:</span>
              {Object.entries(currentRound.roundScoresAwarded).map(([tId, pts]) => (
                <span
                  key={tId}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-black bg-purple-100 text-purple-900 border border-purple-200"
                >
                  Table {tId}: <span className="text-emerald-700">+{pts} pts</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ALL COMPLETED ROUNDS SUMMARY TABLE (PER-ROUND BREAKDOWN BEFORE FINAL REVEAL) */}
      {state.rounds.some((r) => r.isRevealed) && (
        <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Per-Round Summary: Imposter, Winner &amp; High Score</h3>
              <p className="text-xs text-gray-400">
                Full breakdown of secret words, imposters, outcomes, and tournament high scores per round.
              </p>
            </div>
            <span className="text-xs font-mono font-bold bg-purple-100 text-purple-800 px-3 py-1 rounded-full">
              {state.rounds.filter((r) => r.isRevealed).length} of {state.totalRounds} Rounds Played
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-200 text-gray-400 uppercase text-[10px] tracking-wider">
                  <th className="py-2.5 px-3">Round</th>
                  <th className="py-2.5 px-3">Word &amp; Hint</th>
                  <th className="py-2.5 px-3">Imposter Table</th>
                  <th className="py-2.5 px-3">Round Winner</th>
                  <th className="py-2.5 px-3">Fastest Hunter</th>
                  <th className="py-2.5 px-3 text-right">Round High Score</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {state.rounds
                  .filter((r) => r.isRevealed)
                  .map((r) => (
                    <tr key={r.number} className="hover:bg-gray-50/60">
                      <td className="py-2.5 px-3 font-black text-gray-900">
                        Round {r.number}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-mono font-bold text-purple-800 bg-purple-50 px-2 py-0.5 rounded">
                          {r.word}
                        </span>
                        <span className="block text-[11px] text-gray-400 italic mt-0.5">&quot;{r.hint}&quot;</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-bold text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-full inline-flex items-center gap-1">
                          🕵️ Table {r.imposterTeamId}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {r.winner === 'hunters' ? (
                          <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded">
                            🎯 Caught by Hunters
                          </span>
                        ) : (
                          <span className="text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded">
                            🤫 Imposter Survived (+3 pts)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {r.firstCorrectTeamId ? (
                          <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded">
                            ⚡ Table {r.firstCorrectTeamId}
                          </span>
                        ) : (
                          <span className="text-gray-400 italic">None</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <span className="font-mono font-black text-purple-700 bg-purple-50 px-2.5 py-1 rounded-lg">
                          {r.highestScoreAfterRound ?? 0} pts
                          {r.topTeamIdsAfterRound && r.topTeamIdsAfterRound.length > 0 && (
                            <span className="text-[10px] text-gray-500 font-normal ml-1">
                              (T{r.topTeamIdsAfterRound.join(', ')})
                            </span>
                          )}
                        </span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ADVANCING CONTROLS: Next Round / Reveal Winner (WITH CONFIRMATION) */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 shadow-xs space-y-4">
        <h3 className="text-sm font-bold text-gray-900">Advance Game State</h3>
        <p className="text-xs text-gray-400">
          After reviewing round results and imposter reveals, advance to the next round or reveal the final winners.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          {/* Action 1: Go to Next Round */}
          <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/50 flex flex-col justify-between">
            <div>
              <p className="font-bold text-sm text-gray-900">Proceed to Next Round</p>
              <p className="text-xs text-gray-500 mt-1">
                Advance to Round {state.currentRound + 1} using pre-configured word &amp; new imposter.
              </p>
            </div>
            <div className="pt-4">
              {confirmNextRound ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmNextRound(false);
                      advanceToNextRound();
                    }}
                    className="flex-1 bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold py-2 rounded-lg cursor-pointer"
                  >
                    Confirm Round {state.currentRound + 1}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmNextRound(false)}
                    className="border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmRevealWinner(false);
                    setConfirmNextRound(true);
                  }}
                  disabled={state.currentRound >= state.totalRounds}
                  className="w-full bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold py-2.5 rounded-lg transition disabled:bg-gray-200 disabled:text-gray-400 cursor-pointer"
                >
                  Go to Next Round ({state.currentRound + 1}) →
                </button>
              )}
            </div>
          </div>

          {/* Action 2: Reveal the Winner */}
          <div className="border border-amber-200 rounded-xl p-4 bg-amber-50/40 flex flex-col justify-between">
            <div>
              <p className="font-bold text-sm text-amber-950">Reveal Final Winner &amp; End Game</p>
              <p className="text-xs text-amber-700 mt-1">
                End the tournament, reveal the final overall leaderboard, and unlock the prize spin wheel.
              </p>
            </div>
            <div className="pt-4">
              {confirmRevealWinner ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRevealWinner(false);
                      revealWinnerAndFinish();
                    }}
                    className="flex-1 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold py-2 rounded-lg cursor-pointer"
                  >
                    Confirm Final Winner 🏆
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRevealWinner(false)}
                    className="border border-amber-200 bg-white hover:bg-amber-50 text-amber-900 text-xs font-semibold px-3 py-2 rounded-lg cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmNextRound(false);
                    setConfirmRevealWinner(true);
                  }}
                  className="w-full bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold py-2.5 rounded-lg transition cursor-pointer shadow-xs"
                >
                  Reveal Final Winner 🏆
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* FINAL WINNER DATASHEET (Shown when game is finished) */}
      {isFinished && (
        <div className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-xs animate-in fade-in duration-200">
          <div className="px-5 py-4 border-b border-gray-100 bg-amber-50">
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 bg-amber-400 rounded-xl flex items-center justify-center text-xl shadow-xs">
                🏆
              </span>
              <div>
                <p className="text-base font-bold text-gray-900">Final Tournament Results &amp; Winner</p>
                <p className="text-xs text-amber-800">
                  Game completed. Tabs 1 to 3 are now unlocked again.
                </p>
              </div>
            </div>
          </div>

          <div className="p-5 divide-y divide-gray-100">
            {activeTeams
              .slice()
              .sort((a, b) => b.score - a.score)
              .map((t, idx) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="w-6 text-center font-bold text-gray-400 text-xs">{idx + 1}</span>
                    <span className="font-bold text-sm text-gray-900">{t.name}</span>
                    {t.isImposter && (
                      <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.2 rounded font-bold">
                        Imposter
                      </span>
                    )}
                  </div>
                  <span className="font-black text-base text-gray-900">{t.score} pts</span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* CONFIRM RESET GAME MODAL (PRESERVES TEAM SETUP & PLANNER DATA) */}
      {confirmResetOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-gray-200 rounded-2xl max-w-sm w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-gray-900">Reset Game Progress?</h3>
            <p className="text-xs text-gray-500 leading-relaxed">
              This will reset the current game progress, scores, and active rounds.
              <br />
              <strong className="text-gray-800">Your Team Setup (codes) and Round Planner data will NOT be reset.</strong>
            </p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="flex-1 py-2 rounded-lg border border-gray-200 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmResetOpen(false);
                  onResetGame();
                }}
                className="flex-1 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main Admin Page ─────────────────────────────────────────────────────────

export default function AdminPage() {
  const router = useRouter();
  const { state, resetGameProgress, connectedDevices, requestSync } = useGame();
  const [activeTab, setActiveTab] = useState<AdminTab>(state.isGameRunning ? 'live' : 'setup');
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);

  // Auto-switch to Live tab if game is running
  useEffect(() => {
    if (state.isGameRunning) {
      setActiveTab('live');
    }
  }, [state.isGameRunning]);

  if (!state.isAdminLoggedIn) {
    return <AuthGate />;
  }

  // If game is active, lock Tabs 1-3!
  const isLocked = state.isGameRunning;

  const handleTabClick = (tabId: AdminTab) => {
    if (isLocked && tabId !== 'live') {
      return; // Locked out!
    }
    setActiveTab(tabId);
  };

  const handleGameStartupCompleted = () => {
    setActiveTab('live');
  };

  const handleGameReset = () => {
    resetGameProgress();
    setActiveTab('setup');
  };

  const tabs: { id: AdminTab; label: string; locked: boolean; badge?: string }[] = [
    { id: 'setup', label: '1. Team Setup', locked: isLocked },
    { id: 'planner', label: '2. Round Planner', locked: isLocked },
    { id: 'startup', label: '3. Game Startup', locked: isLocked, badge: state.participants.length > 0 ? `${state.participants.length} players` : undefined },
    { id: 'live', label: '4. Live Status & Controls', locked: false, badge: state.isGameRunning ? 'LIVE' : undefined },
  ];

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      {/* Top Navbar */}
      <div className="bg-white border-b border-gray-200 px-5 py-3.5 flex items-center gap-4 sticky top-0 z-40">
        <button
          type="button"
          onClick={() => router.push('/')}
          className="text-xs font-medium text-gray-500 hover:text-gray-900 transition flex items-center gap-1 cursor-pointer"
        >
          ← Home
        </button>
        <div className="w-px h-4 bg-gray-200" />
        <h1 className="text-sm font-bold text-gray-900">Admin Control Center</h1>

        {/* Live Status indicator */}
        {state.isGameRunning && (
          <span className="flex items-center gap-1.5 bg-red-100 text-red-700 text-[10px] font-black uppercase px-2 py-0.5 rounded-full animate-pulse">
            <span className="w-1.5 h-1.5 rounded-full bg-red-600" /> Game In Progress
          </span>
        )}

        {/* Connected Devices Live Indicator */}
        <button
          type="button"
          onClick={() => setDevicesModalOpen(true)}
          className="flex items-center gap-1.5 sm:gap-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold px-2.5 sm:px-3 py-1 rounded-full transition shadow-xs cursor-pointer group"
          title="Click to view all live connected devices"
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>
          <span className="font-bold">{connectedDevices.length} Online</span>
          <span className="text-[9px] bg-emerald-200/80 text-emerald-950 font-bold px-1.5 py-0.2 rounded group-hover:bg-emerald-300 transition hidden sm:inline">
            Devices ↗
          </span>
        </button>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => window.open('/display', '_blank')}
            className="text-xs font-bold text-amber-700 hover:text-amber-900 transition flex items-center gap-1 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-200 shadow-xs cursor-pointer"
          >
            <span>📺 Projector Display ↗</span>
          </button>
          <button
            type="button"
            onClick={() => window.open('/participants', '_blank')}
            className="text-xs font-medium text-gray-500 hover:text-gray-900 transition hidden sm:inline cursor-pointer"
          >
            Player Screen ↗
          </button>
          <div className="w-px h-4 bg-gray-200 hidden sm:block" />
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-green-500" />
            <span className="text-xs font-medium text-gray-600">{state.admin?.username || 'admin'}</span>
          </div>
        </div>
      </div>

      {/* 4 Tabs Bar (Locks 1-3 when game is running!) */}
      <div className="bg-white border-b border-gray-200 px-4 sm:px-6 flex overflow-x-auto">
        {tabs.map((tab) => {
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleTabClick(tab.id)}
              disabled={tab.locked}
              className={`px-4 py-3.5 text-xs font-bold border-b-2 whitespace-nowrap transition-colors flex items-center gap-1.5 ${isCurrent
                ? 'border-gray-900 text-gray-900'
                : tab.locked
                  ? 'border-transparent text-gray-300 cursor-not-allowed'
                  : 'border-transparent text-gray-400 hover:text-gray-700 cursor-pointer'
                }`}
            >
              {tab.locked && <span>🔒</span>}
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold ${tab.id === 'live' ? 'bg-red-500 text-white' : 'bg-green-100 text-green-800'
                    }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Container */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'setup' && <TeamSetupTab />}
        {activeTab === 'planner' && <RoundPlannerTab />}
        {activeTab === 'startup' && <GameStartupTab onGameStarted={handleGameStartupCompleted} />}
        {activeTab === 'live' && <LiveStatusTab onResetGame={handleGameReset} />}
      </div>

      {/* Connected Devices Detail Modal */}
      {devicesModalOpen && (
        <ConnectedDevicesModal
          isOpen={devicesModalOpen}
          onClose={() => setDevicesModalOpen(false)}
          devices={connectedDevices}
          onRefresh={requestSync}
        />
      )}
    </div>
  );
}
