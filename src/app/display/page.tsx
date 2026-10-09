"use client";

import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useGame } from "@/store/gameContext";
import type { Team } from "@/store/gameStore";

// Vibrant wheel colors
const WHEEL_COLORS = [
    "#f59e0b", // Amber
    "#3b82f6", // Blue
    "#10b981", // Emerald
    "#8b5cf6", // Purple
    "#ec4899", // Pink
    "#06b6d4", // Cyan
    "#f97316", // Orange
    "#14b8a6", // Teal
    "#ef4444", // Red
    "#84cc16", // Lime
    "#6366f1", // Indigo
    "#eab308", // Yellow
];

// Audio synthesizers for tick & victory fanfare using Web Audio API
function playWheelTick(audioCtx: AudioContext | null) {
    if (!audioCtx) return;
    try {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(600, audioCtx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(200, audioCtx.currentTime + 0.04);
        gain.gain.setValueAtTime(0.15, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.04);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.04);
    } catch {
        // ignore audio block
    }
}

function playVictoryFanfare(audioCtx: AudioContext | null) {
    if (!audioCtx) return;
    try {
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            const start = audioCtx.currentTime + idx * 0.12;
            osc.type = "triangle";
            osc.frequency.setValueAtTime(freq, start);
            gain.gain.setValueAtTime(0.2, start);
            gain.gain.exponentialRampToValueAtTime(0.001, start + 0.4);
            osc.connect(gain);
            gain.connect(audioCtx.destination);
            osc.start(start);
            osc.stop(start + 0.45);
        });
    } catch {
        // ignore
    }
}

