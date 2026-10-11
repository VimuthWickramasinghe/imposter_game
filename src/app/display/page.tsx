"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useGame } from '@/store/gameContext';
import { joinAddress, normalizeJoinUrl } from '@/lib/join-url';
import type { Team } from '@/lib/game-model';
import PrizeWheel from './PrizeWheel';
import s from './display.module.css';

const cx = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(' ');
const hasVoted = (team: Team) => team.hasVoted ?? team.votedFor !== null;

function Icon({ name }: { name: 'expand' | 'close' | 'arrow' | 'check' | 'qr' | 'trophy' }) {
  const paths = {
    expand: 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5', close: 'm6 6 12 12M6 18 18 6',
    arrow: 'M5 12h14m-6-6 6 6-6 6', check: 'm5 12 4 4L19 6',
    qr: 'M3 3h6v6H3zm12 0h6v6h-6zM3 15h6v6H3zm12 0h3v3h3v3h-6zm6-3v3m-9 3v3',
    trophy: 'M8 3h8v7a4 4 0 0 1-8 0V3zm0 2H4v3a4 4 0 0 0 4 4m8-7h4v3a4 4 0 0 1-4 4m-4 2v6m-4 1h8',
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function Progress({ value, total, label }: { value: number; total: number; label: string }) {
  return <div className={s.progress} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total || 1} aria-valuenow={value}>
    <span style={{ width: `${total ? Math.min(100, value / total * 100) : 0}%` }} />
  </div>;
}

function QrCode({ url }: { url: string }) {
  const [failedUrl, setFailedUrl] = useState('');
  return <div className={s.qrImage}>
    {!url ? <span className={s.qrPlaceholder}>Preparing your QR code…</span> : failedUrl === url ?
      <span className={s.qrPlaceholder}>Open the address below to join.</span> :
      <Image src={`/api/qr?url=${encodeURIComponent(url)}`} width={640} height={640} unoptimized
        alt="Scan QR code to join the game" onError={() => setFailedUrl(url)} />}
  </div>;
}

function StageDialog({ title, onClose, children, className }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={cx(s.dialog, className)} aria-label={title} onCancel={onClose}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <button type="button" className={s.closeButton} onClick={onClose} aria-label="Close dialog"><Icon name="close" /></button>
    {children}
  </dialog>;
}

function Leaderboard({ teams, leadingIds, awards }: { teams: Team[]; leadingIds: number[]; awards?: Record<number, number> }) {
  return <ol className={s.leaderboard} aria-label="Leaderboard">
    {teams.map((team, index) => {
      const rank = teams.findIndex(t => t.score === team.score) + 1;
      return <li key={team.id} className={cx(s.scoreRow, leadingIds.includes(team.id) && s.scoreLeader)}>
        <span className={s.rank}>{index === 0 && team.score > 0 ? <Icon name="trophy" /> : String(rank).padStart(2, '0')}</span>
        <span className={s.scoreIdentity}><strong>Table {team.id}</strong><small>{team.name}</small></span>
        {(awards?.[team.id] ?? 0) > 0 && <span className={s.award}>+{awards![team.id]}</span>}
        <span className={s.scoreValue}>{team.score}<small>pts</small></span>
      </li>;
    })}
  </ol>;
}

export default function DisplayPage() {
  const { state, isReady, connection } = useGame();
  const [loginUrl, setLoginUrl] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [screenError, setScreenError] = useState('');
  const [popup, setPopup] = useState<{ scope: string; type: 'wheel'; teamId?: number } | null>(null);
  const scope = `${state.gameId}:${state.currentRound}:${state.currentCollection}:${state.phase}`;
  const activePopup = popup?.scope === scope ? popup : null;
  const closePopup = useCallback(() => setPopup(null), []);
  const openPopup = (type: 'wheel', teamId?: number) => setPopup({ scope, type, teamId });

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/config', { cache: 'no-store', signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Config unavailable');
        const config = await response.json();
        setLoginUrl(normalizeJoinUrl(config.loginUrl || '') || window.location.origin);
      })
      .catch(() => { if (!controller.signal.aborted) setLoginUrl(window.location.origin); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const update = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', update);
    return () => document.removeEventListener('fullscreenchange', update);
  }, []);
  const toggleFullscreen = async () => {
    setScreenError('');
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setScreenError('Fullscreen is unavailable in this browser. You can still use the stage display.'); }
  };

  const counts = useMemo(() => {
    const result = new Map<number, number>();
    state.participants.forEach(player => result.set(player.teamNumber, (result.get(player.teamNumber) || 0) + 1));
    return result;
  }, [state.participants]);
  const teams = state.teams;
  const readyTables = teams.filter(team => counts.has(team.id)).length;
  const standings = [...teams].sort((a, b) => b.score - a.score || a.id - b.id);
  const topScore = standings[0]?.score || 0;
  const leaders = topScore > 0 ? standings.filter(team => team.score === topScore) : [];
  const leaderIds = leaders.map(team => team.id);
  const round = state.rounds[state.currentRound - 1];
  const clues = state.submissions.filter(sub => sub.roundNumber === state.currentRound && sub.collectionNumber === state.currentCollection);
  const votedCount = teams.filter(hasVoted).length;
  const isResults = state.phase === 'reveal' || state.phase === 'finished';
  const isFinished = state.phase === 'finished';
  const activeStep = state.phase === 'setup' ? 0 : ['round-start', 'discussion'].includes(state.phase) ? 1 : state.phase === 'voting' ? 2 : 3;
  const steps = ['Check in', 'Share clues', 'Cast your vote', 'The reveal'];
  const imposters = round?.imposterTeamIds.length ? round.imposterTeamIds : round?.imposterTeamId ? [round.imposterTeamId] : [];
  const showTimer = ['discussion', 'voting'].includes(state.phase) && (state.timerIsRunning || state.timerFinished);

  return <main className={s.page} data-many-tables={teams.length > 8}>
    <div className={s.shell}>
      <header className={s.header}>
        <div className={s.brand}>
          <span className={s.brandMark} aria-hidden="true"><i /><i /></span>
          <div><span className={s.eyebrow}>THE ROOM IS YOUR PLAYGROUND</span><h1>FIND THE IMPOSTER</h1></div>
        </div>
        <div className={s.headerActions}>
          <span className={cx(s.liveBadge, connection !== 'connected' && s.offlineBadge)}><i />{connection === 'connected' ? 'Live display' : 'Reconnecting'}</span>
          <button type="button" className={s.controlButton} onClick={() => void toggleFullscreen()}><Icon name="expand" />{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
          <Link className={s.adminLink} href="/admin">Host controls <Icon name="arrow" /></Link>
        </div>
      </header>

      <nav className={s.stageNav} aria-label="Game progress"><ol>
        {steps.map((step, index) => <li key={step} className={cx(index === activeStep && s.currentStep, index < activeStep && s.completeStep)} aria-current={index === activeStep ? 'step' : undefined}>
          <span>{index < activeStep ? <Icon name="check" /> : String(index + 1).padStart(2, '0')}</span>{step}
        </li>)}
      </ol><span className={s.roundLabel}>{state.currentRound > 0 ? `ROUND ${String(state.currentRound).padStart(2, '0')} / ${String(state.totalRounds).padStart(2, '0')}` : 'THE GAME IS ABOUT TO BEGIN'}</span></nav>
      {screenError && <p role="alert" className={s.screenError}>{screenError}</p>}

      {!isReady ? <section className={s.loadingPanel}><span className={s.eyebrow}>GETTING THE ROOM READY</span><h2>Connecting to the game…</h2><p>The latest tables and round will appear here.</p></section> :
        state.phase === 'setup' ? <>
          <section className={s.joinHero} aria-labelledby="join-heading">
            <div className={s.joinCopy}>
              <span className={s.pill}><i />TAKE YOUR SEAT. JOIN YOUR TEAM.</span>
              <h2 id="join-heading">Your table.<br /><em>Your team.</em></h2>
              <p>One of you is hiding something.<br />Let’s find out who.</p>
              <ol className={s.joinSteps}>
                <li><span>01</span><p>Scan the QR code with your phone.</p></li>
                <li><span>02</span><p>Enter your table number and the <strong>4-letter code</strong> on your slip.</p></li>
                <li><span>03</span><p>Keep your screen ready. The host will start the round.</p></li>
              </ol>
            </div>
            <div className={s.joinPanel}>
              <span className={s.qrCaption}>YOUR WAY INTO THE GAME</span>
              <div className={s.qrButton}><QrCode url={loginUrl} /></div>
              <a href={loginUrl || undefined} className={s.joinAddress} target="_blank" rel="noreferrer">{joinAddress(loginUrl) || 'Getting the game address…'}</a>
            </div>
          </section>

          <section className={s.rosterSection} aria-labelledby="roster-heading">
            <div className={s.sectionHeading}><div><span className={s.eyebrow}>THE ROOM IS FILLING UP</span><h3 id="roster-heading">Who’s at the table?</h3></div>
              <div className={s.roomStats}><span><strong>{state.participants.length}</strong> players checked in</span><span><strong>{readyTables}<small> / {teams.length}</small></strong> tables ready</span></div>
            </div>
            <Progress value={readyTables} total={teams.length} label="Tables checked in" />
            <div className={cx(s.rosterGrid, teams.length > 8 && s.denseGrid)}>
              {teams.map(team => {
                const count = counts.get(team.id) || 0;
                return <article key={team.id} className={cx(s.tableCard, count > 0 && s.readyCard)}>
                  <div className={s.tableCardTop}><span>TABLE</span><span className={cx(s.tableState, count > 0 && s.tableReady)}>{count ? <><Icon name="check" />Ready</> : 'Waiting'}</span></div>
                  <div className={s.tableCardBody}><strong>{String(team.id).padStart(2, '0')}</strong><span><b>{count}</b> {count === 1 ? 'player' : 'players'}</span></div>
                  <p>{team.name}</p>
                </article>;
              })}
            </div>
          </section>
          <aside className={s.howItWorks}><span className={s.eyebrow}>HOW THE GAME GOES</span>
            <div><b>Get your role.</b><span>Word for hunters. Hint for imposters.</span></div>
            <div><b>Play it cool.</b><span>Share a clue in one to three words.</span></div>
            <div><b>Trust your instincts.</b><span>One vote per table. Then the reveal.</span></div>
          </aside>
        </> : ['discussion', 'round-start'].includes(state.phase) ? <>
          <section className={s.phaseHeader}><div><span className={s.pill}>ROUND {state.currentRound} · COLLECTION {state.currentCollection} OF 3</span><h2>Say a little.<br /><em>Reveal a lot.</em></h2><p>Up to three words. Every clue counts.</p></div>
            <div className={s.phaseProgress}><span className={s.eyebrow}>COLLECTION {state.currentCollection} CLUES</span><strong>{clues.length}<small> / {teams.length}</small></strong><Progress value={clues.length} total={teams.length} label="Clues submitted" /><span>{clues.length === teams.length ? 'Every table has shared a clue.' : `${teams.length - clues.length} ${teams.length - clues.length === 1 ? 'table is' : 'tables are'} still thinking.`}</span></div>
          </section>
          <div className={s.boardToolbar}><div className={s.collectionTabs} role="group" aria-label="Clue collections">{[1, 2, 3].map(number => <button key={number} type="button" aria-pressed={state.currentCollection === number}
            className={cx(state.currentCollection === number && s.selectedTab)} style={{ pointerEvents: 'none' }}>
            Collection {number}{number === state.currentCollection ? <span>LIVE</span> : number < state.currentCollection ? <span>DONE</span> : <span>UPCOMING</span>}
          </button>)}</div><span className={s.boardHint}>All collection clues are shown live on the cards</span></div>
          <div className={cx(s.clueGrid, teams.length > 8 && s.denseGrid)}>
            {teams.map(team => {
              const c1 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 1);
              const c2 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 2);
              const c3 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 3);
              const currentClue = state.currentCollection === 1 ? c1 : state.currentCollection === 2 ? c2 : c3;
              return <article key={team.id} className={cx(s.clueCard, Boolean(currentClue) && s.submittedCard)} aria-label={`Table ${team.id} clues`}>
                <div className={s.clueCardTop}><span className={s.tableNumber}>{String(team.id).padStart(2, '0')}</span><span>Table {team.id}</span><span className={s.clueState}>{currentClue ? <><Icon name="check" />Ready</> : 'Thinking'}</span></div>
                <div className={s.cluesList}>
                  <div className={cx(s.clueEntry, state.currentCollection === 1 && s.clueEntryActive)}>
                    <div className={s.clueEntryHeader}><span>Collection 1</span>{state.currentCollection === 1 && <b>LIVE</b>}</div>
                    {c1 ? <p className={s.clueEntryText}>{c1.answer}</p> : state.currentCollection === 1 ? <p className={s.clueEntryWaiting}>Waiting for clue…</p> : <p className={s.clueEntryMuted}>—</p>}
                  </div>
                  <div className={cx(s.clueEntry, state.currentCollection === 2 && s.clueEntryActive, state.currentCollection < 2 && s.clueEntryUpcoming)}>
                    <div className={s.clueEntryHeader}><span>Collection 2</span>{state.currentCollection === 2 && <b>LIVE</b>}</div>
                    {c2 ? <p className={s.clueEntryText}>{c2.answer}</p> : state.currentCollection === 2 ? <p className={s.clueEntryWaiting}>Waiting for clue…</p> : state.currentCollection < 2 ? <p className={s.clueEntryMuted}>Upcoming</p> : <p className={s.clueEntryMuted}>—</p>}
                  </div>
                  <div className={cx(s.clueEntry, state.currentCollection === 3 && s.clueEntryActive, state.currentCollection < 3 && s.clueEntryUpcoming)}>
                    <div className={s.clueEntryHeader}><span>Collection 3</span>{state.currentCollection === 3 && <b>LIVE</b>}</div>
                    {c3 ? <p className={s.clueEntryText}>{c3.answer}</p> : state.currentCollection === 3 ? <p className={s.clueEntryWaiting}>Waiting for clue…</p> : <p className={s.clueEntryMuted}>Upcoming</p>}
                  </div>
                </div>
              </article>;
            })}
          </div>
        </> : state.phase === 'voting' ? <>
          <section className={cx(s.phaseHeader, s.voteHeader)}><div><span className={s.pill}>TRUST YOUR TABLE. MAKE YOUR CALL.</span><h2>Someone’s<br /><em>bluffing.</em></h2><p>Discuss together. Lock in one vote on your phone.<br />Vote choices stay hidden until the reveal.</p></div>
            <div className={s.phaseProgress}><span className={s.eyebrow}>VOTES LOCKED IN</span><strong>{votedCount}<small> / {teams.length}</small></strong><Progress value={votedCount} total={teams.length} label="Tables that have voted" /><span>{votedCount === teams.length ? 'All votes are in. The reveal is next.' : 'The room is making its decision.'}</span></div>
          </section>
          <div className={cx(s.rosterGrid, teams.length > 8 && s.denseGrid)}>{teams.map(team => <article key={team.id} className={cx(s.tableCard, hasVoted(team) && s.readyCard)}>
            <div className={s.tableCardTop}><span>TABLE</span><span className={cx(s.tableState, hasVoted(team) && s.tableReady)}>{hasVoted(team) ? <><Icon name="check" />Vote locked</> : 'Deciding'}</span></div>
            <div className={s.tableCardBody}><strong>{String(team.id).padStart(2, '0')}</strong></div><p>{team.name}</p>
          </article>)}</div>
          <section className={s.votingCluesSection}>
            <div className={s.votingCluesHeader}>
              <div><span className={s.eyebrow}>CLUES REVIEW</span><h3>Round {state.currentRound} Clues Matrix</h3></div>
              <span className={s.boardHint}>All clues submitted this round</span>
            </div>
            <div className={s.cluesTableContainer}>
              <table className={s.cluesTable}>
                <thead>
                  <tr>
                    <th style={{ width: '120px' }}>Table</th>
                    <th>Collection 1</th>
                    <th>Collection 2</th>
                    <th>Collection 3</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map(team => {
                    const c1 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 1);
                    const c2 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 2);
                    const c3 = state.submissions.find(sub => sub.roundNumber === state.currentRound && sub.teamNumber === team.id && sub.collectionNumber === 3);
                    return <tr key={team.id}>
                      <td><strong>Table {String(team.id).padStart(2, '0')}</strong></td>
                      <td>{c1 ? <span className={s.tableClueBadge}>{c1.answer}</span> : <span style={{ color: '#566a7e' }}>—</span>}</td>
                      <td>{c2 ? <span className={s.tableClueBadge}>{c2.answer}</span> : <span style={{ color: '#566a7e' }}>—</span>}</td>
                      <td>{c3 ? <span className={s.tableClueBadge}>{c3.answer}</span> : <span style={{ color: '#566a7e' }}>—</span>}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <p className={s.waitingHost}>The host will reveal the imposters when voting closes.</p>
        </> : isResults ? <>
          <section className={cx(s.resultsHero, isFinished && s.finalHero)}>
            <div><span className={s.pill}>{isFinished ? 'THE FINAL STANDINGS' : `ROUND ${state.currentRound} · THE REVEAL`}</span>
              <h2>{isFinished ? leaders.length > 1 ? <>A finish<br /><em>worth sharing.</em></> : <>We have<br /><em>a winner.</em></> : round?.winner === 'hunters' ? <>Caught<br /><em>in the act.</em></> : <>They fooled<br /><em>the room.</em></>}</h2>
              <p>{isFinished ? 'Great clues. Bold guesses. One unforgettable room.' : round?.winner === 'hunters' ? 'The hunters found an imposter. Nice detective work.' : 'The imposters blended in and survived the round.'}</p>
            </div>
            {isFinished ? <div className={s.winnerSpotlight}><Icon name="trophy" /><span className={s.eyebrow}>{leaders.length > 1 ? 'JOINT TOP TABLES' : 'TOP TABLE'}</span>
              <strong>{leaders.map(team => `Table ${team.id}`).join(' & ') || 'Thanks for playing!'}</strong><span><b>{topScore}</b> points</span>
              {leaders.length > 1 && <button type="button" className={s.goldButton} onClick={() => openPopup('wheel')}>Spin for a prize winner <Icon name="arrow" /></button>}
            </div> : <div className={s.revealDetails}><div><span className={s.eyebrow}>THE SECRET WORD</span><strong>{round?.word || '—'}</strong></div>
              <div className={s.imposterReveal}><span className={s.eyebrow}>{imposters.length === 1 ? 'THE IMPOSTER' : 'THE IMPOSTERS'}</span><strong>{imposters.map(id => `Table ${id}`).join(' · ') || '—'}</strong>
                <span>{round?.winner === 'imposters' ? '+3 points for each surviving imposter' : 'Caught by the hunters'}</span></div>
              {round?.firstCorrectTeamId && <p className={s.firstHunter}><Icon name="trophy" />Round winner: <b>Table {round.firstCorrectTeamId}</b><span>First correct vote</span></p>}
            </div>}
          </section>
          <section className={s.scoreSection} aria-labelledby="score-heading"><div className={s.sectionHeading}><div><span className={s.eyebrow}>EVERY ROUND ADDS UP</span><h3 id="score-heading">{isFinished ? 'The final leaderboard' : 'The leaderboard'}</h3></div>
            {!isFinished && leaders.length > 1 && <button type="button" className={s.controlButton} onClick={() => openPopup('wheel')}><Icon name="trophy" />Prize wheel</button>}
            {!isFinished && <span className={s.boardHint}>Waiting for the host to start the next round.</span>}
          </div><Leaderboard teams={standings} leadingIds={leaderIds} awards={!isFinished ? round?.roundScoresAwarded : undefined} /></section>
          <details className={s.roundHistory}><summary>Look back at the rounds <span>{state.rounds.filter(item => item.isRevealed).length} played</span></summary>
            <div>{state.rounds.filter(item => item.isRevealed).map(item => <article key={item.number}><span className={s.eyebrow}>ROUND {String(item.number).padStart(2, '0')}</span><h4>{item.word}</h4>
              <p>{item.imposterTeamIds.map(id => `Table ${id}`).join(' · ')} · {item.winner === 'hunters' ? 'Hunters won' : 'Imposters won'}</p>
              <small>{item.hint}</small></article>)}</div>
          </details>
        </> : null}

      <footer className={s.footer}><span>{state.phase === 'setup' ? 'THE BEST BLUFF WINS.' : isFinished ? 'THANKS FOR PLAYING. KEEP THEM GUESSING.' : 'KEEP YOUR CLUES CLOSE. YOUR SUSPICIONS CLOSER.'}</span>
        <div>{showTimer && <span className={cx(s.timer, state.timerRemaining <= 10 && s.timerUrgent)} aria-label="Round timer">{state.timerFinished ? 'Time’s up' : `${Math.floor(state.timerRemaining / 60)}:${String(state.timerRemaining % 60).padStart(2, '0')}`}</span>}
          <span className={s.footerJoin}><Icon name="qr" />{joinAddress(loginUrl) || 'Join the game'}</span>
        </div>
      </footer>
    </div>

    {activePopup?.type === 'wheel' && <StageDialog title="Prize wheel" onClose={closePopup} className={s.wheelDialog}><PrizeWheel teams={leaders.length > 1 ? leaders : teams} /></StageDialog>}
  </main>;
}
