"use client";

import Link from "next/link";
import { useState } from "react";
import { useGame } from "@/store/gameContext";

type TeamEntry = {
    teamNumber: number;
    teamCode: string;
};

function getStoredTeam(): TeamEntry | null {
    if (typeof window === "undefined") return null;
    try {
        const storedEntry = sessionStorage.getItem("imposter-team");
        if (storedEntry) {
            const entry: unknown = JSON.parse(storedEntry);
            if (
                typeof entry === "object" &&
                entry !== null &&
                "teamNumber" in entry &&
                typeof entry.teamNumber === "number" &&
                Number.isInteger(entry.teamNumber) &&
                "teamCode" in entry &&
                typeof entry.teamCode === "string" &&
                /^[A-Z]{4}$/.test(entry.teamCode)
            ) {
                return { teamNumber: entry.teamNumber, teamCode: entry.teamCode };
            }
        }
    } catch {
        // ignore storage error
    }
    return null;
}

export default function ParticipantsPage() {
    const { state, castVote, submitAnswer } = useGame();
    const [team] = useState<TeamEntry | null>(getStoredTeam);
    const [submittedWord, setSubmittedWord] = useState("");
    const [clueError, setClueError] = useState<string | null>(null);
    const [selectedVote, setSelectedVote] = useState<number | null>(null);

    const myTeam = team ? state.teams.find((t) => t.id === team.teamNumber) : null;
    const currentRound = state.rounds[state.currentRound - 1];
    const hasVoted = myTeam?.votedFor !== null && myTeam?.votedFor !== undefined;

    // Submissions for this team in the active round
    const teamRoundSubmissions = team
        ? state.submissions.filter((s) => s.teamNumber === team.teamNumber && s.roundNumber === state.currentRound)
        : [];

    const activeCollectionSubmission = teamRoundSubmissions.find(
        (s) => s.collectionNumber === state.currentCollection
    );

    const handleVoteSubmit = () => {
        if (!selectedVote || !team) return;
        castVote(team.teamNumber, selectedVote);
    };

    const wordTokens = submittedWord.trim() ? submittedWord.trim().split(/\s+/).filter(Boolean) : [];
    const wordCount = wordTokens.length;

    const handleWordSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!team) return;

        const tokens = submittedWord.trim().split(/\s+/).filter(Boolean);
        if (tokens.length === 0) {
            setClueError("Please enter your clue.");
            return;
        }
        if (tokens.length > 3) {
            setClueError(`Maximum 3 words allowed. You entered ${tokens.length} words.`);
            return;
        }

        setClueError(null);
        submitAnswer(team.teamNumber, tokens.join(" ").toUpperCase(), state.currentCollection);
        setSubmittedWord("");
    };

    return (
        <main className="participant-page">
            <style>{`
                .participant-page{--ink:#082b4c;--blue:#07579a;--gold:#f5a800;min-height:100svh;display:grid;place-items:center;padding:24px;color:var(--ink);font-family:Arial,sans-serif;background:linear-gradient(145deg,#fff9e9,#f2f8ff)}
                .participant-panel{width:min(100%,460px);padding:30px 24px;text-align:center;border:1px solid #082b4c1c;background:#fffffffa;box-shadow:8px 8px 0 #f5a800;border-radius:16px}
                .participant-mark{width:44px;height:44px;margin:0 auto 20px;display:grid;place-items:center;color:var(--ink);background:var(--gold);font-size:24px;font-weight:800;transform:rotate(-4deg);border-radius:8px}
                .participant-label{margin:0;color:var(--blue);font-family:monospace;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
                .participant-panel h1{margin:12px 0;color:var(--ink);font-size:30px;line-height:1.1}
                .participant-number{margin:16px 0;color:var(--blue);font-size:52px;font-weight:800;line-height:1}
                .participant-copy{margin:0;color:#526679;font-size:14px;line-height:1.6}
                .participant-link{display:inline-flex;min-height:44px;margin-top:24px;padding:0 18px;align-items:center;justify-content:center;color:white;background:var(--ink);font-size:13px;font-weight:700;text-decoration:none;border-radius:8px}
                .card-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:16px 0}
            `}</style>

            {!team ? (
                <section className="participant-panel" aria-labelledby="participant-title">
                    <p className="participant-label">Player check-in</p>
                    <h1 id="participant-title">Join through the game page</h1>
                    <p className="participant-copy">Enter your team number and 4-letter code to continue.</p>
                    <Link className="participant-link" href="/">Back to the game page</Link>
                </section>
            ) : state.phase === 'setup' || state.phase === 'round-start' ? (
                <section className="participant-panel" aria-labelledby="participant-title">
                    <div className="participant-mark" aria-hidden="true">✓</div>
                    <p className="participant-label">Connected to Room {state.gameCode}</p>
                    <h1 id="participant-title">You’re at Table</h1>
                    <div className="participant-number">{team.teamNumber}</div>
                    <p className="participant-copy">
                        Waiting for host to start Round {state.currentRound + 1}. Keep this screen ready!
                    </p>
                    {state.access.mapVisibleToParticipants && (
                        <div className="mt-4 pt-4 border-t border-gray-100 text-xs text-gray-500">
                            Host has room map enabled. Total tables: {state.numTeams}
                        </div>
                    )}
                </section>
            ) : state.phase === 'discussion' ? (
                <section className="participant-panel">
                    <div className="flex items-center justify-between pb-3 border-b border-gray-100 gap-2">
                        <span className="text-xs font-mono font-bold text-gray-500">Table {team.teamNumber}</span>
                        <div className="flex items-center gap-1.5">
                            <span className="text-[11px] bg-gray-900 text-white px-2 py-0.5 rounded-md font-bold">
                                Round {state.currentRound}
                            </span>
                            <span className="text-[11px] bg-purple-600 text-white px-2 py-0.5 rounded-md font-bold">
                                Collection {state.currentCollection} / 3
                            </span>
                        </div>
                    </div>

                    {myTeam?.isImposter ? (
                        <div className="card-box bg-orange-50/80 border-orange-200 text-left">
                            <span className="text-[10px] uppercase font-bold tracking-wider text-orange-600 bg-orange-100 px-2 py-0.5 rounded">
                                Role: Imposter
                            </span>
                            <h2 className="text-xl font-black text-gray-900 mt-2 mb-1">You only get the Hint:</h2>
                            <p className="text-lg font-bold text-orange-700 italic">“{myTeam.hint || currentRound?.hint}”</p>
                            <p className="text-xs text-gray-500 mt-2">
                                Blend in with the other tables! Listen closely to their clues to guess the secret word. Clues must be 1 to 3 words.
                            </p>
                        </div>
                    ) : (
                        <div className="card-box bg-blue-50/80 border-blue-200 text-left">
                            <span className="text-[10px] uppercase font-bold tracking-wider text-blue-600 bg-blue-100 px-2 py-0.5 rounded">
                                Role: Hunter
                            </span>
                            <h2 className="text-xl font-black text-gray-900 mt-2 mb-1">Secret Word:</h2>
                            <p className="text-2xl font-mono font-black text-blue-900">{myTeam?.word || currentRound?.word}</p>
                            <p className="text-xs text-gray-500 mt-2">
                                Give clues (up to 3 words) that show you know this word without revealing it to the imposter!
                            </p>
                        </div>
                    )}

                    {/* Active Collection Status */}
                    {activeCollectionSubmission && (
                        <div className="p-3 bg-green-50 border border-green-200 rounded-xl text-left mb-3">
                            <div className="flex items-center justify-between">
                                <span className="text-[11px] font-bold text-green-800">
                                    ✓ Submitted for Collection {state.currentCollection}
                                </span>
                                <span className="text-[10px] font-mono text-green-600">
                                    {activeCollectionSubmission.timeFormatted}
                                </span>
                            </div>
                            <p className="font-mono font-bold text-gray-900 text-sm mt-1">
                                &quot;{activeCollectionSubmission.answer}&quot;
                            </p>
                            <p className="text-[10px] text-gray-400 mt-0.5">
                                You can enter a new clue below if you wish to revise it.
                            </p>
                        </div>
                    )}

                    {/* Word clue submission form */}
                    <form onSubmit={handleWordSubmit} className="mt-2 text-left">
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-xs font-bold text-gray-700">
                                Clue for Collection {state.currentCollection}
                            </label>
                            <span
                                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded ${
                                    wordCount > 3
                                        ? 'bg-red-100 text-red-700'
                                        : wordCount > 0
                                        ? 'bg-blue-100 text-blue-700'
                                        : 'bg-gray-100 text-gray-500'
                                }`}
                            >
                                {wordCount} / 3 words
                            </span>
                        </div>

                        <div className="flex gap-2">
                            <input
                                type="text"
                                value={submittedWord}
                                onChange={(e) => {
                                    setSubmittedWord(e.target.value);
                                    if (clueError) setClueError(null);
                                }}
                                placeholder={activeCollectionSubmission?.answer || "Enter clue (max 3 words)"}
                                className={`flex-1 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 ${
                                    wordCount > 3
                                        ? 'border-red-400 focus:ring-red-400 bg-red-50/30'
                                        : 'border-gray-300 focus:ring-blue-600'
                                }`}
                            />
                            <button
                                type="submit"
                                disabled={wordCount > 3 || wordCount === 0}
                                className="bg-gray-900 text-white px-3 py-2 text-xs font-bold rounded-lg hover:bg-gray-800 disabled:bg-gray-300 disabled:cursor-not-allowed transition cursor-pointer"
                            >
                                {activeCollectionSubmission ? 'Update' : 'Submit'}
                            </button>
                        </div>

                        {clueError ? (
                            <p className="text-[11px] text-red-600 font-semibold mt-1.5">{clueError}</p>
                        ) : (
                            <p className="text-[10px] text-gray-400 mt-1">
                                Give up to 3 words. Clues must not exceed 3 words.
                            </p>
                        )}
                    </form>

                    {/* History of Previous Collections in This Round */}
                    {teamRoundSubmissions.length > 0 && (
                        <div className="mt-4 pt-3 border-t border-gray-100 text-left">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">
                                Round {state.currentRound} Clues History
                            </p>
                            <div className="space-y-1.5">
                                {[1, 2, 3].map((num) => {
                                    const sub = teamRoundSubmissions.find((s) => s.collectionNumber === num);
                                    const isCurrent = state.currentCollection === num;

                                    return (
                                        <div
                                            key={num}
                                            className={`flex items-center justify-between p-2 rounded-lg text-xs ${
                                                isCurrent
                                                    ? 'bg-purple-50/80 border border-purple-200'
                                                    : sub
                                                    ? 'bg-gray-50 border border-gray-100'
                                                    : 'opacity-40 border border-dashed border-gray-200'
                                            }`}
                                        >
                                            <span className="font-semibold text-gray-700">
                                                Collection {num}
                                            </span>
                                            {sub ? (
                                                <span className="font-mono font-bold text-gray-900">
                                                    {sub.answer}{' '}
                                                    <span className="text-[10px] font-normal text-gray-400 font-sans">
                                                        ({sub.timeFormatted})
                                                    </span>
                                                </span>
                                            ) : isCurrent ? (
                                                <span className="text-purple-600 font-medium italic text-[11px]">
                                                    Active now
                                                </span>
                                            ) : (
                                                <span className="text-gray-400 italic text-[11px]">
                                                    Not yet
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}
                </section>
            ) : state.phase === 'voting' ? (
                <section className="participant-panel">
                    <p className="participant-label">Voting Phase · Round {state.currentRound}</p>
                    <h1 className="text-2xl font-bold my-2">Who is the Imposter?</h1>
                    <p className="participant-copy mb-4">Cast your table&apos;s vote for the suspicious team.</p>

                    {hasVoted ? (
                        <div className="p-4 bg-green-50 border border-green-200 rounded-xl text-green-800 font-bold text-sm">
                            ✓ Vote registered for Table {myTeam?.votedFor}! Waiting for reveal...
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-2">
                                {state.teams.map((t) => (
                                    <button
                                        key={t.id}
                                        type="button"
                                        onClick={() => setSelectedVote(t.id)}
                                        className={`py-3 px-2 rounded-xl border text-sm font-bold transition cursor-pointer ${
                                            selectedVote === t.id
                                                ? 'bg-red-600 text-white border-red-700 shadow-sm'
                                                : t.id === team.teamNumber
                                                ? 'bg-gray-100 text-gray-400 border-gray-200'
                                                : 'bg-white text-gray-800 border-gray-200 hover:border-red-300'
                                        }`}
                                    >
                                        Table {t.id} {t.id === team.teamNumber ? '(You)' : ''}
                                    </button>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={handleVoteSubmit}
                                disabled={!selectedVote}
                                className="w-full mt-2 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl disabled:bg-gray-200 disabled:text-gray-400 transition"
                            >
                                Confirm Vote →
                            </button>
                        </div>
                    )}
                </section>
            ) : state.phase === 'reveal' ? (
                <section className="participant-panel">
                    <p className="participant-label">Round {state.currentRound} Results</p>
                    <h1 className="text-2xl font-bold my-2">
                        {currentRound?.winner === 'hunters' ? '🎉 Imposter Caught!' : '🤫 Imposter Escaped!'}
                    </h1>
                    <div className="card-box bg-gray-50 border-gray-200 text-left space-y-2">
                        <p className="text-xs text-gray-500">
                            Secret Word: <span className="font-mono font-bold text-gray-900">{currentRound?.word}</span>
                        </p>
                        <p className="text-xs text-gray-500">
                            Imposter was: <strong className="text-red-600">Table {currentRound?.imposterTeamId}</strong>
                        </p>
                        <p className="text-xs text-gray-500">
                            Your score: <strong className="text-blue-600">{myTeam?.score ?? 0} points</strong>
                        </p>
                    </div>
                    <p className="text-xs text-gray-400 mt-2">Waiting for host to proceed to next round...</p>
                </section>
            ) : (
                <section className="participant-panel">
                    <p className="participant-label">Game Completed</p>
                    <h1 className="text-3xl font-black my-2">🏆 Final Score</h1>
                    <div className="card-box">
                        <p className="text-lg font-bold text-gray-900">Your Table: {team.teamNumber}</p>
                        <p className="text-3xl font-black text-amber-500 my-1">{myTeam?.score ?? 0} pts</p>
                    </div>
                    <Link className="participant-link" href="/">Back to Home</Link>
                </section>
            )}
        </main>
    );
}
