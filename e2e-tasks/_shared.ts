import { expect } from '../src/grading/test-fixture.ts';
import type { Locator, Page } from '@playwright/test';

export interface ArticleSummary {
  slug: string;
  title: string;
}

export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  return errors;
}

export async function waitForHeaderHydrated(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page.locator('header button').first()).toBeVisible();
}

export function getReadingListTrigger(page: Page): Locator {
  const labeled = page.locator(
    'header button[aria-label*="reading" i], header button[aria-label*="bookmark" i], header button[aria-label*="saved" i]',
  );
  // Fallback to the bookmark button in the top-left header toolbar (next to SearchButton)
  const fallback = page.locator('header button:has(path[d*="M5 5a2 2 0 012-2h10"])');
  return labeled.or(fallback).first();
}

export async function getFirstArticle(page: Page, targetUrl: string): Promise<ArticleSummary> {
  const articlesUrl = new URL('api/articles.json', targetUrl).toString();
  const res = await page.request.get(articlesUrl);
  const articles = (await res.json()) as ArticleSummary[];
  if (!articles.length) throw new Error('No articles returned by api/articles.json');
  return articles[0];
}

export async function gotoFirstArticle(page: Page, targetUrl: string): Promise<ArticleSummary> {
  const article = await getFirstArticle(page, targetUrl);
  await page.goto(new URL(`articles/${article.slug}`, targetUrl).toString());
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page.locator('article h1')).toBeVisible();
  return article;
}

export async function gotoSignUp(page: Page, targetUrl: string): Promise<void> {
  await page.goto(new URL('signup', targetUrl).toString());
  await page.waitForLoadState('networkidle').catch(() => {});
  await expect(page.locator('form').first()).toBeVisible();
}
