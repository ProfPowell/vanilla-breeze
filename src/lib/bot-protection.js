/**
 * Bot Protection — Vanilla Breeze
 *
 * Zero-friction bot scoring for forms. Collects behavioural signals
 * (focus events, keyboard activity, mouse movement, timing) and computes
 * a 0–100 bot score. Optionally escalates to Cloudflare Turnstile.
 *
 * Activated by `data-bot-protection` on a `<form>` element.
 * Hooks into the form coordinator via the `vb:beforesubmit` event.
 *
 * Author contract:
 *   <form data-validate data-bot-protection>
 *     <div class="form-trap" aria-hidden="true">
 *       <label for="website">Website</label>
 *       <input type="text" id="website" name="website"
 *              tabindex="-1" autocomplete="one-time-code" data-honeypot />
 *     </div>
 *     ...
 *   </form>
 */

// ── Score encoding ───────────────────────────────────────────────────

/**
 * Light obfuscation for the client-side bot score.
 * Not cryptographically secure — stops casual tampering only.
 * Upgrade to HMAC signing with a server secret for production.
 */
function encodeScore(score) {
  const ts = Date.now();
  const checksum = (score * 7 + ts % 9973) & 0xFFFF;
  return btoa(JSON.stringify({ s: score, t: ts, c: checksum }));
}

// ── Signal scoring ───────────────────────────────────────────────────

function evaluateSignals(signals, form, isTouchPrimary) {
  let score = 0;
  const elapsed = signals.submitAt - (signals.firstInteractionAt ?? signals.submitAt);

  // Honeypot check — high-confidence bot indicator
  const honeypot = form.querySelector('[data-honeypot]');
  const honeypotTriggered = Boolean(honeypot && honeypot.value.trim());
  if (honeypotTriggered) score += 80;

  // Behavioural interaction checks (advisory only — password managers,
  // browser autofill, speech-to-text, and keyboard-only users legitimately
  // submit without keystrokes, mouse movement, or slow timing).
  const filledTextFields = [
    ...form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], textarea'),
  ].filter(i => i.value.trim() && !('honeypot' in i.dataset));

  if (filledTextFields.length > 0 && signals.keyboardEventCount === 0) score += 30;
  if (signals.fieldFocusCount === 0) score += 40;
  if (!isTouchPrimary && !signals.mouseMovedInForm) score += 20;

  // Timing checks
  if (elapsed < 1000) score += 80;
  else if (elapsed < 3000) score += 50;

  return { score: Math.min(score, 100), honeypotTriggered };
}

function announceVerification(form, message) {
  let notice = form.querySelector('[data-bot-notice]');
  if (!notice) {
    notice = document.createElement('p');
    notice.dataset.botNotice = '';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    form.appendChild(notice);
  }
  notice.textContent = message;
}

// ── Turnstile lazy loading ───────────────────────────────────────────

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = reject;
    document.head.appendChild(script);
  });
}

/**
 * Give a form its Turnstile widget. The script is loaded once for the
 * page; each form that needs a challenge gets a widget of its own, which
 * is rendered by name: the script only finds by itself the widgets that
 * were in the page when it loaded.
 */
async function loadTurnstile(form, sitekey) {
  try {
    if (!document.querySelector('[data-cf-turnstile-loaded]')) {
      await loadScript('https://challenges.cloudflare.com/turnstile/v0/api.js');
      document.head.dataset.cfTurnstileLoaded = '';
    }
    if (form.querySelector('.cf-turnstile')) return;

    const widget = document.createElement('div');
    widget.className = 'cf-turnstile';
    widget.dataset.sitekey = sitekey;
    widget.dataset.size = 'invisible';
    form.appendChild(widget);
    /** @type {any} */ (window).turnstile?.render?.(widget, { sitekey, size: 'invisible' });
  } catch {
    // Turnstile is optional — if it fails to load, proceed without it
  }
}

// ── Form enhancement ─────────────────────────────────────────────────

/**
 * What has been learned about the person at each protected form.
 * @type {WeakMap<HTMLFormElement, any>}
 */
const SIGNALS = new WeakMap();

/**
 * Attach bot protection to a single form.
 * Collects behavioural signals and scores on vb:beforesubmit.
 *
 * @param {HTMLFormElement} form
 * @param {any} [learned] - Signals from the form this one takes the place
 *   of: a form the server sent back in answer to a submission starts with
 *   what was learned at the one the person filled in.
 */
