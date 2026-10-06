"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useGame } from "@/store/gameContext";
import { loadTeamsFromDatabase } from "@/lib/supabase";

const steps = [
    ["01", "Join", "Pick your table and sign in to your group."],
    ["02", "Get a clue", "Your team sees a word or a hint imposter has tag but keep it secret."],
    ["03", "Call the bluff", "Share clues. Find the imposter."],
    ["04", "Win the gift", "If tie a raffel draw will be done"],

];

export default function Home() {
    const router = useRouter();
    const { state, registerParticipant, setGeneratedTeams } = useGame();
    const [joinOpen, setJoinOpen] = useState(false);
    const [teamCode, setTeamCode] = useState("");
    const [teamNumber, setTeamNumber] = useState("");
    const [message, setMessage] = useState("");
    const [isVerifying, setIsVerifying] = useState(false);

    async function handleJoin(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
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

        setIsVerifying(true);

        // 1. Check local state teams
        let targetTeam = state.generatedTeams.find((t) => t.teamNumber === number);
        let isValid =
            (targetTeam && targetTeam.teamCode.toUpperCase() === code) ||
            (state.gameCode && state.gameCode.toUpperCase() === code);

        // 2. If not matched in local browser memory, fetch from Supabase database
        if (!isValid) {
            try {
                const dbRes = await loadTeamsFromDatabase();
                if (dbRes.success && dbRes.data.length > 0) {
                    setGeneratedTeams(dbRes.data);
                    const dbTeam = dbRes.data.find((t) => t.teamNumber === number);
                    if (dbTeam && dbTeam.teamCode.toUpperCase() === code) {
                        isValid = true;
                        targetTeam = dbTeam;
                    }
                }
            } catch (err) {
                console.error("Database lookup error:", err);
            }
        }

        setIsVerifying(false);

        if (!isValid) {
            setMessage(`Invalid code for Team ${number}. Please verify the code on your printed team slip.`);
            return;
        }

        registerParticipant(number, code);

        sessionStorage.setItem(
            "imposter-team",
            JSON.stringify({ teamNumber: number, teamCode: code }),
        );
        setJoinOpen(false);
        router.push("/participants");
    }

    return (
        <main className="landing">
            <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Archivo+Black&family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        :root{--ink:#082b4c;--blue:#07579a;--gold:#f5a800;--orange:#f36b32;--paper:#fff9e9}
        *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0}
        .landing{min-height:100vh;color:var(--ink);font-family:'DM Sans',sans-serif;background:linear-gradient(145deg,#fff9e9 0%,#fffdf8 45%,#f2f8ff 100%)}
        .landing button,.landing input{font:inherit}.landing button{cursor:pointer}.display{font-family:'Archivo Black',Impact,sans-serif}.mono{font-family:'JetBrains Mono',monospace}
        .topbar,.hero,.final-cta{width:min(1160px,calc(100% - 48px));margin:auto}.topbar{min-height:88px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #082b4c20}
        .brand{display:flex;align-items:center;gap:12px;color:var(--ink);text-decoration:none}.brand-mark{position:relative;width:38px;height:38px;background:var(--gold);transform:rotate(-5deg);box-shadow:4px 4px 0 var(--ink)}
        .brand-mark:before,.brand-mark:after{content:'';position:absolute;width:9px;height:9px;border:2px solid var(--ink)}.brand-mark:before{top:6px;left:6px}.brand-mark:after{right:6px;bottom:6px}
        .brand-name{font-size:13px;line-height:1.08;letter-spacing:.04em}.nav{display:flex;align-items:center;gap:16px}.nav a{color:#526679;text-decoration:none;font-size:13px;font-weight:600}.nav a:hover{color:var(--orange)}
        .button{min-height:48px;padding:0 22px;border:0;display:inline-flex;align-items:center;justify-content:center;gap:12px;color:white;background:var(--ink);font-size:13px;font-weight:700;transition:transform .18s,background .18s}.button:hover{transform:translateY(-2px);background:var(--blue)}.button-gold{color:var(--ink);background:var(--gold);box-shadow:4px 4px 0 var(--ink)}.button-gold:hover{color:var(--ink);background:#ffc43d}
        .hero{position:relative;min-height:610px;padding:64px 0 82px;display:grid;grid-template-columns:1fr .92fr;align-items:center;gap:72px}.hero:before{position:absolute;inset:0 -40px;z-index:0;content:'';pointer-events:none;opacity:.32;background-image:radial-gradient(#e3ad49 1px,transparent 1px);background-size:24px 24px;mask-image:linear-gradient(90deg,transparent,#000 45%)}
        .hero-copy,.photo-stage{position:relative;z-index:1}.eyebrow{display:inline-flex;align-items:center;gap:10px;color:var(--blue);font-size:11px;font-weight:700;letter-spacing:.15em;text-transform:uppercase}.eyebrow:before{width:24px;height:3px;content:'';background:var(--orange)}
        .hero h1{max-width:600px;margin:22px 0 18px;font-size:72px;line-height:.96;font-weight:400;letter-spacing:0}.hero h1 span{display:block;color:var(--orange)}.hero-copy>p{max-width:470px;margin:0;color:#556a7e;font-size:17px;line-height:1.7}
        .hero-actions{display:flex;align-items:center;gap:22px;margin-top:30px}.text-link{padding:8px 0;color:var(--ink);font-size:13px;font-weight:700;text-decoration:none;border-bottom:1px solid var(--gold)}.text-link:hover{color:var(--orange)}.hero-note{margin-top:28px;color:#8291a0;font-size:10px;letter-spacing:.09em}
        .photo-stage{min-height:420px}.photo{position:absolute;overflow:hidden;border:6px solid white;background:#e5eef4;box-shadow:0 14px 34px #082b4c29}.photo img{display:block;width:100%;height:100%;object-fit:cover}.photo-main{top:22px;right:12px;width:74%;height:315px;transform:rotate(2deg)}.photo-small{left:4px;bottom:24px;width:43%;height:195px;transform:rotate(-5deg)}.photo-side{right:0;bottom:0;width:40%;height:160px;transform:rotate(4deg)}
        .photo-stage{position:relative;min-height:0;aspect-ratio:1.9/1;margin-top:4px}.photo{position:absolute;inset:0;overflow:hidden;border:6px solid white;background:#e5eef4;box-shadow:0 14px 34px #082b4c29}.photo img{display:block;width:100%;height:100%;object-fit:cover}.photo-main{width:100%;height:100%;transform:rotate(-1deg)}
        .photo-stage{position:relative;min-height:0;aspect-ratio:1.9/1;margin-top:4px}.photo{position:absolute;inset:0;overflow:hidden;border:6px solid white;background:#082b4c;box-shadow:0 14px 34px #082b4c29}.photo img{display:block;width:100%;height:100%;object-fit:contain}.photo-main{width:100%;height:100%;transform:rotate(-1deg)}
        .strip{padding:23px max(24px,calc((100% - 1160px)/2));display:flex;align-items:center;gap:18px;color:white;background:var(--ink)}.strip strong{color:var(--gold);font-size:13px;letter-spacing:.12em}.strip span:last-child{color:#cfdeea;font-size:13px}.diamond{width:10px;height:10px;flex:none;background:var(--orange);transform:rotate(45deg)}
        .steps-section{padding:90px 24px 96px}.inner{width:min(1160px,100%);margin:auto}.section-heading{margin-bottom:42px;display:flex;align-items:end;justify-content:space-between;gap:30px}.section-heading h2{max-width:500px;margin:13px 0 0;font-size:44px;line-height:1.04}.section-heading>p{max-width:340px;margin:0 0 4px;color:#617487;font-size:14px;line-height:1.7}
        .steps-grid{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid #082b4c33;border-bottom:1px solid #082b4c33}.step{min-height:214px;padding:24px 24px 26px 0}.step+.step{padding-left:24px;border-left:1px solid #082b4c33}.step-number{color:var(--orange);font-size:12px;letter-spacing:.11em}.step-mark{width:38px;height:38px;margin:22px 0 18px;display:grid;place-items:center;color:var(--ink);background:#ffe2a0;font-size:16px;transform:rotate(-4deg)}.step:nth-child(2) .step-mark{background:#cce5f5;transform:rotate(5deg)}.step:nth-child(3) .step-mark{background:#ffd3c1;transform:rotate(-7deg)}.step:nth-child(4) .step-mark{color:white;background:var(--blue);transform:rotate(4deg)}.step h3{margin:0 0 8px;font-size:17px}.step p{max-width:230px;margin:0;color:#64778a;font-size:13px;line-height:1.65}
        .twist{position:relative;overflow:hidden;padding:76px 24px;color:white;background:var(--blue)}.twist:after{position:absolute;top:-70px;right:-30px;width:220px;height:220px;content:'';border:2px solid #ffffff3d;transform:rotate(28deg)}.twist-inner{position:relative;z-index:1;width:min(1160px,100%);margin:auto;display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:64px}.twist h2{margin:14px 0 0;font-size:43px;line-height:1.08}.twist-copy{padding-left:28px;border-left:2px solid var(--gold);color:#d9e8f4;font-size:15px;line-height:1.8}.twist-copy strong{color:white}
        .final-cta{padding:86px 0 76px;display:flex;align-items:center;justify-content:space-between;gap:30px}.final-cta h2{margin:12px 0 0;font-size:39px;line-height:1.08}.footer{padding:20px 24px;color:#d2deea;background:#061f37}.footer-inner{width:min(1160px,100%);margin:auto;display:flex;align-items:center;justify-content:space-between;gap:20px;font-size:11px}.footer a{color:var(--gold);text-decoration:none}
        .backdrop{position:fixed;inset:0;z-index:99999;padding:16px;display:flex;align-items:center;justify-content:center;background:rgba(5,28,48,0.8);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);overflow-y:auto}
        .modal{position:relative;width:min(440px,calc(100% - 24px));max-height:90vh;overflow-y:auto;padding:28px 22px;color:#082b4c;background:#ffffff;border:2px solid #082b4c;border-radius:18px;box-shadow:0 20px 40px rgba(0,0,0,0.3),6px 6px 0 #f5a800;margin:auto}
        .close{position:absolute;top:12px;right:12px;width:38px;height:38px;border:0;color:#082b4c;background:transparent;font-size:28px;display:flex;align-items:center;justify-content:center;cursor:pointer;line-height:1}
        .close:hover{opacity:0.7}
        .modal h2{margin:10px 0 6px;font-size:26px;line-height:1.1;color:#082b4c}
        .modal p{color:#556a7e;font-size:13px;line-height:1.5;margin:0 0 16px}
        .field-group{margin-bottom:14px;text-align:left}
        .field-group label{display:block;margin-bottom:6px;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#082b4c}
        .modal input{width:100%;height:52px;padding:0 14px;border:2px solid #b8c4ce;border-radius:10px;outline:0;color:#082b4c!important;background:#ffffff!important;font-size:18px;font-weight:700;-webkit-appearance:none;appearance:none;box-sizing:border-box}
        .modal input:focus{border-color:#07579a;box-shadow:0 0 0 3px rgba(7,87,154,0.2)}
        .modal form .button{width:100%;margin-top:16px;height:52px;border-radius:10px;font-size:14px;font-weight:800}
        .modal .message{min-height:20px;margin-top:12px;margin-bottom:0;color:#d9381e;font-size:12px;font-weight:700;line-height:1.4}
        @media(max-width:800px){.topbar{min-height:72px}.nav{gap:10px}.hero{min-height:auto;grid-template-columns:1fr;gap:20px;padding:48px 0}.hero h1{font-size:52px}.photo-stage{width:100%}.steps-grid{grid-template-columns:repeat(2,1fr)}.step{padding-bottom:30px}.step:nth-child(3){padding-left:0;border-left:0;border-top:1px solid #082b4c33}.step:nth-child(4){border-top:1px solid #082b4c33}.twist-inner{grid-template-columns:1fr;gap:25px}.twist-copy{max-width:570px}}
        @media(max-width:520px){.topbar,.hero,.final-cta{width:calc(100% - 32px)}.brand-name{font-size:11px}.topbar .button{min-height:38px;padding:0 12px;font-size:11px}.hero{padding-top:36px}.hero h1{margin-top:14px;font-size:42px}.hero-copy>p{font-size:15px}.hero-actions{align-items:flex-start;flex-direction:column;gap:12px}.photo-stage{aspect-ratio:1.75/1}.strip{align-items:flex-start;padding:17px 18px;gap:11px}.strip span:last-child{font-size:11px;line-height:1.5}.steps-section{padding:54px 16px}.section-heading{align-items:flex-start;flex-direction:column;gap:14px;margin-bottom:28px}.section-heading h2,.twist h2{font-size:32px}.section-heading>p{font-size:13px}.steps-grid{grid-template-columns:1fr}.step,.step+.step{min-height:auto;padding:20px 0;border-left:0;border-top:1px solid #082b4c33}.step:first-child{border-top:0}.step-mark{margin:15px 0 13px}.step p{max-width:none}.twist{padding:48px 16px}.twist-copy{padding-left:18px;font-size:13px}.final-cta{align-items:flex-start;flex-direction:column;padding:52px 0}.final-cta h2{font-size:30px}.footer-inner{align-items:flex-start;flex-direction:column;gap:8px}}
        .strip,.twist,.final-cta,.footer{display:none}
        .landing{width:100%;min-height:100svh;margin:0 auto;background:linear-gradient(155deg,#fff9e9 0%,#fffdf8 56%,#eef6ff 100%)}
        .topbar,.hero{width:calc(100% - 36px)}.topbar{min-height:68px}.nav{gap:0}.nav a:not(.button){display:none}.topbar .button{min-height:40px;padding:0 14px;font-size:12px}
        .hero{min-height:0;grid-template-columns:1fr;gap:12px;padding:34px 0 22px}.hero h1{margin:16px 0 12px;font-size:42px;line-height:1}.hero-copy>p{font-size:14px;line-height:1.55}.hero-actions{margin-top:18px;gap:16px}.hero-note{margin-top:18px}
        .photo-stage{width:100%;min-height:208px;margin-top:4px}.photo-main{top:8px;right:4%;width:86%;height:184px}.photo-number{top:19px;left:0;width:48px;height:48px;font-size:21px}
        .steps-section{padding:30px 18px 38px}.section-heading{margin-bottom:16px}.section-heading h2{font-size:29px}.section-heading>p{display:none}.steps-grid{grid-template-columns:1fr;border-bottom:0}.step,.step+.step{min-height:0;padding:13px 0;display:grid;grid-template-columns:36px 1fr;column-gap:10px;border-left:0;border-top:1px solid #082b4c24}.step:first-child{border-top:0}.step-number{grid-row:1 / span 2;align-self:center}.step-mark{display:none}.step h3{margin:0;font-size:14px}.step p{grid-column:2;max-width:none;font-size:12px;line-height:1.4}
        .backdrop{padding:16px}.modal{padding:28px 22px}
                @media(min-width:760px){
                    body{background:#e8eef3}.landing{overflow:hidden;background:linear-gradient(145deg,#fff9e9 0%,#fffdf8 45%,#f2f8ff 100%)}
                    .topbar,.hero,.final-cta{width:min(1160px,calc(100% - 48px))}.topbar{min-height:88px}.nav{gap:34px}.nav a:not(.button){display:block}
                    .hero{min-height:560px;padding:54px 0 62px;grid-template-columns:1fr .92fr;gap:52px}.hero h1{font-size:clamp(52px,6vw,72px)}.hero-copy>p{font-size:16px}
                    .photo-stage{margin:0}
                    .strip{display:flex;padding:21px max(24px,calc((100% - 1160px)/2))}.steps-section{padding:76px 24px 82px}.section-heading{align-items:end;flex-direction:row}.section-heading h2{font-size:40px}.section-heading>p{display:block}.steps-grid{grid-template-columns:repeat(4,1fr)}.step,.step+.step{min-height:196px;padding:22px 18px 24px 0}.step+.step{padding-left:18px;border-left:1px solid #082b4c33}.step-mark{display:grid}.step p{max-width:230px}
                    .twist{display:block;padding:64px 24px}.twist-inner{grid-template-columns:1fr 1fr;gap:48px}.twist h2{font-size:40px}.twist-copy{max-width:none;padding-left:24px;font-size:14px}
                    .final-cta{display:flex;padding:70px 0 62px;align-items:center;flex-direction:row}.final-cta h2{font-size:36px}.footer{display:block}.footer-inner{align-items:center;flex-direction:row}
                }
        @media(prefers-reduced-motion:reduce){*,*:before,*:after{scroll-behavior:auto!important;transition-duration:.01ms!important}}
      `}</style>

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
                    <Link href="/admin" className="text-xs font-bold text-gray-700 hover:text-black py-2 px-3 rounded-lg border border-gray-300 hover:bg-gray-50 transition">
                        Host Admin ⚙
                    </Link>
                    <button
                        type="button"
                        className="button"
                        onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setJoinOpen(true);
                        }}
                    >
                        Join a game <span aria-hidden="true">↗</span>
                    </button>
                </nav>
            </header>

            <section className="hero" id="top">
                <div className="hero-copy">
                    <h1 className="display">
                        Find the<span>IMPOSTER</span>
                    </h1>
                    <p>
                        Most teams know the word. Imposter only gets a hint. First to guess
                        wins If the Imposter servives they win it
                    </p>
                    <div className="hero-actions">
                        <button
                            type="button"
                            className="button button-gold"
                            onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setJoinOpen(true);
                            }}
                        >
                            Join the game <span aria-hidden="true">→</span>
                        </button>
                        <a className="text-link" href="#how-to-play">
                            See how it works ↓
                        </a>
                    </div>
                </div>
                <div
                    className="photo-stage"
                    aria-label="Illustrated imposter game room"
                >
                    <div className="photo photo-main">
                        <img
                            src="/landingpage%20image.jpg"
                            alt="An illustrated game room filled with teams playing at numbered tables"
                        />
                    </div>
                </div>
            </section>

            <div className="strip">
                <span className="diamond" aria-hidden="true" />
                <strong className="mono">ONE TABLE. ONE TEAM.</strong>
                <span>Trust your clues. Question everything else.</span>
            </div>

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
                            Work together to find the team that only got a hint. The trick is
                            giving a clue that says enough, but not too much.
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

            <footer className="footer">
                <div className="footer-inner mono">
                    <span>FIND THE IMPOSTERS</span>
                    <a href="#top">Back to top ↑</a>
                </div>
            </footer>

            {joinOpen && (
                <div
                    className="backdrop"
                    role="presentation"
                    onClick={(event) => {
                        if (event.target === event.currentTarget) {
                            setJoinOpen(false);
                        }
                    }}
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
                        <div className="eyebrow mono">Player check-in</div>
                        <h2 id="join-title" className="display">
                            Join your team
                        </h2>
                        <p>
                            Enter your table number and the 4-letter code from your printed slip.
                        </p>
                        <form onSubmit={handleJoin}>
                            <div className="field-group">
                                <label htmlFor="team-number">Table / Team Number</label>
                                <input
                                    id="team-number"
                                    type="number"
                                    inputMode="numeric"
                                    min="1"
                                    step="1"
                                    required
                                    value={teamNumber}
                                    onChange={(event) => {
                                        setTeamNumber(event.target.value);
                                        setMessage("");
                                    }}
                                    placeholder="e.g. 1"
                                />
                            </div>
                            <div className="field-group">
                                <label htmlFor="team-code">4-Letter Team Code</label>
                                <input
                                    id="team-code"
                                    type="text"
                                    inputMode="text"
                                    autoCapitalize="characters"
                                    autoComplete="off"
                                    spellCheck={false}
                                    maxLength={4}
                                    pattern="[A-Za-z]{4}"
                                    required
                                    value={teamCode}
                                    onChange={(event) => {
                                        setTeamCode(
                                            event.target.value
                                                .replace(/[^a-z]/gi, "")
                                                .slice(0, 4)
                                                .toUpperCase(),
                                        );
                                        setMessage("");
                                    }}
                                    placeholder="e.g. ABCD"
                                />
                            </div>
                            <button className="button button-gold" type="submit" disabled={isVerifying}>
                                {isVerifying ? "Verifying with Database..." : "Confirm Table →"}
                            </button>
                        </form>
                        {message && (
                            <p className="message" aria-live="polite">
                                {message}
                            </p>
                        )}
                    </section>
                </div>
            )}
        </main>
    );
}
