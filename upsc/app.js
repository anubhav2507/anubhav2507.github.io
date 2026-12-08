(function () {
  'use strict';
  const DATA = window.UPSC_DATA || [];
  const PAGE = 15;
  const $ = (s, r = document) => r.querySelector(s);

  // ---------- storage (works on GitHub Pages; degrades to memory if blocked) ----------
  const mem = {};
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return k in mem ? mem[k] : d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { mem[k] = v; } }
  };
  let att = store.get('upsc.att', {});      // id -> chosen letter
  let bms = store.get('upsc.bm', {});       // id -> 1
  let aiCache = store.get('upsc.ai', {});   // id -> markdown
  let streak = store.get('upsc.streak', 0);

  // ---------- UPSC syllabus mapping ----------
  const SYL = {
    'Ancient History': 'History of India (Ancient)',
    'Medieval History': 'History of India (Medieval)',
    'Modern History': 'History of India & Indian National Movement',
    'Art & Culture': 'History of India – Art & Culture',
    'Polity': 'Indian Polity and Governance – Constitution, Political System, Panchayati Raj, Public Policy, Rights Issues',
    'Economy': 'Economic and Social Development – Sustainable Development, Poverty, Inclusion, Demographics, Social Sector initiatives',
    'Geography': 'Indian and World Geography – Physical, Social, Economic Geography of India and the World',
    'Environment & Ecology': 'General issues on Environmental Ecology, Bio-diversity and Climate Change',
    'Science & Technology': 'General Science',
    'International Relations & Current Affairs': 'Current events of national and international importance',
    'General Knowledge (1995-2010)': 'Current events / General Science / General awareness (pre-2011 pattern)',
    'Prelims 2026 Paper': 'See topic tag',
    'Prelims 2025 Paper': 'See topic tag'
  };
  const MAINS = {
    'Ancient History': 'GS-I (Indian Heritage & Culture)', 'Medieval History': 'GS-I (Indian Heritage & Culture)',
    'Modern History': 'GS-I (Modern Indian History, Freedom Struggle)', 'Art & Culture': 'GS-I (Art forms, Literature, Architecture)',
    'Polity': 'GS-II (Polity, Governance, Constitution)', 'Economy': 'GS-III (Indian Economy)',
    'Geography': 'GS-I (Geography)', 'Environment & Ecology': 'GS-III (Environment, Conservation)',
    'Science & Technology': 'GS-III (Science & Technology)', 'International Relations & Current Affairs': 'GS-II (International Relations)',
    'General Knowledge (1995-2010)': 'Mostly Prelims-only factual'
  };

  // ---------- helpers ----------
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => /^https:\/\/[^\s"'<>]+$/i.test(u || '') ? u : '';
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return String(u).slice(0, 40); } };
  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  function md(src) {
    const lines = String(src || '').replace(/\r/g, '').split('\n');
    let html = '', i = 0;
    while (i < lines.length) {
      let l = lines[i];
      if (/^```/.test(l)) {
        const buf = []; i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++; html += '<pre>' + esc(buf.join('\n')) + '</pre>'; continue;
      }
      if (/^\s*\|/.test(l)) {
        const rows = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        let t = '<table>';
        rows.forEach((r, k) => {
          if (/^\s*\|[\s:\-|]+\|\s*$/.test(r)) return;
          const tag = k === 0 ? 'th' : 'td';
          t += '<tr>' + cells(r).map(c => `<${tag}>${inline(c)}</${tag}>`).join('') + '</tr>';
        });
        html += t + '</table>'; continue;
      }
      if (/^\s*([-•]|\d+\.)\s+/.test(l)) {
        const ordered = /^\s*\d+\./.test(l);
        const items = [];
        while (i < lines.length && /^\s*([-•]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-•]|\d+\.)\s+/, ''));
        html += (ordered ? '<ol>' : '<ul>') + items.map(x => '<li>' + inline(x) + '</li>').join('') + (ordered ? '</ol>' : '</ul>');
        continue;
      }
      if (/^#{1,4}\s/.test(l)) { html += '<p><b>' + inline(l.replace(/^#+\s/, '')) + '</b></p>'; i++; continue; }
      if (l.trim() === '') { i++; continue; }
      const para = [];
      while (i < lines.length && lines[i].trim() !== '' && !/^(```|\s*\||\s*([-•]|\d+\.)\s|#{1,4}\s)/.test(lines[i])) para.push(lines[i++]);
      html += '<p>' + inline(para.join(' ')) + '</p>';
    }
    return html;
  }
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const VER = {
    agree: ['✓ Re-verified', 'Independent blind re-solve matches this key'],
    confirmed: ['✓ Re-verified', 'A blind re-solve differed; web research against official/coaching keys confirmed this key'],
    corrected: ['✎ Key corrected', 'The source book key was wrong and has been corrected after web research'],
    disputed: ['⚑ Disputed', 'Answer keys / experts disagree on this item'],
    outdated: ['⏳ Facts changed', 'Correct at exam time, but the facts have changed since'],
    unverified: ['? Not yet verified', 'Could not be independently confirmed yet — treat the key with care']
  };
  const isFlag = q => !!q.f || (q.v && ['disputed', 'outdated', 'unverified'].includes(q.v.st));
  function keyStatus(q) {
    if (q.y >= 2026) return 'Provisional key (UPSC official key awaited)';
    if (q.y === 2025) return 'Key: coaching consensus / UPSC official key';
    return 'Key: UPSC official answer key';
  }

  // ---------- filters ----------
  const subjects = [...new Set(DATA.map(q => q.s))];
  const years = [...new Set(DATA.map(q => q.y).filter(Boolean))].sort((a, b) => a - b);
  $('#totalQ').textContent = DATA.length.toLocaleString('en-IN');
  subjects.forEach(s => $('#fSubject').insertAdjacentHTML('beforeend', `<option>${esc(s)}</option>`));
  years.forEach(y => {
    $('#fYearFrom').insertAdjacentHTML('beforeend', `<option value="${y}">From ${y}</option>`);
    $('#fYearTo').insertAdjacentHTML('afterbegin', `<option value="${y}">To ${y}</option>`);
  });
  $('#fYearFrom').value = years[0]; $('#fYearTo').value = years[years.length - 1];

  let list = [], shown = 0;
  function apply() {
    const term = $('#q').value.trim().toLowerCase();
    const sub = $('#fSubject').value, st = $('#fStatus').value;
    let yf = +$('#fYearFrom').value, yt = +$('#fYearTo').value;
    if (yf > yt) { [yf, yt] = [yt, yf]; $('#fYearFrom').value = yf; $('#fYearTo').value = yt; }
    list = DATA.filter(q => {
      if (sub && q.s !== sub) return false;
      if (q.y && (q.y < yf || q.y > yt)) return false;
      if (st === 'new' && att[q.id]) return false;
      if (st === 'wrong' && !(att[q.id] && q.a && att[q.id] !== q.a)) return false;
      if (st === 'right' && !(att[q.id] && att[q.id] === q.a)) return false;
      if (st === 'bm' && !bms[q.id]) return false;
      if (st === 'x' && !q.x) return false;
      if (st === 'flag' && !isFlag(q)) return false;
      if (st === 'fix' && !(q.v && (q.v.st === 'corrected' || q.v.was))) return false;
      if (term) {
        const hay = (q.q + ' ' + (q.o || []).join(' ') + ' ' + q.t + ' ' + q.s + ' ' + (q.y || '')).toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
    const so = $('#fSort').value;
    if (so === 'shuffle') list = shuffle(list);
    else list.sort((a, b) => so === 'old' ? (a.y || 0) - (b.y || 0) : (b.y || 0) - (a.y || 0) || (b.x ? 1 : 0) - (a.x ? 1 : 0));
    $('#count').textContent = list.length.toLocaleString('en-IN') + ' questions';
    $('#feed').innerHTML = ''; shown = 0;
    if (!list.length) $('#feed').innerHTML = '<div class="empty">No questions match these filters.</div>';
    more(); requestAnimationFrame(fill);
  }
  let deb;
  $('#q').addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(apply, 220); });
  ['#fSubject', '#fYearFrom', '#fYearTo', '#fStatus', '#fSort'].forEach(s => $(s).addEventListener('change', apply));

  // ---------- infinite scroll ----------
  function more() {
    const frag = document.createDocumentFragment();
    const end = Math.min(shown + PAGE, list.length);
    for (let i = shown; i < end; i++) frag.appendChild(card(list[i], i + 1));
    shown = end;
    $('#feed').appendChild(frag);
    $('#sentinel').textContent = shown < list.length ? 'Loading more…' : (list.length ? 'You have reached the end of this set 🎯' : '');
  }
  let sentinelVisible = false;
  function fill() { // keep loading while the sentinel is still on screen (IO fires only on changes)
    if (sentinelVisible && shown < list.length) { more(); requestAnimationFrame(() => requestAnimationFrame(fill)); }
  }
  new IntersectionObserver(es => { sentinelVisible = es[0].isIntersecting; fill(); }, { rootMargin: '600px' }).observe($('#sentinel'));

  // ---------- card ----------
  function card(q, n) {
    const el = $('#cardTpl').content.firstElementChild.cloneNode(true);
    el.dataset.id = q.id;
    const tags = [];
    if (q.y) tags.push(`<span class="tag y">CSE ${q.y}</span>`);
    tags.push(`<span class="tag">${esc(q.s)}</span>`);
    if (q.t) tags.push(`<span class="tag">${esc(q.t)}</span>`);
    tags.push('<span class="tag">Prelims · GS Paper-I</span>');
    if (q.x) tags.push('<span class="tag ex">✔ Detailed explanation</span>');
    const vs = q.v && q.v.st;
    if (vs === 'corrected') tags.push('<span class="tag fx">✎ Key corrected</span>');
    else if (vs && vs !== 'agree' && vs !== 'confirmed') tags.push(`<span class="tag fl">${VER[vs][0]}</span>`);
    else if (q.f) tags.push('<span class="tag fl">⚑ Disputed</span>');
    $('.meta', el).innerHTML = tags.join('');
    $('.qtext', el).innerHTML = `<span class="qno">Q${n}.</span>` + esc(q.q);
    const opts = $('.opts', el);
    (q.o || []).forEach((o, k) => {
      const L = 'abcd'[k];
      const b = document.createElement('button');
      b.className = 'opt'; b.dataset.l = L;
      b.innerHTML = `<span class="l">(${L})</span><span>${esc(o)}</span>`;
      b.addEventListener('click', () => answer(q, el, L));
      opts.appendChild(b);
    });
    if (!q.o) opts.innerHTML = '<p class="pending">Options could not be extracted for this item; open the answer below.</p>';
    const bm = $('.bm', el);
    const paintBm = () => { bm.classList.toggle('on', !!bms[q.id]); bm.textContent = bms[q.id] ? '★ Bookmarked' : '☆ Bookmark'; };
    paintBm();
    bm.addEventListener('click', () => { if (bms[q.id]) delete bms[q.id]; else bms[q.id] = 1; store.set('upsc.bm', bms); paintBm(); kpis(); saveRemote(); });
    $('.show', el).addEventListener('click', () => reveal(q, el, att[q.id]));
    if (att[q.id]) mark(q, el, att[q.id]);
    return el;
  }
  function mark(q, el, L) {
    el.querySelectorAll('.opt').forEach(b => {
      b.disabled = true;
      if (q.a && b.dataset.l === q.a) b.classList.add('correct');
      else if (b.dataset.l === L) b.classList.add('wrong');
    });
    reveal(q, el, L);
  }
  function answer(q, el, L) {
    if (att[q.id]) return;
    att[q.id] = L; store.set('upsc.att', att);
    if (q.a) { streak = L === q.a ? streak + 1 : 0; store.set('upsc.streak', streak); }
    mark(q, el, L); kpis(); bars(); saveRemote();
  }
  function reveal(q, el, chosen) {
    const r = $('.reveal', el);
    if (!r.hidden) return;
    r.hidden = false; $('.show', el).hidden = true;
    const A = q.a || '?';
    const optText = q.a && q.o ? q.o['abcd'.indexOf(q.a)] : '';
    let h = '';
    if (chosen && !q.a) h += `<div class="verdict">You chose (${esc(chosen)}). No reliable answer key exists for this item — it is not counted in your score.</div>`;
    else if (chosen) h += chosen === q.a ? `<div class="verdict ok">✔ Correct! Answer (${A})</div>` : `<div class="verdict bad">✘ You chose (${chosen}). Correct answer: (${A}) ${esc(optText)}</div>`;
    else h += `<div class="verdict">Answer: (${A}) ${esc(optText)}</div>`;
    const x = q.x;
    h += '<dl class="rel">' +
      `<dt>Exam</dt><dd>UPSC CSE <b>Prelims</b> ${q.y || ''} · GS Paper-I (objective MCQ) — verified as a Prelims question, not Mains</dd>` +
      `<dt>Syllabus</dt><dd>${esc(x ? x.s : (SYL[q.s] || q.s))}${!x && q.t ? ' › ' + esc(q.t) : ''}</dd>` +
      `<dt>Mains link</dt><dd>${esc(x ? x.m : (MAINS[q.s] || 'GS papers – see syllabus'))}</dd>` +
      `<dt>Key status</dt><dd>${esc(keyStatus(q))}</dd>` +
      (q.v ? `<dt>Verification</dt><dd><b>${VER[q.v.st][0]}</b> — ${esc(VER[q.v.st][1])}${q.v.was ? ` (book key was (${esc(q.v.was)}))` : ''}</dd>` : '') +
      '</dl>';
    if (q.v && q.v.n) {
      h += `<div class="note vnote"><b>Verification note:</b> ${esc(q.v.n)}${q.v.alt ? ` <b>Alternative answer argued: (${esc(q.v.alt)}).</b>` : ''}` +
        (q.v.src && q.v.src.length ? '<br><span class="vsrc">Checked against: ' + q.v.src.map((u, i) => { const su = safeUrl(u); return su ? `<a href="${esc(su)}" target="_blank" rel="noopener">${esc(host(su))}</a>` : ''; }).filter(Boolean).join(' · ') + '</span>' : '') + '</div>';
    }
    if (q.f) h += `<div class="note">⚑ ${esc(q.f)}. Check the UPSC final answer key on upsc.gov.in.</div>`;
    if (x) {
      h += '<div class="expl">' + md(x.b) + '</div>';
      h += '<div class="src"><h4>Sources &amp; further reading</h4><ol>' + x.src.map(([t, u]) => {
        const su = safeUrl(u);
        return '<li>' + (su ? `<a href="${esc(su)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t)) + '</li>';
      }).join('') + '</ol></div>';
    } else {
      const qs = encodeURIComponent(q.q.split('\n')[0].slice(0, 120));
      h += `<p class="pending">A curated explanation for this question has not been written yet. Look it up in official sources:
        <a target="_blank" rel="noopener" href="https://www.google.com/search?q=${qs}+site%3Apib.gov.in">PIB</a> ·
        <a target="_blank" rel="noopener" href="https://ncert.nic.in/textbook.php">NCERT textbooks</a> ·
        <a target="_blank" rel="noopener" href="https://www.google.com/search?q=${qs}+site%3Agov.in">gov.in</a> ·
        <a target="_blank" rel="noopener" href="https://upsc.gov.in/examinations/previous-question-papers">UPSC papers &amp; keys</a></p>`;
    }
    h += '<div class="ai"></div>';
    r.innerHTML = h;
    aiBlock(q, $('.ai', r));
  }

  // ---------- on-demand explanation via Claude (only inside Claude artifacts) ----------
  let samplePromise = null;
  function getSample() {
    if (!samplePromise) samplePromise = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('sample').catch(() => null) : Promise.resolve(null);
    return samplePromise;
  }
  function renderAi(box, text) {
    box.innerHTML = '<div class="ai-out"><span class="ai-badge">AI-generated by Claude · verify before relying on it</span><div class="expl">' + md(text) + '</div></div>';
  }
  function qBlock(q) {
    return [
      `UPSC CSE Prelims ${q.y || ''} GS Paper-I | Subject: ${q.s} | Topic: ${q.t || '-'}`,
      'Question:', q.q,
      'Options:', (q.o || []).map((o, k) => `(${'abcd'[k]}) ${o}`).join('\n'),
      `Answer key: (${q.a})${q.f ? ' — flagged as disputed: ' + q.f : ''}`,
      q.v && q.v.st !== 'agree' ? `Verification status: ${VER[q.v.st][0]}${q.v.was ? ' (original book key was (' + q.v.was + '))' : ''}${q.v.n ? ' — ' + q.v.n : ''}` : ''
    ].join('\n');
  }
  const RULES = [
    'Requirements:',
    '- 300–600 words in Markdown, exam-oriented, in your own words (do not copy coaching material).',
    '- Start with "**Answer: (x)**", then analyse EVERY statement/option and say why it is right or wrong.',
    '- Independently re-check the answer key. If it looks wrong, or the facts are time-sensitive (data, rankings, schemes changed since the exam), say so in a line starting "⚠ Note:" and give the latest position.',
    '- Use at least one Markdown table (comparison / timeline / classification) as an infographic; a short ``` flow diagram where useful.',
    '- Add "**Syllabus:**" (exact UPSC Prelims syllabus head), "**Mains linkage:**" (GS paper + theme, with one likely Mains question), and confirm it is a Prelims question.',
    '- Add "**Related PYQ themes & value-add facts:**" (3–5 bullets).',
    '- End with "**Sources:**" — authoritative sources only: Government of India sites (pib.gov.in, ministry sites, rbi.org.in, ncert.nic.in, indiacode.nic.in, legislative.gov.in), UN/UNESCO/IUCN/World Bank etc., and standard books (NCERT, Laxmikanth, Spectrum, Bipan Chandra, Nitin Singhania). Never invent URLs.'
  ].join('\n');
  // ---------- live web search through the viewer's Firecrawl connector ----------
  const FC = 'Firecrawl';
  let mcpPromise = null;
  function getMcp() {
    if (!mcpPromise) mcpPromise = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('mcp').catch(() => null) : Promise.resolve(null);
    return mcpPromise;
  }
  function webErr(e) {
    switch (e && e.code) {
      case 'no_mcp': case 'not_granted': case 'capability_disabled': case 'capability_removed':
        return 'In-page web search needs this dashboard to be open as a Claude artifact, with the Firecrawl connector added in claude.ai.';
      case 'server_not_connected': return 'Firecrawl is not connected. Add it in claude.ai → Settings → Connectors, then try again.';
      case 'needs_reauth': return 'Firecrawl needs reconnecting: claude.ai → Settings → Connectors.';
      case 'selection_required': return 'Choose which Firecrawl connector to use in the prompt claude.ai shows, then try again.';
      case 'not_in_manifest': case 'approval_required': case 'consent_required': return 'Web search was not allowed for this page. Press Search again and choose Allow.';
      case 'blocked_by_policy': return 'Your organization blocks this connector.';
      case 'server_unavailable': case 'rate_limited': return 'The search service is busy. Try again in a few seconds.';
      case 'tool_error': return 'Search failed: ' + String(e.message || '').slice(0, 160);
      default: return 'Search failed. Check your connection and try again.';
    }
  }
  function payloadOf(r) {
    let p = r && (r.payload !== undefined ? r.payload : r);
    if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { /* plain text */ } }
    return p;
  }
  async function webSearch(query, limit) {
    const m = await getMcp(); if (!m) throw { code: 'no_mcp' };
    const r = await m.callTool(FC, 'firecrawl_search', {
      query: String(query).slice(0, 400), limit: limit || 6, sources: ['web'], domainTools: false,
      objective: 'Research and verify a UPSC Civil Services exam question for a student'
    }, { cache: { staleTime: 3600000, gcTime: 3600000 } });
    const p = payloadOf(r);
    const web = (p && p.data && Array.isArray(p.data.web) && p.data.web) || (p && Array.isArray(p.web) && p.web) || (p && Array.isArray(p.data) && p.data) || [];
    return web.filter(x => x && safeUrl(x.url)).map(x => ({ title: String(x.title || x.url).slice(0, 200), url: String(x.url), snippet: String(x.description || x.snippet || '').slice(0, 400) }));
  }
  async function webRead(url) {
    const m = await getMcp(); if (!m) throw { code: 'no_mcp' };
    const r = await m.callTool(FC, 'firecrawl_scrape', {
      url, formats: ['markdown'], onlyMainContent: true,
      objective: 'Read a source page to research a UPSC exam question for a student'
    }, { cache: { staleTime: 86400000, gcTime: 86400000 } });
    const p = payloadOf(r);
    const t = typeof p === 'string' ? p : (p && ((p.data && p.data.markdown) || p.markdown || (p.data && p.data.content))) || '';
    return String(t);
  }
  const defaultQuery = q => {
    let t = q.q.replace(/\s+/g, ' ').replace(/[‘’“”"]/g, '');
    const m = t.match(/(?:with reference to|in the context of|with regard to|in respect of|regarding)\s+(?:the\s+)?([^,:?]{4,90})/i);
    if (m) return (m[1].trim() + ' UPSC ' + (q.y || '')).trim();
    t = t.replace(/^\s*(consider the following(?: \w+)?\s*:?|which (?:one )?of the following[^:?]*[:?]?)\s*/i, '')
      .replace(/(select the (?:correct )?answer|how many of the above|which of the (?:statements|pairs) given above|which of the above).*$/i, '')
      .replace(/\b\d+\.\s/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.length < 8) t = q.q.replace(/\s+/g, ' ');
    return (t.split(' ').slice(0, 14).join(' ') + ' UPSC ' + (q.y || '')).trim();
  };
  const SCOPES = [
    ['All web', ''],
    ['Govt (gov.in)', ' site:gov.in'],
    ['PIB', ' site:pib.gov.in'],
    ['Answer key', ' answer key explanation'],
    ['NCERT', ' NCERT']
  ];
  // strip markdown links/images for compact in-page reading
  const cleanMd = t => String(t).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1').replace(/\n{3,}/g, '\n\n');

  function searchPanel(q, box) {
    box.innerHTML = `<form class="ask-row wsf"><input class="wsq" type="search" aria-label="Search the web"><button class="btn" type="submit">🔎 Search web</button></form>
      <div class="chips">${SCOPES.map((s, i) => `<button type="button" class="chip${i ? '' : ' on'}" data-i="${i}">${esc(s[0])}</button>`).join('')}</div>
      <div class="ws-out" aria-live="polite"></div>`;
    const form = $('.wsf', box), inp = $('.wsq', box), out = $('.ws-out', box);
    inp.value = defaultQuery(q);
    let scope = 0, busy = false;
    box.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
      scope = +c.dataset.i; box.querySelectorAll('.chip').forEach(x => x.classList.toggle('on', x === c)); go();
    }));
    form.addEventListener('submit', ev => { ev.preventDefault(); go(); });
    async function go() {
      const query = inp.value.trim(); if (!query || busy) return;
      const full = query + SCOPES[scope][1];
      busy = true; out.innerHTML = '<p class="muted">Searching the web…</p>';
      try {
        const res = await webSearch(full, 8);
        if (!res.length) { out.innerHTML = '<p class="muted">No results. Try different words or another filter.</p>'; return; }
        out.innerHTML = '';
        res.forEach(x => {
          const it = document.createElement('div'); it.className = 'wr';
          it.innerHTML = `<div class="wr-h"><b class="wr-t"></b><span class="wr-u"></span></div><p class="wr-s"></p>
            <div class="wr-a"><button type="button" class="btn2 rd">📄 Read here</button><a class="btn2" target="_blank" rel="noopener">Open site ↗</a></div><div class="wr-body"></div>`;
          $('.wr-t', it).textContent = x.title; $('.wr-u', it).textContent = host(x.url); $('.wr-s', it).textContent = x.snippet;
          $('a', it).href = x.url;
          const rd = $('.rd', it), body = $('.wr-body', it);
          rd.addEventListener('click', async () => {
            if (body.dataset.loaded) { body.hidden = !body.hidden; rd.textContent = body.hidden ? '📄 Read here' : 'Hide page'; return; }
            rd.disabled = true; rd.textContent = 'Loading page…';
            try {
              const txt = cleanMd(await webRead(x.url));
              const LIM = 7000;
              body.innerHTML = '<div class="expl">' + md(txt.slice(0, LIM) || '(No readable text on this page.)') + '</div>' + (txt.length > LIM ? '<button type="button" class="btn2 more">Show the full page</button>' : '');
              const mb = $('.more', body);
              if (mb) mb.addEventListener('click', () => { body.innerHTML = '<div class="expl">' + md(txt.slice(0, 60000)) + '</div>'; });
              body.dataset.loaded = '1'; rd.textContent = 'Hide page';
            } catch (e) { body.innerHTML = '<p class="muted"></p>'; $('p', body).textContent = webErr(e); rd.textContent = '📄 Read here'; }
            finally { rd.disabled = false; }
          });
          out.appendChild(it);
        });
      } catch (e) {
        out.innerHTML = '<p class="warnline"></p>'; $('p', out).textContent = webErr(e);
        if (!e || e.code === 'no_mcp' || e.code === 'not_granted' || e.code === 'capability_disabled') {
          const a = document.createElement('a'); a.className = 'btn2'; a.target = '_blank'; a.rel = 'noopener';
          a.href = 'https://www.google.com/search?q=' + encodeURIComponent(full); a.textContent = 'Search on Google instead ↗';
          out.appendChild(a);
        }
      } finally { busy = false; }
    }
  }

  // ---------- Claude, in this page, with live web search as a tool ----------
  function compactPrompt(q, extra) {
    return ('Research with web search (official Indian government sites, UPSC, PIB; coaching keys only to cross-check) and explain this UPSC CSE Prelims ' + (q.y || '') + ' question in depth: analyse every option, re-check the key (' + (q.a || 'none') + '), give syllabus and Mains links, and cite sources.\n\n' +
      q.q + '\n' + (q.o || []).map((o, k) => `(${'abcd'[k]}) ${o}`).join('\n') + (extra ? '\n\nMy question: ' + extra : '')).slice(0, 1800);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch (e) {
      try { const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e2) { return false; }
    }
  }
  async function aiBlock(q, box) {
    box.innerHTML = `<div class="ask">
      <div class="ask-h">Research this question</div>
      <div class="ws"></div>
      <div class="ask-sub">Ask Claude</div>
      <div class="ask-row">
        <button class="btn deep" type="button">✨ Ask Claude (with live web search)</button>
        <button class="btn2 quick" type="button">Quick explanation</button>
      </div>
      <form class="ask-row fq">
        <input type="text" placeholder="Ask a follow-up, e.g. 'What changed after 2023?' or 'Explain statement 2 simply'" aria-label="Follow-up question">
        <button class="btn2" type="submit">Ask</button>
      </form>
      <p class="ask-note status"></p>
      <div class="ai-out-wrap"></div>
      <details class="ext"><summary>Open in a separate Claude chat</summary>
        <div class="ask-row"><a class="btn2 web" target="_blank" rel="noopener">Open claude.ai ↗</a><button class="btn2 cp" type="button">Copy prompt</button></div>
        <p class="ask-note">If the link opens an empty chat, use "Copy prompt" and paste it into Claude with web search turned on.</p>
      </details></div>`;
    searchPanel(q, $('.ws', box));
    const deep = $('.deep', box), quick = $('.quick', box), form = $('.fq', box), inp = $('input', form), out = $('.ai-out-wrap', box), status = $('.status', box);
    const web = $('.web', box), cp = $('.cp', box);
    const setLink = () => { web.href = 'https://claude.ai/new?q=' + encodeURIComponent(compactPrompt(q, inp.value.trim())); };
    setLink(); inp.addEventListener('input', setLink);
    cp.addEventListener('click', async () => { cp.textContent = (await copyText(compactPrompt(q, inp.value.trim()))) ? 'Copied ✓' : 'Copy failed'; setTimeout(() => { cp.textContent = 'Copy prompt'; }, 2000); });
    if (aiCache[q.id]) renderAi(out, aiCache[q.id]);

    status.textContent = 'Connecting to Claude…';
    const [sample, mcp] = await Promise.all([getSample(), getMcp()]);
    const hasWeb = !!mcp;
    if (!sample) {
      deep.hidden = true; quick.hidden = true;
      status.textContent = 'In-page Claude answers work when this dashboard is opened as a Claude artifact. Here, use the web search above or open a separate Claude chat below.';
      form.addEventListener('submit', ev => { ev.preventDefault(); setLink(); window.open(web.href, '_blank', 'noopener'); });
      return;
    }
    status.textContent = hasWeb ? 'Claude can search the web live (through your Firecrawl connector) while answering.' : 'Claude will answer from its own knowledge: in-page web search is not available in this view.';
    if (!hasWeb) deep.textContent = '✨ Ask Claude (in depth)';

    let ctrl = null;
    function tools(log) {
      if (!hasWeb) return undefined;
      let searches = 0, reads = 0;
      return [
        { name: 'web_search', description: 'Search the live web. Returns up to 6 results (title, url, snippet). Prefer official sources, e.g. add site:gov.in, site:pib.gov.in, site:upsc.gov.in, site:rbi.org.in to the query.',
          inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Search query' } }, required: ['query'] },
          execute: async ({ query }) => {
            if (++searches > 6) throw new Error('Search limit reached: answer with what you have.');
            log('🔎 Searching: ' + query);
            try { return await webSearch(query, 6); } catch (e) { throw new Error(webErr(e)); }
          } },
        { name: 'read_page', description: 'Read a web page (as text, first 8000 characters). Use for the most relevant official pages from web_search.',
          inputSchema: { type: 'object', properties: { url: { type: 'string', description: 'https URL from a search result' } }, required: ['url'] },
          execute: async ({ url }) => {
            if (!safeUrl(url)) throw new Error('Only https URLs can be read.');
            if (++reads > 4) throw new Error('Page-reading limit reached: answer with what you have.');
            log('📄 Reading: ' + host(url));
            try { return cleanMd(await webRead(url)).slice(0, 8000); } catch (e) { throw new Error(webErr(e)); }
          } }
      ];
    }
    async function run(prompt, cacheIt, btn, useWeb) {
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      const label = btn.textContent, steps = [];
      const log = t => { steps.push(t); status.textContent = steps.slice(-3).join('  ·  '); };
      btn.disabled = true; btn.textContent = 'Thinking…'; status.textContent = useWeb && hasWeb ? 'Claude is researching on the web…' : 'Claude is thinking…';
      try {
        const opts = { modelTier: 'complex', cache: false, signal: ctrl.signal, onText: ({ text }) => { if (text) renderAi(out, text); } };
        const t = useWeb ? tools(log) : undefined; if (t) opts.tools = t;
        const res = await sample(prompt, opts);
        const text = res && res.text ? res.text : '';
        if (text) { renderAi(out, text + (res.truncated ? '\n\n*(Answer was cut short. Ask a follow-up for the rest.)*' : '')); if (cacheIt) { aiCache[q.id] = text; store.set('upsc.ai', aiCache); } }
        status.textContent = steps.length ? 'Done. Claude used: ' + steps.length + ' web step(s).' : 'Done.';
      } catch (e) {
        const c = e && e.code;
        if (c === 'not_granted') { deep.hidden = quick.hidden = true; status.textContent = 'Claude was not allowed for this page. Reload the page and choose Allow to use in-page answers.'; }
        else if (c === 'rate_limited') status.textContent = 'Claude is rate-limited right now. Wait a minute and try again.';
        else if (e && e.name === 'AbortError') status.textContent = 'Stopped.';
        else status.textContent = 'Could not get an answer (' + (c || 'error') + '). Try again.';
        if (e && e.text) renderAi(out, e.text);
      } finally { btn.disabled = false; btn.textContent = label; }
    }
    const WEBRULE = hasWeb ? 'You have web_search and read_page tools. Use them (3–6 searches, read 1–3 of the most authoritative pages) to verify the facts and the answer key against current official sources, then cite the exact URLs you actually used.' : 'You have no live web access here: flag anything that may have changed after your knowledge cutoff.';
    deep.addEventListener('click', () => run('You are a senior UPSC Civil Services faculty member. Give a deeper, original, well-researched explanation of this UPSC previous-year question. ' + WEBRULE + '\n\n' + qBlock(q) + '\n\n' + RULES, true, deep, true));
    quick.addEventListener('click', () => run('You are a senior UPSC faculty member. In 120–200 words of Markdown, explain this UPSC Prelims question: give the answer, why each option is right or wrong, and one value-add fact. No sources needed.\n\n' + qBlock(q), false, quick, false));
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const ask = inp.value.trim(); if (!ask) return;
      run('You are a senior UPSC Civil Services faculty member. A student practising this UPSC Prelims question asks a follow-up. ' + WEBRULE + ' Answer precisely (150–400 words, Markdown, tables where useful), flag time-sensitive facts with "⚠ Note:", and end with "**Sources:**" (never invent URLs).\n\n' + qBlock(q) + '\n\nStudent\'s question: ' + ask, false, $('button', form), true);
    });
  }

  // ---------- KPIs ----------
  function kpis() {
    const ids = Object.keys(att);
    const byId = kpis.map || (kpis.map = Object.fromEntries(DATA.map(q => [q.id, q])));
    let r = 0, w = 0;
    ids.forEach(id => { const q = byId[id]; if (!q || !q.a) return; att[id] === q.a ? r++ : w++; });
    $('#kAtt').textContent = (r + w).toLocaleString('en-IN');
    $('#kAcc').textContent = r + w ? Math.round(100 * r / (r + w)) + '%' : '–';
    $('#kScore').textContent = (2 * r - 0.66 * w).toFixed(2);
    $('#kStreak').textContent = streak;
    $('#kBm').textContent = Object.keys(bms).length;
  }
  function bars() {
    const box = $('#subjectBars'); box.innerHTML = '';
    subjects.forEach(s => {
      const qs = DATA.filter(q => q.s === s);
      let r = 0, w = 0; qs.forEach(q => { if (att[q.id] && q.a) att[q.id] === q.a ? r++ : w++; });
      const d = document.createElement('div');
      d.className = 'sbar' + ($('#fSubject').value === s ? ' on' : '');
      d.innerHTML = `<div class="row"><b>${esc(s)}</b><span>${r + w}/${qs.length}</span></div>
        <div class="track"><i class="r" style="width:${100 * r / qs.length}%"></i><i class="w" style="width:${100 * w / qs.length}%"></i></div>`;
      d.title = `${r} right, ${w} wrong`;
      d.addEventListener('click', () => { $('#fSubject').value = $('#fSubject').value === s ? '' : s; apply(); bars(); });
      box.appendChild(d);
    });
  }

  // ---------- theme / reset ----------
  const th = store.get('upsc.theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.dataset.theme = th;
  $('#themeBtn').addEventListener('click', () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; store.set('upsc.theme', t);
  });
  let armed = 0;
  $('#resetBtn').addEventListener('click', () => {
    const b = $('#resetBtn');
    if (!armed) { armed = setTimeout(() => { armed = 0; b.textContent = 'Reset progress'; }, 4000); b.textContent = 'Click again to clear all'; return; }
    clearTimeout(armed); armed = 0; b.textContent = 'Reset progress';
    att = {}; bms = {}; streak = 0;
    store.set('upsc.att', att); store.set('upsc.bm', bms); store.set('upsc.streak', 0);
    kpis(); bars(); apply(); saveRemote();
  });

  // ---------- progress sync (inside the Claude artifact: per-user private storage) ----------
  let remoteRef = null, saveTimer = 0, saving = Promise.resolve(), lastSaved = '';
  const snapshotState = () => JSON.stringify({ att, bms, streak });
  async function initRemote() {
    try {
      if (!(window.claude && typeof window.claude.use === 'function')) return;
      const [db, user] = await Promise.all([window.claude.use('db').catch(() => null), window.claude.use('user').catch(() => null)]);
      if (!db || !user) return;
      const uid = await user.id();
      if (!uid) return;
      const ref = db.doc('data/users/' + uid + '/progress');
      const snap = await Promise.race([ref.get(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10000))]);
      const d = snap && snap.exists ? (snap.data() || {}) : {};
      const before = snapshotState();
      if (d.att && typeof d.att === 'object') att = Object.assign({}, d.att, att);
      if (d.bms && typeof d.bms === 'object') bms = Object.assign({}, d.bms, bms);
      if (typeof d.streak === 'number' && !store.get('upsc.streak', null)) streak = d.streak;
      remoteRef = ref;
      lastSaved = JSON.stringify({ att: d.att || {}, bms: d.bms || {}, streak: d.streak || 0 });
      if (snapshotState() !== before) {
        store.set('upsc.att', att); store.set('upsc.bm', bms); store.set('upsc.streak', streak);
        kpis(); bars(); apply();
      }
      if (snapshotState() !== lastSaved) saveRemote();
    } catch (e) { remoteRef = null; }
  }
  function saveRemote() {
    if (!remoteRef) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const body = snapshotState();
      if (body === lastSaved) return;
      saving = saving.then(() => remoteRef.set({ att, bms, streak, updated: new Date().toISOString() }))
        .then(() => { lastSaved = body; })
        .catch(e => { if (e && (e.code === 'revoked' || e.code === 'invalid_argument' || e.code === 'not_granted')) remoteRef = null; });
    }, 1500);
  }

  kpis(); bars(); apply(); initRemote();
})();
