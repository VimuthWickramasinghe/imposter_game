"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { useGame } from "@/store/gameContext";
import { loadTeamsFromDatabase } from "@/lib/supabase";
import type { TeamSubmission } from "@/store/gameStore";

type TeamEntry = {
    teamNumber: number;
    teamCode: string;
};

export type ClueWarningType = 'duplicate' | 'secret_word' | 'hint_word';

export interface ClueWarning {
    type: ClueWarningType;
    word: string;
    detail: string;
    source?: string;
}

const STOP_WORDS = new Set([
    'A', 'AN', 'THE', 'AND', 'OR', 'BUT', 'NOR', 'SO', 'YET',
    'IN', 'ON', 'AT', 'TO', 'FOR', 'WITH', 'BY', 'FROM', 'OF', 'ABOUT', 'AS', 'INTO', 'LIKE', 'THROUGH', 'AFTER', 'OVER', 'BETWEEN', 'OUT', 'AGAINST', 'DURING', 'WITHOUT', 'BEFORE', 'UNDER', 'AROUND', 'AMONG',
    'IS', 'AM', 'ARE', 'WAS', 'WERE', 'BE', 'BEEN', 'BEING',
    'IT', 'ITS', 'THIS', 'THAT', 'THESE', 'THOSE',
    'HE', 'SHE', 'THEY', 'WE', 'YOU', 'I', 'ME', 'HIM', 'HER', 'US', 'THEM',
    'MY', 'YOUR', 'HIS', 'THEIR', 'OUR',
]);