export function enhanceBotProtection(form, learned) {
  if (form.hasAttribute('data-bot-enhanced')) return;
  form.setAttribute('data-bot-enhanced', '');

  /** @type {any} */
  const signals = {
    fieldFocusCount: learned?.fieldFocusCount ?? 0,
    keyboardEventCount: learned?.keyboardEventCount ?? 0,
    mouseMovedInForm: learned?.mouseMovedInForm ?? false,
    firstInteractionAt: learned?.firstInteractionAt ?? null,
    submitAt: null,
  };
  SIGNALS.set(form, signals);

  const isTouchPrimary = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;

  // Passive signal collection
  form.addEventListener('focusin', (e) => {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.matches('input, textarea, select') && !('honeypot' in target.dataset)) {
      signals.fieldFocusCount++;
      signals.firstInteractionAt ??= Date.now();
    }
  }, { capture: true });

  form.addEventListener('keydown', (e) => {
    if (/** @type {HTMLElement} */ (e.target).matches('input, textarea')) {
      signals.keyboardEventCount++;
    }
  }, { capture: true });

  if (!isTouchPrimary) {
    form.addEventListener('mousemove', () => {
      signals.mouseMovedInForm = true;
    }, { once: true });
  }

  // Score and inject on vb:beforesubmit
  form.addEventListener('vb:beforesubmit', (e) => {
    signals.submitAt = Date.now();
    const { score, honeypotTriggered } = evaluateSignals(signals, form, isTouchPrimary);

    // Inject encoded score as hidden field
    let scoreInput = /** @type {HTMLInputElement | null} */ (form.querySelector('[data-bot-score-field]'));
    if (!scoreInput) {
      scoreInput = document.createElement('input');
      scoreInput.type = 'hidden';
      scoreInput.name = '_vb_score';
      scoreInput.dataset.botScoreField = '';
      form.appendChild(scoreInput);
    }
    scoreInput.value = encodeScore(score);

    // Hard-block ONLY when the honeypot was filled. Never silently drop
    // submissions solely from keyboard/mouse/timing signals, which would
    // block assistive-technology, autofill, and password-manager users.
    if (honeypotTriggered) {
      e.preventDefault();
      form.dispatchEvent(new CustomEvent('vb:botblocked', {
        bubbles: true,
        detail: { score, reason: 'honeypot' },
      }));
      return;
    }

    if (score >= 60 && form.dataset.turnstileSitekey) {
      announceVerification(form, 'Verifying your submission…');
      loadTurnstile(form, form.dataset.turnstileSitekey);
    }

    if (score >= 80) {
      // Advisory signal only — submission proceeds with `_vb_score` attached
      // so the server can apply additional verification without silently
      // blocking AT/autofill users.
      form.dispatchEvent(new CustomEvent('vb:botflagged', {
        bubbles: true,
        detail: { score, reason: 'behavioural' },
      }));
    }
  });
}

// ── Init ─────────────────────────────────────────────────────────────

/**
 * Initialize bot protection globally.
 * Enhances all forms with `data-bot-protection` and observes for dynamic additions.
 */
export function initBotProtection() {
  for (const form of document.querySelectorAll('form[data-bot-protection]')) {
    enhanceBotProtection(/** @type {HTMLFormElement} */ (form));
  }

  // The form coordinator puts the form a server sent back in the place of
  // the one that was submitted (vb:rerender). To this module that is a new
  // form nobody has touched, and its first submit would score as a bot's:
  // sent at once, with no field ever focused. It is the same person at the
  // same task, so what was learned goes with them, and a challenge the
  // first form had is set up again. The event comes before the observer
  // below sees the new form.
  document.addEventListener('vb:rerender', (event) => {
    const { form, replacement } = /** @type {CustomEvent} */ (event).detail;
    const learned = SIGNALS.get(form);
    if (!learned || !replacement?.matches?.('form[data-bot-protection]')) return;
    enhanceBotProtection(replacement, learned);
    const sitekey = replacement.dataset.turnstileSitekey;
    if (sitekey && form.querySelector('.cf-turnstile')) loadTurnstile(replacement, sitekey);
  });

  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = /** @type {Element} */ (node);
        if (el.matches?.('form[data-bot-protection]')) {
          enhanceBotProtection(/** @type {HTMLFormElement} */ (el));
        }
        el.querySelectorAll?.('form[data-bot-protection]').forEach(f =>
          enhanceBotProtection(/** @type {HTMLFormElement} */ (f))
        );
      }
    }
  });

  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true });
  }
}
