"use client";

import { useState, useRef, useEffect, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGame } from "@/store/gameContext";
import { loadTeamsFromDatabase } from "@/lib/supabase";

const steps = [
    ["01", "Join", "Pick your table and sign in with your printed code."],
    ["02", "Get a clue", "Hunters receive the secret word; the imposter only gets a hint."],
    ["03", "Call the bluff", "Share 1 to 3-word clues. Spot the imposter."],
    ["04", "Win the gift", "Vote out the imposter to win, or imposter survives to steal victory."],
];

export default function Home() {
    const router = useRouter();
    const { state, registerParticipant, setGeneratedTeams } = useGame();
    const [joinOpen, setJoinOpen] = useState(false);
    const [teamCode, setTeamCode] = useState("");
    const [teamNumber, setTeamNumber] = useState("");
    const [message, setMessage] = useState("");
    const [isVerifying, setIsVerifying] = useState(false);
    const [storedTeam, setStoredTeam] = useState<{ teamNumber: number; teamCode: string } | null>(null);

    const isGameStarted = state.isGameRunning || state.phase !== 'setup' || state.currentRound > 0;

    const openTimeRef = useRef(0);
    const joinSectionRef = useRef<HTMLDivElement | null>(null);
    const numberInputRef = useRef<HTMLInputElement | null>(null);

    // Sync stored team and device ID on mount
    useEffect(() => {
        try {
            // Retrieve or generate persistent device identifier
            let devId = localStorage.getItem("imposter_device_id");
            if (!devId) {
                devId = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
                localStorage.setItem("imposter_device_id", devId);
            }

            const raw = sessionStorage.getItem("imposter-team") || localStorage.getItem("imposter-team");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed.teamNumber === "number" && typeof parsed.teamCode === "string") {
                    setStoredTeam(parsed);
                }
            }
        } catch {
            // ignore
        }
    }, []);

    // Get device ID helper
    const getDeviceId = (): string => {
        if (typeof window === "undefined") return "";
        let devId = localStorage.getItem("imposter_device_id");
        if (!devId) {
            devId = `dev_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
            localStorage.setItem("imposter_device_id", devId);
        }
        return devId;
    };

    // Quick rejoin function using saved credentials (does not ask for code again)
    const handleRejoinUsingSavedCredentials = (e?: React.MouseEvent) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (!storedTeam) return;

        // If game is started, check if team was eliminated
        if (isGameStarted) {
            const activeTeamIds = state.teams.map((t) => t.id);
            if (!activeTeamIds.includes(storedTeam.teamNumber)) {
                setMessage(`⚠️ Table ${storedTeam.teamNumber} was eliminated. Late entry is not permitted.`);
                return;
            }
        }

        const devId = getDeviceId();
        registerParticipant(storedTeam.teamNumber, storedTeam.teamCode, undefined, devId);

        setJoinOpen(false);

        try {
            router.push("/participants");
        } catch {
            window.location.href = "/participants";
        }
        setTimeout(() => {
            if (window.location.pathname !== "/participants") {
                window.location.assign("/participants");
            }
        }, 120);
    };

    // Pre-load latest teams from database on page load so mobile validation is instantaneous (only before game starts)
    useEffect(() => {
        if (!state.isGameRunning && state.currentRound === 0 && state.generatedTeams.length <= 4) {
            loadTeamsFromDatabase().then((res) => {
                if (res.success && res.data.length > 0) {
                    setGeneratedTeams(res.data);
                }
            });
        }
    }, [state.isGameRunning, state.currentRound, state.generatedTeams.length, setGeneratedTeams]);

    const handleOpenJoinModal = (e?: React.MouseEvent) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        setMessage("");
        openTimeRef.current = Date.now();

        // On mobile, also scroll smoothly down to the direct join card
        if (typeof window !== "undefined" && window.innerWidth < 768 && joinSectionRef.current) {
            joinSectionRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
            setTimeout(() => {
                numberInputRef.current?.focus();
            }, 300);
            return;
        }

        setJoinOpen(true);
    };

    const handleBackdropClick = (e: React.MouseEvent) => {
        // Prevent mobile ghost-click dismissal within 400ms of opening
        if (Date.now() - openTimeRef.current < 400) return;
        if (e.target === e.currentTarget) {
            setJoinOpen(false);
        }
    };

    async function handleJoin(event?: React.FormEvent | React.MouseEvent) {
        if (event) {
            event.preventDefault();
            event.stopPropagation();
        }
        setMessage("");

        const code = teamCode.trim().toUpperCase();
        const number = Number(teamNumber);
        if (!Number.isInteger(number) || number < 1) {
            setMessage("Please enter a valid table/team number.");
            return;
        }
        if (!/^[A-Z]{4}$/.test(code)) {
            setMessage("Please enter the 4-letter code (A-Z) from your slip.");
            return;
        }

        // If the game has already started, only allow joining if the team was NOT eliminated!
        if (isGameStarted) {
            const activeTeamIds = state.teams.map((t) => t.id);
            if (!activeTeamIds.includes(number)) {
                setMessage(`⚠️ Table ${number} was eliminated because no players checked in before the game started. You cannot join this table.`);
                return;
            }
        }

        setIsVerifying(true);

        let isValid = false;

        // 1. Check local state teams
        const targetTeam = state.generatedTeams.find((t) => t.teamNumber === number);
        if (targetTeam && targetTeam.teamCode.toUpperCase() === code) {
            isValid = true;
        } else if (state.gameCode && state.gameCode.toUpperCase() === code) {
            isValid = true;
        }

        // 2. Fallback to Supabase database lookup (essential when accessing from phone on local network)
        if (!isValid) {
            try {
                const dbRes = await loadTeamsFromDatabase();
                if (dbRes.success && dbRes.data.length > 0) {
                    if (!state.isGameRunning && state.currentRound === 0) {
                        setGeneratedTeams(dbRes.data);
                    }
                    const dbTeam = dbRes.data.find((t) => t.teamNumber === number);
                    if (dbTeam && dbTeam.teamCode.toUpperCase() === code) {
                        isValid = true;
                    }
                }
            } catch (err) {
                console.error("Database lookup error:", err);
            }
        }

        setIsVerifying(false);

        if (!isValid) {
            setMessage(`Invalid code for Team ${number}. Please verify the 4-letter code on your printed slip.`);
            return;
        }

        const devId = getDeviceId();
        registerParticipant(number, code, undefined, devId);

        // Store in both sessionStorage and localStorage for rock-solid mobile persistence
        const sessionPayload = JSON.stringify({ teamNumber: number, teamCode: code });
        try {
            sessionStorage.setItem("imposter-team", sessionPayload);
            localStorage.setItem("imposter-team", sessionPayload);
            setStoredTeam({ teamNumber: number, teamCode: code });
        } catch {
            // Storage quota / privacy mode fallback
        }

        setJoinOpen(false);

        // Guaranteed redirect to /participants without query parameters
        try {
            router.push("/participants");
        } catch {
            window.location.href = "/participants";
        }
        setTimeout(() => {
            if (window.location.pathname !== "/participants") {
                window.location.assign("/participants");
            }
        }, 120);
    }

    return (
        <main className="landing">
            <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo+Black&family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        :root{--ink:#082b4c;--blue:#07579a;--gold:#f5a800;--orange:#f36b32;--paper:#fff9e9}
        *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0}
        .landing{min-height:100vh;color:var(--ink);font-family:'DM Sans',sans-serif;background:linear-gradient(145deg,#fff9e9 0%,#fffdf8 45%,#f2f8ff 100%);color-scheme:light}
        .landing button,.landing input{font:inherit;color-scheme:light}.landing button{cursor:pointer}.display{font-family:'Archivo Black',Impact,sans-serif}.mono{font-family:'JetBrains Mono',monospace}
        .topbar,.hero,.final-cta{width:min(1160px,calc(100% - 36px));margin:auto}
        .topbar{min-height:76px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #082b4c20}
        .brand{display:flex;align-items:center;gap:12px;color:var(--ink);text-decoration:none}
        .brand-mark{position:relative;width:38px;height:38px;background:var(--gold);transform:rotate(-5deg);box-shadow:4px 4px 0 var(--ink)}
        .brand-mark:before,.brand-mark:after{content:'';position:absolute;width:9px;height:9px;border:2px solid var(--ink)}
        .brand-mark:before{top:6px;left:6px}.brand-mark:after{right:6px;bottom:6px}
        .brand-name{font-size:13px;line-height:1.08;letter-spacing:.04em}
        .nav{display:flex;align-items:center;gap:12px}
        .nav a{color:#526679;text-decoration:none;font-size:13px;font-weight:600}
        .button{min-height:46px;padding:0 20px;border:0;display:inline-flex;align-items:center;justify-content:center;gap:8px;color:white;background:var(--ink);font-size:13px;font-weight:700;transition:transform .18s,background .18s;border-radius:10px}
        .button:hover{transform:translateY(-2px);background:var(--blue)}
        .button-gold{color:var(--ink);background:var(--gold);box-shadow:4px 4px 0 var(--ink)}
        .button-gold:hover{color:var(--ink);background:#ffc43d}

        /* Hero */
        .hero{position:relative;min-height:560px;padding:48px 0 64px;display:grid;grid-template-columns:1.05fr .95fr;align-items:center;gap:48px}
        .hero-copy,.photo-stage{position:relative;z-index:1}
        .eyebrow{display:inline-flex;align-items:center;gap:10px;color:var(--blue);font-size:11px;font-weight:700;letter-spacing:.15em;text-transform:uppercase}
        .eyebrow:before{width:24px;height:3px;content:'';background:var(--orange)}
        .hero h1{max-width:600px;margin:18px 0 16px;font-size:clamp(40px, 6vw, 68px);line-height:.98;font-weight:400;letter-spacing:0}
        .hero h1 span{display:block;color:var(--orange)}
        .hero-copy>p{max-width:470px;margin:0 0 24px;color:#556a7e;font-size:16px;line-height:1.65}
        .hero-actions{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:28px}
        .text-link{padding:8px 0;color:var(--ink);font-size:13px;font-weight:700;text-decoration:none;border-bottom:2px solid var(--gold)}
        .text-link:hover{color:var(--orange)}

        /* Photo Stage */
        .photo-stage{position:relative;width:100%;aspect-ratio:1.75/1;margin:0 auto}
        .photo{position:absolute;inset:0;overflow:hidden;border:6px solid white;background:#082b4c;box-shadow:0 14px 34px #082b4c29;border-radius:16px}
        .photo img{display:block;width:100%;height:100%;object-fit:cover}

        /* Inline Mobile Join Card */
        .join-card-container{background:#ffffff;border:2px solid var(--ink);border-radius:20px;padding:24px;box-shadow:6px 6px 0 var(--gold),0 12px 28px rgba(8,43,76,0.1);color-scheme:light;max-width:480px;width:100%;margin:0 auto 24px}
        .join-box-label{display:block;margin-bottom:8px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--ink)}
        .join-number-input{width:100%;height:52px;padding:0 16px;border:2px solid #b8c4ce;border-radius:12px;outline:0;color:#082b4c!important;background:#ffffff!important;font-size:20px;font-weight:800;-webkit-appearance:none;appearance:none;box-sizing:border-box}
        .join-number-input:focus{border-color:var(--blue);box-shadow:0 0 0 3px rgba(7,87,154,0.18)}

        /* Real, visible 4-letter code input */
        .join-code-input{width:100%;height:58px;padding:0 16px;border:2.5px solid #082b4c;border-radius:14px;outline:0;color:#082b4c!important;background:#ffffff!important;font-family:'JetBrains Mono',monospace;font-size:28px;font-weight:900;letter-spacing:0.35em;text-align:center;text-transform:uppercase;box-sizing:border-box;-webkit-appearance:none;appearance:none;box-shadow:4px 4px 0 var(--gold);transition:border-color .15s,box-shadow .15s}
        .join-code-input:focus{border-color:var(--blue);box-shadow:0 0 0 4px rgba(7,87,154,0.22),4px 4px 0 var(--gold);background:#ffffff!important}
        .join-code-input::placeholder{color:#94a3b8!important;letter-spacing:0.35em;opacity:0.6}

        /* Strip & Steps */
        .strip{padding:20px max(24px,calc((100% - 1160px)/2));display:flex;align-items:center;gap:16px;color:white;background:var(--ink)}
        .strip strong{color:var(--gold);font-size:13px;letter-spacing:.12em}
        .strip span:last-child{color:#cfdeea;font-size:13px}
        .diamond{width:10px;height:10px;flex:none;background:var(--orange);transform:rotate(45deg)}
        .steps-section{padding:72px 20px 80px}
        .inner{width:min(1160px,100%);margin:auto}
        .section-heading{margin-bottom:36px;display:flex;align-items:end;justify-content:space-between;gap:24px}
        .section-heading h2{max-width:500px;margin:12px 0 0;font-size:clamp(32px, 4vw, 42px);line-height:1.06}
        .section-heading>p{max-width:340px;margin:0 0 4px;color:#617487;font-size:14px;line-height:1.65}
        .steps-grid{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid #082b4c2b;border-bottom:1px solid #082b4c2b}
        .step{min-height:180px;padding:22px 18px 24px 0}
        .step+.step{padding-left:18px;border-left:1px solid #082b4c2b}
        .step-number{color:var(--orange);font-size:12px;letter-spacing:.11em}
        .step-mark{width:36px;height:36px;margin:18px 0 14px;display:grid;place-items:center;color:var(--ink);background:#ffe2a0;font-size:16px;transform:rotate(-4deg);border-radius:6px}
        .step:nth-child(2) .step-mark{background:#cce5f5;transform:rotate(5deg)}
        .step:nth-child(3) .step-mark{background:#ffd3c1;transform:rotate(-7deg)}
        .step:nth-child(4) .step-mark{color:white;background:var(--blue);transform:rotate(4deg)}
        .step h3{margin:0 0 6px;font-size:16px}
        .step p{margin:0;color:#64778a;font-size:13px;line-height:1.6}

        /* Footer */
        .footer{padding:22px 20px;color:#d2deea;background:#061f37}
        .footer-inner{width:min(1160px,100%);margin:auto;display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:12px}
        .footer a{color:var(--gold);text-decoration:none}

        /* Modal Backdrop & Dialog */
        .backdrop{position:fixed;inset:0;z-index:999999;padding:16px;display:flex;align-items:center;justify-content:center;background:rgba(6,31,55,0.88);overflow-y:auto}
        .modal{position:relative;width:min(440px,calc(100% - 20px));max-height:90vh;overflow-y:auto;padding:28px 22px;color:#082b4c;background:#ffffff;border:2px solid #082b4c;border-radius:20px;box-shadow:0 24px 48px rgba(0,0,0,0.4),6px 6px 0 #f5a800;margin:auto;color-scheme:light}
        .close{position:absolute;top:12px;right:12px;width:38px;height:38px;border:0;color:#082b4c;background:#f3f6f9;border-radius:10px;font-size:24px;display:flex;align-items:center;justify-content:center;cursor:pointer;line-height:1;transition:background .15s}
        .close:hover{background:#e2e8f0}
        .modal h2{margin:8px 0 6px;font-size:24px;line-height:1.15;color:#082b4c}
        .modal p{color:#556a7e;font-size:13px;line-height:1.5;margin:0 0 16px}
        .modal .message,.join-card-container .message{min-height:20px;margin-top:12px;margin-bottom:0;color:#d9381e;background:#fee2e2;border:1px solid #fecaca;padding:8px 12px;border-radius:10px;font-size:12px;font-weight:700;line-height:1.4}

        /* Responsive overrides */
        @media(max-width:860px){
            .hero{grid-template-columns:1fr;gap:28px;padding:36px 0 44px}
            .photo-stage{aspect-ratio:1.9/1;max-width:540px}
            .steps-grid{grid-template-columns:repeat(2,1fr)}
            .step:nth-child(3){padding-left:0;border-left:0;border-top:1px solid #082b4c2b}
            .step:nth-child(4){border-top:1px solid #082b4c2b}
        }
        @media(max-width:560px){
            .topbar{min-height:64px}
            .topbar .button{min-height:38px;padding:0 12px;font-size:12px}
            .hero{padding-top:24px}
            .hero h1{font-size:36px}
            .hero-copy>p{font-size:14px;margin-bottom:18px}
            .steps-grid{grid-template-columns:1fr}
            .step,.step+.step{min-height:auto;padding:16px 0;border-left:0;border-top:1px solid #082b4c2b}
            .step:first-child{border-top:0}
            .section-heading{flex-direction:column;align-items:flex-start;gap:12px}
            .footer-inner{flex-direction:column;align-items:flex-start;gap:8px}
        }
      `}</style>

            {/* Top Navigation */}
            <header className="topbar">
                <a className="brand" href="#top" aria-label="Find the Imposters home">
                    <span className="brand-mark" aria-hidden="true" />
                    <span className="brand-name display">
                        FIND THE
                        <br />
                        IMPOSTERS
                    </span>
                </a>
                    <nav className="nav" aria-label="Main navigation">
                    <Link
                        href="/admin"
                        className="text-xs font-bold text-gray-700 hover:text-black py-2 px-3 rounded-lg border border-gray-300 hover:bg-gray-50 transition"
                    >
                        Host Admin ⚙
                    </Link>
                    {isGameStarted ? (
                        <span className="text-xs font-bold text-gray-500 py-2 px-3 rounded-lg border border-gray-200 bg-gray-100 flex items-center gap-1">
                            🔒 Lobby Closed
                        </span>
                    ) : (
                        <button
                            type="button"
                            className="button"
                            onClick={handleOpenJoinModal}
                        >
                            Join a game <span aria-hidden="true">↗</span>
                        </button>
                    )}
                </nav>
            </header>

            {/* Hero Section */}
            <section className="hero" id="top">
                <div className="hero-copy">
                    <h1 className="display">
                        Find the<span>IMPOSTER</span>
                    </h1>
                    <p>
                        Most teams know the word. Imposter only gets a hint. Work together with clues to expose the imposter!
                    </p>

                    {/* Quick Action buttons */}
                    <div className="hero-actions">
                        {isGameStarted ? (
                            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                                <span className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 font-bold text-sm">
                                    🔒 Game in Progress — Joining Closed
                                </span>
                                {storedTeam && state.teams.some((t) => t.id === storedTeam.teamNumber) && (
                                    <button
                                        type="button"
                                        onClick={handleRejoinUsingSavedCredentials}
                                        className="button button-gold text-sm font-bold shadow-md cursor-pointer animate-bounce"
                                    >
                                        ⚡ Rejoin Table {storedTeam.teamNumber} →
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                {storedTeam && (
                                    <button
                                        type="button"
                                        className="button button-gold text-sm font-bold shadow-md cursor-pointer flex items-center gap-2"
                                        onClick={handleRejoinUsingSavedCredentials}
                                    >
                                        <span>⚡</span> Rejoin Table {storedTeam.teamNumber} (Saved Device) →
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className={`button ${!storedTeam ? 'button-gold' : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-100'}`}
                                    onClick={handleOpenJoinModal}
                                >
                                    {storedTeam ? "Join a Different Table" : "Join the game"} <span aria-hidden="true">→</span>
                                </button>
                                <a className="text-link" href="#how-to-play">
                                    See how it works ↓
                                </a>
                            </>
                        )}
                    </div>

                    {/* DIRECT JOIN BOXES (Always accessible directly on page for mobile players) */}
                    <div className="join-card-container" id="join-section" ref={joinSectionRef}>
                        {isGameStarted ? (
                            <div className="text-center py-4">
                                <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 text-2xl flex items-center justify-center mx-auto mb-3 font-bold">
                                    🔒
                                </div>
                                <h2 className="text-base font-bold text-gray-900">Game Has Already Started</h2>
                                <p className="text-xs text-gray-500 max-w-xs mx-auto mt-1 mb-4 leading-relaxed">
                                    The host has already locked the lobby and started the game. Late entry is not permitted.
                                </p>
                                {storedTeam && state.teams.some((t) => t.id === storedTeam.teamNumber) ? (
                                    <button
                                        type="button"
                                        onClick={handleRejoinUsingSavedCredentials}
                                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition cursor-pointer"
                                    >
                                        ⚡ Rejoin Table {storedTeam.teamNumber} Screen →
                                    </button>
                                ) : (
                                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-left max-w-xs mx-auto text-xs text-amber-800">
                                        <p className="font-bold mb-0.5">Lobby Locked</p>
                                        <p className="text-[11px] text-amber-700">
                                            Please wait for the host to complete this round or start a new game session.
                                        </p>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <>
                                {storedTeam && (
                                    <div className="mb-5 p-4 rounded-xl bg-amber-50/90 border border-amber-200 text-left">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-200/80 px-2 py-0.5 rounded">
                                                Device Remembered
                                            </span>
                                            <span className="text-xs font-mono font-bold text-gray-500">
                                                Table {storedTeam.teamNumber}
                                            </span>
                                        </div>
                                        <p className="text-xs text-gray-700 mt-2 font-medium">
                                            This device previously checked in as <strong>Table {storedTeam.teamNumber}</strong>. You can rejoin directly without re-typing the code!
                                        </p>
                                        <div className="mt-3 flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={handleRejoinUsingSavedCredentials}
                                                className="bg-amber-400 hover:bg-amber-300 text-gray-950 font-black text-xs px-4 py-2 rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                                            >
                                                <span>⚡</span> Rejoin Table {storedTeam.teamNumber} Now
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    try {
                                                        sessionStorage.removeItem("imposter-team");
                                                        localStorage.removeItem("imposter-team");
                                                    } catch {}
                                                    setStoredTeam(null);
                                                }}
                                                className="text-[11px] text-gray-500 hover:text-red-600 underline cursor-pointer px-2 py-1"
                                            >
                                                Switch Table
                                            </button>
                                        </div>
                                    </div>
                                )}

                                <div className="flex items-center gap-2 mb-2">
                                    <span className="w-6 h-6 rounded-md bg-amber-400 text-gray-900 font-bold text-xs flex items-center justify-center">
                                        🎯
                                    </span>
                                    <h2 className="text-base font-bold text-gray-900">
                                        {storedTeam ? "Or Join With Code" : "Player Check-In"}
                                    </h2>
                                </div>
                                <p className="text-xs text-gray-500 mb-4">
                                    Enter your Table Number and 4-letter code from your printed team slip:
                                </p>

                                <form
                                    action="javascript:void(0);"
                                    method="POST"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleJoin(e);
                                        return false;
                                    }}
                                    className="space-y-4"
                                >
                                    {/* Box 1: Table Number */}
                                    <div>
                                        <label className="join-box-label" htmlFor="mobile-team-number">
                                            Table / Team Number
                                        </label>
                                        <input
                                            id="mobile-team-number"
                                            ref={numberInputRef}
                                            type="number"
                                            inputMode="numeric"
                                            min="1"
                                            step="1"
                                            required
                                            value={teamNumber}
                                            onChange={(e) => {
                                                setTeamNumber(e.target.value);
                                                setMessage("");
                                            }}
                                            placeholder="e.g. 1"
                                            className="join-number-input"
                                        />
                                    </div>

                                    {/* Box 2: 4-Letter Code */}
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="join-box-label mb-0" htmlFor="mobile-team-code">
                                                4-Letter Team Code
                                            </label>
                                            <span className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                                                {teamCode.length}/4 letters
                                            </span>
                                        </div>
                                        <input
                                            id="mobile-team-code"
                                            type="text"
                                            inputMode="text"
                                            autoCapitalize="characters"
                                            autoComplete="off"
                                            autoCorrect="off"
                                            spellCheck={false}
                                            maxLength={4}
                                            pattern="[A-Za-z]{4}"
                                            required
                                            value={teamCode}
                                            onChange={(e) => {
                                                setTeamCode(
                                                    e.target.value
                                                        .replace(/[^a-zA-Z]/g, "")
                                                        .toUpperCase()
                                                        .slice(0, 4)
                                                );
                                                setMessage("");
                                            }}
                                            placeholder="ABCD"
                                            className="join-code-input"
                                        />
                                        <div className="flex items-center justify-between mt-1.5 px-1 text-xs text-gray-500">
                                            <span>Enter the 4 capital letters from your slip</span>
                                            {teamCode.length === 4 ? (
                                                <span className="text-green-700 font-bold">✓ Ready</span>
                                            ) : (
                                                <span className="text-gray-400 font-mono">e.g. ABCD</span>
                                            )}
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleJoin(e);
                                        }}
                                        disabled={isVerifying}
                                        className="button button-gold w-full text-sm font-bold h-12 rounded-xl mt-2 cursor-pointer shadow-xs"
                                    >
                                        {isVerifying ? "Verifying with Database..." : "Confirm Table & Enter Game →"}
                                    </button>
                                </form>

                                {message && (
                                    <p className="message" aria-live="polite">
                                        {message}
                                    </p>
                                )}
                            </>
                        )}
                    </div>
                </div>

                {/* Hero Graphic */}
                <div className="photo-stage" aria-label="Illustrated imposter game room">
                    <div className="photo photo-main">
                        <img
                            src="/landingpage%20image.jpg"
                            alt="An illustrated game room filled with teams playing at numbered tables"
                        />
                    </div>
                </div>
            </section>

            {/* Banner Strip */}
            <div className="strip">
                <span className="diamond" aria-hidden="true" />
                <strong className="mono">ONE TABLE. ONE TEAM.</strong>
                <span>Trust your clues. Question everything else.</span>
            </div>

            {/* Steps Section */}
            <section className="steps-section" id="how-to-play">
                <div className="inner">
                    <div className="section-heading">
                        <div>
                            <div className="eyebrow mono">The game, in four moves</div>
                            <h2 className="display">
                                A little signal.
                                <br />A lot of bluff.
                            </h2>
                        </div>
                        <p>
                            Work together to find the team that only got a hint. The trick is giving a clue that says enough, but not too much.
                        </p>
                    </div>
                    <div className="steps-grid">
                        {steps.map(([number, title, detail], index) => (
                            <article className="step" key={number}>
                                <div className="step-number mono">{number} / 04</div>
                                <div className="step-mark" aria-hidden="true">
                                    {["↗", "✦", "〰", "⌕"][index]}
                                </div>
                                <h3>{title}</h3>
                                <p>{detail}</p>
                            </article>
                        ))}
                    </div>
                </div>
            </section>

            {/* Footer */}
            <footer className="footer">
                <div className="footer-inner mono">
                    <span>FIND THE IMPOSTERS</span>
                    <a href="#top">Back to top ↑</a>
                </div>
            </footer>

            {/* Join Modal (Ghost-click protected) */}
            {joinOpen && (
                <div
                    className="backdrop"
                    role="presentation"
                    onClick={handleBackdropClick}
                >
                    <section
                        className="modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="join-title"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            className="close"
                            aria-label="Close"
                            onClick={() => setJoinOpen(false)}
                        >
                            ×
                        </button>
                        {isGameStarted ? (
                            <div className="text-center py-4">
                                <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 text-2xl flex items-center justify-center mx-auto mb-3 font-bold">
                                    🔒
                                </div>
                                <h2 id="join-title" className="display text-2xl font-bold">
                                    Lobby Locked
                                </h2>
                                <p className="text-xs text-gray-500 max-w-xs mx-auto mt-2 mb-4 leading-relaxed">
                                    The game has already started (Round {state.currentRound || 1}). New participants cannot enter after the game begins.
                                </p>
                                {storedTeam && state.teams.some((t) => t.id === storedTeam.teamNumber) ? (
                                    <Link
                                        href="/participants"
                                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition w-full"
                                    >
                                        Resume Table {storedTeam.teamNumber} Screen →
                                    </Link>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => setJoinOpen(false)}
                                        className="button button-gold w-full text-xs font-bold"
                                    >
                                        Close
                                    </button>
                                )}
                            </div>
                        ) : (
                            <>
                                {storedTeam && (
                                    <div className="mb-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-left">
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 bg-amber-200/80 px-2 py-0.5 rounded">
                                                Saved Credentials
                                            </span>
                                            <span className="text-xs font-mono font-bold text-gray-600">
                                                Table {storedTeam.teamNumber}
                                            </span>
                                        </div>
                                        <p className="text-xs text-gray-600 mb-2.5">
                                            Rejoin Table {storedTeam.teamNumber} without entering your code again:
                                        </p>
                                        <button
                                            type="button"
                                            onClick={handleRejoinUsingSavedCredentials}
                                            className="w-full bg-amber-400 hover:bg-amber-300 text-gray-950 font-black text-xs py-2.5 px-3 rounded-lg transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                                        >
                                            <span>⚡</span> Rejoin Table {storedTeam.teamNumber} Directly
                                        </button>
                                    </div>
                                )}

                                <div className="eyebrow mono">
                                    {storedTeam ? "Or enter different code" : "Player check-in"}
                                </div>
                                <h2 id="join-title" className="display">
                                    {storedTeam ? "Join another table" : "Join your team"}
                                </h2>
                                <p>
                                    Enter your table number and the 4-letter code from your printed slip.
                                </p>

                                <form
                                    action="javascript:void(0);"
                                    method="POST"
                                    onSubmit={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        handleJoin(e);
                                        return false;
                                    }}
                                    className="space-y-4"
                                >
                                    <div>
                                        <label className="join-box-label" htmlFor="modal-team-number">
                                            Table / Team Number
                                        </label>
                                        <input
                                            id="modal-team-number"
                                            type="number"
                                            inputMode="numeric"
                                            min="1"
                                            step="1"
                                            required
                                            value={teamNumber}
                                            onChange={(e) => {
                                                setTeamNumber(e.target.value);
                                                setMessage("");
                                            }}
                                            placeholder="e.g. 1"
                                            className="join-number-input"
                                        />
                                    </div>

                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="join-box-label mb-0" htmlFor="modal-team-code">
                                                4-Letter Team Code
                                            </label>
                                            <span className="text-[11px] font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                                                {teamCode.length}/4 letters
                                            </span>
                                        </div>
                                        <input
                                            id="modal-team-code"
                                            type="text"
                                            inputMode="text"
                                            autoCapitalize="characters"
                                            autoComplete="off"
                                            autoCorrect="off"
                                            spellCheck={false}
                                            maxLength={4}
                                            pattern="[A-Za-z]{4}"
                                            required
                                            value={teamCode}
                                            onChange={(e) => {
                                                setTeamCode(
                                                    e.target.value
                                                        .replace(/[^a-zA-Z]/g, "")
                                                        .toUpperCase()
                                                        .slice(0, 4)
                                                );
                                                setMessage("");
                                            }}
                                            placeholder="ABCD"
                                            className="join-code-input"
                                        />
                                        <div className="flex items-center justify-between mt-1.5 px-1 text-xs text-gray-500">
                                            <span>Enter the 4 capital letters from your slip</span>
                                            {teamCode.length === 4 ? (
                                                <span className="text-green-700 font-bold">✓ Ready</span>
                                            ) : (
                                                <span className="text-gray-400 font-mono">e.g. ABCD</span>
                                            )}
                                        </div>
                                    </div>

                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            handleJoin(e);
                                        }}
                                        disabled={isVerifying}
                                        className="button button-gold w-full text-sm font-bold h-12 rounded-xl mt-2 cursor-pointer shadow-xs"
                                    >
                                        {isVerifying ? "Verifying with Database..." : "Confirm Table →"}
                                    </button>
                                </form>

                                {message && (
                                    <p className="message" aria-live="polite">
                                        {message}
                                    </p>
                                )}
                            </>
                        )}
                    </section>
                </div>
            )}
        </main>
    );
}