export default function DisplayPage() {
    const { state, requestSync } = useGame();
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [selectedCollectionTab, setSelectedCollectionTab] = useState<number | "all">("all");
    const [cluesViewMode, setCluesViewMode] = useState<"cards" | "table">("cards");
    const [loginUrl, setLoginUrl] = useState<string>("https://imposter.keyblocks.org");

    useEffect(() => {
        fetch("/api/config")
            .then((r) => r.json())
            .then((d) => {
                if (d?.loginUrl) setLoginUrl(d.loginUrl);
            })
            .catch(() => {});
    }, []);

    // Request state sync on mount and periodically in case of Wi-Fi blips in the hall
    useEffect(() => {
        requestSync();
        const interval = setInterval(requestSync, 10000);
        return () => clearInterval(interval);
    }, [requestSync]);

    // Spin Wheel state
    const [showWheelModal, setShowWheelModal] = useState(false);
    const [wheelTeams, setWheelTeams] = useState<Team[]>([]);
    const [isSpinning, setIsSpinning] = useState(false);
    const [wheelWinner, setWheelWinner] = useState<Team | null>(null);

    // Audio Context Ref
    const audioCtxRef = useRef<AudioContext | null>(null);

    const getAudioContext = useCallback(() => {
        if (!audioCtxRef.current && typeof window !== "undefined") {
            const AudioContextClass =
                window.AudioContext ||
                (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (AudioContextClass) {
                audioCtxRef.current = new AudioContextClass();
            }
        }
        if (audioCtxRef.current && audioCtxRef.current.state === "suspended") {
            audioCtxRef.current.resume();
        }
        return audioCtxRef.current;
    }, []);

    // Sync selected collection tab with active collection only if a single collection was manually picked
    useEffect(() => {
        if (state.currentCollection && selectedCollectionTab !== "all") {
            setSelectedCollectionTab(state.currentCollection);
        }
    }, [state.currentCollection, selectedCollectionTab]);

    // Fullscreen toggle
    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().catch(() => { });
            setIsFullscreen(true);
        } else {
            if (document.exitFullscreen) {
                document.exitFullscreen().catch(() => { });
            }
            setIsFullscreen(false);
        }
    };

    useEffect(() => {
        const handleFsChange = () => {
            setIsFullscreen(Boolean(document.fullscreenElement));
        };
        document.addEventListener("fullscreenchange", handleFsChange);
        return () => document.removeEventListener("fullscreenchange", handleFsChange);
    }, []);

    const loggedInTeamNumbers = useMemo(
        () => new Set(state.participants.map((p) => p.teamNumber)),
        [state.participants]
    );

    const activeTeams = useMemo(() => {
        if (state.qualifiedTeamIds && state.qualifiedTeamIds.length > 0) {
            const qSet = new Set(state.qualifiedTeamIds);
            return state.teams.filter((t) => qSet.has(t.id));
        }
        if ((state.isGameRunning || state.currentRound > 0) && loggedInTeamNumbers.size > 0) {
            return state.teams.filter((t) => loggedInTeamNumbers.has(t.id));
        }
        return state.teams;
    }, [state.isGameRunning, state.currentRound, state.teams, state.qualifiedTeamIds, loggedInTeamNumbers]);

    // Compute leaderboard and tie detection
    const sortedLeaderboard = useMemo(() => {
        return [...activeTeams].sort((a, b) => b.score - a.score);
    }, [activeTeams]);

    const topScore = sortedLeaderboard[0]?.score ?? 0;
    const tiedTopTeams = useMemo(() => {
        if (sortedLeaderboard.length === 0 || topScore === 0) return [];
        return sortedLeaderboard.filter((t) => t.score === topScore);
    }, [sortedLeaderboard, topScore]);

    const hasScoreTie = tiedTopTeams.length > 1;

    // Active round data
    const currentRound = state.rounds[state.currentRound - 1];

    // Open wheel with tied teams (or all teams if no score yet)
    const openSpinWheel = (teamsToSpin?: Team[]) => {
        const teams = teamsToSpin && teamsToSpin.length > 1
            ? teamsToSpin
            : hasScoreTie
                ? tiedTopTeams
                : activeTeams.length > 1
                    ? activeTeams
                    : activeTeams;
        setWheelTeams(teams);
        setWheelWinner(null);
        setShowWheelModal(true);
    };

    // Canvas-based wheel drawing & physics
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const currentRotationRef = useRef(0);
    const animFrameRef = useRef<number | null>(null);
    const lastTickSectorRef = useRef<number>(-1);

    const drawWheel = useCallback((rotationAngle: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const width = canvas.width;
        const height = canvas.height;
        const centerX = width / 2;
        const centerY = height / 2;
        const radius = Math.min(centerX, centerY) - 16;
        const numSlices = wheelTeams.length;
        if (numSlices === 0) return;

        const sliceAngle = (2 * Math.PI) / numSlices;

        ctx.clearRect(0, 0, width, height);

        // Draw outer glow ring
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, radius + 8, 0, 2 * Math.PI);
        ctx.fillStyle = "#1e293b";
        ctx.shadowColor = "#f59e0b";
        ctx.shadowBlur = 18;
        ctx.fill();
        ctx.restore();

        // Draw slices
        for (let i = 0; i < numSlices; i++) {
            const angle = rotationAngle + i * sliceAngle;
            ctx.beginPath();
            ctx.moveTo(centerX, centerY);
            ctx.arc(centerX, centerY, radius, angle, angle + sliceAngle);
            ctx.closePath();
            ctx.fillStyle = WHEEL_COLORS[i % WHEEL_COLORS.length];
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = "#ffffff40";
            ctx.stroke();

            // Draw label
            ctx.save();
            ctx.translate(centerX, centerY);
            ctx.rotate(angle + sliceAngle / 2);
            ctx.textAlign = "right";
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 15px sans-serif";
            ctx.shadowColor = "#000000";
            ctx.shadowBlur = 4;
            const team = wheelTeams[i];
            const labelText = `Table ${team?.id ?? i + 1}`;
            ctx.fillText(labelText, radius - 20, 5);
            ctx.restore();
        }

        // Draw center hub
        ctx.save();
        ctx.beginPath();
        ctx.arc(centerX, centerY, 32, 0, 2 * Math.PI);
        ctx.fillStyle = "#0f172a";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#f59e0b";
        ctx.stroke();

        ctx.fillStyle = "#f59e0b";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("IEEE", centerX, centerY);
        ctx.restore();

        // Draw top pointer (fixed at top pointing down)
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(centerX, 2);
        ctx.lineTo(centerX - 14, 28);
        ctx.lineTo(centerX + 14, 28);
        ctx.closePath();
        ctx.fillStyle = "#ef4444";
        ctx.shadowColor = "#000000";
        ctx.shadowBlur = 6;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#ffffff";
        ctx.stroke();
        ctx.restore();
    }, [wheelTeams]);

    useEffect(() => {
        if (showWheelModal && canvasRef.current) {
            drawWheel(currentRotationRef.current);
        }
    }, [showWheelModal, drawWheel]);

    // Spin wheel execution
    const startSpin = () => {
        if (isSpinning || wheelTeams.length === 0) return;
        const ctx = getAudioContext();
        setIsSpinning(true);
        setWheelWinner(null);

        let speed = Math.random() * 0.18 + 0.35; // initial velocity
        const friction = 0.988; // gentle deceleration
        const sliceAngle = (2 * Math.PI) / wheelTeams.length;

        const animate = () => {
            currentRotationRef.current += speed;
            speed *= friction;

            // Calculate current slice under pointer (at top: 3*PI/2)
            const pointerAngle = (3 * Math.PI) / 2;
            const normalizedAngle =
                (pointerAngle - (currentRotationRef.current % (2 * Math.PI)) + 2 * Math.PI) %
                (2 * Math.PI);
            const currentSector = Math.floor(normalizedAngle / sliceAngle) % wheelTeams.length;

            // Tick sound on slice transition
            if (currentSector !== lastTickSectorRef.current) {
                lastTickSectorRef.current = currentSector;
                playWheelTick(ctx);
            }

            drawWheel(currentRotationRef.current);

            if (speed > 0.002) {
                animFrameRef.current = requestAnimationFrame(animate);
            } else {
                // Spin finished!
                setIsSpinning(false);
                const winningTeam = wheelTeams[currentSector];
                setWheelWinner(winningTeam);
                playVictoryFanfare(ctx);
            }
        };

        animFrameRef.current = requestAnimationFrame(animate);
    };

    useEffect(() => {
        return () => {
            if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        };
    }, []);

    return (
        <main className="display-panel-screen">
            <style>{`
        .display-panel-screen {
          --bg-dark: #071527;
          --bg-card: #0c1e36;
          --bg-card-border: #183359;
          --gold: #f5a800;
          --blue: #2563eb;
          --emerald: #10b981;
          --red: #ef4444;
          --purple: #8b5cf6;
          min-height: 100vh;
          background: radial-gradient(circle at 50% 0%, #0d264a 0%, #061325 70%);
          color: #f8fafc;
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          padding: 24px 32px;
          display: flex;
          flex-direction: column;
        }
        .header-glow {
          box-shadow: 0 0 24px rgba(245, 168, 0, 0.15);
        }
      `}</style>

            {/* TOP BAR: Title, Live Step Breadcrumb, Room Code & Fullscreen Toggle */}
            <header className="flex flex-col lg:flex-row items-center justify-between gap-4 pb-6 border-b border-slate-700/60">
                <div className="flex items-center gap-3">
                    <div>
                        <h1 className="text-2xl md:text-3xl font-black tracking-tight text-white mt-0.5">
                            FINDING IMPOSTER
                        </h1>
                    </div>
                </div>

                {/* STEP-BY-STEP GAME PROGRESSION BREADCRUMB */}
                <div className="flex items-center gap-1 sm:gap-2 bg-slate-900/80 p-1.5 rounded-2xl border border-slate-700/80">
                    {[
                        { key: "setup", label: "1. Table Check-In", active: state.phase === "setup" },
                        { key: "discussion", label: `2. Round ${state.currentRound || 1} Clues`, active: state.phase === "discussion" || state.phase === "round-start" },
                        { key: "voting", label: "3. Voting", active: state.phase === "voting" },
                        { key: "reveal", label: "4. Reveal & MVP", active: state.phase === "reveal" || state.phase === "finished" },
                    ].map((step, idx) => (
                        <div
                            key={idx}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${step.active
                                    ? "bg-amber-500 text-slate-950 shadow-md font-black animate-pulse"
                                    : "text-slate-400"
                                }`}
                        >
                            {step.active && <span>●</span>}
                            <span>{step.label}</span>
                        </div>
                    ))}
                </div>

                {/* Controls: Fullscreen & Navigation */}
                <div className="flex items-center gap-2">
                    {hasScoreTie && (
                        <button
                            type="button"
                            onClick={() => openSpinWheel(tiedTopTeams)}
                            className="bg-purple-600 hover:bg-purple-500 text-white text-xs font-black px-3.5 py-2 rounded-xl transition shadow-lg flex items-center gap-1.5 cursor-pointer animate-bounce"
                        >
                            <span>🎡</span>
                            <span>Tie-Breaker Wheel</span>
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-3 py-2 rounded-xl border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
                    >
                        <span>{isFullscreen ? "🗗 Exit Fullscreen" : "⛶ Fullscreen"}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            if (typeof window !== "undefined") {
                                if (!state.isGameRunning && state.currentRound === 0) {
                                    try {
                                        localStorage.removeItem("imposter_game_state_v2");
                                    } catch {}
                                }
                                requestSync();
                            }
                        }}
                        title="Sync with Host or Refresh Lobby"
                        className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
                    >
                        <span>🔄 Sync</span>
                    </button>

                    <Link
                        href="/admin"
                        className="bg-slate-800/80 hover:bg-slate-700 text-slate-300 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-700/80 transition"
                    >
                        Admin Panel ⚙
                    </Link>
                </div>
            </header>

            {/* DYNAMIC CONTENT AREA BASED ON ACTIVE STEP */}
            <div className="flex-1 mt-6">
                {/* ============================================================== */}
                {/* STEP 1: SETUP & LOBBY CHECK-IN STATUS                          */}
                {/* ============================================================== */}
                {state.phase === "setup" && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {/* Banner */}
                        <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/20 to-blue-500/10 border border-amber-500/30 rounded-3xl p-6 header-glow flex flex-col md:flex-row items-center justify-between gap-6">
                            <div className="flex-1 text-center md:text-left">
                                <span className="text-xs uppercase tracking-widest font-black text-amber-400 bg-amber-400/20 px-3 py-1 rounded-full border border-amber-400/30">
                                    Join With Your Mobile Device
                                </span>
                                <h2 className="text-3xl md:text-5xl font-black text-white mt-3 mb-2">
                                    Table Check-In Live
                                </h2>
                                <p className="text-sm md:text-base text-slate-300 max-w-xl">
                                    Scan the QR code or go to{" "}
                                    <a
                                        href={loginUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-amber-400 underline font-mono font-bold hover:text-amber-300"
                                    >
                                        {loginUrl}
                                    </a>
                                    . Enter your <strong className="text-amber-400">Table Number</strong> and the <strong className="text-amber-400">4-letter code</strong> printed on your slip.
                                </p>
                                <div className="mt-4 flex items-center justify-center md:justify-start gap-6 text-xs text-slate-400 font-mono">
                                    <span>Total Tables: <strong className="text-white text-sm">{state.numTeams}</strong></span>
                                    <span>•</span>
                                    <span>Active Participants: <strong className="text-amber-400 text-sm">{state.participants.length}</strong></span>
                                </div>
                            </div>

                            {/* QR Code Card */}
                            <div className="flex flex-col items-center justify-center bg-slate-900/90 border border-slate-700/80 p-4 rounded-2xl shadow-xl flex-shrink-0">
                                <div className="bg-white p-2 rounded-xl shadow-inner">
                                    <img
                                        src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(loginUrl)}`}
                                        alt="Scan QR Code to Join"
                                        className="w-36 h-36 md:w-40 md:h-40 object-contain rounded"
                                    />
                                </div>
                                <span className="mt-2 text-xs font-mono font-bold text-amber-400 tracking-wider">
                                    SCAN TO JOIN
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono max-w-[160px] truncate">
                                    {loginUrl}
                                </span>
                            </div>
                        </div>

                        {/* Tables Check-In Status Cards */}
                        <div>
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 px-1">
                                <div>
                                    <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                                        Registered Tables &amp; Player Attendance
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        Live attendance updates automatically as participants enter their table slip code.
                                    </p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className={`text-xs font-mono font-bold px-3 py-1 rounded-full border ${
                                        state.participants.length > 0
                                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                                            : "bg-slate-800 text-slate-400 border-slate-700"
                                    }`}>
                                        {state.teams.filter((t) => state.participants.some((p) => p.teamNumber === t.id)).length} of {state.teams.length} Tables Checked In
                                    </span>
                                </div>
                            </div>

                            {state.participants.length === 0 && (
                                <div className="mb-4 bg-slate-900/80 border border-slate-800 rounded-2xl p-4 text-center">
                                    <p className="text-sm text-slate-400">
                                        ⏳ <strong className="text-white">Lobby is open:</strong> No players have joined yet. Scan the QR code above to check in your table!
                                    </p>
                                </div>
                            )}

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                                {state.teams.map((team) => {
                                    const teamPlayers = state.participants.filter((p) => p.teamNumber === team.id);
                                    const isCheckedIn = teamPlayers.length > 0;

                                    return (
                                        <div
                                            key={team.id}
                                            className={`p-4 rounded-2xl border transition-all ${
                                                isCheckedIn
                                                    ? "bg-slate-800/90 border-emerald-500/60 shadow-lg shadow-emerald-950/30"
                                                    : "bg-slate-900/40 border-slate-800/80 opacity-60"
                                            }`}
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className={`text-xs font-mono font-bold ${isCheckedIn ? "text-emerald-300" : "text-slate-500"}`}>
                                                    Table {team.id}
                                                </span>
                                                {isCheckedIn ? (
                                                    <span className="flex h-2.5 w-2.5 relative">
                                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                                                    </span>
                                                ) : (
                                                    <span className="w-2 h-2 rounded-full bg-slate-700" />
                                                )}
                                            </div>

                                            <div className="my-2.5">
                                                {isCheckedIn ? (
                                                    <>
                                                        <div className="text-2xl font-black text-emerald-400">
                                                            {teamPlayers.length}
                                                        </div>
                                                        <p className="text-[10px] text-emerald-300 uppercase font-bold tracking-wider">
                                                            {teamPlayers.length === 1 ? "Player Ready" : "Players Ready"}
                                                        </p>
                                                    </>
                                                ) : (
                                                    <>
                                                        <div className="text-sm text-slate-500 font-medium py-1">
                                                            Empty
                                                        </div>
                                                        <p className="text-[10px] text-slate-600 font-mono">
                                                            Awaiting login
                                                        </p>
                                                    </>
                                                )}
                                            </div>

                                            <div className="pt-2 border-t border-slate-800 flex items-center justify-between">
                                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                                    isCheckedIn ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800/60 text-slate-500"
                                                }`}>
                                                    {isCheckedIn ? "✓ Ready" : "Waiting"}
                                                </span>
                                                <span className="text-[10px] font-mono text-slate-500">
                                                    {team.name}
                                                </span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* STEP 2: DISCUSSION & CLUE COLLECTION TABLE                     */}
                {/* ============================================================== */}
                {(state.phase === "discussion" || state.phase === "round-start") && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {/* Status Header */}
                        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 flex flex-col md:flex-row items-center justify-between gap-4">
                            <div>
                                <div className="flex items-center gap-2 mb-1 flex-wrap">
                                    <span className="bg-blue-600 text-white text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">
                                        Round {state.currentRound}
                                    </span>
                                    <span className="bg-purple-600 text-white text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">
                                        Collection {state.currentCollection} of 3
                                    </span>
                                    {state.timerIsRunning && (
                                        <span className="bg-amber-400 text-slate-950 font-mono text-[11px] font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 animate-pulse">
                                            <span>⏱️</span>
                                            <span>{Math.floor(state.timerRemaining / 60)}:{(state.timerRemaining % 60).toString().padStart(2, '0')}</span>
                                        </span>
                                    )}
                                </div>
                                <h2 className="text-2xl md:text-3xl font-black text-white">
                                    Live Clue Gathering
                                </h2>
                                <p className="text-xs md:text-sm text-slate-400 mt-1">
                                    Tables submit up to 3 words each collection loop. Watch clues appear live on screen!
                                </p>
                                <div className="flex items-center gap-2.5 mt-3 flex-wrap">
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-white text-slate-900 text-xs font-black shadow-sm border border-emerald-400">
                                        <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                                        {
                                            state.submissions.filter(
                                                (s) => s.roundNumber === state.currentRound && s.collectionNumber === state.currentCollection
                                            ).length
                                        } / {activeTeams.length} Submitted Col {state.currentCollection}
                                    </span>
                                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-950/80 text-slate-400 text-xs font-bold border border-slate-800">
                                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>
                                        {
                                            Math.max(
                                                0,
                                                activeTeams.length -
                                                    state.submissions.filter(
                                                        (s) => s.roundNumber === state.currentRound && s.collectionNumber === state.currentCollection
                                                    ).length
                                            )
                                        } Thinking
                                    </span>
                                </div>
                            </div>

                            {/* View Mode Toggle + Collection Tabs */}
                            <div className="flex flex-col sm:flex-row items-center gap-3">
                                {/* View Mode Toggle */}
                                <div className="flex items-center bg-slate-950/90 p-1 rounded-2xl border border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setCluesViewMode("cards")}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                            cluesViewMode === "cards"
                                                ? "bg-amber-400 text-slate-950 font-black shadow-sm"
                                                : "text-slate-400 hover:text-white"
                                        }`}
                                        title="Cards Grid View"
                                    >
                                        <span>🎴</span>
                                        <span>Cards</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCluesViewMode("table")}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                            cluesViewMode === "table"
                                                ? "bg-amber-400 text-slate-950 font-black shadow-sm"
                                                : "text-slate-400 hover:text-white"
                                        }`}
                                        title="Matrix Table View"
                                    >
                                        <span>📊</span>
                                        <span>Matrix</span>
                                    </button>
                                </div>

                                {/* Collection Filter Tabs */}
                                <div className="flex items-center gap-1 bg-slate-950/80 p-1.5 rounded-2xl border border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setSelectedCollectionTab("all")}
                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                            selectedCollectionTab === "all"
                                                ? "bg-purple-600 text-white shadow-md font-black"
                                                : "text-slate-400 hover:text-white hover:bg-slate-800"
                                        }`}
                                    >
                                        <span>🌟 All Collections</span>
                                    </button>
                                    {[1, 2, 3].map((num) => {
                                        const isCurrent = state.currentCollection === num;
                                        const isSelected = selectedCollectionTab === num;
                                        const count = state.submissions.filter(
                                            (s) => s.roundNumber === state.currentRound && s.collectionNumber === num
                                        ).length;

                                        return (
                                            <button
                                                key={num}
                                                type="button"
                                                onClick={() => setSelectedCollectionTab(num)}
                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                                                    isSelected
                                                        ? "bg-purple-600 text-white shadow-md font-black"
                                                        : "text-slate-400 hover:text-white hover:bg-slate-800"
                                                }`}
                                            >
                                                <span>Col {num}</span>
                                                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                                                    isCurrent ? "bg-amber-400 text-slate-950 font-black" : "bg-slate-800 text-slate-300"
                                                }`}>
                                                    {count}/{activeTeams.length}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>

                        {/* View Mode: Cards View */}
                        {cluesViewMode === "cards" && (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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

                                    // Check submission for active collection
                                    const activeSub =
                                        state.currentCollection === 1 ? sub1 :
                                        state.currentCollection === 2 ? sub2 : sub3;

                                    const hasActiveSubmitted = Boolean(activeSub);
                                    const totalSubmissions = (sub1 ? 1 : 0) + (sub2 ? 1 : 0) + (sub3 ? 1 : 0);

                                    return (
                                        <div
                                            key={team.id}
                                            className={`p-5 rounded-3xl border-2 transition-all duration-300 transform shadow-xl ${
                                                hasActiveSubmitted
                                                    ? "bg-white border-emerald-400 shadow-emerald-500/10 text-slate-900"
                                                    : "bg-slate-900/90 border-slate-700/80 text-white shadow-slate-950/40"
                                            }`}
                                        >
                                            {/* Card Header */}
                                            <div className={`flex items-center justify-between pb-3 mb-3 border-b ${
                                                hasActiveSubmitted ? "border-slate-200" : "border-slate-800"
                                            }`}>
                                                <div className="flex items-center gap-2.5">
                                                    <span className={`w-8 h-8 rounded-xl font-black text-sm flex items-center justify-center shadow-sm ${
                                                        hasActiveSubmitted
                                                            ? "bg-amber-400 text-slate-950"
                                                            : "bg-slate-800 text-amber-400 border border-slate-700"
                                                    }`}>
                                                        {team.id}
                                                    </span>
                                                    <div>
                                                        <span className={`font-extrabold text-base block leading-tight ${
                                                            hasActiveSubmitted ? "text-slate-900" : "text-white"
                                                        }`}>
                                                            {team.name}
                                                        </span>
                                                        <span className="text-[10px] font-mono text-slate-500">
                                                            Table #{team.id}
                                                        </span>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-full ${
                                                        hasActiveSubmitted
                                                            ? "bg-purple-100 text-purple-800"
                                                            : "bg-slate-800 text-purple-300 border border-slate-700"
                                                    }`}>
                                                        {totalSubmissions}/3 Clues
                                                    </span>
                                                    <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border flex items-center gap-1 ${
                                                        hasActiveSubmitted
                                                            ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                                                            : "bg-amber-500/20 text-amber-400 border-amber-500/30 animate-pulse"
                                                    }`}>
                                                        {hasActiveSubmitted ? `✓ Col ${state.currentCollection}` : "⏳ Thinking"}
                                                    </span>
                                                </div>
                                            </div>

                                            {/* 3 Dedicated Collection Slots (ALL ALWAYS VISIBLE!) */}
                                            <div className="space-y-2.5">
                                                {/* Collection 1 Slot */}
                                                <div className={`p-3 rounded-2xl border transition-all ${
                                                    sub1
                                                        ? hasActiveSubmitted
                                                            ? "bg-purple-50/90 border-purple-200 text-slate-900 shadow-sm"
                                                            : "bg-purple-950/60 border-purple-700/70 text-purple-100 shadow-sm"
                                                        : state.currentCollection === 1
                                                            ? hasActiveSubmitted
                                                                ? "bg-amber-50 border-amber-300 border-dashed animate-pulse text-amber-900"
                                                                : "bg-amber-500/10 border-amber-500/40 border-dashed animate-pulse text-amber-300"
                                                            : hasActiveSubmitted
                                                                ? "bg-slate-100/60 border-slate-200 text-slate-400"
                                                                : "bg-slate-950/40 border-slate-800 text-slate-500"
                                                }`}>
                                                    <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                                                        <span className={`font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                                            sub1
                                                                ? hasActiveSubmitted ? "text-purple-700" : "text-purple-300"
                                                                : state.currentCollection === 1 ? "text-amber-500" : "text-slate-400"
                                                        }`}>
                                                            <span>Collection 1</span>
                                                            {sub1 && <span className="text-emerald-500 font-bold">✓</span>}
                                                            {state.currentCollection === 1 && !sub1 && (
                                                                <span className="text-amber-400 font-bold animate-pulse">● Active</span>
                                                            )}
                                                        </span>
                                                        {sub1?.timeFormatted && (
                                                            <span className={hasActiveSubmitted ? "text-slate-500" : "text-slate-400"}>
                                                                {sub1.timeFormatted}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {sub1 ? (
                                                        <p className={`font-mono text-base md:text-lg font-black tracking-wide break-words ${
                                                            hasActiveSubmitted ? "text-purple-950" : "text-purple-100"
                                                        }`}>
                                                            &quot;{sub1.answer}&quot;
                                                        </p>
                                                    ) : state.currentCollection === 1 ? (
                                                        <p className="italic text-xs text-amber-400 font-mono flex items-center gap-1.5">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                                                            Waiting for clue...
                                                        </p>
                                                    ) : (
                                                        <p className="italic text-[11px] text-slate-500 font-mono">
                                                            — No clue recorded —
                                                        </p>
                                                    )}
                                                </div>

                                                {/* Collection 2 Slot */}
                                                <div className={`p-3 rounded-2xl border transition-all ${
                                                    sub2
                                                        ? hasActiveSubmitted
                                                            ? "bg-blue-50/90 border-blue-200 text-slate-900 shadow-sm"
                                                            : "bg-blue-950/60 border-blue-700/70 text-blue-100 shadow-sm"
                                                        : state.currentCollection === 2
                                                            ? hasActiveSubmitted
                                                                ? "bg-amber-50 border-amber-300 border-dashed animate-pulse text-amber-900"
                                                                : "bg-amber-500/10 border-amber-500/40 border-dashed animate-pulse text-amber-300"
                                                            : state.currentCollection < 2
                                                                ? hasActiveSubmitted
                                                                    ? "bg-slate-50/50 border-slate-200 text-slate-400"
                                                                    : "bg-slate-950/30 border-slate-800/60 text-slate-600"
                                                                : hasActiveSubmitted
                                                                    ? "bg-slate-100/60 border-slate-200 text-slate-400"
                                                                    : "bg-slate-950/40 border-slate-800 text-slate-500"
                                                }`}>
                                                    <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                                                        <span className={`font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                                            sub2
                                                                ? hasActiveSubmitted ? "text-blue-700" : "text-blue-300"
                                                                : state.currentCollection === 2 ? "text-amber-500" : "text-slate-400"
                                                        }`}>
                                                            <span>Collection 2</span>
                                                            {sub2 && <span className="text-emerald-500 font-bold">✓</span>}
                                                            {state.currentCollection === 2 && !sub2 && (
                                                                <span className="text-amber-400 font-bold animate-pulse">● Active</span>
                                                            )}
                                                        </span>
                                                        {sub2?.timeFormatted && (
                                                            <span className={hasActiveSubmitted ? "text-slate-500" : "text-slate-400"}>
                                                                {sub2.timeFormatted}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {sub2 ? (
                                                        <p className={`font-mono text-base md:text-lg font-black tracking-wide break-words ${
                                                            hasActiveSubmitted ? "text-blue-950" : "text-blue-100"
                                                        }`}>
                                                            &quot;{sub2.answer}&quot;
                                                        </p>
                                                    ) : state.currentCollection === 2 ? (
                                                        <p className="italic text-xs text-amber-400 font-mono flex items-center gap-1.5">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                                                            Waiting for clue...
                                                        </p>
                                                    ) : state.currentCollection < 2 ? (
                                                        <p className="italic text-[11px] text-slate-500 font-mono">
                                                            🔒 Upcoming in Collection 2
                                                        </p>
                                                    ) : (
                                                        <p className="italic text-[11px] text-slate-500 font-mono">
                                                            — No clue recorded —
                                                        </p>
                                                    )}
                                                </div>

                                                {/* Collection 3 Slot */}
                                                <div className={`p-3 rounded-2xl border transition-all ${
                                                    sub3
                                                        ? hasActiveSubmitted
                                                            ? "bg-emerald-50/90 border-emerald-200 text-slate-900 shadow-sm"
                                                            : "bg-emerald-950/60 border-emerald-700/70 text-emerald-100 shadow-sm"
                                                        : state.currentCollection === 3
                                                            ? hasActiveSubmitted
                                                                ? "bg-amber-50 border-amber-300 border-dashed animate-pulse text-amber-900"
                                                                : "bg-amber-500/10 border-amber-500/40 border-dashed animate-pulse text-amber-300"
                                                            : state.currentCollection < 3
                                                                ? hasActiveSubmitted
                                                                    ? "bg-slate-50/50 border-slate-200 text-slate-400"
                                                                    : "bg-slate-950/30 border-slate-800/60 text-slate-600"
                                                                : hasActiveSubmitted
                                                                    ? "bg-slate-100/60 border-slate-200 text-slate-400"
                                                                    : "bg-slate-950/40 border-slate-800 text-slate-500"
                                                }`}>
                                                    <div className="flex items-center justify-between text-[10px] font-mono mb-1">
                                                        <span className={`font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                                            sub3
                                                                ? hasActiveSubmitted ? "text-emerald-700" : "text-emerald-300"
                                                                : state.currentCollection === 3 ? "text-amber-500" : "text-slate-400"
                                                        }`}>
                                                            <span>Collection 3</span>
                                                            {sub3 && <span className="text-emerald-500 font-bold">✓</span>}
                                                            {state.currentCollection === 3 && !sub3 && (
                                                                <span className="text-amber-400 font-bold animate-pulse">● Active</span>
                                                            )}
                                                        </span>
                                                        {sub3?.timeFormatted && (
                                                            <span className={hasActiveSubmitted ? "text-slate-500" : "text-slate-400"}>
                                                                {sub3.timeFormatted}
                                                            </span>
                                                        )}
                                                    </div>
                                                    {sub3 ? (
                                                        <p className={`font-mono text-base md:text-lg font-black tracking-wide break-words ${
                                                            hasActiveSubmitted ? "text-emerald-950" : "text-emerald-100"
                                                        }`}>
                                                            &quot;{sub3.answer}&quot;
                                                        </p>
                                                    ) : state.currentCollection === 3 ? (
                                                        <p className="italic text-xs text-amber-400 font-mono flex items-center gap-1.5">
                                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping"></span>
                                                            Waiting for clue...
                                                        </p>
                                                    ) : state.currentCollection < 3 ? (
                                                        <p className="italic text-[11px] text-slate-500 font-mono">
                                                            🔒 Upcoming in Collection 3
                                                        </p>
                                                    ) : (
                                                        <p className="italic text-[11px] text-slate-500 font-mono">
                                                            — No clue recorded —
                                                        </p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {/* View Mode: Matrix Table View */}
                        {cluesViewMode === "table" && (
                            <div className="bg-slate-900/95 border border-slate-800 rounded-3xl overflow-hidden shadow-2xl">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left border-collapse">
                                        <thead>
                                            <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                                                <th className="py-3.5 px-4 w-20 text-center">Table</th>
                                                <th className="py-3.5 px-4 w-44">Team Name</th>
                                                <th className="py-3.5 px-4">
                                                    <span className="text-purple-400 font-black">Collection 1</span>
                                                </th>
                                                <th className="py-3.5 px-4">
                                                    <span className="text-blue-400 font-black">Collection 2</span>
                                                </th>
                                                <th className="py-3.5 px-4">
                                                    <span className="text-emerald-400 font-black">Collection 3</span>
                                                </th>
                                                <th className="py-3.5 px-4 w-32 text-center">Status</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60 text-sm">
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
                                                    state.currentCollection === 1 ? sub1 :
                                                    state.currentCollection === 2 ? sub2 : sub3;
                                                const hasActiveSubmitted = Boolean(activeSub);

                                                return (
                                                    <tr key={team.id} className="hover:bg-slate-800/40 transition">
                                                        <td className="py-3.5 px-4 text-center">
                                                            <span className="font-mono font-black text-amber-400 bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-700 inline-block">
                                                                #{team.id}
                                                            </span>
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            <span className="font-bold text-white block truncate max-w-[170px]">
                                                                {team.name}
                                                            </span>
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            {sub1 ? (
                                                                <div className="bg-purple-950/60 border border-purple-800/80 p-2 rounded-xl">
                                                                    <p className="font-mono font-black text-purple-200 text-sm tracking-wide">
                                                                        &quot;{sub1.answer}&quot;
                                                                    </p>
                                                                    {sub1.timeFormatted && (
                                                                        <span className="text-[10px] text-purple-400 font-mono">{sub1.timeFormatted}</span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-slate-500 italic font-mono">
                                                                    {state.currentCollection === 1 ? "⏳ Thinking..." : "— None —"}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            {sub2 ? (
                                                                <div className="bg-blue-950/60 border border-blue-800/80 p-2 rounded-xl">
                                                                    <p className="font-mono font-black text-blue-200 text-sm tracking-wide">
                                                                        &quot;{sub2.answer}&quot;
                                                                    </p>
                                                                    {sub2.timeFormatted && (
                                                                        <span className="text-[10px] text-blue-400 font-mono">{sub2.timeFormatted}</span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-slate-500 italic font-mono">
                                                                    {state.currentCollection === 2 ? "⏳ Thinking..." : state.currentCollection < 2 ? "🔒 Upcoming" : "— None —"}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-4">
                                                            {sub3 ? (
                                                                <div className="bg-emerald-950/60 border border-emerald-800/80 p-2 rounded-xl">
                                                                    <p className="font-mono font-black text-emerald-200 text-sm tracking-wide">
                                                                        &quot;{sub3.answer}&quot;
                                                                    </p>
                                                                    {sub3.timeFormatted && (
                                                                        <span className="text-[10px] text-emerald-400 font-mono">{sub3.timeFormatted}</span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-xs text-slate-500 italic font-mono">
                                                                    {state.currentCollection === 3 ? "⏳ Thinking..." : state.currentCollection < 3 ? "🔒 Upcoming" : "— None —"}
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="py-3.5 px-4 text-center">
                                                            <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border inline-block ${
                                                                hasActiveSubmitted
                                                                    ? "bg-emerald-950/80 text-emerald-300 border-emerald-700/80"
                                                                    : "bg-amber-950/60 text-amber-400 border-amber-800/80 animate-pulse"
                                                            }`}>
                                                                {hasActiveSubmitted ? `✓ Col ${state.currentCollection}` : "⏳ Thinking"}
                                                            </span>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================== */}
                {/* STEP 3: VOTING PHASE IN PROGRESS                               */}
                {/* ============================================================== */}
                {state.phase === "voting" && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        <div className="bg-gradient-to-r from-red-500/10 via-amber-500/15 to-purple-500/10 border border-red-500/30 rounded-3xl p-8 text-center header-glow">
                            <span className="text-xs uppercase tracking-widest font-black text-red-400 bg-red-400/20 px-3 py-1 rounded-full border border-red-400/30">
                                Active Phase · Voting In Progress
                            </span>
                            <h2 className="text-4xl md:text-6xl font-black text-white mt-3 mb-2">
                                Who Is The Imposter?
                            </h2>
                            <p className="text-sm md:text-base text-slate-300 max-w-xl mx-auto">
                                All tables are currently voting on their mobile devices. Votes remain secret until the final reveal!
                            </p>

                            {/* Live Voted Counter */}
                            <div className="mt-6 inline-flex items-center gap-3 bg-slate-900/90 px-6 py-3 rounded-2xl border border-slate-700">
                                <span className="text-2xl">🗳️</span>
                                <div className="text-left">
                                    <p className="text-xs font-mono uppercase text-slate-400">Total Votes Cast</p>
                                    <p className="text-2xl font-black text-amber-400">
                                        {activeTeams.filter((t) => t.votedFor !== null && t.votedFor !== undefined).length} / {activeTeams.length} Tables
                                    </p>
                                </div>
                            </div>
                        </div>

                        {/* Voting Grid showing which tables have locked in their vote */}
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                            {activeTeams.map((team) => {
                                const hasVoted = team.votedFor !== null && team.votedFor !== undefined;
                                return (
                                    <div
                                        key={team.id}
                                        className={`p-4 rounded-2xl border-2 text-center transition-all duration-300 ${
                                            hasVoted
                                                ? "bg-white border-emerald-400 shadow-xl shadow-emerald-500/10 text-slate-900"
                                                : "bg-slate-900/50 border-slate-800 text-slate-300 animate-pulse"
                                        }`}
                                    >
                                        <span className={`w-8 h-8 rounded-lg font-black text-sm flex items-center justify-center mx-auto mb-2 ${
                                            hasVoted ? "bg-emerald-600 text-white shadow-sm" : "bg-slate-800 text-slate-400 border border-slate-700"
                                        }`}>
                                            {team.id}
                                        </span>
                                        <p className={`font-black text-sm truncate ${hasVoted ? "text-slate-900" : "text-white"}`}>
                                            {team.name}
                                        </p>
                                        <span className={`inline-block mt-2 text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                                            hasVoted ? "bg-emerald-100 text-emerald-800 border border-emerald-300" : "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                                        }`}>
                                            {hasVoted ? "✓ Vote Locked" : "⏳ Deciding..."}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>

                        {/* Clues Review during Voting so hall can review all 3 clues before locking in their vote */}
                        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                                <div>
                                    <h3 className="text-xl font-black text-white flex items-center gap-2">
                                        <span>📋 Clues Review (Collections 1, 2 & 3)</span>
                                        <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2.5 py-0.5 rounded-full">
                                            Review All Clues
                                        </span>
                                    </h3>
                                    <p className="text-xs text-slate-400 mt-0.5">
                                        Compare what each table submitted across Collection 1, 2, and 3 to identify the Imposter!
                                    </p>
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-slate-950/90 border-b border-slate-800 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                                            <th className="py-3 px-4 w-20 text-center">Table</th>
                                            <th className="py-3 px-4 w-44">Team Name</th>
                                            <th className="py-3 px-4">
                                                <span className="text-purple-400 font-black">Collection 1</span>
                                            </th>
                                            <th className="py-3 px-4">
                                                <span className="text-blue-400 font-black">Collection 2</span>
                                            </th>
                                            <th className="py-3 px-4">
                                                <span className="text-emerald-400 font-black">Collection 3</span>
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/60 text-sm">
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

                                            return (
                                                <tr key={team.id} className="hover:bg-slate-800/40 transition">
                                                    <td className="py-3 px-4 text-center">
                                                        <span className="font-mono font-black text-amber-400 bg-slate-800 px-2.5 py-1 rounded-xl border border-slate-700 inline-block">
                                                            #{team.id}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        <span className="font-bold text-white block truncate max-w-[170px]">
                                                            {team.name}
                                                        </span>
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        {sub1 ? (
                                                            <div className="bg-purple-950/60 border border-purple-800/80 p-2 rounded-xl">
                                                                <p className="font-mono font-black text-purple-200 text-sm tracking-wide">
                                                                    &quot;{sub1.answer}&quot;
                                                                </p>
                                                            </div>
                                                        ) : (
                                                            <span className="text-xs text-slate-500 italic font-mono">— None —</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        {sub2 ? (
                                                            <div className="bg-blue-950/60 border border-blue-800/80 p-2 rounded-xl">
                                                                <p className="font-mono font-black text-blue-200 text-sm tracking-wide">
                                                                    &quot;{sub2.answer}&quot;
                                                                </p>
                                                            </div>
                                                        ) : (
                                                            <span className="text-xs text-slate-500 italic font-mono">— None —</span>
                                                        )}
                                                    </td>
                                                    <td className="py-3 px-4">
                                                        {sub3 ? (
                                                            <div className="bg-emerald-950/60 border border-emerald-800/80 p-2 rounded-xl">
                                                                <p className="font-mono font-black text-emerald-200 text-sm tracking-wide">
                                                                    &quot;{sub3.answer}&quot;
                                                                </p>
                                                            </div>
                                                        ) : (
                                                            <span className="text-xs text-slate-500 italic font-mono">— None —</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}

                {/* ============================================================== */}
                {/* STEP 4: REVEAL & WINNERS (WITH SPIN WHEEL TRIGGER)              */}
                {/* ============================================================== */}
                {(state.phase === "reveal" || state.phase === "finished") && (
                    <div className="space-y-6 animate-in fade-in duration-300">
                        {/* Big Reveal Banner */}
                        <div className="bg-gradient-to-r from-amber-500/20 via-purple-500/20 to-blue-500/20 border border-amber-500/40 rounded-3xl p-8 text-center header-glow">
                            <span className="text-xs uppercase tracking-widest font-black text-amber-400 bg-amber-400/20 px-3 py-1 rounded-full border border-amber-400/30">
                                {state.phase === "finished" ? "🏆 Final Tournament Results" : `Round ${state.currentRound} Results`}
                            </span>
                            <h2 className="text-3xl md:text-5xl font-black text-white mt-3 mb-2">
                                {currentRound?.winner === "hunters"
                                    ? "🎉 The Hunters Caught The Imposter!"
                                    : "🤫 The Imposter Escaped Undetected!"}
                            </h2>

                            {/* Reveal cards: Imposter Table & Secret Word & High Score */}
                            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 max-w-4xl mx-auto mt-6 text-left">
                                <div className="p-4 bg-slate-900/90 border border-red-500/40 rounded-2xl shadow-lg">
                                    <p className="text-[10px] uppercase font-mono text-red-400 font-bold">Imposter Table</p>
                                    <p className="text-2xl font-black text-red-400 mt-1">
                                        Table {currentRound?.imposterTeamId || "—"}
                                    </p>
                                    <p className="text-[10px] text-slate-400 mt-1">
                                        {currentRound?.winner === "imposters" ? "Surviving Bonus: +3 pts" : "Eliminated by Hunters"}
                                    </p>
                                </div>
                                <div className="p-4 bg-slate-900/90 border border-blue-500/40 rounded-2xl shadow-lg">
                                    <p className="text-[10px] uppercase font-mono text-blue-400 font-bold">Secret Word</p>
                                    <p className="font-mono text-2xl font-black text-blue-400 mt-1">
                                        {currentRound?.word || "—"}
                                    </p>
                                    <p className="text-[10px] text-slate-400 mt-1 truncate">
                                        Tech Concept
                                    </p>
                                </div>
                                <div className="p-4 bg-slate-900/90 border border-amber-500/40 rounded-2xl shadow-lg">
                                    <p className="text-[10px] uppercase font-mono text-amber-400 font-bold">Hint Given</p>
                                    <p className="text-xs italic font-semibold text-amber-300 mt-1 line-clamp-2">
                                        &quot;{currentRound?.hint || "—"}&quot;
                                    </p>
                                </div>
                                <div className="p-4 bg-slate-900/90 border border-purple-500/50 rounded-2xl shadow-lg bg-gradient-to-br from-purple-950/40 to-slate-900">
                                    <p className="text-[10px] uppercase font-mono text-purple-300 font-bold">Tournament High Score</p>
                                    <p className="text-2xl font-black text-amber-400 mt-1">
                                        {topScore} pts
                                    </p>
                                    <p className="text-[10px] text-purple-300 mt-1 font-bold">
                                        Leader: {tiedTopTeams.map((t) => `Table ${t.id}`).join(", ") || "—"}
                                    </p>
                                </div>
                            </div>

                            {/* Tie-Breaker alert button if there is a tie */}
                            {hasScoreTie && (
                                <div className="mt-6 p-4 bg-purple-900/30 border border-purple-500/50 rounded-2xl inline-flex flex-col sm:flex-row items-center gap-3">
                                    <span className="text-xl">⚠️</span>
                                    <p className="text-xs text-purple-200">
                                        <strong>Score Tie Detected!</strong> {tiedTopTeams.map((t) => `Table ${t.id}`).join(" and ")} are tied for 1st Place!
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => openSpinWheel(tiedTopTeams)}
                                        className="bg-purple-600 hover:bg-purple-500 text-white font-black text-xs px-4 py-2 rounded-xl transition cursor-pointer"
                                    >
                                        🎡 Spin Tie-Breaker Wheel →
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* PER-ROUND BREAKDOWN CARDS (REVEAL OF IMPOSTER, WINNER & HIGH SCORE FOR EACH ROUND) */}
                        {state.rounds.some((r) => r.isRevealed) && (
                            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                                    <div>
                                        <h3 className="text-lg font-black text-white flex items-center gap-2">
                                            <span>📜 Per-Round Breakdown</span>
                                            <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full">
                                                Imposter · Winner · High Score
                                            </span>
                                        </h3>
                                        <p className="text-xs text-slate-400">
                                            Summary of each completed round before the final winner presentation.
                                        </p>
                                    </div>
                                    <span className="text-xs font-mono text-purple-300 bg-purple-950/60 border border-purple-800 px-3 py-1 rounded-full">
                                        {state.rounds.filter((r) => r.isRevealed).length} of {state.totalRounds} Rounds Logged
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {state.rounds
                                        .filter((r) => r.isRevealed)
                                        .map((r) => {
                                            const isCurrent = r.number === state.currentRound;
                                            return (
                                                <div
                                                    key={r.number}
                                                    className={`p-5 rounded-2xl border transition-all ${
                                                        isCurrent
                                                            ? "bg-purple-950/20 border-purple-500/50 shadow-md ring-1 ring-purple-500/30"
                                                            : "bg-slate-950/60 border-slate-800"
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between mb-3">
                                                        <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-white font-mono text-xs font-black">
                                                            Round {r.number}
                                                        </span>
                                                        <span className="font-bold text-xs text-red-400 bg-red-500/10 border border-red-500/30 px-2.5 py-0.5 rounded-full">
                                                            🕵️ Imposter: Table {r.imposterTeamId}
                                                        </span>
                                                    </div>

                                                    <div className="space-y-2 text-xs">
                                                        <div className="bg-slate-900/80 p-2.5 rounded-xl border border-slate-800/80">
                                                            <p className="text-[10px] uppercase font-mono text-slate-400 font-bold">Word &amp; Hint</p>
                                                            <p className="font-mono font-bold text-purple-300 text-sm mt-0.5">{r.word}</p>
                                                            <p className="text-[11px] text-slate-400 italic truncate">&quot;{r.hint}&quot;</p>
                                                        </div>

                                                        <div className="flex items-center justify-between pt-1">
                                                            <span className="text-slate-400">Round Winner:</span>
                                                            <span className={`font-bold ${
                                                                r.winner === "hunters" ? "text-emerald-400" : "text-amber-400"
                                                            }`}>
                                                                {r.winner === "hunters" ? "🎯 Hunters Caught" : "🤫 Imposter Survived"}
                                                            </span>
                                                        </div>

                                                        {r.firstCorrectTeamId && (
                                                            <div className="flex items-center justify-between">
                                                                <span className="text-slate-400">Fastest Hunter:</span>
                                                                <span className="font-bold text-blue-400">⚡ Table {r.firstCorrectTeamId}</span>
                                                            </div>
                                                        )}

                                                        <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                                                            <span className="text-slate-400 font-medium">Round High Score:</span>
                                                            <span className="font-mono font-black text-amber-400 text-sm">
                                                                {r.highestScoreAfterRound ?? 0} pts
                                                                {r.topTeamIdsAfterRound && r.topTeamIdsAfterRound.length > 0 && (
                                                                    <span className="text-[10px] text-slate-400 font-normal ml-1">
                                                                        (T{r.topTeamIdsAfterRound.join(", ")})
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                </div>
                            </div>
                        )}

                        {/* LEADERBOARD & REVEAL DETAILS */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                            {/* Leaderboard Table */}
                            <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-md">
                                <div className="flex items-center justify-between mb-4">
                                    <div>
                                        <h3 className="text-base font-black text-white">🏆 Team Leaderboard</h3>
                                        <p className="text-xs text-slate-400">Total accumulated score across rounds</p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => openSpinWheel(activeTeams)}
                                        className="bg-slate-800 hover:bg-slate-700 text-amber-400 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <span>🎡 Spin for Prize</span>
                                    </button>
                                </div>

                                <div className="divide-y divide-slate-800/80">
                                    {sortedLeaderboard.map((team, rank) => {
                                        const isTop = rank === 0;
                                        return (
                                            <div
                                                key={team.id}
                                                className={`py-3.5 px-3 flex items-center justify-between rounded-xl transition ${isTop ? "bg-amber-500/10 font-bold" : "hover:bg-slate-800/40"
                                                    }`}
                                            >
                                                <div className="flex items-center gap-3">
                                                    <span
                                                        className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center ${rank === 0
                                                                ? "bg-amber-500 text-slate-950 shadow-md"
                                                                : rank === 1
                                                                    ? "bg-slate-300 text-slate-950"
                                                                    : rank === 2
                                                                        ? "bg-amber-700 text-white"
                                                                        : "bg-slate-800 text-slate-400"
                                                            }`}
                                                    >
                                                        {rank + 1}
                                                    </span>
                                                    <div>
                                                        <p className="text-sm font-bold text-white">Table {team.id}</p>
                                                        <p className="text-[10px] font-mono text-slate-400">{team.name}</p>
                                                    </div>
                                                </div>

                                                <div className="flex items-center gap-3">
                                                    {team.isImposter && (
                                                        <span className="text-[10px] bg-red-500/20 text-red-400 border border-red-500/30 px-2 py-0.5 rounded-full font-bold">
                                                            Imposter
                                                        </span>
                                                    )}
                                                    <span className="text-xl font-black text-amber-400">
                                                        {team.score} pts
                                                    </span>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Round MVP & Speed Deduction Card */}
                            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-md space-y-4">
                                <h3 className="text-base font-black text-white">🎯 Round Statistics</h3>

                                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-2xl">
                                    <p className="text-[10px] uppercase font-mono text-slate-400">First Correct Deduction</p>
                                    {currentRound?.firstCorrectTeamId ? (
                                        <div className="mt-2">
                                            <p className="text-xl font-black text-emerald-400">
                                                🥇 Table {currentRound.firstCorrectTeamId}
                                            </p>
                                            <p className="text-xs text-slate-400 mt-0.5">
                                                First team to identify the imposter!
                                            </p>
                                        </div>
                                    ) : (
                                        <p className="text-xs text-slate-500 italic mt-1">No table guessed correctly.</p>
                                    )}
                                </div>

                                <div className="p-4 bg-slate-950/70 border border-slate-800 rounded-2xl">
                                    <p className="text-[10px] uppercase font-mono text-slate-400">Votes Received by Imposter</p>
                                    <p className="text-2xl font-black text-white mt-1">
                                        {currentRound
                                            ? Object.values(currentRound.votes).filter((v) => currentRound.imposterTeamIds.includes(v)).length
                                            : 0}{" "}
                                        <span className="text-xs text-slate-400 font-normal font-sans">votes</span>
                                    </p>
                                </div>

                                <div className="p-4 bg-purple-950/20 border border-purple-500/30 rounded-2xl text-center">
                                    <p className="text-xs text-purple-300 font-bold mb-2">Need a Tie-Breaker?</p>
                                    <button
                                        type="button"
                                        onClick={() => openSpinWheel()}
                                        className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs py-2.5 rounded-xl transition shadow-md cursor-pointer flex items-center justify-center gap-1.5"
                                    >
                                        <span>🎡</span>
                                        <span>Launch Spin Wheel</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* ============================================================== */}
            {/* TIE-BREAKER INTERACTIVE SPIN WHEEL MODAL                        */}
            {/* ============================================================== */}
            {showWheelModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in"
                    role="dialog"
                    aria-modal="true"
                >
                    <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-lg w-full p-6 text-center shadow-2xl relative">
                        <button
                            type="button"
                            onClick={() => {
                                if (!isSpinning) setShowWheelModal(false);
                            }}
                            disabled={isSpinning}
                            className="absolute top-4 right-4 text-slate-400 hover:text-white text-xl font-bold cursor-pointer disabled:opacity-40"
                        >
                            ×
                        </button>

                        <span className="text-xs uppercase tracking-widest font-black text-purple-400 bg-purple-400/20 px-3 py-1 rounded-full border border-purple-400/30">
                            🎡 Tie-Breaker Wheel
                        </span>
                        <h3 className="text-2xl font-black text-white mt-2 mb-1">
                            Spin to Decide the Winner!
                        </h3>
                        <p className="text-xs text-slate-400 mb-4">
                            {wheelTeams.length} tables on the wheel: {wheelTeams.map((t) => `Table ${t.id}`).join(", ")}
                        </p>

                        {/* Canvas Wheel */}
                        <div className="relative mx-auto my-2 flex items-center justify-center">
                            <canvas
                                ref={canvasRef}
                                width={360}
                                height={360}
                                className="max-w-full drop-shadow-2xl"
                            />
                        </div>

                        {/* Winner Announcement Banner */}
                        {wheelWinner && (
                            <div className="my-4 p-4 bg-emerald-500/20 border border-emerald-500/40 rounded-2xl animate-in zoom-in-95 duration-200">
                                <span className="text-2xl">🎉</span>
                                <h4 className="text-xl font-black text-emerald-400 mt-1">
                                    Table {wheelWinner.id} Wins!
                                </h4>
                                <p className="text-xs text-emerald-200 font-mono mt-0.5">
                                    {wheelWinner.name} selected as the winner!
                                </p>
                            </div>
                        )}

                        {/* Spin Controls */}
                        <div className="mt-4 flex gap-3">
                            <button
                                type="button"
                                onClick={startSpin}
                                disabled={isSpinning}
                                className="flex-1 bg-amber-500 hover:bg-amber-400 active:scale-95 text-slate-950 font-black text-sm py-3.5 rounded-xl shadow-lg transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {isSpinning ? "Spinning..." : "🎡 SPIN THE WHEEL!"}
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowWheelModal(false)}
                                disabled={isSpinning}
                                className="px-4 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs rounded-xl border border-slate-700 transition cursor-pointer disabled:opacity-40"
                            >
                                Close
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}
