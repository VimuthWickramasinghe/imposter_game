import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { TestEnvironment, testPassword } from '../helpers/environment';

const environment = new TestEnvironment(25);
test.beforeAll(async () => { await environment.start(1); });
test.afterAll(async () => { await environment.stop(); });

test('mobile players retain sessions and unsaved clues through offline periods, retries and reloads', async ({ browser }) => {
  const contexts = await Promise.all([browser.newContext(), browser.newContext({ viewport: { width: 390, height: 844 } }), browser.newContext({ viewport: { width: 390, height: 844 } })]);
  const pages = await Promise.all(contexts.map(context => context.newPage()));
  const [host, player, secondPlayer] = pages;
  const browserErrors: string[] = [];
  pages.forEach(page => page.on('pageerror', error => browserErrors.push(error.message)));
  const base = environment.urls[0];
  try {
    await host.goto(`${base}/admin`);
    await host.getByLabel('Username', { exact: true }).fill('anyone');
    await host.getByLabel('Password', { exact: true }).fill('1234');
    await host.getByRole('button', { name: 'Sign In to Panel' }).click();
    await expect(host.getByText('Invalid username or password.')).toBeVisible();
    await host.getByLabel('Username', { exact: true }).fill('admin');
    await host.getByLabel('Password', { exact: true }).fill(testPassword);
    await host.getByRole('button', { name: 'Sign In to Panel' }).click();
    await expect(host.getByText('Game Setup & Teams', { exact: true })).toBeVisible();
    const setup = await (await host.request.get(`${base}/api/game?audience=admin`)).json();
    const downloaded = host.waitForEvent('download');
    await host.getByRole('button', { name: 'Download Slips (PDF)' }).click();
    const download = await downloaded;
    const pdf = await readFile((await download.path())!);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.toString('latin1')).toContain(base);
    for (const [index, page] of [player, secondPlayer].entries()) {
      await page.goto(base);
      await page.locator('#mobile-team-number').fill(String(index + 1));
      await page.locator('#mobile-team-code').fill(setup.state.generatedTeams[index].teamCode);
      await page.getByRole('button', { name: 'Confirm Table & Enter Game' }).click();
      await expect(page).toHaveURL(`${base}/participants`);
      await expect(page.getByRole('heading', { name: 'You’re at Table', exact: true })).toBeVisible();
    }
    const accepted = await (await player.request.get(`${base}/api/game`)).json();
    await host.getByRole('button', { name: /3. Game Startup/ }).click();
    await host.getByRole('button', { name: /Start Game \(Round 1\)/ }).click();
    await expect(host.getByText('Live Round 1 of 3', { exact: true })).toBeVisible();
    await expect(player.getByPlaceholder('Enter clue (max 3 words)')).toBeVisible();
    const timer = host.getByRole('region', { name: 'Round timer' });
    await timer.getByRole('combobox', { name: 'Timer reset duration' }).selectOption('30');
    await timer.getByRole('button', { name: 'Reset timer', exact: true }).click();
    await expect(timer.getByText('0:30', { exact: true })).toBeVisible();
    await timer.getByRole('button', { name: 'Start timer', exact: true }).click();
    await expect(timer.getByRole('button', { name: 'Pause timer', exact: true })).toBeVisible();
    await timer.getByRole('button', { name: 'Pause timer', exact: true }).click();
    await expect(timer.getByRole('button', { name: 'Start timer', exact: true })).toBeVisible();

    await contexts[1].setOffline(true);
    await expect(player.getByRole('status')).toContainText('Reconnecting', { timeout: 15000 });
    await player.getByPlaceholder('Enter clue (max 3 words)').fill('green tablet');
    await contexts[1].setOffline(false);
    await expect(player.getByRole('status')).toHaveCount(0, { timeout: 15000 });
    let dropped = false;
    await player.route('**/api/game', async route => {
      if (route.request().method() === 'POST' && !dropped) {
        dropped = true; await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Simulated interrupted reply' }) });
      } else await route.continue();
    });
    await player.getByRole('button', { name: 'Submit', exact: true }).click();
    await expect(player.getByText('"GREEN TABLET"', { exact: true })).toBeVisible();
    await expect(player.getByPlaceholder('GREEN TABLET')).toHaveValue('');
    await player.unroute('**/api/game');

    // An ultimately failed write keeps the typed clue and displays an error.
    await player.getByPlaceholder('GREEN TABLET').fill('blue camera');
    await player.route('**/api/game', async route => {
      if (route.request().method() === 'POST') await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Could not save. Please retry.' }) });
      else await route.continue();
    });
    await player.getByRole('button', { name: 'Update', exact: true }).click();
    await expect(player.getByPlaceholder('GREEN TABLET')).toHaveValue('blue camera');
    await expect(player.getByText('Could not save. Please retry.').first()).toBeVisible();
    await player.unroute('**/api/game');
    await player.getByRole('button', { name: 'Update', exact: true }).click();
    await expect(player.getByText('"BLUE CAMERA"', { exact: true })).toBeVisible();
    await player.reload();
    await expect(player.getByText('"BLUE CAMERA"', { exact: true })).toBeVisible();
    const restored = await (await player.request.get(`${base}/api/game`)).json();
    expect(restored.session.id).toBe(accepted.session.id);
    expect(restored.state.participants).toHaveLength(2);
    await contexts[1].clearCookies();
    await player.goto(base);
    await player.locator('#mobile-team-number').fill('1');
    await player.locator('#mobile-team-code').fill(setup.state.generatedTeams[0].teamCode);
    await player.getByRole('button', { name: 'Confirm Table & Enter Game' }).click();
    await expect(player).toHaveURL(`${base}/participants`);
    await expect(player.getByText('"BLUE CAMERA"', { exact: true })).toBeVisible();
    const rejoined = await (await player.request.get(`${base}/api/game`)).json();
    expect(rejoined.session.id).toBe(accepted.session.id);
    expect(rejoined.state.participants).toHaveLength(2);
    await host.reload();
    await expect(host.getByText('Live Round 1 of 3', { exact: true })).toBeVisible();

    const projector = await contexts[0].newPage();
    projector.on('pageerror', error => browserErrors.push(error.message));
    await projector.goto(`${base}/display`);
    await expect(projector.getByRole('heading', { name: 'FIND THE IMPOSTER' })).toBeVisible();
    const displayData = await (await projector.request.get(`${base}/api/game?audience=display`)).json();
    expect(displayData.state.isAdminLoggedIn).toBe(false);
    expect(displayData.state.rounds[0].word).toBe('');
    expect(displayData.state.teams.every((team: { word: string; hint: string }) => !team.word && !team.hint)).toBe(true);
    await player.screenshot({ path: 'test-results/participant-connected.png', fullPage: true });
    await host.screenshot({ path: 'test-results/host-live.png', fullPage: true });

    await host.getByRole('button', { name: /Open Voting Panel →/ }).click();
    await expect(player.getByRole('heading', { name: 'Who is the Imposter?', exact: true })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Table 1 (You)' })).toBeDisabled();
    await player.getByRole('button', { name: 'Table 2', exact: true }).click();
    await player.getByRole('button', { name: 'Confirm Vote →' }).click();
    await expect(player.getByText(/Vote registered for Table 2/)).toBeVisible();
    await host.getByRole('button', { name: /Reveal Round 1 Imposter/ }).click();
    await expect(player.getByRole('heading', { name: 'Look at the Stage Screen!', exact: true })).toBeVisible();
    const reveal = await (await host.request.get(`${base}/api/game?audience=admin`)).json();
    expect(reveal.state.rounds[0].isRevealed).toBe(true);

    const reset = await host.request.post(`${base}/api/game`, { data: { requestId: randomUUID(), gameId: setup.state.gameId, action: { type: 'resetGame' } } });
    expect(reset.status()).toBe(200);
    await expect(player.getByRole('heading', { name: 'Join your table', exact: true })).toBeVisible();
    expect(browserErrors).toEqual([]);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
