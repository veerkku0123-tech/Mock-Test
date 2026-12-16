(() => {
  const nativeFetch = window.fetch.bind(window);
  const BASE = new URL('./', document.baseURI).href;
  const LOCAL_LOGO = './logo.png?v=4';
  const NEW_TG = 'https://t.me/veer_free_batch';
  const NEW_WA = 'https://whatsapp.com/channel/0029Vb9AN1hHltYJ44mLbw1R';

  let corePromise = null;
  let mapPromise = null;
  const chunkCache = new Map();
  const MAX_CACHED_CHUNKS = 3;

  function cleanJsonText(txt) {
    return txt
      .replace(/https?:\/\/i\.ibb\.co\/jk6vt5By\/1790267464720\.png/gi, LOCAL_LOGO)
      .replace(/https?:\/\/cdn\.phototourl\.com\/member\/2026-09-25-ade7794f-b531-4bab-ad0d-42fcf268714b\.jpg/gi, LOCAL_LOGO)
      .replace(/https?:\/\/t\.me\/RAJNISHPRIME/gi, NEW_TG)
      .replace(/https?:\/\/whatsapp\.com\/channel\/0029VbDI4yFK5cDHjEHcNk16/gi, NEW_WA)
      .replace(/RAJNISH PRIME/g, 'VEER PRIME')
      .replace(/Rajnish Prime/g, 'Veer Prime');
  }

  async function resilientJsonFetch(url, retries = 3, timeoutMs = 15000) {
    let lastErr;
    for (let i = 0; i < retries; i++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      try {
        const res = await nativeFetch(url, {
          cache: 'default',
          signal: ctrl ? ctrl.signal : undefined
        });
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const txt = await res.text();
        return JSON.parse(cleanJsonText(txt));
      } catch (err) {
        if (timer) clearTimeout(timer);
        lastErr = err;
        if (i < retries - 1) await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
    throw lastErr || new Error('Network error');
  }

  function loadCore() {
    if (!corePromise) {
      corePromise = resilientJsonFetch(BASE + 'core_batches.json?v=4').catch((e) => {
        corePromise = null;
        throw e;
      });
    }
    return corePromise;
  }

  function loadTopicMap() {
    if (!mapPromise) {
      mapPromise = resilientJsonFetch(BASE + 'topic_chunk_map.json').catch((e) => {
        mapPromise = null;
        throw e;
      });
    }
    return mapPromise;
  }

  function loadChunk(chunkName) {
    if (chunkCache.has(chunkName)) {
      const p = chunkCache.get(chunkName);
      chunkCache.delete(chunkName);
      chunkCache.set(chunkName, p);
      return p;
    }
    const p = resilientJsonFetch(BASE + chunkName).catch((e) => {
      chunkCache.delete(chunkName);
      throw e;
    });
    chunkCache.set(chunkName, p);
    if (chunkCache.size > MAX_CACHED_CHUNKS) {
      const oldest = chunkCache.keys().next().value;
      chunkCache.delete(oldest);
    }
    return p;
  }

  function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  function matchSearch(item, q) {
    if (!q) return true;
    const s = q.toLowerCase();
    return (
      (item.title || '').toLowerCase().includes(s) ||
      (item.subjectTitle || '').toLowerCase().includes(s) ||
      (item.groupTitle || '').toLowerCase().includes(s) ||
      (item.batchTitle || '').toLowerCase().includes(s) ||
      (item.part || '').toLowerCase().includes(s)
    );
  }

  async function handleProxy(pathname, searchParams, init, req) {
    if (pathname === '/api/proxy/batches') {
      const core = await loadCore();
      return jsonResp(core.batchesData);
    }

    if (pathname === '/api/proxy/tests') {
      const core = await loadCore();
      const allTests = core.allTests || [];
      const batchId = searchParams.get('batchId') || '';
      const search = (searchParams.get('search') || '').trim();
      const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, parseInt(searchParams.get('limit') || '48', 10) || 48);
      const filtered = allTests.filter((t) => {
        const bMatch = !batchId || t.batchId === batchId || t._batchId === batchId;
        return bMatch && matchSearch(t, search);
      });
      const totalTests = filtered.length;
      const totalPages = Math.max(1, Math.ceil(totalTests / limit));
      const start = (page - 1) * limit;
      return jsonResp({ tests: filtered.slice(start, start + limit), totalTests, totalPages, page });
    }

    if (pathname.startsWith('/api/proxy/batches/')) {
      const batchId = decodeURIComponent(pathname.slice('/api/proxy/batches/'.length));
      const core = await loadCore();
      const bdata = (core.batchesById || {})[batchId];
      if (!bdata) return jsonResp({ error: true, status: 404, message: 'Batch not found' }, 404);
      const subjects = bdata.subjects || [];
      const groupsBySubject = bdata.groupsBySubject || {};
      const allTopics = bdata.topics || [];
      const pdfSet = new Set(bdata.pdfTopicIds || []);
      const tab = searchParams.get('tab') || 'topics';
      const reqSubjectId = searchParams.get('subjectId') || '';
      const reqGroupId = searchParams.get('groupId') || '';
      const search = (searchParams.get('search') || '').trim();
      const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
      const limit = Math.max(1, parseInt(searchParams.get('limit') || '36', 10) || 36);
      const unwrappedSubject = bdata.unwrappedSubject || (subjects.length === 1 ? subjects[0] : null);
      const activeSubjectId = reqSubjectId || (unwrappedSubject ? unwrappedSubject.id : '');
      const groups = activeSubjectId ? (groupsBySubject[activeSubjectId] || []) : [];
      const unwrappedGroup = activeSubjectId && groups.length === 1 ? groups[0] : null;
      const activeGroupId = reqGroupId || (unwrappedGroup ? unwrappedGroup.id : '');

      let list = allTopics;
      if (tab === 'pdfs' && pdfSet.size > 0) {
        list = list.filter((t) => pdfSet.has(t.id) || !!t.pdfUrl);
      } else if (tab === 'topics' && !search) {
        if (activeSubjectId) {
          const activeSub = subjects.find((s) => s.id === activeSubjectId);
          list = list.filter((t) =>
            t._subjectId === activeSubjectId || t.subjectId === activeSubjectId || (activeSub && t.subjectTitle === activeSub.title)
          );
        }
        if (activeGroupId) {
          const activeGrp = groups.find((g) => g.id === activeGroupId);
          list = list.filter((t) =>
            t._groupId === activeGroupId || t.groupId === activeGroupId || (activeGrp && t.groupTitle === activeGrp.title)
          );
        }
      }
      if (search) list = list.filter((t) => matchSearch(t, search));
      const totalTopics = list.length;
      const totalPages = Math.max(1, Math.ceil(totalTopics / limit));
      const start = (page - 1) * limit;
      return jsonResp({
        batch: bdata.batch, unwrappedSubject, unwrappedGroup, subjects, groups,
        topics: list.slice(start, start + limit), page, totalPages, totalTopics
      });
    }

    if (pathname === '/api/proxy/topics/batch-questions') {
      let bodyText = '';
      if (init && typeof init.body === 'string') bodyText = init.body;
      else if (req) bodyText = await req.clone().text();
      const parsed = bodyText ? JSON.parse(bodyText) : {};
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      const [core, tmap] = await Promise.all([loadCore(), loadTopicMap()]);
      const meta = core.meta || { batchQuestionsKey: 'questions', isArray: false };
      const neededChunks = [...new Set(items.map((x) => tmap[x.topicId]).filter(Boolean))];
      const loadedChunks = {};
      for (const cn of neededChunks) {
        try { loadedChunks[cn] = await loadChunk(cn); } catch {}
      }
      const out = [];
      for (const it of items) {
        const cn = tmap[it.topicId];
        const tdata = cn && loadedChunks[cn] ? loadedChunks[cn][it.topicId] : null;
        if (!tdata || !Array.isArray(tdata.questions)) continue;
        const q = tdata.questions.find((x) => x.index === it.qIndex) || tdata.questions[it.qIndex];
        if (q) out.push(q);
      }
      if (meta.isArray) return jsonResp(out);
      return jsonResp({ [meta.batchQuestionsKey || 'questions']: out });
    }

    if (pathname.startsWith('/api/proxy/topics/')) {
      const topicId = decodeURIComponent(pathname.slice('/api/proxy/topics/'.length));
      const tmap = await loadTopicMap();
      const cname = tmap[topicId];
      if (!cname) return jsonResp({ error: true, status: 404, message: 'Topic not found' }, 404);
      const chunk = await loadChunk(cname);
      const tdata = chunk[topicId];
      if (!tdata) return jsonResp({ error: true, status: 404, message: 'Topic missing in chunk' }, 404);
      return jsonResp(tdata);
    }

    return jsonResp({ error: true, status: 404, message: 'Route not found: ' + pathname }, 404);
  }

  window.fetch = async function (resource, init) {
    try {
      const req = resource instanceof Request ? resource : null;
      const rawUrl = req ? req.url : String(resource);
      const urlObj = new URL(rawUrl, window.location.href);
      if (urlObj.pathname.startsWith('/api/proxy/')) {
        return await handleProxy(urlObj.pathname, urlObj.searchParams, init, req);
      }
    } catch (err) {
      console.error('[offline-api]', err);
      return jsonResp({ error: true, status: 500, message: String(err) }, 500);
    }
    return nativeFetch(resource, init);
  };

  loadCore().catch(() => {});
})();
