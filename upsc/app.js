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
  const safeUrl = u => /^https:\/\//i.test(u || '') ? u : '';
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
    const yf = +$('#fYearFrom').value, yt = +$('#fYearTo').value;
    list = DATA.filter(q => {
      if (sub && q.s !== sub) return false;
      if (q.y && (q.y < yf || q.y > yt)) return false;
      if (st === 'new' && att[q.id]) return false;
      if (st === 'wrong' && !(att[q.id] && att[q.id] !== q.a)) return false;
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
    more();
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
  new IntersectionObserver(es => { if (es[0].isIntersecting && shown < list.length) more(); }, { rootMargin: '600px' }).observe($('#sentinel'));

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
    bm.addEventListener('click', () => { if (bms[q.id]) delete bms[q.id]; else bms[q.id] = 1; store.set('upsc.bm', bms); paintBm(); kpis(); });
    $('.show', el).addEventListener('click', () => reveal(q, el, att[q.id]));
    if (att[q.id]) mark(q, el, att[q.id]);
    return el;
  }
  function mark(q, el, L) {
    el.querySelectorAll('.opt').forEach(b => {
      b.disabled = true;
      if (b.dataset.l === q.a) b.classList.add('correct');
      else if (b.dataset.l === L) b.classList.add('wrong');
    });
    reveal(q, el, L);
  }
  function answer(q, el, L) {
    if (att[q.id]) return;
    att[q.id] = L; store.set('upsc.att', att);
    streak = L === q.a ? streak + 1 : 0; store.set('upsc.streak', streak);
    mark(q, el, L); kpis(); bars();
  }
  function reveal(q, el, chosen) {
    const r = $('.reveal', el);
    if (!r.hidden) return;
    r.hidden = false; $('.show', el).hidden = true;
    const A = q.a || '?';
    const optText = q.a && q.o ? q.o['abcd'.indexOf(q.a)] : '';
    let h = '';
    if (chosen) h += chosen === q.a ? `<div class="verdict ok">✔ Correct! Answer (${A})</div>` : `<div class="verdict bad">✘ You chose (${chosen}). Correct answer: (${A}) ${esc(optText)}</div>`;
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
        (q.v.src && q.v.src.length ? '<br><span class="vsrc">Checked against: ' + q.v.src.map((u, i) => { const su = safeUrl(u); return su ? `<a href="${esc(su)}" target="_blank" rel="noopener">${esc(new URL(su).hostname.replace(/^www\./, ''))}</a>` : ''; }).filter(Boolean).join(' · ') + '</span>' : '') + '</div>';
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
  function webPrompt(q, extra) {
    return [
      'Use web search (official Government of India sites, UPSC, PIB, ministries, RBI, UN bodies; reputable UPSC coaching material only for cross-checking) to research and verify this UPSC question, then explain it in depth. Cite the exact pages you used.',
      '', qBlock(q), '', extra ? 'My specific question: ' + extra + '\n' : '', RULES
    ].join('\n');
  }
  function webLink(q, extra) {
    let p = webPrompt(q, extra);
    if (p.length > 6000) p = p.slice(0, 6000);
    return 'https://claude.ai/new?q=' + encodeURIComponent(p);
  }
  async function aiBlock(q, box) {
    box.innerHTML = `<div class="ask">
      <div class="ask-h">Ask Claude for a deeper answer</div>
      <div class="ask-row">
        <a class="btn web" target="_blank" rel="noopener">🔎 Ask Claude with web search ↗</a>
        <button class="btn2 here" hidden>Explain in depth here</button>
      </div>
      <form class="ask-row fq">
        <input type="text" placeholder="Ask a follow-up, e.g. 'What changed after 2023?' or 'Explain statement 2 simply'">
        <button class="btn2" type="submit">Ask</button>
      </form>
      <p class="ask-note">“Ask Claude with web search” opens a new Claude chat prefilled with this question; keep web search on there to get live, cited sources.</p>
      <div class="ai-out-wrap"></div></div>`;
    const web = $('.web', box), here = $('.here', box), form = $('.fq', box), inp = $('input', form), out = $('.ai-out-wrap', box);
    web.href = webLink(q);
    inp.addEventListener('input', () => { web.href = webLink(q, inp.value.trim()); });
    if (aiCache[q.id]) renderAi(out, aiCache[q.id]);
    const sample = await getSample();
    async function run(prompt, cacheIt, btn) {
      const label = btn.textContent;
      btn.disabled = true; btn.textContent = 'Thinking…';
      try {
        const res = await sample(prompt, { modelTier: 'complex', onText: ({ text }) => renderAi(out, text) });
        const text = res && res.text ? res.text : '';
        if (text) { renderAi(out, text); if (cacheIt) { aiCache[q.id] = text; store.set('upsc.ai', aiCache); } }
        btn.textContent = label;
      } catch (e) {
        if (e && e.code === 'not_granted') { here.hidden = true; btn.textContent = label; return; }
        btn.textContent = e && e.code === 'rate_limited' ? 'Rate limited – try again shortly' : 'Could not generate – try again';
      } finally { btn.disabled = false; }
    }
    if (sample) {
      here.hidden = false;
      here.addEventListener('click', () => run(
        'You are a senior UPSC Civil Services faculty member. Give a deeper, original explanation of this UPSC previous-year question from your own knowledge (no live web access here; flag anything that may have changed after your knowledge cutoff).\n\n' + qBlock(q) + '\n\n' + RULES, true, here));
    }
    form.addEventListener('submit', ev => {
      ev.preventDefault();
      const ask = inp.value.trim(); if (!ask) return;
      if (!sample) { window.open(webLink(q, ask), '_blank', 'noopener'); return; }
      run('You are a senior UPSC Civil Services faculty member. A student practising this UPSC Prelims question asks a follow-up. Answer it precisely (150–400 words, Markdown, tables where useful), flag time-sensitive facts with "⚠ Note:", and end with authoritative "**Sources:**" (never invent URLs).\n\n' + qBlock(q) + '\n\nStudent\'s question: ' + ask, false, $('button', form));
    });
  }

  // ---------- KPIs ----------
  function kpis() {
    const ids = Object.keys(att);
    const byId = kpis.map || (kpis.map = Object.fromEntries(DATA.map(q => [q.id, q])));
    let r = 0, w = 0;
    ids.forEach(id => { const q = byId[id]; if (!q) return; att[id] === q.a ? r++ : w++; });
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
      let r = 0, w = 0; qs.forEach(q => { if (att[q.id]) att[q.id] === q.a ? r++ : w++; });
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
    kpis(); bars(); apply();
  });

  kpis(); bars(); apply();
})();
