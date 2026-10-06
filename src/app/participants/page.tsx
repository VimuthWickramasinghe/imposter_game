"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type TeamEntry = {
    teamNumber: number;
    teamCode: string;
};

export default function ParticipantsPage() {
    const [team, setTeam] = useState<TeamEntry | null>(null);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        const storedEntry = sessionStorage.getItem("imposter-team");

        if (storedEntry) {
            try {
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
                    setTeam({ teamNumber: entry.teamNumber, teamCode: entry.teamCode });
                }
            } catch {
                sessionStorage.removeItem("imposter-team");
            }
        }

        setReady(true);
    }, []);

    return (
        <main className="participant-page">
            <style>{`
                .participant-page{--ink:#082b4c;--blue:#07579a;--gold:#f5a800;min-height:100svh;display:grid;place-items:center;padding:24px;color:var(--ink);font-family:Arial,sans-serif;background:linear-gradient(145deg,#fff9e9,#f2f8ff)}
                .participant-panel{width:min(100%,420px);padding:30px 24px;text-align:center;border:1px solid #082b4c1c;background:#ffffffd9;box-shadow:8px 8px 0 #f5a800}
                .participant-mark{width:44px;height:44px;margin:0 auto 20px;display:grid;place-items:center;color:var(--ink);background:var(--gold);font-size:24px;font-weight:800;transform:rotate(-4deg)}
                .participant-label{margin:0;color:var(--blue);font-family:monospace;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}
                .participant-panel h1{margin:12px 0;color:var(--ink);font-size:30px;line-height:1.1}
                .participant-number{margin:20px 0;color:var(--blue);font-size:56px;font-weight:800;line-height:1}
                .participant-copy{margin:0;color:#526679;font-size:14px;line-height:1.6}
                .participant-link{display:inline-flex;min-height:44px;margin-top:24px;padding:0 18px;align-items:center;justify-content:center;color:white;background:var(--ink);font-size:13px;font-weight:700;text-decoration:none}
            `}</style>

            {!ready ? (
                <section className="participant-panel" aria-live="polite">
                    <p className="participant-label">Player check-in</p>
                    <h1>Loading your team…</h1>
                </section>
            ) : team ? (
                <section className="participant-panel" aria-labelledby="participant-title">
                    <div className="participant-mark" aria-hidden="true">✓</div>
                    <p className="participant-label">Player check-in</p>
                    <h1 id="participant-title">You’re on team</h1>
                    <div className="participant-number">{team.teamNumber}</div>
                    <p className="participant-copy">Keep this screen open. Your host will start the game shortly.</p>
                </section>
            ) : (
                <section className="participant-panel" aria-labelledby="participant-title">
                    <p className="participant-label">Player check-in</p>
                    <h1 id="participant-title">Join through the game page</h1>
                    <p className="participant-copy">Enter your team number and 4-letter code to continue.</p>
                    <Link className="participant-link" href="/">Back to the game page</Link>
                </section>
            )}
        </main>
    );
}
