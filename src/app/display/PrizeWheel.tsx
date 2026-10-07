"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Team } from '@/lib/game-model';
import s from './display.module.css';

const COLORS = ['#edb545', '#5a8ca8', '#936caa', '#3d947f', '#bd6e69', '#658369', '#c78448', '#667ec4'];
function randomIndex(length: number) {
  const limit = Math.floor(0x100000000 / length) * length;
  const bytes = new Uint32Array(1);
  do { crypto.getRandomValues(bytes); } while (bytes[0] >= limit);
  return bytes[0] % length;
}

export default function PrizeWheel({ teams }: { teams: Team[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rotation = useRef(0);
  const frame = useRef<number | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const lastSector = useRef(-1);
  const [spinning, setSpinning] = useState(false);
  const [winner, setWinner] = useState<Team | null>(null);

  const draw = useCallback((angle: number) => {
    const context = canvas.current?.getContext('2d');
    if (!context || !teams.length) return;
    const size = 640; const center = size / 2; const radius = 286; const slice = Math.PI * 2 / teams.length;
    context.clearRect(0, 0, size, size);
    teams.forEach((team, i) => {
      const start = angle + i * slice;
      context.beginPath(); context.moveTo(center, center); context.arc(center, center, radius, start, start + slice); context.closePath();
      context.fillStyle = COLORS[i % COLORS.length]; context.fill(); context.strokeStyle = '#081420'; context.lineWidth = 5; context.stroke();
      context.save(); context.translate(center, center); context.rotate(start + slice / 2);
      context.textAlign = 'right'; context.fillStyle = '#fff'; context.font = `bold ${teams.length > 8 ? 22 : 28}px Arial`;
      context.fillText(`Table ${team.id}`, radius - 24, 9); context.restore();
    });
    context.beginPath(); context.arc(center, center, 54, 0, Math.PI * 2); context.fillStyle = '#081420'; context.fill();
    context.strokeStyle = '#f4bd50'; context.lineWidth = 4; context.stroke();
    context.fillStyle = '#f4bd50'; context.font = 'bold 14px Arial'; context.textAlign = 'center'; context.fillText('ONE MORE', center, center - 4); context.fillText('TWIST', center, center + 17);
    context.beginPath(); context.moveTo(center - 17, 16); context.lineTo(center + 17, 16); context.lineTo(center, 48); context.closePath(); context.fillStyle = '#fff'; context.fill();
  }, [teams]);
  useEffect(() => { draw(rotation.current); }, [draw]);
  useEffect(() => () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    if (audio.current && audio.current.state !== 'closed') void audio.current.close();
  }, []);

  const tick = () => {
    const context = audio.current;
    if (!context || context.state !== 'running') return;
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.frequency.value = 550; gain.gain.setValueAtTime(0.06, context.currentTime); gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.04);
    oscillator.connect(gain); gain.connect(context.destination); oscillator.start(); oscillator.stop(context.currentTime + 0.04);
  };
  const spin = () => {
    if (spinning || teams.length === 0) return;
    setSpinning(true); setWinner(null);
    try { audio.current ??= new AudioContext(); void audio.current.resume().catch(() => {}); } catch { /* The visual wheel also works without audio. */ }
    const chosen = randomIndex(teams.length);
    const fullTurn = Math.PI * 2; const slice = fullTurn / teams.length;
    const start = rotation.current; const normalized = (start % fullTurn + fullTurn) % fullTurn;
    const desired = ((Math.PI * 1.5 - (chosen + 0.5) * slice) % fullTurn + fullTurn) % fullTurn;
    const end = start + fullTurn * 6 + (desired - normalized + fullTurn) % fullTurn;
    const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 5200;
    const began = performance.now();
    const animate = (now: number) => {
      const progress = duration ? Math.max(0, Math.min(1, (now - began) / duration)) : 1;
      rotation.current = start + (end - start) * (1 - Math.pow(1 - progress, 4));
      draw(rotation.current);
      const sector = Math.floor(((Math.PI * 1.5 - rotation.current % fullTurn + fullTurn) % fullTurn) / slice);
      if (sector !== lastSector.current) { lastSector.current = sector; tick(); }
      if (progress < 1) frame.current = requestAnimationFrame(animate);
      else { frame.current = null; setSpinning(false); setWinner(teams[chosen]); }
    };
    frame.current = requestAnimationFrame(animate);
  };

  return <div className={s.wheelContent}>
    <span className={s.eyebrow}>THE PRIZE WHEEL</span><h2>One last twist.</h2><p>{teams.length} tables. An equal chance for each.</p>
    <canvas ref={canvas} width={640} height={640} className={s.wheelCanvas} aria-label={`Prize wheel for ${teams.map(team => `Table ${team.id}`).join(', ')}`} />
    <div className={s.wheelResult} aria-live="polite">{winner ? <><span className={s.eyebrow}>THE PRIZE PICK</span><strong>Table {winner.id}</strong><span>{winner.name}</span></> : <span>{spinning ? 'Keep them guessing…' : 'Who will get the spotlight?'}</span>}</div>
    <button type="button" className={s.goldButton} onClick={spin} disabled={spinning || teams.length === 0}>{spinning ? 'Spinning…' : winner ? 'Spin again' : 'Spin the wheel'}<span aria-hidden="true">↗</span></button>
  </div>;
}
