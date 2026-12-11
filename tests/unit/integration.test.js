import { describe, it } from 'node:test';
import { execSync } from 'node:child_process';
import assert from 'node:assert';
import { resolve } from 'node:path';

const fixturesDir = resolve(import.meta.dirname, 'fixtures');
const projectRoot = resolve(import.meta.dirname, '../..');

// Browser-backed accessibility checks run via Playwright + @axe-core/playwright
// in tests/unit/validators/pa11y.test.js and the blocking CI component-tests job.

function runValidator(command, file, cwd = projectRoot) {
  try {
    execSync(command.replace('FILE', file), { encoding: 'utf8', stdio: 'pipe', cwd });
    return { passed: true, output: '' };
  } catch (error) {
    return { passed: false, output: error.stdout || error.stderr || error.message };
  }
}

describe('integration', () => {
  describe('full pipeline on valid file', () => {
    const validFile = `${fixturesDir}/valid/minimal.html`;

    it('passes html-validate', () => {
      const result = runValidator(`npx --no html-validate "FILE"`, validFile);
      assert.strictEqual(result.passed, true, `html-validate failed: ${result.output}`);
    });

    it('passes htmlhint', () => {
      const result = runValidator(`npx --no htmlhint "FILE"`, validFile);
      assert.strictEqual(result.passed, true, `htmlhint failed: ${result.output}`);
    });

    it('passes cspell', () => {
      const result = runValidator(`npx --no cspell "FILE" --config .claude/.cspell.json`, validFile);
      assert.strictEqual(result.passed, true, `cspell failed: ${result.output}`);
    });
  });

  describe('full pipeline on semantic file', () => {
    const semanticFile = `${fixturesDir}/valid/full-semantic.html`;

    it('all structure validators pass', () => {
      const htmlValidate = runValidator(`npx --no html-validate "FILE"`, semanticFile);
      const htmlhint = runValidator(`npx --no htmlhint "FILE"`, semanticFile);

      assert.strictEqual(htmlValidate.passed, true, `html-validate: ${htmlValidate.output}`);
      assert.strictEqual(htmlhint.passed, true, `htmlhint: ${htmlhint.output}`);
    });
  });

  describe('validators catch expected errors', () => {
    it('html-validate catches XHTML violations', () => {
      const result = runValidator(
        `npx --no html-validate "FILE"`,
        `${fixturesDir}/invalid/html-validate/uppercase-tag.html`
      );
      assert.strictEqual(result.passed, false, 'Should catch uppercase tags');
    });

    it('htmlhint catches missing doctype', () => {
      const result = runValidator(
        `npx --no htmlhint "FILE"`,
        `${fixturesDir}/invalid/htmlhint/no-doctype.html`
      );
      assert.strictEqual(result.passed, false, 'Should catch missing doctype');
    });
  });
});
