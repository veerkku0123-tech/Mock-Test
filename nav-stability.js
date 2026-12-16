(() => {
  window.addEventListener('unhandledrejection', (e) => {
    if (e && e.reason && String(e.reason).includes('AbortError')) e.preventDefault();
  });

  try {
    const origSet = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      try {
        return origSet.call(this, k, v);
      } catch (err) {
        console.warn('[veer-storage] quota fallback for', k);
      }
    };
  } catch {}

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
    });
  }

  let toastEl = null;
  let toastTimer = null;
  function showToast(msg) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.style.cssText =
        'position:fixed;bottom:22px;left:50%;transform:translateX(-50%);z-index:99999;' +
        'background:rgba(15,23,42,0.94);color:#fff;padding:10px 18px;border-radius:999px;' +
        'font-size:13px;font-weight:600;box-shadow:0 8px 24px rgba(0,0,0,0.28);' +
        'pointer-events:none;transition:opacity 0.2s ease;opacity:0;white-space:nowrap;';
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.style.opacity = '0';
    }, 1800);
  }

  const screenStack = ['home'];
  const scrollMap = new Map();
  let silentPops = 0;
  let isHandlingBack = false;
  let backLockUntil = 0;
  let lastExitWarnAt = 0;

  function norm(el) {
    return (el && el.textContent ? el.textContent : '').replace(/\s+/g, ' ').trim();
  }

  function findBtnByText(root, exactText) {
    const btns = (root || document).querySelectorAll('button');
    for (const b of btns) {
      if (b.offsetParent !== null && norm(b) === exactText) return b;
    }
    return null;
  }

  function getOverlayModal() {
    const dialogs = document.querySelectorAll('[role="dialog"], div.fixed.inset-0.z-50');
    for (let i = dialogs.length - 1; i >= 0; i--) {
      if (dialogs[i].offsetParent !== null) return dialogs[i];
    }
    return null;
  }

  function getScreenKey() {
    const root = document.getElementById('root');
    if (!root || !root.children.length) return null;

    const bodyTxt = root.textContent || '';
    if (
      bodyTxt.includes('Loading batch contents...') ||
      bodyTxt.includes('Loading mock tests...') ||
      bodyTxt.includes('Loading study notes...')
    ) {
      return null;
    }

    const modal = getOverlayModal();
    if (modal) {
      const h3 = modal.querySelector('h3');
      return 'modal:' + (norm(h3) || 'modal');
    }

    const h2 = root.querySelector('h2');
    const h2Txt = norm(h2);
    if (h2Txt === 'Answer Review' && findBtnByText(root, 'Summary')) return 'review:answers';
    if (findBtnByText(root, 'Back to Batches') && findBtnByText(root, 'Review Answers')) return 'result:' + h2Txt;
    if (findBtnByText(root, 'Exit') && findBtnByText(root, 'Submit')) return 'test:' + h2Txt;

    const backBtn = findBtnByText(root, 'Back');
    const allBatchesCrumb = findBtnByText(root, 'All Batches');
    if (backBtn && allBatchesCrumb) {
      const crumbBar = allBatchesCrumb.parentElement;
      const h1 = root.querySelector('h1');
      return 'batch:' + norm(crumbBar) + '|' + norm(h1);
    }

    const h1 = root.querySelector('h1');
    const h1Txt = norm(h1);
    if (
      h1Txt === 'All Mock Tests Directory' ||
      h1Txt === 'Bookmarked Questions' ||
      h1Txt === 'Attempt History'
    ) {
      return 'tab:' + h1Txt;
    }

    return 'home';
  }

  function triggerSingleBackStep() {
    const root = document.getElementById('root') || document;

    const modal = getOverlayModal();
    if (modal) {
      const closeBtn =
        modal.querySelector('button[aria-label="Close PDF viewer"]') ||
        modal.querySelector('button[aria-label="Close modal"]') ||
        modal.querySelector('button[aria-label*="Close" i]') ||
        findBtnByText(modal, 'Cancel') ||
        findBtnByText(modal, 'Continue Test');
      if (closeBtn) {
        closeBtn.click();
        return 'modal-closed';
      }
    }

    const summaryBtn = findBtnByText(root, 'Summary');
    if (summaryBtn && norm(root.querySelector('h2')) === 'Answer Review') {
      summaryBtn.click();
      return 'step-back';
    }

    const backBatchesBtn = findBtnByText(root, 'Back to Batches');
    if (backBatchesBtn) {
      backBatchesBtn.click();
      return 'step-back';
    }

    const exitBtn = findBtnByText(root, 'Exit');
    if (exitBtn && findBtnByText(root, 'Submit')) {
      exitBtn.click();
      return 'opened-confirm';
    }

    const batchBackBtn = findBtnByText(root, 'Back');
    if (batchBackBtn) {
      batchBackBtn.click();
      return 'step-back';
    }

    const h1Txt = norm(root.querySelector('h1'));
    if (
      h1Txt === 'All Mock Tests Directory' ||
      h1Txt === 'Bookmarked Questions' ||
      h1Txt === 'Attempt History'
    ) {
      const navBtns = document.querySelectorAll('header button, nav button');
      for (const b of navBtns) {
        const t = norm(b).toLowerCase();
        if (t === 'batches' || t === 'home' || t.includes('veer prime')) {
          b.click();
          return 'step-back';
        }
      }
    }

    return 'at-home';
  }

  try { history.replaceState({ veerIdx: 0, key: 'home' }, ''); } catch {}

  function syncDomChange() {
    const key = getScreenKey();
    if (!key) return;

    const topKey = screenStack[screenStack.length - 1];
    if (key === topKey) return;

    if (isHandlingBack) {
      const idx = screenStack.lastIndexOf(key);
      if (idx !== -1) screenStack.length = idx + 1;
      else screenStack[screenStack.length - 1] = key;
      const savedY = scrollMap.get(key);
      if (typeof savedY === 'number') requestAnimationFrame(() => window.scrollTo(0, savedY));
      return;
    }

    const existingIdx = screenStack.lastIndexOf(key);
    if (existingIdx !== -1 && existingIdx < screenStack.length - 1) {
      const stepsBack = (screenStack.length - 1) - existingIdx;
      screenStack.length = existingIdx + 1;
      const savedY = scrollMap.get(key);
      if (typeof savedY === 'number') requestAnimationFrame(() => window.scrollTo(0, savedY));
      silentPops += 1;
      try { history.go(-stepsBack); } catch { silentPops = Math.max(0, silentPops - 1); }
      return;
    }

    if (key.startsWith('tab:') && topKey.startsWith('tab:')) {
      screenStack[screenStack.length - 1] = key;
      try { history.replaceState({ veerIdx: screenStack.length - 1, key }, ''); } catch {}
      return;
    }

    scrollMap.set(topKey, window.scrollY || 0);
    screenStack.push(key);
    try { history.pushState({ veerIdx: screenStack.length - 1, key }, ''); } catch {}
  }

  let obsTimer = null;
  function startObserver() {
    const root = document.getElementById('root');
    if (!root) return;
    const obs = new MutationObserver(() => {
      clearTimeout(obsTimer);
      obsTimer = setTimeout(syncDomChange, 60);
    });
    obs.observe(root, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  window.addEventListener('popstate', () => {
    if (silentPops > 0) {
      silentPops -= 1;
      return;
    }

    const now = Date.now();
    if (now < backLockUntil) return;
    backLockUntil = now + 300;
    isHandlingBack = true;

    const currentKey = getScreenKey() || 'home';
    if (currentKey === 'home') {
      isHandlingBack = false;
      if (now - lastExitWarnAt < 2000) return;
      lastExitWarnAt = now;
      showToast('Exit karne ke liye ek baar aur Back dabaye');
      try { history.pushState({ veerIdx: 0, key: 'home' }, ''); } catch {}
      return;
    }

    const result = triggerSingleBackStep();
    if (result === 'step-back' || result === 'modal-closed' || result === 'opened-confirm') {
      if (screenStack.length > 1) screenStack.pop();
    }

    setTimeout(() => {
      isHandlingBack = false;
      const landed = getScreenKey();
      if (landed) {
        const y = scrollMap.get(landed);
        if (typeof y === 'number') window.scrollTo(0, y);
      }
    }, 320);
  });
})();
