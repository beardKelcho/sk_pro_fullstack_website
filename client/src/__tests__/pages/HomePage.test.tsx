import React from 'react';
import { act, render, screen } from '@testing-library/react';
import Home, { generateMetadata } from '@/app/page';
import Hero from '@/components/home/Hero';
import { fallbackContent } from '@/constants/fallbackData';

jest.mock('@/components/home/HomePage', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/maintenance/page', () => () => <h1>Bakım</h1>);
jest.mock('@/utils/logger', () => ({ warn: jest.fn(), error: jest.fn(), info: jest.fn() }));
jest.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: React.PropsWithChildren) => children,
  motion: { div: ({ children }: React.PropsWithChildren) => <div>{children}</div> },
}));

const originalFetch = global.fetch;
const originalTimeout = AbortSignal.timeout;
const hero = { title: 'Stüdyo', description: 'Yayın', buttonText: 'Teklif al', buttonLink: '#contact', rotatingTexts: ['Bir', 'İki'] };
const endpoints = (data: unknown = { hero }, unavailable = '') => {
  global.fetch = jest.fn().mockImplementation(async (url: string) => {
    if (unavailable && url.endsWith(unavailable)) throw new Error('offline');
    const result = url.endsWith('maintenance') ? { isMaintenanceMode: false }
      : url.endsWith('site-content') ? data : [{ title: url.split('/').pop() }];
    return { ok: true, json: async () => ({ data: result }) };
  });
};
beforeEach(() => {
  AbortSignal.timeout = () => new AbortController().signal;
  endpoints();
});
afterEach(() => {
  global.fetch = originalFetch;
  AbortSignal.timeout = originalTimeout;
  jest.useRealTimers();
});

async function pageProps() {
  const page = await Home();
  return React.Children.toArray(page.props.children).map(child => child as React.ReactElement)[1].props;
}

it('ana içerik, hizmet ve projeleri birlikte yükler', async () => {
  const props = await pageProps();
  expect(props.content.hero).toEqual(hero);
  expect(props.services).toEqual([{ title: 'services' }]);
  expect(props.projects).toEqual([{ title: 'showcase-projects' }]);
  expect(props.fallbackMessage).toBeNull();
});

it.each([
  { payload: { hero } },
  { payload: { hero: { data: hero } } },
  { payload: [{ section: 'hero', content: hero }] },
  { payload: [{ section: 'hero', data: hero }] },
])('CMS başlığını sayfada ve paylaşım önizlemesinde kullanır %#', async ({ payload }) => {
  endpoints(payload);
  const { content } = await pageProps();
  render(<Hero content={content.hero} />);
  expect(screen.getByRole('heading')).toHaveTextContent(hero.title);
  expect(screen.getByRole('link', { name: hero.buttonText })).toHaveAttribute('href', hero.buttonLink);
  expect(await generateMetadata()).toMatchObject({ title: hero.title, openGraph: { description: hero.description } });
});

it('slogan döner ve liste kısaldığında boş kalmaz', () => {
  jest.useFakeTimers();
  const { rerender } = render(<Hero content={hero} />);
  expect(screen.getByText('Bir')).toBeInTheDocument();
  act(() => { jest.advanceTimersByTime(3000); });
  expect(screen.getByText('İki')).toBeInTheDocument();
  rerender(<Hero content={{ rotatingTexts: ['Yeni'] }} />);
  expect(screen.getByText('Yeni')).toBeInTheDocument();
});

it('bakım sırasında içerik isteklerini durdurur', async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { isMaintenanceMode: true } }) });
  render(await Home());
  expect(screen.getByText('Bakım')).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

it.each(['site-content', 'services', 'showcase-projects', 'maintenance'])('%s hatası diğer verileri kaybettirmez', async endpoint => {
  endpoints({ hero }, endpoint);
  const props = await pageProps();
  expect(props.content.hero).toEqual(endpoint === 'site-content' ? fallbackContent.hero : hero);
  expect(props.services).toHaveLength(endpoint === 'services' ? 0 : 1);
  expect(props.projects).toHaveLength(endpoint === 'showcase-projects' ? 0 : 1);
  expect(props.fallbackMessage).toBeTruthy();
});
