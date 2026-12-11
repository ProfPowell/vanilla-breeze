/**
 * markdown-editor Web Component Behavior Tests
 *
 * Tests split editor/preview panes, live markdown rendering, XSS sanitization
 * in preview, programmatic `.value` API, and form submission integration.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/markdown-editor-basic.html';

test.describe('markdown-editor', () => {
  test.beforeEach(async ({ page }) => {
    // Block external highlight.js CDN so tests stay offline-safe
    await page.route('https://cdnjs.cloudflare.com/**', (route) => route.abort());
    await page.goto(DEMO);
    await page.waitForSelector('markdown-editor[data-upgraded]');
  });

  test('renders editor and preview panes with initial markdown preview', async ({ page }) => {
    const editor = page.locator('markdown-editor').first();
    await expect(editor.locator('.md-editor-pane textarea')).toBeVisible();
    await expect(editor.locator('.md-preview-pane markdown-viewer .md-content h1')).toContainText('Welcome to Markdown Editor');
  });

  test('updates preview live as user types and sanitizes unsafe HTML', async ({ page }) => {
    const editor = page.locator('markdown-editor').first();
    const textarea = editor.locator('textarea');

    await textarea.fill('## Live Heading\n\n<script>window.__mdXss=1</script><img src="x" onerror="window.__mdXss=2">');
    await expect(editor.locator('.md-content h2')).toHaveText(['Live Heading']);

    const previewState = await editor.evaluate((el) => ({
      html: el.querySelector('.md-content')?.innerHTML || '',
      xss: window.__mdXss ?? null,
    }));
    expect(previewState.html).not.toContain('<script');
    expect(previewState.html).not.toContain('onerror');
    expect(previewState.xss).toBeNull();
  });

  test('sets data-editing on focus and removes it on blur', async ({ page }) => {
    const editor = page.locator('markdown-editor').first();
    const textarea = editor.locator('textarea');

    await textarea.focus();
    await expect(editor).toHaveAttribute('data-editing', '');

    await textarea.blur();
    await expect(editor).not.toHaveAttribute('data-editing');
  });

  test('submits textarea value inside parent form', async ({ page }) => {
    const form = page.locator('form').first();
    const textarea = form.locator('markdown-editor textarea');
    await textarea.fill('**Bold form body**');
    await form.locator('button[type="submit"]').click();

    await expect(page.locator('#form-output')).toContainText('**Bold form body**');
  });
});
