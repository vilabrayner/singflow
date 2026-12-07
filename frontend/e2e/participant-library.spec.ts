import { installRealtime } from './helpers/realtime';
import { expect, test } from '@playwright/test';

const song = {
  id: '22222222-2222-4222-8222-222222222222',
  title: 'Giz',
  artist: 'Legião Urbana',
  originalKey: 'D',
};
const account = {
  id: 'ana',
  email: 'ana@example.test',
  name: 'Ana',
  role: 'PARTICIPANT',
  emailVerified: true,
  status: 'APPROVED',
  administrator: false,
  version: 0,
  whatsappEnabled: false,
  pushEnabled: false,
};

test('personal collections reuse catalog UI without external searches or request actions outside a session', async ({
  page,
}) => {
  let favorite = false,
    version = 0;
  const queries: string[] = [];
  const unexpected: string[] = [];
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url()),
      path = url.pathname;
    if (path.endsWith('/csrf'))
      return route.fulfill({ json: { token: 'csrf', headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/auth/me') || path.endsWith('/participant-account/me'))
      return route.fulfill({ json: account });
    if (path.endsWith('/participant-account/sessions')) return route.fulfill({ json: [] });
    if (path.endsWith('/notifications/config'))
      return route.fulfill({
        json: { whatsappAvailable: false, pushAvailable: false, vapidPublicKey: '' },
      });
    if (path.endsWith('/songs/catalog'))
      return route.fulfill({ json: { items: [song], total: 1 } });
    if (path.endsWith('/library/states'))
      return route.fulfill({
        json: [{ ...song, favorite, version, preferredSemitones: null, keyNeedsReview: false }],
      });
    if (path.endsWith('/favorite')) {
      expect(route.request().postDataJSON()).toEqual({ favorite: !favorite, version });
      favorite = !favorite;
      version++;
      return route.fulfill({
        json: { id: song.id, favorite, version, preferredSemitones: null, keyNeedsReview: false },
      });
    }
    if (path.endsWith('/participant-account/library')) {
      queries.push(url.searchParams.get('kind') + ':' + url.searchParams.get('q'));
      return route.fulfill({
        json: {
          items: [
            {
              ...song,
              favorite,
              preferenceVersion: version,
              preferredSemitones: 2,
              keyLabel: 'E',
              performedCount: 3,
            },
          ],
          total: 1,
          page: 0,
          size: 10,
        },
      });
    }
    unexpected.push(path);
    return route.fulfill({ status: 500 });
  });
  await page.goto('/minha-conta');
  await page.getByRole('tab', { name: 'Músicas', exact: true }).click();
  const dialog = page.getByRole('region', { name: 'Minhas músicas', exact: true });
  await expect(dialog).toBeVisible();
  const listGeometry = async () =>
    dialog.evaluate((el) => {
      const panels = el.querySelector('.p-tabpanels')!.getBoundingClientRect();
      const area = el
        .querySelector('.p-tabpanel-active p-scrollarea-viewport')!
        .getBoundingClientRect();
      return {
        widthGap: panels.width - area.width,
        heightGap: panels.bottom - area.bottom,
        height: area.height,
      };
    });
  const card = await dialog.boundingBox();
  const input = await dialog
    .getByRole('textbox', { name: 'Buscar música ou artista', exact: true })
    .boundingBox();
  expect(input!.x - card!.x).toBeGreaterThanOrEqual(18);
  expect(input!.width).toBeLessThan(card!.width - 35);
  const content = await page.getByRole('region', { name: 'Conteúdo da minha conta' }).boundingBox();
  expect(card!.height).toBeGreaterThan(content!.height - 35);
  const catalogGeometry = await listGeometry();
  expect(catalogGeometry.widthGap).toBeLessThan(3);
  expect(catalogGeometry.heightGap).toBeLessThan(3);
  expect(catalogGeometry.height).toBeGreaterThan(200);
  await dialog.getByRole('button', { name: 'Favoritar Giz', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Remover favorita Giz' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(dialog.getByRole('button', { name: /^Adicionar / })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Navegação da minha conta' })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await dialog.getByRole('tab', { name: 'Músicas favoritas' }).click();
  await expect(dialog.getByText('Giz', { exact: true }).filter({ visible: true })).toHaveCount(1);
  const geometry = await listGeometry();
  expect(geometry.widthGap).toBeLessThan(3);
  expect(geometry.heightGap).toBeLessThan(3);
  expect(geometry.height).toBeGreaterThanOrEqual(catalogGeometry.height - 1);
  await dialog.locator('#participant-favorites-search').fill('Gi');
  await expect.poll(() => queries).toContain('favorites:Gi');
  await dialog.getByRole('tab', { name: 'Mais cantadas' }).click();
  await expect(dialog.getByText('3 apresentações', { exact: true })).toBeVisible();
  await expect.poll(() => queries.some((q) => q.startsWith('most-sung:'))).toBe(true);
  const mostGeometry = await listGeometry();
  expect(mostGeometry.widthGap).toBeLessThan(3);
  expect(mostGeometry.heightGap).toBeLessThan(3);
  expect(mostGeometry.height).toBeGreaterThanOrEqual(catalogGeometry.height - 1);
  const closeNotice = page.getByRole('button', { name: 'Close', exact: true });
  if (await closeNotice.isVisible()) await closeNotice.click();
  await page.screenshot({ path: '/private/tmp/singflow-account-library-after.png', scale: 'css' });
  await page.getByRole('tab', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();
  await expect(dialog).toBeHidden();
  await page.getByRole('tab', { name: 'Músicas', exact: true }).click();
  await expect(dialog.getByRole('tab', { name: 'Mais cantadas' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByRole('tab', { name: 'Músicas favoritas' }).click();
  await expect(dialog.locator('#participant-favorites-search')).toHaveValue('Gi');
  await page.getByRole('tab', { name: 'Participações', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Minhas participações' })).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(unexpected).toEqual([]);
});

test('history remembers the performed key explicitly and logout clears personal library before another login', async ({
  page,
}) => {
  let who = 'ana',
    authenticated = true,
    saved: unknown = null;
  const stateUsers: string[] = [];
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/csrf'))
      return route.fulfill({ json: { token: 'csrf', headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/auth/logout')) {
      authenticated = false;
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/auth/login')) {
      who = 'bia';
      authenticated = true;
      return route.fulfill({ json: { ...account, id: who, name: 'Bia' } });
    }
    if (path.endsWith('/auth/me') || path.endsWith('/participant-account/me'))
      return route.fulfill({
        status: authenticated ? 200 : 401,
        json: { ...account, id: who, name: who === 'ana' ? 'Ana' : 'Bia' },
      });
    if (path.endsWith('/participant-account/sessions')) return route.fulfill({ json: [] });
    if (path.endsWith('/notifications/config'))
      return route.fulfill({
        json: { whatsappAvailable: false, pushAvailable: false, vapidPublicKey: '' },
      });
    if (path.endsWith('/songs/catalog'))
      return route.fulfill({ json: { items: [song], total: 1 } });
    if (path.endsWith('/library/states')) {
      stateUsers.push(who);
      return route.fulfill({
        json: [
          {
            ...song,
            favorite: who === 'ana',
            version: 4,
            preferredSemitones: null,
            keyNeedsReview: false,
          },
        ],
      });
    }
    if (path.endsWith('/library/history'))
      return route.fulfill({
        json: {
          items: [
            {
              ...song,
              songId: song.id,
              id: 'performance',
              status: 'COMPLETED',
              sessionName: 'Quarta passada',
              occurredAt: '2026-11-18T20:00:00Z',
              semitones: 0,
              keyLabel: 'D (Original)',
              performedKey: 'E',
              performedSemitones: 2,
            },
          ],
          total: 1,
        },
      });
    if (path.endsWith('/key')) {
      saved = route.request().postDataJSON();
      return route.fulfill({
        json: {
          id: song.id,
          favorite: true,
          version: 5,
          preferredSemitones: 2,
          keyLabel: 'E',
          keyNeedsReview: false,
        },
      });
    }
    return route.fulfill({ status: 500 });
  });
  await page.goto('/minha-conta');
  await page.getByRole('tab', { name: 'Participações', exact: true }).click();
  await page.getByRole('button', { name: 'Meu histórico musical' }).click();
  const history = page.getByRole('dialog', { name: 'Meu histórico musical' });
  await expect(history.getByText('Tom cantado: E')).toBeVisible();
  expect(saved).toBe(null);
  await history.getByRole('button', { name: 'Lembrar este tom' }).click();
  await expect.poll(() => saved).toEqual({ semitones: 2, version: 4 });
  await history.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await page.getByLabel('E-mail', { exact: true }).fill('bia@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('test-password');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.getByRole('tab', { name: 'Músicas', exact: true }).click();
  const dialog = page.getByRole('region', { name: 'Minhas músicas', exact: true });
  await expect(dialog.getByRole('button', { name: 'Favoritar Giz', exact: true })).toBeEnabled();
  await expect(dialog.getByRole('button', { name: 'Remover favorita Giz' })).toHaveCount(0);
  expect(stateUsers).toContain('bia');
});

test('linked participant opts into remembering a requested key without changing request identity', async ({
  page,
}) => {
  const session = '11111111-1111-4111-8111-111111111111';
  let configured: unknown = null;
  const request = {
    ...song,
    catalogSongId: song.id,
    id: 'request-a',
    participantId: 'self',
    status: 'PENDING',
    semitones: 0,
    settingsVersion: 2,
    createdAt: new Date().toISOString(),
  };
  const own = () => ({
    session: { id: session, name: 'Quarta', status: 'OPEN' },
    participant: { id: 'self', name: 'Ana', status: 'ACTIVE', completedPerformances: 0 },
    requests: [request],
    active: null,
    history: [],
    queuePosition: 3,
    suggested: false,
    canReturn: false,
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/csrf'))
      return route.fulfill({ json: { token: 'csrf', headerName: 'X-CSRF-TOKEN' } });
    if (path.endsWith('/participant-account/me')) return route.fulfill({ json: account });
    if (path.endsWith('/participant-account/sessions'))
      return route.fulfill({ json: [{ id: session }] });
    if (path.endsWith('/library/states'))
      return route.fulfill({
        json: [
          {
            id: song.id,
            favorite: false,
            version: 7,
            preferredSemitones: null,
            keyNeedsReview: false,
          },
        ],
      });
    if (path.endsWith('/configure')) {
      configured = route.request().postDataJSON();
      request.semitones = 2;
      request.settingsVersion++;
      return route.fulfill({ json: own() });
    }
    if (path.endsWith('/me') || path.endsWith('/join')) return route.fulfill({ json: own() });
    if (path.includes('/public/'))
      return route.fulfill({ json: { name: 'Quarta', status: 'OPEN' } });
    return route.fulfill({ status: 404 });
  });
  await installRealtime(page);
  await page.goto(`/participante/${session}/entry-code`);
  const trigger = page.getByRole('button', { name: 'Opções de Giz', exact: true });
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) await trigger.tap();
  else await trigger.click();
  await page.getByRole('menuitem', { name: 'Configurar', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurar música' });
  const remember = dialog.getByRole('checkbox', {
    name: 'Lembrar este tom para as próximas participações',
  });
  await expect(remember).toBeEnabled();
  await expect(remember).not.toBeChecked();
  await dialog.getByLabel('Mudar tom', { exact: true }).fill('2');
  await remember.check();
  await dialog.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect
    .poll(() => configured)
    .toEqual({
      version: 2,
      catalogSongId: song.id,
      semitones: 2,
      remember: true,
      preferenceVersion: 7,
    });
  await expect(dialog).toHaveCount(0);
});