function extractTokens(text: string): string[] {
    if (!text) return [];
    return text
        .toUpperCase()
        .replace(/[^A-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
}

function checkClueWarnings({
    input,
    submissions,
    currentRound,
    currentCollection,
    myTeamNumber,
    secretWord,
    hintText,
}: {
    input: string;
    submissions: TeamSubmission[];
    currentRound: number;
    currentCollection: number;
    myTeamNumber: number;
    secretWord: string;
    hintText: string;
}): ClueWarning[] {
    const warnings: ClueWarning[] = [];
    const tokens = extractTokens(input);
    if (tokens.length === 0) return warnings;

    const cleanInput = tokens.join(' ');

    // 1. DUPLICATE CHECK: against any submissions in the current round
    // Exclude the team's current submission in this active collection (since they might be editing)
    const otherSubmissions = submissions.filter(
        (s) =>
            s.roundNumber === currentRound &&
            !(s.teamNumber === myTeamNumber && s.collectionNumber === currentCollection)
    );

    const duplicateWordsFound = new Set<string>();

    for (const sub of otherSubmissions) {
        const subTokens = extractTokens(sub.answer);
        const subAnswerClean = subTokens.join(' ');
        const isOtherTeam = sub.teamNumber !== myTeamNumber;

        // Exact full-clue match
        if (cleanInput === subAnswerClean) {
            warnings.push({
                type: 'duplicate',
                word: cleanInput,
                source: isOtherTeam
                    ? `Table ${sub.teamNumber} (Collection ${sub.collectionNumber})`
                    : `Your Table (Collection ${sub.collectionNumber})`,
                detail: isOtherTeam
                    ? `This exact clue was already entered by Table ${sub.teamNumber} in Collection ${sub.collectionNumber}.`
                    : `Your table already used this exact clue in Collection ${sub.collectionNumber}.`,
            });
            tokens.forEach((t) => duplicateWordsFound.add(t));
            break;
        }

        // Token match
        for (const token of tokens) {
            if (STOP_WORDS.has(token) || token.length < 2 || duplicateWordsFound.has(token)) {
                continue;
            }

            const matchedSubToken = subTokens.find((st) => {
                if (st === token) return true;
                if (token.length >= 4 && st.length >= 4) {
                    return token.includes(st) || st.includes(token);
                }
                return false;
            });

            if (matchedSubToken) {
                duplicateWordsFound.add(token);
                warnings.push({
                    type: 'duplicate',
                    word: token,
                    source: isOtherTeam
                        ? `Table ${sub.teamNumber} (Collection ${sub.collectionNumber})`
                        : `Your Table (Collection ${sub.collectionNumber})`,
                    detail: isOtherTeam
                        ? `The word "${token}" was already entered by Table ${sub.teamNumber} in Collection ${sub.collectionNumber} ("${sub.answer}").`
                        : `Your table already used "${token}" in Collection ${sub.collectionNumber} ("${sub.answer}").`,
                });
            }
        }
    }

    // 2. SECRET WORD CHECK: if secret word is given for this round
    if (secretWord) {
        const cleanSecretWord = secretWord.toUpperCase().trim();
        const secretTokens = extractTokens(cleanSecretWord);
        const secretWordsFound = new Set<string>();

        if (cleanInput.includes(cleanSecretWord) || (cleanSecretWord.length >= 4 && cleanSecretWord.includes(cleanInput))) {
            warnings.push({
                type: 'secret_word',
                word: cleanSecretWord,
                source: cleanSecretWord,
                detail: `Your clue directly contains the secret word ("${cleanSecretWord}"). Revealing it directly gives away the answer to the imposter!`,
            });
            tokens.forEach((t) => secretWordsFound.add(t));
        } else {
            for (const token of tokens) {
                if (STOP_WORDS.has(token) || token.length < 3 || secretWordsFound.has(token)) {
                    continue;
                }

                const matchesSecretToken = secretTokens.some((st) => {
                    if (st === token) return true;
                    if (token.length >= 4 && st.length >= 4) {
                        return token.includes(st) || st.includes(token);
                    }
                    return false;
                });

                const matchesSecretWordDirectly =
                    cleanSecretWord.length >= 3 &&
                    (token === cleanSecretWord ||
                        (token.length >= 4 && cleanSecretWord.includes(token)) ||
                        (cleanSecretWord.length >= 4 && token.includes(cleanSecretWord)));

                if (matchesSecretToken || matchesSecretWordDirectly) {
                    secretWordsFound.add(token);
                    warnings.push({
                        type: 'secret_word',
                        word: token,
                        source: cleanSecretWord,
                        detail: `The word "${token}" is included in the secret word that was given ("${cleanSecretWord}"). Be careful not to reveal it!`,
                    });
                }
            }
        }
    }

    // 3. HINT CHECK: if round hint is present
    if (hintText) {
        const cleanHint = hintText.toUpperCase().trim();
        const hintTokens = extractTokens(cleanHint).filter((t) => !STOP_WORDS.has(t) && t.length >= 3);
        const hintWordsFound = new Set<string>();

        for (const token of tokens) {
            if (STOP_WORDS.has(token) || token.length < 3 || hintWordsFound.has(token)) {
                continue;
            }

            const matchedHintToken = hintTokens.find((ht) => {
                if (ht === token) return true;
                if (token.length >= 4 && ht.length >= 4) {
                    return token.includes(ht) || ht.includes(token);
                }
                return false;
            });

            if (matchedHintToken) {
                hintWordsFound.add(token);
                warnings.push({
                    type: 'hint_word',
                    word: token,
                    source: cleanHint,
                    detail: `The word "${token}" is included in the round's hint ("${cleanHint}"). Using hint words directly may look suspicious or reveal clues!`,
                });
            }
        }
    }

    return warnings;
}

function getStoredTeam(): TeamEntry | null {
    if (typeof window === "undefined") return null;
    try {
        const storedEntry = sessionStorage.getItem("imposter-team") || localStorage.getItem("imposter-team");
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
    const { state, castVote, submitAnswer, setGeneratedTeams } = useGame();
    const [team, setTeam] = useState<TeamEntry | null>(getStoredTeam);
    const [submittedWord, setSubmittedWord] = useState("");
    const [clueError, setClueError] = useState<string | null>(null);
    const [selectedVote, setSelectedVote] = useState<number | null>(null);
    const [showWarningModal, setShowWarningModal] = useState(false);
    const [pendingWarnings, setPendingWarnings] = useState<ClueWarning[]>([]);

    // Sync stored team from storage on mount
    useEffect(() => {
        const stored = getStoredTeam();
        if (stored) {
            setTeam(stored);
        }
    }, []);

    // If local state only has dummy teams, load real teams from Supabase
    useEffect(() => {
        if (state.generatedTeams.length <= 4) {
            loadTeamsFromDatabase().then((res) => {
                if (res.success && res.data.length > 0) {
                    setGeneratedTeams(res.data);
                }
            });
        }
    }, [state.generatedTeams.length, setGeneratedTeams]);

    const isGameStarted = state.isGameRunning || state.phase !== 'setup' || state.currentRound > 0;
    const myTeam = team ? state.teams.find((t) => t.id === team.teamNumber) : null;
    const currentRound = state.rounds[state.currentRound - 1];
    const hasVoted = myTeam?.votedFor !== null && myTeam?.votedFor !== undefined;

    const activeSecretWord =
        myTeam?.word ||
        currentRound?.word ||
        state.roundPlans.find((r) => r.roundNumber === state.currentRound)?.word ||
        "";

    const activeHintText =
        myTeam?.hint ||
        currentRound?.hint ||
        state.roundPlans.find((r) => r.roundNumber === state.currentRound)?.hint ||
        "";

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

    // Live validation warnings as participant types
    const liveWarnings =
        submittedWord.trim().length >= 2
            ? checkClueWarnings({
                  input: submittedWord,
                  submissions: state.submissions,
                  currentRound: state.currentRound,
                  currentCollection: state.currentCollection,
                  myTeamNumber: team?.teamNumber ?? 0,
                  secretWord: activeSecretWord,
                  hintText: activeHintText,
              })
            : [];

    const executeSubmitClue = () => {
        if (!team) return;
        const tokens = submittedWord.trim().split(/\s+/).filter(Boolean);
        submitAnswer(team.teamNumber, tokens.join(" ").toUpperCase(), state.currentCollection);
        setSubmittedWord("");
        setShowWarningModal(false);
        setPendingWarnings([]);
        setClueError(null);
    };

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

        // Check for any warnings before submitting
        const warnings = checkClueWarnings({
            input: submittedWord,
            submissions: state.submissions,
            currentRound: state.currentRound,
            currentCollection: state.currentCollection,
            myTeamNumber: team.teamNumber,
            secretWord: activeSecretWord,
            hintText: activeHintText,
        });

        if (warnings.length > 0) {
            setPendingWarnings(warnings);
            setShowWarningModal(true);
            return;
        }

        executeSubmitClue();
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

            {!team || (!myTeam && isGameStarted) ? (
                <section className="participant-panel" aria-labelledby="participant-title">
                    <div className="participant-mark" style={{ background: '#ef4444', color: '#fff' }}>🔒</div>
                    <p className="participant-label text-red-600">Access Restricted</p>
                    <h1 id="participant-title">Game in Progress</h1>
                    <p className="participant-copy">
                        {team
                            ? `Table ${team.teamNumber} was not checked in before the game started. Late entry is not permitted.`
                            : "The game has already started. New participants cannot join after start."}
                    </p>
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

                        {/* Inline live warning alert if clue has issues */}
                        {liveWarnings.length > 0 && (
                            <div className="mt-2.5 p-3 bg-amber-50 border border-amber-300 rounded-xl text-left space-y-1.5 animate-in fade-in">
                                <div className="flex items-center gap-1.5 text-amber-900 font-bold text-xs">
                                    <span>⚠️</span>
                                    <span>Notice ({liveWarnings.length} {liveWarnings.length === 1 ? 'warning' : 'warnings'})</span>
                                </div>
                                <ul className="space-y-1 text-[11px] text-amber-800">
                                    {liveWarnings.map((w, idx) => (
                                        <li key={idx} className="flex items-start gap-1.5">
                                            <span className="font-bold text-amber-600">•</span>
                                            <span>{w.detail}</span>
                                        </li>
                                    ))}
                                </ul>
                                <p className="text-[10px] text-amber-700 font-medium pt-1 border-t border-amber-200">
                                    You will be asked to confirm before submitting.
                                </p>
                            </div>
                        )}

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

            {/* Clue Warning Confirmation Modal */}
            {showWarningModal && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="warning-modal-title"
                >
                    <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-amber-300 text-left">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-10 h-10 rounded-full bg-amber-100 flex items-center justify-center text-xl text-amber-600 font-bold shrink-0">
                                ⚠️
                            </div>
                            <div>
                                <h3 id="warning-modal-title" className="text-base font-black text-gray-900 leading-tight">
                                    Check Before Submitting
                                </h3>
                                <p className="text-[11px] text-gray-500">
                                    Potential issues detected with clue &quot;{submittedWord.trim().toUpperCase()}&quot;
                                </p>
                            </div>
                        </div>

                        <div className="space-y-2 max-h-56 overflow-y-auto my-3 pr-1">
                            {pendingWarnings.map((warn, index) => (
                                <div
                                    key={index}
                                    className={`p-2.5 rounded-lg border text-xs ${
                                        warn.type === 'secret_word'
                                            ? 'bg-red-50 border-red-200 text-red-900'
                                            : warn.type === 'hint_word'
                                            ? 'bg-orange-50 border-orange-200 text-orange-900'
                                            : 'bg-amber-50 border-amber-200 text-amber-900'
                                    }`}
                                >
                                    <div className="flex items-center gap-1 font-bold text-[11px] mb-0.5">
                                        {warn.type === 'secret_word' && <span>🎯 Secret Word Conflict</span>}
                                        {warn.type === 'hint_word' && <span>💡 Hint Word Match</span>}
                                        {warn.type === 'duplicate' && <span>🔁 Already Entered</span>}
                                    </div>
                                    <p className="text-[11px] leading-relaxed">{warn.detail}</p>
                                </div>
                            ))}
                        </div>

                        <p className="text-[11px] text-gray-500 mb-4">
                            Are you sure you want to proceed with this clue, or would you like to edit it?
                        </p>

                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setShowWarningModal(false)}
                                className="flex-1 py-2.5 px-3 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 text-gray-800 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                                ✏️ Change Clue
                            </button>
                            <button
                                type="button"
                                onClick={executeSubmitClue}
                                className="flex-1 py-2.5 px-3 bg-amber-500 hover:bg-amber-600 active:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer"
                            >
                                Submit Anyway →
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}
