import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { GameState } from '../../src/lib/game-model';
import { projectGameState } from '../../src/lib/game-engine';
import { initial, started } from '../fixtures';
import { TestEnvironment } from '../helpers/environment';

const environment = new TestEnvironment(10);
test.beforeAll(async () => { await environment.start(1); });
test.afterAll(async () => { await environment.stop(); });

async function mockDisplay(page: Page, first: GameState) {
  let state = first; let version = 100;
  await page.route('**/api/game?audience=display', route => route.fulfill({ json: {
    state: projectGameState(state, { role: 'public' }), version, session: null, serverTime: Date.now(),
  } }));
  await page.route('**/api/config', route => route.fulfill({ json: { loginUrl: 'https://imposter.company.example' } }));
  await page.goto(`${environment.urls[0]}/display`);
  return (next: GameState) => { state = next; version++; };
}
async function noHorizontalOverflow(page: Page) {
  const sizes = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(sizes.content).toBeLessThanOrEqual(sizes.viewport);
}

test('100-player lobby fits a projector; custom domain QR enlarges and downloads', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await context.newPage();
  const state = initial(16);
  state.participants = Array.from({ length: 100 }, (_, i) => ({ id: randomUUID(), teamNumber: i % 16 + 1, playerName: `Player ${i + 1}`, joinedAt: Date.now() }));
  try {
    await mockDisplay(page, state);
    await expect(page.getByRole('heading', { name: 'Your table. Your team.' })).toBeVisible();
    await expect(page.getByText('100 players checked in', { exact: true })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Tables checked in' })).toHaveAttribute('aria-valuenow', '16');
    const address = page.getByRole('link', { name: 'imposter.company.example', exact: true });
    await expect(address).toHaveAttribute('href', 'https://imposter.company.example');
    const image = page.getByRole('img', { name: 'Scan QR code to join the game' });
    await expect(image).toHaveAttribute('src', /\/api\/qr\?url=https%3A%2F%2Fimposter\.company\.example$/);
    const source = new URL((await image.getAttribute('src'))!, environment.urls[0]);
    expect(source.origin).toBe(environment.urls[0]);
    await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
    await noHorizontalOverflow(page);
    const height = await page.evaluate(() => ({ content: document.documentElement.scrollHeight, viewport: innerHeight }));
    expect(height.content).toBeLessThanOrEqual(height.viewport + 4);
    await page.screenshot({ path: 'test-results/display-lobby-wide.png', fullPage: true });
    await page.getByRole('button', { name: 'Enlarge QR code', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Scan to join the game' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'imposter.company.example' })).toHaveAttribute('href', 'https://imposter.company.example');
    const downloaded = page.waitForEvent('download');
    await dialog.getByRole('link', { name: 'Download QR for print or Cloud Storage' }).click();
    const download = await downloaded;
    expect(download.suggestedFilename()).toBe('imposter-game-qr.svg');
    expect((await readFile((await download.path())!, 'utf8')).startsWith('<svg')).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 });
    await noHorizontalOverflow(page);
    await page.screenshot({ path: 'test-results/display-lobby-mobile.png', fullPage: true });
  } finally { await context.close(); }
});

test('all game phases remain readable, and spotlighting never reveals hidden roles', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const browserErrors: string[] = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  const { state } = started(16);
  state.submissions = state.teams.map(team => ({ teamNumber: team.id, roundNumber: 1, collectionNumber: 1, answer: `CLUE ${team.id}`, submittedAt: Date.now(), timeFormatted: '12:00:00' }));
  try {
    const next = await mockDisplay(page, state);
    await expect(page.getByRole('heading', { name: 'Say a little. Reveal a lot.' })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Clues submitted' })).toHaveAttribute('aria-valuenow', '16');
    await expect(page.getByText(state.rounds[0].word, { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Spotlight Table 1 clue', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Table 1 clue' })).toContainText('CLUE 1');
    await page.keyboard.press('Escape');
    await page.screenshot({ path: 'test-results/display-clues-wide.png', fullPage: true });
    await noHorizontalOverflow(page);
    const voting: GameState = { ...state, phase: 'voting', teams: state.teams.map(team => ({ ...team, votedFor: team.id === 1 ? 2 : null })) };
    next(voting);
    await expect(page.getByRole('heading', { name: 'Someone’s bluffing.' })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: 'Tables that have voted' })).toHaveAttribute('aria-valuenow', '1');
    await expect(page.getByText(state.rounds[0].word, { exact: true })).toHaveCount(0);
    await page.screenshot({ path: 'test-results/display-voting-wide.png', fullPage: true });
    const results: GameState = { ...voting, phase: 'reveal', rounds: [{ ...state.rounds[0], word: 'TEST WORD', isRevealed: true, winner: 'hunters', imposterTeamIds: [1, 2], imposterTeamId: 1,
      firstCorrectTeamId: 3, roundScoresAwarded: { 3: 2, 4: 1 } }], teams: state.teams.map(team => ({ ...team, score: team.id <= 2 ? 4 : 1 })) };
    next(results);
    await expect(page.getByRole('heading', { name: 'Caught in the act.' })).toBeVisible();
    await expect(page.getByText('TEST WORD', { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Table 1 · Table 2', { exact: true })).toBeVisible();
    await noHorizontalOverflow(page);
    await page.screenshot({ path: 'test-results/display-reveal-wide.png', fullPage: true });
    next({ ...results, phase: 'finished', isGameRunning: false });
    await expect(page.getByRole('heading', { name: 'A finish worth sharing.' })).toBeVisible();
    await page.getByRole('button', { name: 'Spin for a prize winner' }).click();
    const wheel = page.getByRole('dialog', { name: 'Prize wheel' });
    await expect(wheel).toBeVisible();
    await wheel.getByRole('button', { name: 'Spin the wheel', exact: true }).click();
    await expect(wheel.getByText('THE PRIZE PICK', { exact: true })).toBeVisible();
    await expect(wheel.getByRole('button', { name: 'Spin again' })).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(wheel).toHaveCount(0);
    await page.screenshot({ path: 'test-results/display-results-wide.png', fullPage: true });
    expect(browserErrors).toEqual([]);
  } finally { await context.close(); }
});
