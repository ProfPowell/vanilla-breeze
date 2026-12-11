/**
 * comment-thread Web Component Behavior Tests
 *
 * Tests thread decoration, nesting depth via data-parent, reply form mounting,
 * edit/delete events, programmatic addComment/updateComment/removeComment API,
 * and HTML sanitization on comment bodies.
 */

import { test, expect } from 'playwright/test';

const DEMO = '/docs/examples/demos/comment-thread-issue.html';

test.describe('comment-thread', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(DEMO);
    await page.waitForSelector('comment-thread[data-upgraded]');
  });

  test('decorates authored comments with headers, timestamps, and action toolbars', async ({ page }) => {
    const thread = page.locator('#thread');
    await expect(thread).toHaveAttribute('role', 'region');
    await expect(thread.locator('#c1 .comment-author')).toHaveText('Ada Lovelace');
    await expect(thread.locator('#c1 .comment-reply')).toBeVisible();
    await expect(thread.locator('#c1 .comment-edit')).toBeVisible();
    await expect(thread.locator('#c1 .comment-delete')).toBeVisible();
    // Non-owned comment should not have edit/delete buttons
    expect(await thread.locator('#c2 .comment-edit').count()).toBe(0);
    // Edited comment displays (edited) marker
    await expect(thread.locator('#c4 .comment-edited')).toHaveText('(edited)');
  });

  test('computes nested thread depth via data-parent', async ({ page }) => {
    const depths = await page.evaluate(() => ({
      c1: document.getElementById('c1')?.style.getPropertyValue('--comment-depth').trim(),
      c2: document.getElementById('c2')?.style.getPropertyValue('--comment-depth').trim(),
      c3: document.getElementById('c3')?.style.getPropertyValue('--comment-depth').trim(),
    }));
    expect(depths).toEqual({ c1: '0', c2: '1', c3: '2' });
  });

  test('clicking Reply mounts the reply form and dispatches comment-thread:reply', async ({ page }) => {
    const thread = page.locator('#thread');
    await thread.locator('#c2 .comment-reply').click();

    const replyForm = thread.locator('#c2 .comment-reply-form comment-box');
    await expect(replyForm).toBeVisible();
    await expect(replyForm.locator('markdown-editor[data-upgraded]')).toBeVisible();

    const replyEvent = thread.evaluate((el) => new Promise((resolve) => {
      el.addEventListener('comment-thread:reply', (e) => resolve({
        parentId: e.detail.parentId,
        value: e.detail.value,
      }), { once: true });
    }));

    await replyForm.locator('textarea').fill('Replying to Bob');
    await replyForm.locator('.comment-box-submit').click();

    const detail = await replyEvent;
    expect(detail.parentId).toBe('c2');
    expect(detail.value).toBe('Replying to Bob');
  });

  test('addComment, updateComment, and removeComment manage DOM and sanitize HTML bodies', async ({ page }) => {
    const result = await page.evaluate(() => {
      const thread = document.getElementById('thread');
      thread.addComment({
        id: 'c-sec',
        author: 'Tester',
        time: new Date().toISOString(),
        bodyHtml: '<p>Clean</p><script>window.__xss=1</script><img src="x" onerror="window.__xss=2">',
      });
      const addedHtml = document.getElementById('c-sec')?.querySelector('[data-comment-body]')?.innerHTML || '';

      thread.updateComment('c-sec', {
        bodyHtml: '<p>Updated</p><a href="javascript:alert(1)">link</a>',
        edited: new Date().toISOString(),
      });
      const updatedHtml = document.getElementById('c-sec')?.querySelector('[data-comment-body]')?.innerHTML || '';

      thread.removeComment('c-sec');
      const existsAfterRemove = document.getElementById('c-sec') !== null;

      return { addedHtml, updatedHtml, existsAfterRemove, xss: window.__xss ?? null };
    });

    expect(result.addedHtml).toContain('<p>Clean</p>');
    expect(result.addedHtml).not.toContain('<script');
    expect(result.addedHtml).not.toContain('onerror');
    expect(result.updatedHtml).toContain('<p>Updated</p>');
    expect(result.updatedHtml).not.toContain('javascript:');
    expect(result.existsAfterRemove).toBe(false);
    expect(result.xss).toBeNull();
  });
});
