/**
 * McBride Impact Shield — Multi-Layer Human Verification & Bot Protection
 * Protects all forms, newsletter signups, embedded widgets, and CRM webhooks.
 */
(function () {
  'use strict';

  const pageLoadedAt = Date.now();
  let hasGenuineInteraction = false;
  let humanVerifiedInClosure = false;

  // Record only genuine hardware-trusted pointer/keyboard interactions
  const markInteraction = (e) => {
    if (e && e.isTrusted === true) {
      hasGenuineInteraction = true;
    }
  };

  ['pointerdown', 'pointermove', 'keydown', 'touchstart'].forEach((evtName) => {
    window.addEventListener(evtName, markInteraction, { passive: true, capture: true });
  });

  function detectAutomation() {
    try {
      if (navigator.webdriver === true) return true;
      if (window._phantom || window.__nightmare || window.callPhantom) return true;
      if (document.documentElement.getAttribute('webdriver') !== null) return true;
      if (window.domAutomation || window.domAutomationController) return true;
      return false;
    } catch {
      return false;
    }
  }

  function isLocalPreviewHost() {
    const h = window.location.hostname;
    const p = window.location.protocol;
    return p === 'file:' || h === 'localhost' || h === '127.0.0.1';
  }

  // Pure-JS SHA-256 fallback if WebCrypto is unavailable (e.g., plain HTTP LAN IP)
  function sha256Fallback(ascii) {
    function rightRotate(value, amount) {
      return (value >>> amount) | (value << (32 - amount));
    }
    const mathPow = Math.pow;
    const maxWord = mathPow(2, 32);
    let result = '';
    const words = [];
    const asciiBitLength = ascii.length * 8;
    let hash = (sha256Fallback.h = sha256Fallback.h || []);
    const k = (sha256Fallback.k = sha256Fallback.k || []);
    let primeCounter = k.length;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      }
    }
    ascii += '\x80';
    while ((ascii.length % 64) - 56) ascii += '\x00';
    for (let i = 0; i < ascii.length; i++) {
      const j = ascii.charCodeAt(i);
      words[i >> 2] |= j << (((3 - i) % 4) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;
    for (let j = 0; j < words.length; ) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash;
      hash = hash.slice(0, 8);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(temp1 + temp2) | 0].concat(hash);
        hash[4] = (hash[4] + temp1) | 0;
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? 0 : '') + b.toString(16);
      }
    }
    return result;
  }

  async function sha256Hex(input) {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      const bytes = new TextEncoder().encode(input);
      const digest = await window.crypto.subtle.digest('SHA-256', bytes);
      const arr = Array.from(new Uint8Array(digest));
      return arr.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return sha256Fallback(input);
  }

  async function solveProofOfWork(challenge, difficulty) {
    const prefix = '0'.repeat(Math.max(2, Number(difficulty) || 3));
    let counter = 0;
    while (counter < 2000000) {
      const hash = await sha256Hex(`${challenge}:${counter}`);
      if (hash.startsWith(prefix)) {
        return String(counter);
      }
      counter++;
      if (counter % 350 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    throw new Error('Verification computation timed out.');
  }

  async function requestServerChallenge() {
    try {
      const res = await fetch('/api/bot-challenge', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });
      if (res.status === 404 && isLocalPreviewHost()) {
        return {
          localFallback: true,
          challenge: `${Date.now()}.localpreview.3.local`,
          signature: 'local-preview-sig',
          difficulty: 3,
          fetchedAt: Date.now()
        };
      }
      const data = await res.json();
      if (!res.ok || !data || !data.challenge || !data.signature) {
        throw new Error((data && data.error) || 'Unable to start verification.');
      }
      return {
        localFallback: false,
        challenge: data.challenge,
        signature: data.signature,
        difficulty: data.difficulty || 3,
        fetchedAt: Date.now()
      };
    } catch (err) {
      if (isLocalPreviewHost()) {
        return {
          localFallback: true,
          challenge: `${Date.now()}.localpreview.3.local`,
          signature: 'local-preview-sig',
          difficulty: 3,
          fetchedAt: Date.now()
        };
      }
      throw err;
    }
  }

  function injectStyles() {
    if (document.getElementById('mcb-bot-guard-styles')) return;
    const style = document.createElement('style');
    style.id = 'mcb-bot-guard-styles';
    style.textContent = `
      .mcb-hp-trap {
        position: absolute !important;
        left: -9999px !important;
        top: -9999px !important;
        width: 1px !important;
        height: 1px !important;
        opacity: 0 !important;
        pointer-events: none !important;
        overflow: hidden !important;
      }
      .mcb-guard-wrap {
        margin: 12px 0;
        width: 100%;
        text-align: left;
        font-family: 'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      }
      .mcb-guard-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        background: #ffffff;
        border: 2px solid #1a202c;
        border-radius: 8px;
        box-shadow: 3px 3px 0px #1a202c;
        padding: 10px 14px;
        transition: border-color 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease;
        user-select: none;
      }
      .mcb-guard-box.is-verified {
        background: #f0fff4;
        border-color: #276749;
        box-shadow: 3px 3px 0px #276749;
      }
      .mcb-guard-box.has-error {
        border-color: #c53030;
        background: #fff5f5;
        box-shadow: 3px 3px 0px #c53030;
      }
      .mcb-guard-left {
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        flex: 1;
        min-width: 0;
      }
      .mcb-guard-check-btn {
        width: 24px;
        height: 24px;
        min-width: 24px;
        border-radius: 5px;
        border: 2px solid #2c5282;
        background: #FAF6ED;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
        transition: all 0.18s ease;
        color: #ffffff;
      }
      .mcb-guard-left:hover .mcb-guard-check-btn:not(:disabled) {
        border-color: #d69e2e;
        background: #fffaf0;
        transform: scale(1.05);
      }
      .mcb-guard-box.is-verified .mcb-guard-check-btn {
        background: #276749;
        border-color: #276749;
        cursor: default;
      }
      .mcb-guard-spinner {
        width: 14px;
        height: 14px;
        border: 2.2px solid rgba(44, 82, 130, 0.25);
        border-top-color: #2c5282;
        border-radius: 50%;
        animation: mcbGuardSpin 0.65s linear infinite;
      }
      @keyframes mcbGuardSpin {
        to { transform: rotate(360deg); }
      }
      .mcb-guard-label {
        font-size: 0.88rem;
        font-weight: 700;
        color: #1a202c;
        line-height: 1.25;
      }
      .mcb-guard-box.is-verified .mcb-guard-label {
        color: #22543d;
      }
      .mcb-guard-badge {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        flex-shrink: 0;
        font-size: 0.65rem;
        font-weight: 700;
        color: #4a5568;
        line-height: 1.2;
        letter-spacing: 0.02em;
      }
      .mcb-guard-badge-top {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #2c5282;
        font-weight: 800;
      }
      .mcb-guard-error-text {
        display: none;
        margin-top: 6px;
        font-size: 0.76rem;
        font-weight: 700;
        color: #c53030;
      }
      .mcb-guard-error-text.show {
        display: block;
      }

      /* Compact variant (Hero Blueprint form, Landing Funnel, Revote) */
      .mcb-guard-wrap.is-compact {
        margin: 8px 0 10px;
      }
      .mcb-guard-wrap.is-compact .mcb-guard-box {
        padding: 7px 11px;
        box-shadow: 2px 2px 0px #1a202c;
        border-width: 1.5px;
      }
      .mcb-guard-wrap.is-compact .mcb-guard-box.is-verified {
        box-shadow: 2px 2px 0px #276749;
      }
      .mcb-guard-wrap.is-compact .mcb-guard-check-btn {
        width: 20px;
        height: 20px;
        min-width: 20px;
      }
      .mcb-guard-wrap.is-compact .mcb-guard-label {
        font-size: 0.8rem;
      }
      .mcb-guard-wrap.is-compact .mcb-guard-badge {
        font-size: 0.6rem;
      }

      /* Inline variant (Footer Newsletter forms) */
      .mcb-guard-wrap.is-inline {
        margin: 8px 0 0;
      }
      .mcb-guard-wrap.is-inline .mcb-guard-box {
        padding: 6px 10px;
        border-width: 1.5px;
        border-radius: 6px;
        box-shadow: 2px 2px 0px #1a202c;
        background: rgba(255, 255, 255, 0.92);
      }
      .mcb-guard-wrap.is-inline .mcb-guard-box.is-verified {
        background: #f0fff4;
        box-shadow: 2px 2px 0px #276749;
      }
      .mcb-guard-wrap.is-inline .mcb-guard-check-btn {
        width: 18px;
        height: 18px;
        min-width: 18px;
        border-radius: 4px;
      }
      .mcb-guard-wrap.is-inline .mcb-guard-label {
        font-size: 0.76rem;
      }
      .mcb-guard-wrap.is-inline .mcb-guard-badge {
        font-size: 0.58rem;
      }

      /* Newsletter inline feedback */
      .mcb-newsletter-feedback {
        margin-top: 8px;
        padding: 8px 10px;
        border-radius: 6px;
        font-size: 0.8rem;
        font-weight: 700;
        background: #f0fff4;
        color: #22543d;
        border: 1.5px solid #38a169;
        display: none;
      }
      .mcb-newsletter-feedback.show {
        display: block;
      }

      /* Contact page human gate */
      .mcb-contact-gate {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        min-height: 340px;
        padding: 36px 24px;
        background: #FAF6ED;
        border: 2px dashed #2c5282;
        border-radius: 12px;
      }
      .mcb-contact-gate-icon {
        width: 52px;
        height: 52px;
        border-radius: 50%;
        background: rgba(44, 82, 130, 0.1);
        color: #2c5282;
        display: flex;
        align-items: center;
        justify-content: center;
        margin-bottom: 14px;
        border: 2px solid #2c5282;
      }
      .mcb-contact-gate-title {
        font-family: 'Plus Jakarta Sans', sans-serif;
        font-size: 1.35rem;
        font-weight: 800;
        color: #1a202c;
        margin-bottom: 8px;
      }
      .mcb-contact-gate-desc {
        font-size: 0.95rem;
        color: #4a5568;
        max-width: 460px;
        margin: 0 auto 18px;
        line-height: 1.55;
      }
      .mcb-contact-gate-widget {
        width: 100%;
        max-width: 340px;
      }
    `;
    document.head.appendChild(style);
  }

  function ensureHoneypot(form) {
    if (!form) return null;
    let hp = form.querySelector('input[name="mcb_website_url_hp"]');
    if (!hp) {
      const wrap = document.createElement('div');
      wrap.className = 'mcb-hp-trap';
      wrap.setAttribute('aria-hidden', 'true');
      wrap.innerHTML =
        '<label>Website URL (Leave blank)<input type="text" name="mcb_website_url_hp" tabindex="-1" autocomplete="off" /></label>';
      form.appendChild(wrap);
      hp = wrap.querySelector('input');
    }
    return hp;
  }

  function mountWidget(targetContainer, options = {}) {
    injectStyles();
    const variant = options.variant || 'standard'; // 'standard' | 'compact' | 'inline'
    const form = options.form || (targetContainer ? targetContainer.closest('form') : null);
    const hpInput = ensureHoneypot(form);

    const wrap = document.createElement('div');
    wrap.className = `mcb-guard-wrap${variant === 'compact' ? ' is-compact' : variant === 'inline' ? ' is-inline' : ''}`;

    wrap.innerHTML = `
      <div class="mcb-guard-box" role="group" aria-label="Human Verification">
        <div class="mcb-guard-left">
          <button type="button" class="mcb-guard-check-btn" role="checkbox" aria-checked="false" aria-label="Verify you are human"></button>
          <span class="mcb-guard-label">${options.label || 'Verify you are human'}</span>
        </div>
        <div class="mcb-guard-badge">
          <span class="mcb-guard-badge-top">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
            Shield
          </span>
          <span>Anti-Bot</span>
        </div>
      </div>
      <div class="mcb-guard-error-text" role="alert"></div>
    `;

    if (targetContainer) {
      targetContainer.appendChild(wrap);
    }

    const boxEl = wrap.querySelector('.mcb-guard-box');
    const leftTrigger = wrap.querySelector('.mcb-guard-left');
    const checkBtn = wrap.querySelector('.mcb-guard-check-btn');
    const labelEl = wrap.querySelector('.mcb-guard-label');
    const errEl = wrap.querySelector('.mcb-guard-error-text');

    let prefetchedChallenge = null;
    let isSolving = false;
    let solvedState = null;

    // Prefetch challenge when user focuses form inputs so elapsed time is natural
    const prefetchOnce = () => {
      if (!prefetchedChallenge && !solvedState) {
        requestServerChallenge()
          .then((ch) => {
            prefetchedChallenge = ch;
          })
          .catch(() => {});
      }
    };

    if (form) {
      form.addEventListener('focusin', prefetchOnce, { once: true });
    }
    wrap.addEventListener('pointerenter', prefetchOnce, { once: true });

    function showError(msg) {
      boxEl.classList.add('has-error');
      errEl.textContent = msg || 'Please complete human verification before submitting.';
      errEl.classList.add('show');
    }

    function clearError() {
      boxEl.classList.remove('has-error');
      errEl.textContent = '';
      errEl.classList.remove('show');
    }

    function reset() {
      solvedState = null;
      prefetchedChallenge = null;
      isSolving = false;
      boxEl.classList.remove('is-verified', 'has-error');
      checkBtn.disabled = false;
      checkBtn.setAttribute('aria-checked', 'false');
      checkBtn.innerHTML = '';
      labelEl.textContent = options.label || 'Verify you are human';
      clearError();
    }

    async function handleVerifyClick(e) {
      if (e) e.preventDefault();
      if (isSolving) return;

      // Check expiration if already verified (refresh if older than 25 minutes)
      if (solvedState && Date.now() - solvedState.verifiedAt < 25 * 60 * 1000) {
        return;
      }

      // Block synthetic / untrusted JS clicks or headless WebDriver automation
      if (!e || e.isTrusted !== true || detectAutomation()) {
        showError('Automated browser activity detected. Verification blocked.');
        return;
      }

      if (hpInput && hpInput.value.trim().length > 0) {
        showError('Bot submission blocked.');
        return;
      }

      hasGenuineInteraction = true;
      clearError();
      isSolving = true;
      checkBtn.disabled = true;
      checkBtn.innerHTML = '<span class="mcb-guard-spinner"></span>';
      labelEl.textContent = 'Verifying human...';

      try {
        let ch = prefetchedChallenge;
        if (!ch || Date.now() - ch.fetchedAt > 20 * 60 * 1000) {
          ch = await requestServerChallenge();
        }

        const powNonce = await solveProofOfWork(ch.challenge, ch.difficulty);

        // Ensure minimum server-side challenge age (>= 850ms) & page dwell (>= 950ms)
        const challengeElapsed = Date.now() - ch.fetchedAt;
        const pageElapsed = Date.now() - pageLoadedAt;
        const neededWait = Math.max(0, 880 - challengeElapsed, 950 - pageElapsed);
        if (neededWait > 0) {
          await new Promise((r) => setTimeout(r, neededWait));
        }

        solvedState = {
          challenge: ch.challenge,
          signature: ch.signature,
          powNonce,
          localFallback: Boolean(ch.localFallback),
          verifiedAt: Date.now()
        };
        humanVerifiedInClosure = true;

        boxEl.classList.add('is-verified');
        checkBtn.setAttribute('aria-checked', 'true');
        checkBtn.innerHTML =
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
        labelEl.textContent = 'Verified human';

        if (typeof options.onVerified === 'function') {
          options.onVerified(controller);
        }
      } catch (err) {
        checkBtn.disabled = false;
        checkBtn.innerHTML = '';
        labelEl.textContent = options.label || 'Verify you are human';
        prefetchedChallenge = null;
        showError(err && err.message ? err.message : 'Verification failed. Please try again.');
      } finally {
        isSolving = false;
      }
    }

    leftTrigger.addEventListener('click', handleVerifyClick);

    const controller = {
      element: wrap,
      isVerified() {
        if (!solvedState) return false;
        if (Date.now() - solvedState.verifiedAt > 25 * 60 * 1000) {
          reset();
          return false;
        }
        if (hpInput && hpInput.value.trim().length > 0) return false;
        return true;
      },
      getHoneypotValue() {
        return hpInput ? hpInput.value : '';
      },
      getVerificationObject() {
        if (!this.isVerified()) return null;
        return {
          challenge: solvedState.challenge,
          signature: solvedState.signature,
          powNonce: solvedState.powNonce,
          webdriver: detectAutomation(),
          interacted: hasGenuineInteraction,
          dwellMs: Date.now() - pageLoadedAt
        };
      },
      async submitVerified(mode, payload) {
        if (!this.isVerified()) {
          showError('Please check "Verify you are human" before submitting.');
          return { ok: false, error: 'Not verified' };
        }
        const honeypot = this.getHoneypotValue();
        if (honeypot && honeypot.trim().length > 0) {
          showError('Bot submission blocked.');
          return { ok: false, error: 'Bot blocked' };
        }

        if (solvedState.localFallback && isLocalPreviewHost()) {
          return { ok: true, verified: true, localFallback: true };
        }

        const res = await fetch('/api/submit-lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            honeypot,
            verification: this.getVerificationObject(),
            payload: payload || {}
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          reset();
          const msg = data.error || 'Verification expired or failed. Please check the box again.';
          showError(msg);
          return { ok: false, error: msg };
        }
        return { ok: true, data };
      },
      showError,
      clearError,
      reset
    };

    return controller;
  }

  /**
   * Used by follow-up forms in the same SPA session (e.g. Revote card right after Funnel submit)
   * when the human has already passed an explicit hardware-trusted verification in this session.
   */
  async function submitFollowUpIfSessionHuman(form, mode, payload, trustedSubmitEvent) {
    const hp = ensureHoneypot(form);
    if (hp && hp.value.trim().length > 0) {
      return { ok: false, error: 'Bot submission blocked.' };
    }
    if (detectAutomation() || !hasGenuineInteraction) {
      return { ok: false, error: 'Automated activity blocked.' };
    }
    if (trustedSubmitEvent && trustedSubmitEvent.isTrusted === false) {
      return { ok: false, error: 'Untrusted submission blocked.' };
    }
    if (!humanVerifiedInClosure) {
      return { ok: false, needsInteractiveVerify: true };
    }

    const ch = await requestServerChallenge();
    const powNonce = await solveProofOfWork(ch.challenge, ch.difficulty);
    const waitMs = Math.max(0, 880 - (Date.now() - ch.fetchedAt), 950 - (Date.now() - pageLoadedAt));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }

    if (ch.localFallback && isLocalPreviewHost()) {
      return { ok: true, verified: true, localFallback: true };
    }

    const res = await fetch('/api/submit-lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode,
        honeypot: hp ? hp.value : '',
        verification: {
          challenge: ch.challenge,
          signature: ch.signature,
          powNonce,
          webdriver: detectAutomation(),
          interacted: hasGenuineInteraction,
          dwellMs: Date.now() - pageLoadedAt
        },
        payload: payload || {}
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || 'Verification failed.' };
    }
    return { ok: true, data };
  }

  /**
   * Automatically attaches bot verification to all .footer-newsletter-form elements
   */
  function protectNewsletterForms() {
    const forms = document.querySelectorAll('.footer-newsletter-form');
    forms.forEach((form) => {
      if (form.dataset.mcbGuarded === '1') return;
      form.dataset.mcbGuarded = '1';
      form.removeAttribute('onsubmit');

      // Wrap input + button row if not already wrapped so widget sits neatly underneath
      const inputEl = form.querySelector('.footer-newsletter-input');
      const submitBtn = form.querySelector('.btn-newsletter-submit');
      if (!inputEl || !submitBtn) return;

      const row = document.createElement('div');
      row.style.cssText = 'display: flex; gap: 8px; width: 100%;';
      inputEl.parentNode.insertBefore(row, inputEl);
      row.appendChild(inputEl);
      row.appendChild(submitBtn);

      form.style.display = 'block';

      const guardHost = document.createElement('div');
      form.appendChild(guardHost);

      const feedback = document.createElement('div');
      feedback.className = 'mcb-newsletter-feedback';
      form.appendChild(feedback);

      const guard = mountWidget(guardHost, {
        form,
        variant: 'inline',
        label: 'Verify you are human'
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        feedback.classList.remove('show');

        const email = (inputEl.value || '').trim();
        const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
        if (!emailRx.test(email)) {
          guard.showError('Please enter a valid email address.');
          return;
        }

        if (!guard.isVerified()) {
          guard.showError('Please verify you are human before subscribing.');
          return;
        }

        const origText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = '...';

        const check = await guard.submitVerified('verify_only', { email, source: 'footer_newsletter' });
        submitBtn.disabled = false;
        submitBtn.textContent = origText;

        if (!check.ok) return;

        inputEl.value = '';
        guard.reset();
        feedback.textContent = '✓ Verified! Thank you for subscribing to McBride Impact updates.';
        feedback.classList.add('show');
      });
    });
  }

  /**
   * Protects embedded third-party iframe forms (e.g., Contact page Opt-In form)
   * by gating iframe loading behind human verification.
   */
  function protectContactEmbeds() {
    const gatedWrappers = document.querySelectorAll('[data-mcb-iframe-gate]');
    gatedWrappers.forEach((wrapper) => {
      if (wrapper.dataset.mcbGateMounted === '1') return;
      wrapper.dataset.mcbGateMounted = '1';

      const iframe = wrapper.querySelector('iframe[data-gated-src]');
      if (!iframe) return;

      const targetSrc = iframe.getAttribute('data-gated-src');
      const embedScriptSrc = wrapper.getAttribute('data-mcb-embed-script');

      iframe.style.display = 'none';

      const gate = document.createElement('div');
      gate.className = 'mcb-contact-gate';
      gate.innerHTML = `
        <div class="mcb-contact-gate-icon">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
        </div>
        <h2 class="mcb-contact-gate-title">Quick Human Check</h2>
        <p class="mcb-contact-gate-desc">To protect The McBride Impact team from automated spam bots, please verify you are human to open the contact form.</p>
        <div class="mcb-contact-gate-widget"></div>
      `;
      wrapper.insertBefore(gate, iframe);

      const widgetHost = gate.querySelector('.mcb-contact-gate-widget');
      const guard = mountWidget(widgetHost, {
        variant: 'standard',
        label: 'Verify you are human',
        onVerified: async (ctrl) => {
          const check = await ctrl.submitVerified('verify_only', { source: 'contact_iframe_gate' });
          if (!check.ok) return;

          gate.remove();
          iframe.setAttribute('src', targetSrc);
          iframe.style.display = 'block';

          if (embedScriptSrc) {
            const s = document.createElement('script');
            s.src = embedScriptSrc;
            wrapper.appendChild(s);
          }
        }
      });
    });
  }

  function autoInit() {
    injectStyles();
    protectNewsletterForms();
    protectContactEmbeds();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit);
  } else {
    autoInit();
  }

  window.McBrideBotGuard = {
    mountWidget,
    submitFollowUpIfSessionHuman,
    protectNewsletterForms,
    protectContactEmbeds,
    ensureHoneypot
  };
})();
