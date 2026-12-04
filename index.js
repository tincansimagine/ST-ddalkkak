// 딸깍 — 중계 연결 · Flex · 추론 강도 · 프롬프트 캐시 진단을 한 화면에서
// Copyright (c) 2026 tincansimagine. All rights reserved.
import { promptManager } from '../../../openai.js';
import { writeSecret, SECRET_KEYS } from '../../../secrets.js';

const VERSION = '0.1.19';
{ const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL(`style.css?v=${VERSION}`, import.meta.url).href; document.head.appendChild(l); }

const KEY = 'ddalkkak';
const GEN_PATH = '/api/backends/chat-completions/generate';
const DEPLOY = {
    vercel: 'https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgeminibug2026%2FDreamLand%2Ftree%2Fmain%2Frelay%2Fvercel&project-name=dreamland-relay&repository-name=dreamland-relay&env=RELAY_KEY,API_1',
    cloudflare: 'https://deploy.workers.cloudflare.com/?url=https://github.com/geminibug2026/DreamLand/tree/main/relay/cloudflare',
    supabase: 'https://supabase.com/dashboard/projects',
    supabaseCode: 'https://raw.githubusercontent.com/geminibug2026/DreamLand/main/relay/supabase/index.ts',
};
const EFFORTS = [['auto', '자동'], ['min', '최소'], ['low', 'low'], ['medium', 'medium'], ['high', 'high'], ['max', 'max']];
const MAIN_TYPES = new Set(['normal', 'regenerate', 'swipe', 'continue', 'impersonate']);
// 부를 때마다 값이 달라지는 매크로 — 프롬프트 앞쪽에 있으면 그 뒤가 전부 캐시에서 빠진다
const VOLATILE_MACRO = /\{\{\s*(random|roll|time|date|weekday|isotime|isodate|datetimeformat|time_UTC|idle_duration|timeDiff|lastMessageId|lastMessage|lastUserMessage|lastCharMessage|currentSwipeId|lastSwipeId|input|firstIncludedMessageId|firstDisplayedMessageId|lastGenerationType|incvar|decvar|addvar|incglobalvar|decglobalvar|addglobalvar)\b[^}]*\}\}/gi;

const ctx = () => SillyTavern.getContext();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => `${Math.round(x * 100)}%`;
const num = (n) => Number(n || 0).toLocaleString('ko-KR');

function settings() {
    const s = ctx().extensionSettings;
    if (!s[KEY]) s[KEY] = { relayUrl: '', model: '', undo: null, relocate: {} };
    if (!s[KEY].relocate) s[KEY].relocate = {};
    if (!s[KEY].preset) s[KEY].preset = 'balance';
    if (!s[KEY].price) s[KEY].price = { in: '', cached: '', out: '', rate: '' };
    return s[KEY];
}
const save = () => ctx().saveSettingsDebounced();
const oai = () => ctx().chatCompletionSettings;

/* ============================================================
 * 보이는 이름
 * ============================================================ */
const GROUP_NAMES = {
    main: '메인 프롬프트', nsfw: '보조 프롬프트', jailbreak: 'Post-History 지시', enhanceDefinitions: 'Enhance Definitions',
    worldInfoBefore: '로어북(앞)', worldInfoAfter: '로어북(뒤)', charDescription: '캐릭터 설명', charPersonality: '캐릭터 성격',
    scenario: '시나리오', personaDescription: '페르소나', dialogueExamples: '예시 대화', chatHistory: '대화 기록',
    newMainChat: '새 대화 표시', newExampleChat: '예시 대화 표시', groupNudge: '그룹 넛지', continueNudge: '이어쓰기 넛지',
    summary: '요약(Summarize)', authorsNote: '작가 노트', vectorsMemory: '벡터 저장소', vectorsDataBank: '데이터 뱅크',
    smartContext: 'Smart Context', ddkAuto: '딸깍이 뒤로 뺀 바뀌는 줄', impersonate: '대필 지시', quietPrompt: '조용한 생성 지시', bias: '바이어스',
};
const EXT_NAMES = [
    [/^2_floating_prompt$/, '작가 노트'], [/^1_memory$/, '요약(Summarize)'], [/^3_vectors$/, '벡터 저장소'], [/^4_vectors_data_bank$/, '데이터 뱅크'],
    [/^DEPTH_PROMPT/, '캐릭터 노트(깊이 프롬프트)'], [/^PERSONA_DESCRIPTION$/, '페르소나(깊이)'], [/^QUIET_PROMPT$/, '조용한 생성 지시'],
    [/^customDepthWI/, '로어북(깊이 지정 항목)'], [/^customWIOutlet/, '로어북(아웃렛)'], [/^memoria_archive$/, '메모리아 고정 장부'],
    [/^memoria_ledger$/, '메모리아 장부'], [/memoria/i, '메모리아'], [/^chromadb$/, 'ChromaDB'], [/qvink|memory_?summ/i, '요약 확장'],
    [/translate/i, '번역 확장'], [/tracker/i, '트래커 확장'], [/objective/i, 'Objective 확장'], [/guided/i, 'Guided Generations'],
];
function extName(key) {
    for (const [re, name] of EXT_NAMES) if (re.test(key)) return name;
    return `확장 주입 「${key}」`;
}
function groupName(group, id) {
    if (GROUP_NAMES[group]) return GROUP_NAMES[group];
    const p = promptManager?.getPromptById?.(group) || promptManager?.getPromptById?.(id);
    if (p?.name) return `프리셋 항목 「${p.name}」`;
    return group && group !== '?' ? `항목 「${group}」` : '알 수 없는 항목';
}

/* ============================================================
 * 요청 읽기 — 실리태번이 서버로 보내는 생성 요청을 전부 본다
 * ============================================================ */
const S = {
    started: null,     // 방금 시작된 생성 { type, t }
    expect: null,      // 곧 나갈 본 요청 { type, tags, t }
    dryWant: false,    // 살펴보기(전송 없이 조립)로 부른 것인지
    dry: [],           // 살펴보기로 모은 조립 결과
    mains: [],         // 본 답변 요청 (최근 12개)
    aux: [],           // 번역 · 요약 · 삽화 같은 딴 요청 (최근 30개)
    diff: null,        // 직전 턴과 견준 결과
    instant: null,     // 살펴보기 결과
};

const ser = (m) => `${m.role || ''}\u0001${typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '')}`;

/** 조립된 메시지마다 "프리셋의 어느 항목에서 왔는지" 꼬리표를 단다 */
function tagChat(chat) {
    const out = [];
    const walk = (col, top) => {
        for (const it of col?.collection || []) {
            if (Array.isArray(it?.collection)) walk(it, top || it.identifier);
            else if (it && (it.content || it.tool_calls)) out.push({ group: top || col.identifier || it.identifier, id: it.identifier });
        }
    };
    try { walk({ collection: promptManager?.messages?.collection || [] }, null); } catch { /* 모양이 다르면 꼬리표 없이 */ }
    const tags = out.length === chat.length ? out : chat.map(() => ({ group: '?', id: '?' }));
    // 대화 기록 사이에 끼어 들어간 주입(깊이 지정) 찾기
    const inj = Object.entries(ctx().extensionPrompts || {})
        .map(([k, v]) => ({ k, v: String(v?.value || '').trim(), pos: v?.position, depth: v?.depth }))
        .filter(x => x.v.length >= 8);
    chat.forEach((m, i) => {
        const text = typeof m.content === 'string' ? m.content : '';
        if (!text) return;
        const hit = inj.filter(x => text.includes(x.v)).map(x => x.k);
        if (!hit.length) return;
        // 대화 기록 사이에 낀 것만 "대화 속 주입"이다. 프롬프트 앞쪽에 따로 놓인 것은 자리는 그대로 두고 이름만 붙인다
        if (tags[i].group === 'chatHistory' || tags[i].group === '?') tags[i] = { ...tags[i], inj: hit, depth: chat.length - 1 - i };
        else tags[i] = { ...tags[i], ext: hit };
    });
    return tags;
}

function snapshot(messages, tags) {
    const s = messages.map(ser);
    return { ser: s, tags: tags && tags.length === s.length ? tags : s.map(() => ({ group: '?', id: '?' })), chars: s.reduce((a, x) => a + x.length, 0) };
}

function originFromStack(stack) {
    const m = /extensions\/third-party\/([^/]+)\//.exec(stack) || /scripts\/extensions\/([^/]+)\//.exec(stack);
    if (!m) return '실리태번 본체';
    const name = decodeURIComponent(m[1]);
    return name === KEY || /ddalkkak/i.test(name) ? '실리태번 본체' : name;
}

// 대화 기록 속 주석 · 생각 찌꺼기 — 이야기에는 안 보이는데 토큰은 먹는다.
// 대화 기록에 든 캐릭터 답에서만, 처음 실릴 때부터 뺀다. 몇 턴 지난 뒤에 빼면 그 메시지가 그때 바뀌어서 그 뒤 캐시가 턴마다 깨진다.
// 이어 쓰는 중인 마지막 답과 내 말, 프리셋 항목 · 예시 대화는 건드리지 않는다.
const JUNK_RE = /<!--[\s\S]*?-->|<(think|thinking|thought|reasoning)>[\s\S]*?<\/\1>/gi;
function junkTargets(messages, tags) {
    const out = [];
    messages.forEach((m, i) => { const t = tags?.[i]; if (t && t.group === 'chatHistory' && !t.inj && m.role === 'assistant' && typeof m.content === 'string') out.push(i); });
    if (out.length && out[out.length - 1] === messages.length - 1) out.pop();   // 맨 끝이 캐릭터 답이면 이어 쓰는 중이다
    return out;
}
function junkIn(messages, tags) {
    let n = 0;
    for (const i of junkTargets(messages, tags)) for (const x of messages[i].content.match(JUNK_RE) || []) n += x.length;
    return n;
}
function stripJunk(chat, tags) {
    for (const i of junkTargets(chat, tags)) { const t = chat[i].content.replace(JUNK_RE, '').replace(/\n{3,}/g, '\n\n').trim(); if (t) chat[i].content = t; }
}

/* ============================================================
 * 자동 정리 — 보낼 때만, 대화 기록보다 앞에 있는 글 가운데 "부를 때마다 바뀌는 줄"을 대화 기록 뒤로 뺀다.
 *   프리셋 · 카드 · 로어북 원본은 건드리지 않는다. 스위치를 끄면 원래 프롬프트가 그대로 나간다.
 *   바뀌는 줄은 미리 알 수 없어서 배운다: 같은 항목을 지난번 조립과 견줘, 두 번 다 있던 줄만 "안 바뀌는 줄"로 남긴다.
 *   한 번 바뀐 줄은 그 대화에서 계속 뒤로 보낸다 (우연히 같은 값이 나와도 앞이 흔들리지 않게).
 * ============================================================ */
const AUTO = { chatId: null, seen: new Map(), last: null };
const linesOf = (text) => String(text).split('\n');
function autoTidy(chat, tags) {
    const st = { t: Date.now(), moved: [], why: '' };
    AUTO.last = st;
    if (ctx().chatId !== AUTO.chatId) { AUTO.chatId = ctx().chatId; AUTO.seen = new Map(); }
    if (tags.every(t => t.group === '?')) { st.why = '프롬프트 항목을 가려내지 못해서 정리하지 않았어요. 「Squash system messages」가 켜져 있으면 꺼 주세요.'; return tags; }
    const firstHist = tags.findIndex(t => t.group === 'chatHistory');
    if (firstHist < 0) { st.why = '대화 기록이 아직 없어요.'; return tags; }
    const count = new Map(), tail = [], drop = new Set();
    for (let i = 0; i < firstHist; i++) {
        const m = chat[i], t = tags[i];
        if (!m || typeof m.content !== 'string' || !m.content || t.group === '?' || t.group === 'ddkAuto') continue;
        const base = t.ext ? `ext:${t.ext.join('+')}` : `${t.group}/${t.id || ''}`;
        const n = count.get(base) || 0; count.set(base, n + 1);
        const key = `${base}#${n}`;
        const cur = linesOf(m.content), curSet = new Set(cur);
        const rec = AUTO.seen.get(key);
        if (!rec) { AUTO.seen.set(key, { text: m.content, set: curSet, stable: null }); continue; }
        if (rec.text !== m.content || rec.stable) {
            const from = rec.stable || rec.set;
            rec.stable = new Set([...from].filter(l => curSet.has(l)));
        }
        rec.text = m.content; rec.set = curSet;
        if (!rec.stable) continue;
        const keep = [], hot = [];
        for (const l of cur) (rec.stable.has(l) || !l.trim() ? keep : hot).push(l);
        if (!hot.length) continue;
        const kept = keep.join('\n').replace(/\n{3,}/g, '\n\n').trim();
        const role = relocAsUser() || /^(makersuite|vertexai)$/.test(String(oai().chat_completion_source || '')) ? 'user' : m.role;
        tail.push({ msg: { ...m, role, content: hot.join('\n').trim() }, tag: { group: 'ddkAuto', id: t.ext ? t.ext.join('+') : (t.id || t.group), from: tagLabel(t) } });
        st.moved.push({ label: tagLabel(t), lines: hot.length, chars: hot.join('\n').length, whole: !kept });
        if (kept) m.content = kept; else drop.add(i);
    }
    if (!tail.length) return tags;
    // 꽂을 자리: 대화 기록의 맨 끝 바로 뒤. 맨 끝이 이어 쓰는 중인 캐릭터 답이면 그 앞
    let at = tags.length - 1; while (at >= 0 && tags[at].group !== 'chatHistory') at--;
    at = chat[at]?.role === 'assistant' && at === chat.length - 1 ? at : at + 1;
    const outC = [], outT = [];
    for (let i = 0; i <= chat.length; i++) {
        if (i === at) for (const x of tail) { outC.push(x.msg); outT.push(x.tag); }
        if (i < chat.length && !drop.has(i)) { outC.push(chat[i]); outT.push(tags[i]); }
    }
    chat.splice(0, chat.length, ...outC);
    return outT;
}

function noteRequest(body, stack) {
    if (!Array.isArray(body?.messages)) return null;
    const now = Date.now();
    const exp = S.expect && now - S.expect.t < 120000 ? S.expect : null;
    S.expect = null;
    const main = exp && MAIN_TYPES.has(exp.type);
    const snap = snapshot(body.messages, main ? exp.tags : null);
    const rec = {
        t: now, kind: main ? exp.type : (exp ? 'quiet' : 'aux'), origin: exp && !main ? '조용한 생성(확장이 본 프롬프트를 빌려 부름)' : originFromStack(stack),
        model: body.model || '', source: body.chat_completion_source || '', stream: !!body.stream,
        flex: /["']?service_tier["']?\s*:\s*["']?flex/i.test(String(body.custom_include_body || '')) || String(body.service_tier || '').toLowerCase() === 'flex', effort: body.reasoning_effort || '',
        chatId: ctx().chatId, ...snap, usage: null, wi: main ? (S.wiNow || []) : [], junk: main ? junkIn(body.messages, exp.tags) : 0,
    };
    if (main) S.wiNow = [];
    if (main) {
        const prev = [...S.mains].reverse().find(r => r.chatId === rec.chatId);
        S.mains.push(rec); if (S.mains.length > 12) S.mains.shift();
        if (prev) { S.diff = compare(prev, rec); rec.expectShare = S.diff.same / Math.max(1, S.diff.total); rec.breakLabel = S.diff.breakLabel; rec.breakBefore = S.diff.breakBeforeHistory; rec.prevDone = prev.doneAt || prev.t; rec.slide = S.diff.slide; }
    } else {
        // 딴 요청이 본 요청과 앞부분을 얼마나 같이 쓰는지 (같이 쓰면 캐시도 같이 쓴다)
        const last = S.mains[S.mains.length - 1];
        if (last) { let i = 0; while (i < last.ser.length && i < rec.ser.length && last.ser[i] === rec.ser[i]) i++; rec.shared = rec.ser.slice(0, i).reduce((a, x) => a + x.length, 0) / Math.max(1, rec.chars); }
        S.aux.push(rec); if (S.aux.length > 30) S.aux.shift();
    }
    queueRender();
    return rec;
}

// 글자 수 → 토큰 수 어림. 방금 답이 알려 준 실제 입력 토큰 수로 비율을 맞춘다 (없으면 한글 기준 어림값)
function tokRatio() { const r = [...S.mains].reverse().find(x => x.usage?.prompt && x.chars > 500); return r ? Math.min(4, Math.max(0.2, r.usage.prompt / r.chars)) : 1.2; }
function tok(chars) { return `약 ${num(Math.round((Number(chars) || 0) * tokRatio()))}토큰`; }
function lastNum(text, re) { let m, v = null; re.lastIndex = 0; while ((m = re.exec(text))) v = Number(m[1]); return v; }
function noteUsage(rec, text) {
    const cached = lastNum(text, /"cached_tokens"\s*:\s*(\d+)/g) ?? lastNum(text, /"cachedContentTokenCount"\s*:\s*(\d+)/g);
    const read = lastNum(text, /"cache_read_input_tokens"\s*:\s*(\d+)/g);
    let prompt = lastNum(text, /"prompt_tokens"\s*:\s*(\d+)/g) ?? lastNum(text, /"promptTokenCount"\s*:\s*(\d+)/g);
    if (read != null) prompt = (lastNum(text, /"input_tokens"\s*:\s*(\d+)/g) || 0) + read + (lastNum(text, /"cache_creation_input_tokens"\s*:\s*(\d+)/g) || 0);
    const think = lastNum(text, /"reasoning_tokens"\s*:\s*(\d+)/g) ?? lastNum(text, /"thoughtsTokenCount"\s*:\s*(\d+)/g);
    let out = lastNum(text, /"completion_tokens"\s*:\s*(\d+)/g) ?? lastNum(text, /"output_tokens"\s*:\s*(\d+)/g);
    if (out == null) { const cand = lastNum(text, /"candidatesTokenCount"\s*:\s*(\d+)/g); if (cand != null) out = cand + (think || 0); }
    let tier = ''; { const all = [...text.matchAll(/"service_tier"\s*:\s*"(\w+)"/g)]; if (all.length) tier = all[all.length - 1][1]; }
    if (!tier) { const tt = [...text.matchAll(/"trafficType"\s*:\s*"(\w+)"/g)].pop()?.[1] || ''; tier = /FLEX/.test(tt) ? 'flex' : /PRIORITY/.test(tt) ? 'priority' : tt ? 'standard' : ''; }
    const paid = (() => { const at = text.lastIndexOf('"usage"'); if (at < 0) return null; const m = [...text.slice(at).matchAll(/"cost"\s*:\s*([0-9]+(?:\.[0-9]+)?(?:[eE][-+]?[0-9]+)?)/g)].pop(); return m ? Number(m[1]) : null; })();
    { const rg = [...text.matchAll(/"relay_region"\s*:\s*"(\w+)"/g)].pop()?.[1]; if (rg) rec.region = rg; }
    if (prompt != null) rec.usage = { prompt, cached: read ?? cached ?? null, out: out ?? null, think: think ?? null, tier, paid };
    else if (tier) rec.usage = { prompt: null, cached: null, out: null, think: null, tier };
    // Flex 로 보냈는데 다른 티어로 나갔다고 알려 온 경우 — 정가로 매겨졌을 수 있다
    if (rec.flex && tier && tier.toLowerCase() !== 'flex') {
        rec.tierMiss = true;
        learnNoFlex(rec.model);
        if (!S.tierWarned) { S.tierWarned = true; toastr.warning(`Flex 로 보냈는데 「${tier}」 티어로 나갔어요. 이 모델(${rec.model || '?'})은 Flex 를 받지 않아서 정가로 나간 거예요. Flex 줄은 빼도 돼요.`, '딸깍', { timeOut: 12000 }); }
        setTimeout(refreshQuick, 0);
    }
    if (rec.flex && tier.toLowerCase() === 'flex') { S.tierWarned = false; const st = settings(), k = flexKey(rec.model); if (k && !st.flexOk?.[k]) { st.flexOk = { ...(st.flexOk || {}), [k]: true }; if (st.noFlex) delete st.noFlex[k]; save(); } }
    if (rec.usage?.prompt == null && text && !/"error"/.test(text.slice(0, 400))) { const tail = text.slice(-600); S.blind = { n: (S.blind?.n || 0) + 1, stream: rec.stream, custom: rec.source === 'custom', source: rec.source, cut: !!rec.stream && !/\[DONE\]/.test(tail) && !/"finish_reason"\s*:\s*"/.test(tail), sec: Math.round((Date.now() - rec.t) / 1000), tailErr: (tail.match(/"error"\s*:\s*\{\s*"message"\s*:\s*"([^"]{0,160})/) || [])[1] || '' }; }
    else if (rec.usage?.prompt != null) S.blind = null;
    addLedger(rec);
    if (rec.kind !== 'aux' && rec.kind !== 'quiet') { S.lastDone = Date.now(); rec.doneAt = S.lastDone; judgeCache(rec); }
    queueRender();
}

// 암시적 캐시가 잡히는 최소 입력 (이보다 짧으면 캐시 대상이 아니다). 제미나이 2.5 는 2,048 · 3.x 와 4 는 4,096 토큰으로 알려져 있다
function cacheFloor(model) { const m = String(model || ''); return !/gemini/i.test(m) ? 0 : /gemini-2\.5/i.test(m) ? 2048 : 4096; }
/**
 * 방금 턴의 캐시 판정.
 *   ok      맞았다
 *   first   이 대화에서 처음 보낸 것 (맞을 것이 없다)
 *   short   입력이 너무 짧아 캐시 대상이 아니다
 *   prompt  내 프롬프트 앞부분이 바뀌어서 안 맞았다 (고칠 수 있다)
 *   cold    오래 쉬어서 식었다
 *   server  프롬프트는 그대로였는데 안 맞았다 (구글 쪽 누락)
 */
function judgeCache(rec) {
    const u = rec.usage;
    if (!u?.prompt || u.cached == null) return;
    const real = u.cached / u.prompt;
    const floor = cacheFloor(rec.model);
    let v;
    if (rec.expectShare == null) v = real >= 0.5 ? 'ok' : 'first';
    else if (floor && u.prompt < floor) v = 'short';
    else if (real >= Math.max(0.3, rec.expectShare - 0.25)) v = 'ok';
    else if (rec.expectShare < 0.6) v = rec.expectShare >= 0.3 && real < 0.1 && (!floor || u.prompt * rec.expectShare >= floor) ? 'both' : 'prompt';
    else if (rec.prevDone && rec.t - rec.prevDone >= COOL_MIN * 60000) v = 'cold';
    else v = 'server';
    // 중계가 지난번과 다른 지역에서 내보냈으면 캐시는 그 지역 것이 아니라서 빗나간다
    if (v !== 'ok' && v !== 'first' && v !== 'short' && rec.region) { const prev = [...S.mains].reverse().find(x => x !== rec && x.chatId === rec.chatId && x.region); if (prev && prev.region !== rec.region) { v = 'hop'; rec.hopFrom = prev.region; } }
    rec.verdict = v;
    // 안 맞아서 더 낸 값 (맞았어야 할 만큼에서 실제 맞은 만큼을 뺀 토큰 × (입력 값 − 캐시 값))
    const p = priceFor(rec.model);
    if (p && rec.expectShare != null && v !== 'ok') { const lost = Math.max(0, Math.round(u.prompt * (v === 'prompt' || v === 'both' ? 0.9 : rec.expectShare)) - u.cached); rec.lostUsd = lost * (p.in - p.cached) / 1e6 * (flexServed(rec) ? FLEX_RATE : 1); }
    if (v === 'both' && Date.now() - (S.missToastAt || 0) > 90000) { S.missToastAt = Date.now(); toastr.warning(`방금 턴은 캐시가 ${pct(real)}만 맞았어요. 앞 ${pct(rec.expectShare)}는 지난번과 똑같았는데 구글이 그것도 안 잡아 줬어요. 「캐시 진단」 탭에 자세히 있어요.`, '딸깍', { timeOut: 12000 }); }
    if (v === 'prompt' && Date.now() - (S.missToastAt || 0) > 90000) {
        S.missToastAt = Date.now();
        toastr.warning(`방금 턴은 캐시가 ${pct(real)}만 맞았어요. 프롬프트 앞부분이 바뀌었어요: ${rec.breakLabel || '알 수 없는 곳'}${rec.lostUsd ? ` (${money(rec.lostUsd)} 더 냄)` : ''}. 딸깍 → 「한 번에 맞추기」로 고칠 수 있어요.`, '딸깍', { timeOut: 12000 });
    }
}
const VERDICT = {
    ok: ['맞음', 'ok', '캐시가 맞았어요.'],
    first: ['첫 요청', '', '이 대화에서 처음 보낸 요청이라 맞을 캐시가 없었어요. 다음 턴부터 맞아요.'],
    short: ['너무 짧음', '', '입력이 캐시가 잡히는 최소 길이보다 짧아요. 대화가 쌓이면 맞기 시작해요.'],
    both: ['깨짐 + 구글 누락', 'bad', '프롬프트 뒤쪽이 달라진 것도 있지만, 그대로였던 앞부분조차 캐시가 안 잡혔어요. 뒤쪽은 「캐시 진단」에서 보고 고칠 수 있고, 앞부분이 안 잡힌 건 프롬프트 순서로는 설명이 안 돼요. 구글이 이 요청을 캐시로 처리하지 않은 건데, 왜 그런지는 딸깍이 알 수 없어요.'],
    hop: ['지역이 바뀜', 'warn', '중계가 이번 답을 지난번과 다른 지역에서 내보냈어요. 구글 캐시는 나간 곳마다 따로 잡혀서 빗나간 거예요. 구글이 429(한도)로 막아서 중계가 다른 지역으로 넘긴 경우에 생겨요. 프롬프트로는 고칠 수 없어요.'],
    prompt: ['깨짐', 'bad', '프롬프트 앞부분이 지난번과 달라져서 캐시가 안 맞았어요. 고칠 수 있어요.'],
    cold: ['식음', 'warn', '프롬프트는 그대로였는데, 오래 쉬어서 캐시가 식었어요. 5분 안에 이어 쓰면 맞아요.'],
    server: ['구글 쪽 누락', 'warn', '프롬프트도 그대로고 금방 이어 썼는데 캐시가 안 맞았어요. 프롬프트 순서로는 설명이 안 돼요. 구글이 이 요청을 캐시로 처리하지 않은 건데, 왜 그런지는 딸깍이 알 수 없어요.'],
};

// 오류가 났을 때 무슨 뜻이고 뭘 하면 되는지 한 줄로
function explainError(status, text) {
    const t = String(text || '').slice(0, 2000);
    const code = Number(/"(?:code|status)"\s*:\s*(\d{3})/.exec(t)?.[1]) || status;
    if (code === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(t)) return '429 — 지금 한도에 걸렸어요. 조금 뒤 다시 보내거나, 중계에 다른 프로젝트 키(API_2 · API_3)를 더 넣으면 알아서 돌려 써요. Flex 는 붐빌 때 429 가 더 잦아요.';
    if (code === 503 || /UNAVAILABLE|overloaded/i.test(t)) return '503 — 모델 쪽이 붐벼요. 조금 뒤 다시 보내요. Flex 를 켰다면 잠깐 꺼 보는 것도 방법이에요.';
    if (code === 504 || code === 524 || /timeout|timed out|DEADLINE_EXCEEDED/i.test(t)) return '시간 초과 — 답이 오기 전에 연결이 끊겼어요. Flex 는 답이 늦을 수 있어요. 중계를 최신으로 다시 배포했는지 보고, 급하면 Flex 를 꺼요.';
    if (code === 400 && /think|reasoning/i.test(t)) return '400 — 이 모델이 지금 추론 강도를 받지 않아요. 「연결 · 비용」에서 추론 강도를 low 나 medium 으로 바꿔 보세요.';
    if (code === 400 && /flex|service.?tier|request.?type/i.test(t.replace(/\(요청에 service_tier[^)]*\)/g, ''))) {
        learnNoFlex(modelNow());
        if (flexOn()) { setFlex(false); setTimeout(refreshQuick, 0); return '400 — 이 모델은 Flex 를 받지 않는다고 왔어요. 그래서 Flex 를 꺼 뒀어요. 다시 보내면 정가로 나가요.'; }
        return '400 — 이 모델 · 연결이 Flex 를 받지 않아요.';
    }
    if (code === 401 || code === 403) return `${code} — 키나 권한 문제예요. 중계 암호(RELAY_KEY)와 중계에 넣은 키를 확인해요.`;
    return '';
}

function hookFetch() {
    if (window.__ddkFetch) return;
    const real = window.fetch;
    window.__ddkFetch = real;
    window.fetch = async function (input, init) {
        const url = typeof input === 'string' ? input : (input?.url || '');
        if (!url.includes(GEN_PATH)) return real.apply(this, arguments);
        let rec = null;
        try { rec = noteRequest(JSON.parse(typeof init?.body === 'string' ? init.body : '{}'), new Error().stack || ''); } catch (e) { console.debug('[딸깍] 요청을 읽지 못했어요', e); }
        let res;
        try { res = await real.apply(this, arguments); }
        catch (e) { if (rec && e?.name !== 'AbortError' && Date.now() - (S.errAt || 0) > 4000) { S.errAt = Date.now(); toastr.error('연결이 끊겼어요 — 답이 오기 전에 실리태번 서버와의 연결이 닫혔어요. Flex 는 답이 늦을 수 있어요. 급하면 Flex 를 끄고 다시 보내요.', '딸깍', { timeOut: 15000 }); } throw e; }
        if (rec) { try { res.clone().text().then(t => { noteUsage(rec, t); const bad = !res.ok || /(?:^|\n)\s*(?:data:\s*)?\{\s*"error"/.test(t); if (bad) { const why = explainError(res.status, t); if (why && Date.now() - (S.errAt || 0) > 4000) { S.errAt = Date.now(); toastr.error(why, '딸깍', { timeOut: 15000 }); } } }).catch(() => { }); } catch { /* 읽을 수 없는 응답 */ } }
        return res;
    };
}

/* ============================================================
 * 견주기 — 어디서부터 달라지는지, 무엇이 매번 바뀌는지
 * ============================================================ */
function blocksOf(snap) {
    const map = new Map();
    let off = 0;
    snap.ser.forEach((s, i) => {
        const t = snap.tags[i] || {};
        const isHist = t.group === 'chatHistory' && !t.inj;
        if (!isHist) {
            const key = t.inj ? `inj:${t.inj.join('+')}` : t.ext ? `ext:${t.ext.join('+')}` : `${t.group}/${t.id || ''}`;
            const b = map.get(key) || { key, tag: t, first: i, off, text: '' };
            b.text += s; map.set(key, b);
        }
        off += s.length;
    });
    return map;
}
function around(a, b) {
    let i = 0; const n = Math.min(a.length, b.length);
    while (i < n && a[i] === b[i]) i++;
    const from = Math.max(0, i - 40);
    const clean = (s) => s.replace(/\u0001/g, ': ');
    return { at: i, pre: clean(a.slice(from, i)), was: clean(a.slice(i, i + 70)), now: clean(b.slice(i, i + 70)) };
}
const tagLabel = (t) => t?.group === 'ddkAuto' ? `딸깍이 뒤로 뺀 줄(${t.from || '?'})` : (t?.inj || t?.ext ? (t.inj || t.ext).map(extName).join(' + ') : groupName(t?.group, t?.id));
function blockLabel(b) { return tagLabel(b.tag); }

function compare(A, B) {
    let i = 0; const n = Math.min(A.ser.length, B.ser.length);
    while (i < n && A.ser[i] === B.ser[i]) i++;
    let same = 0; for (let k = 0; k < i; k++) same += B.ser[k].length;
    let inside = null;
    if (i < n) { inside = around(A.ser[i], B.ser[i]); same += inside.at; }
    const histIdx = (snap) => snap.tags.map((t, k) => (t.group === 'chatHistory' && !t.inj ? k : -1)).filter(k => k >= 0);
    const hA = histIdx(A);
    const firstHist = hA.length ? hA[0] : -1, lastHist = hA.length ? hA[hA.length - 1] : -1;
    const tag = B.tags[i] || A.tags[i] || { group: '?' };
    // 무엇이 달라졌나 (대화 기록이 늘어난 것은 빼고)
    const a = blocksOf(A), b = blocksOf(B), changed = [];
    for (const [key, y] of b) {
        const x = a.get(key);
        if (x && x.text === y.text) continue;
        const where = y.tag.inj ? 'inchat' : (firstHist >= 0 && y.first < firstHist ? 'before' : (y.tag.group === '?' ? 'unknown' : 'after'));
        changed.push({ key, label: blockLabel(y), where, depth: y.tag.depth, off: y.off, len: y.text.length, isNew: !x, snip: x ? around(x.text, y.text) : { pre: '', was: '', now: y.text.slice(0, 110).replace(/\u0001/g, ': ') }, tag: y.tag });
    }
    for (const [key, x] of a) if (!b.has(key)) changed.push({ key, label: blockLabel(x), where: x.tag.inj ? 'inchat' : (firstHist >= 0 && x.first < firstHist ? 'before' : 'after'), depth: x.tag.depth, off: x.off, len: x.text.length, gone: true, snip: { pre: '', was: x.text.slice(0, 110).replace(/\u0001/g, ': '), now: '' }, tag: x.tag });
    changed.sort((p, q) => p.off - q.off);
    return {
        t: Date.now(), kind: B.kind, same, total: B.chars, prevTotal: A.chars, ratio: same / Math.max(1, A.chars),
        breakIdx: i, breakTag: tag, breakLabel: i >= n ? '끝까지 같음' : (() => { const was = tagLabel(A.tags[i]), now = tagLabel(B.tags[i]); return was === now ? now : `지난번 ${was} 자리 → 이번 ${now}`; })(),
        breakInj: i < n && A.tags[i]?.inj ? { keys: A.tags[i].inj, depth: A.tags[i].depth } : null,
        breakInHistory: tag.group === 'chatHistory' && !tag.inj && !(i < n && A.tags[i]?.inj), breakBeforeHistory: firstHist >= 0 && i < firstHist, tailBreak: lastHist >= 0 && i >= lastHist,
        inside, changed, unknownTags: B.tags.every(t => t.group === '?'),
        // 대화 기록의 맨 앞에서 깨졌고, 지난번의 몇 번째 뒤 메시지가 이번의 그 자리에 와 있으면 — 컨텍스트가 꽉 차서 앞이 잘려 나간 것
        slide: (() => { if (i >= n || i !== firstHist) return 0; for (let k = 1; k <= 12 && i + k < A.ser.length; k++) if (A.ser[i + k] === B.ser[i]) return k; return 0; })(),
        wi: (() => { const key = (e) => `${e.world}/${e.uid}`; const a2 = new Map((A.wi || []).map(e => [key(e), e])), b2 = new Map((B.wi || []).map(e => [key(e), e])); const pre = (e) => !e.constant && [0, 1, 5, 6].includes(e.position); return { on: [...b2].filter(([k, e]) => !a2.has(k) && pre(e)).map(([, e]) => e), off: [...a2].filter(([k, e]) => !b2.has(k) && pre(e)).map(([, e]) => e) }; })(),
        junk: B.junk || 0,
    };
}

/* ============================================================
 * 프리셋 살피기 — 순서와 매크로
 * ============================================================ */
function presetOrder() {
    try { return promptManager?.getPromptOrderForCharacter?.(promptManager.activeCharacter) || []; } catch { return []; }
}
function scanPreset() {
    const order = presetOrder();
    const histAt = order.findIndex(o => o.identifier === 'chatHistory');
    const out = [];
    order.forEach((o, idx) => {
        if (!o.enabled) return;
        const p = promptManager?.getPromptById?.(o.identifier);
        const text = String(p?.content || '');
        const found = [...new Set((text.match(VOLATILE_MACRO) || []).map(x => x.replace(/\s+/g, '')))];
        if (!found.length) return;
        out.push({ id: o.identifier, name: p?.name || o.identifier, macros: found, before: histAt >= 0 && idx < histAt, marker: !!p?.marker, absolute: Number(p?.injection_position) === 1 });
    });
    return { order, histAt, volatile: out };
}

/* ============================================================
 * 살펴보기 — 보내지 않고 두 번 조립해서 바로 견준다
 * ============================================================ */
async function scanNow() {
    const c = ctx();
    if (c.mainApi !== 'openai') { toastr.warning('Chat Completion 연결에서만 살펴볼 수 있어요.', '딸깍'); return null; }
    if (c.characterId === undefined && !c.groupId) { toastr.info('대화를 하나 연 다음에 눌러 주세요.', '딸깍'); return null; }
    S.dry = []; S.dryWant = true;
    const auxBefore = S.aux.length;
    try {
        for (let k = 0; k < 2; k++) { await c.generate('normal', {}, true); await new Promise(r => setTimeout(r, 1100)); }
    } catch (e) { console.warn('[딸깍] 살펴보기 실패', e); }
    S.dryWant = false;
    if (S.dry.length < 2) { toastr.warning('프롬프트를 조립하지 못했어요. 대화가 열려 있는지 확인해 주세요.', '딸깍'); return null; }
    S.instant = { cmp: compare(S.dry[0], S.dry[1]), snap: S.dry[1], preset: scanPreset(), t: Date.now(), woke: [...new Set(S.aux.slice(auxBefore).map(r => r.origin))] };
    queueRender();
    return S.instant;
}

/* ============================================================
 * 고칠 것 모으기
 *   taste: 답의 맛이 달라질 수 있는지 — 'none' 그대로 | 'little' 조금 | 'some' 달라질 수 있음
 *   safe:  한 번에 맞추기에서 처음부터 골라 둘지
 * ============================================================ */
const VOL_ID = 'ddk-volatile';   // 떼어 낸 바뀌는 줄을 모아 두는 프리셋 항목
// 프리셋의 뼈대 항목 — 자리를 옮기면 뜻이 달라질 수 있어 알아서 고르지는 않는다
const CORE_PROMPTS = new Set(['main', 'nsfw', 'jailbreak', 'enhanceDefinitions', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'dialogueExamples', 'worldInfoBefore', 'worldInfoAfter']);
const RANDOM_MACRO = /\{\{\s*random\s*(::|:)/gi;

function collectFixes() {
    const fixes = [];
    const preset = scanPreset();
    const seen = new Set();
    const movable = (id) => id && id !== 'chatHistory' && preset.order.some(o => o.identifier === id);
    const addMove = (id, name, problem, core) => {
        if (!movable(id) || seen.has(id)) return;
        const idx = preset.order.findIndex(o => o.identifier === id);
        if (!(preset.histAt >= 0 && idx < preset.histAt)) return;
        seen.add(id);
        fixes.push({ id: `move:${id}`, kind: 'move', target: id, core: !!core, safe: !core, taste: core ? 'some' : 'little', title: `「${name}」을(를) 대화 기록 아래로 내리기`, problem, effect: core ? '프리셋의 뼈대 항목이라 자리를 옮기면 모델이 받아들이는 무게가 달라져요.' : '내용은 그대로고 자리만 대화 뒤로 가요. 모델이 이 항목을 조금 더 가깝게 봐요.' });
    };
    // 1) 부를 때마다 바뀌는 매크로가 든 프리셋 항목
    for (const v of preset.volatile) {
        if (!v.before || v.absolute) continue;
        addMove(v.id, v.name, `부를 때마다 바뀌는 매크로가 대화 기록보다 앞에 있어요: ${v.macros.join(' ')}`, v.marker || CORE_PROMPTS.has(v.id));
        const p = promptManager?.getPromptById?.(v.id);
        // 바뀌는 매크로가 든 줄만 떼어 낼 수 있으면(나머지 줄이 남으면) 그 길도 보여 준다 — 뼈대 항목은 이쪽을 골라 둔다
        if (p && !p.marker && v.id !== VOL_ID) {
            const lines = String(p.content || '').split('\n');
            const hot = lines.filter(l => { VOLATILE_MACRO.lastIndex = 0; return VOLATILE_MACRO.test(l); });
            VOLATILE_MACRO.lastIndex = 0;
            if (hot.length && hot.length < lines.filter(l => l.trim()).length && hot.every(l => l.length <= 300)) {
                const core = CORE_PROMPTS.has(v.id);
                fixes.push({ id: `cut:${v.id}`, kind: 'extract', target: v.id, safe: core, taste: 'little', title: `「${v.name}」에서 바뀌는 줄 ${hot.length}개만 대화 기록 아래로 떼기`, problem: `이 항목 가운데 이 줄만 부를 때마다 바뀌어요: ${hot.map(l => `「${l.trim().slice(0, 60)}」`).join(' ')}`, effect: `나머지 ${lines.length - hot.length}줄은 제자리에 그대로 두고, 이 줄만 「딸깍 · 바뀌는 줄」 항목으로 옮겨요. 항목을 통째로 내리는 것보다 맛이 덜 달라져요. (통째로 내리기와 둘 중 하나만 골라요)` });
            }
        }
        RANDOM_MACRO.lastIndex = 0;
        if (p && RANDOM_MACRO.test(String(p.content || ''))) fixes.push({ id: `pick:${v.id}`, kind: 'pick', target: v.id, safe: false, taste: 'some', title: `「${v.name}」의 {{random}} 을 {{pick}} 으로 바꾸기`, problem: '{{random}} 은 부를 때마다 다시 뽑아요.', effect: '자리는 그대로 두고, 대화마다 한 번 뽑은 값을 계속 써요. 매번 달라지는 맛은 없어져요. (위의 "내리기" 대신 고르는 길이에요)' });
    }
    // 2) 실제로 견줘 보니 달라진 것
    for (const src of [S.instant?.cmp, S.diff]) {
        for (const ch of src?.changed || []) {
            if (ch.where !== 'before' || ch.tag.inj) continue;
            const turn = src === S.diff;
            if (ch.tag.ext) {
                const keys = ch.tag.ext.filter(k => !/^memoria_/.test(k) && !(k in settings().relocate));
                if (turn && keys.length && !seen.has(`ext:${keys.join('+')}`)) {
                    seen.add(`ext:${keys.join('+')}`);
                    fixes.push({ id: `reloc:${keys.join('+')}`, kind: 'relocate', keys, safe: true, taste: 'little', title: `「${keys.map(extName).join(' + ')}」을(를) 대화 끝 쪽(깊이 1)으로 옮겨 보내기`, problem: `턴마다 내용이 바뀌는데 프롬프트의 ${pct(ch.off / Math.max(1, src.total))} 지점(대화 기록보다 앞)에 있어요.`, effect: '그 확장의 설정은 그대로 두고, 보낼 때만 자리를 옮겨요. 내용은 그대로예요.' });
                }
                continue;
            }
            const id = movable(ch.tag.group) ? ch.tag.group : (movable(ch.tag.id) ? ch.tag.id : null);
            const p = id && promptManager?.getPromptById?.(id);
            if (id) addMove(id, p?.name || GROUP_NAMES[id] || id, turn ? '턴이 넘어갈 때 내용이 달라졌어요.' : '같은 턴에 두 번 조립했는데 내용이 달랐어요.', !!p?.marker || CORE_PROMPTS.has(id));
        }
    }
    // 2-1) 프롬프트 앞쪽에 들어가는 확장 주입 — 아직 바뀌는 것을 못 봤어도 후보로는 보여 준다 (골라 두지는 않는다)
    for (const [k, v] of Object.entries(ctx().extensionPrompts || {})) {
        if (!String(v?.value || '').trim() || Number(v.position) === 1 || Number(v.position) === -1) continue;
        if (/^(memoria_|1_memory$|2_floating_prompt$|QUIET_PROMPT$|PERSONA_DESCRIPTION$|DEPTH_PROMPT)/.test(k) || k in settings().relocate || seen.has(`ext:${k}`)) continue;
        if ([...seen].some(x => x.startsWith('ext:') && x.slice(4).split('+').includes(k))) continue;
        seen.add(`ext:${k}`);
        fixes.push({ id: `reloc:${k}`, kind: 'relocate', keys: [k], safe: false, taste: 'little', title: `「${extName(k)}」을(를) 대화 끝 쪽(깊이 1)으로 옮겨 보내기`, problem: `프롬프트 앞쪽(대화 기록보다 앞)에 ${tok(String(v.value).length)}을 넣어요. 턴마다 바뀌는지는 아직 못 봤어요. 요약 · 기억 · 트래커 확장이면 바뀔 가능성이 커요.`, effect: '그 확장의 설정은 그대로 두고, 보낼 때만 자리를 옮겨요. 안 바뀌는 내용이면 옮길 필요가 없어요.' });
    }
    // 2-2) 컨텍스트가 꽉 차서 매 턴 맨 앞 메시지가 잘려 나가는 경우 — 한꺼번에 숨겨 두면 그동안은 앞이 안 바뀐다
    if (S.diff?.slide) {
        const chat = ctx().chat || [];
        const vis = chat.map((m, idx) => (m && !m.is_system ? idx : -1)).filter(x => x >= 0);
        if (vis.length && vis[0] === 0 && !chat[0]?.is_user) vis.shift();   // 첫 인사는 남긴다
        let cut = Math.min(20, Math.max(0, vis.length - 20));
        while (cut > 0 && chat[vis[cut - 1]]?.is_user) cut--;   // 내 말만 숨기고 그 답은 남는 일이 없게
        if (cut >= 4) fixes.push({ id: 'hide:old', kind: 'hide', list: vis.slice(0, cut), safe: false, taste: 'some', title: `맨 앞 메시지 ${cut}개를 한꺼번에 숨기기`, problem: `컨텍스트가 꽉 차서 턴마다 맨 앞 메시지가 ${S.diff.slide}개씩 잘려 나가요. 그래서 대화 기록 전체가 매번 다시 계산돼요.`, effect: '한 번에 숨겨 두면 다음에 찰 때까지 앞부분이 안 바뀌어요. 숨긴 메시지는 모델이 못 봐요(어차피 곧 잘릴 것들이에요). 요약 확장을 같이 쓰는 걸 권해요.' });
    }
    // 2-3) 옛 메시지 속 주석 · 생각 찌꺼기
    const lastMain = S.mains[S.mains.length - 1];
    if (!settings().diet && lastMain && lastMain.junk >= 400) fixes.push({ id: 'diet', kind: 'diet', safe: false, taste: 'little', title: '옛 메시지의 주석 · 생각 찌꺼기 빼고 보내기', problem: `대화 기록 속 캐릭터 답에 <!-- 주석 --> · <think> 조각이 ${tok(lastMain.junk)}(보낸 글의 ${pct(lastMain.junk / Math.max(1, lastMain.chars))}) 있어요.`, effect: '채팅 원본은 그대로 두고 보낼 때만 빼요. 대화 기록 속 캐릭터 답에서만 빼고, 프리셋 항목 · 예시 대화 · 내 말은 안 건드려요. 처음 한 번은 옛 메시지가 다 바뀌어서 캐시가 새로 잡혀요.' });
    // 2-4) 응답에 토큰 사용량이 없을 때
    const mainsSeen = S.mains.filter(r2 => r2.stream);
    if (isCustom() && mainsSeen.length >= 2 && mainsSeen.every(r2 => !r2.usage?.prompt) && !/stream_options/.test(String(oai().custom_include_body || '').replace(/\r\n?/g, '\n'))) fixes.push({ id: 'usage', kind: 'usage', safe: false, taste: 'none', title: '토큰 사용량 받기 (stream_options)', problem: '이 연결은 스트리밍 응답에 토큰 사용량을 안 실어 보내서, 실제 캐시 적중을 볼 수 없어요.', effect: '추가 본문에 stream_options 한 줄을 넣어요. 답은 그대로예요. 이 줄을 모르는 연결이면 400 이 날 수 있고, 그러면 되돌리면 돼요.' });
    // 2-5) 제미나이는 시스템 글 자리가 하나뿐이라, 대화 가운데의 system 글이 맨 앞으로 합쳐지면 턴마다 맨 앞이 바뀐다.
    //      실리태번의 후처리 「반엄격」은 처음 것만 system 으로 두고 나머지는 user 로 바꿔 보낸다
    if (viaOpenRouter() && /gemini/i.test(modelNow()) && !/^(semi|strict)/.test(String(oai().custom_prompt_post_processing || ''))) fixes.push({ id: 'postproc', kind: 'postproc', safe: true, taste: 'little', title: '프롬프트 후처리를 「반엄격」으로', problem: '제미나이는 system 글 자리가 맨 앞 하나뿐이에요. 대화 가운데에 들어가는 system 글(작가 노트 · 확장 주입 등)이 맨 앞으로 합쳐지면 턴마다 맨 앞이 바뀌어서 캐시가 통째로 깨져요.', effect: '맨 처음 system 글만 그대로 두고, 대화 가운데의 system 글은 user 말로 바꿔 보내요. 내용과 자리는 그대로예요.' });
    // 3) 쓸모없이 켜져 있는 것
    const texts = new Map();
    for (const o of preset.order) {
        if (!o.enabled) continue;
        const p = promptManager?.getPromptById?.(o.identifier);
        if (!p || p.marker || CORE_PROMPTS.has(o.identifier)) continue;
        const text = String(p.content || '').replace(/\{\{\/\/[\s\S]*?\}\}/g, '').trim();
        if (!text) { fixes.push({ id: `off:${o.identifier}`, kind: 'disable', target: o.identifier, safe: true, taste: 'none', title: `빈 항목 「${p.name || o.identifier}」 끄기`, problem: '켜져 있지만 보낼 내용이 없어요.', effect: '보내는 글은 달라지지 않아요.' }); continue; }
        if (text.length >= 40 && texts.has(text)) fixes.push({ id: `off:${o.identifier}`, kind: 'disable', target: o.identifier, safe: false, taste: 'little', title: `겹치는 항목 「${p.name || o.identifier}」 끄기`, problem: `「${texts.get(text)}」과(와) 내용이 글자 하나까지 같아요. 같은 글이 두 번 나가요.`, effect: '같은 지시가 한 번만 나가요.' });
        else texts.set(text, p.name || o.identifier);
    }
    // 4) 아는 확장
    const ext = ctx().extensionSettings || {};
    if (ext.memoria && ext.memoria.enabled !== false) {
        if (ext.memoria.splitInjection !== true) fixes.push({ id: 'memoria:split', kind: 'memoria', safe: true, taste: 'none', set: { splitInjection: true }, title: '메모리아: 고정 장부 켜기', problem: '매 턴 바뀌는 장부가 한 덩어리로 들어가요.', effect: '안 바뀌는 부분은 앞에 고정하고 바뀌는 부분만 최근 대화 옆에 둬요. 들어가는 내용은 같아요.' });
        if (ext.memoria.splitInjection === true && Number(ext.memoria.injectDepth) > 1) fixes.push({ id: 'memoria:depth', kind: 'memoria', safe: false, taste: 'little', set: { injectDepth: 1 }, title: `메모리아: 장부 깊이 ${Number(ext.memoria.injectDepth)} → 1`, problem: `바뀌는 장부가 끝에서 ${Number(ext.memoria.injectDepth)}번째쯤에 끼어 있어서, 턴마다 그 뒤 메시지들이 통째로 다시 계산돼요.`, effect: '장부가 마지막 답 바로 앞으로 와서 다시 계산되는 양이 확 줄어요. 최근 메모가 모델 눈에 조금 더 가까워져요.' });
        if (ext.memoria.hideAtOnce === true) fixes.push({ id: 'memoria:atonce', kind: 'memoria', safe: true, taste: 'none', set: { hideAtOnce: false }, title: '메모리아: 「요약된 메시지는 바로 숨기기」 끄기', problem: '답마다 숨김 자리가 움직여서 매번 캐시가 깨져요.', effect: '20개씩 묶어서 숨겨요. 모델이 보는 원문이 조금 늘어요.' });
        if (ext.memoria.splitInjection !== true && ext.memoria.injectPosition && ext.memoria.injectPosition !== 'chat') fixes.push({ id: 'memoria:pos', kind: 'memoria', safe: false, taste: 'little', set: { injectPosition: 'chat', injectDepth: 1 }, title: '메모리아: 주입 위치를 채팅 내 · 깊이 1로', problem: '매 턴 바뀌는 장부가 프롬프트 앞쪽에 있어요.', effect: '장부가 최근 대화 옆으로 와요.' });
    }
    const ep = ctx().extensionPrompts || {};
    if (ext.memory && ep['1_memory']?.value && Number(ep['1_memory'].position) !== 1) fixes.push({ id: 'summ:pos', kind: 'summarize', safe: false, taste: 'little', title: '요약(Summarize): 주입 위치를 채팅 내로', problem: '요약이 갱신될 때마다 프롬프트 앞쪽이 바뀌어요.', effect: '요약이 대화 속으로 들어가요.' });
    VOLATILE_MACRO.lastIndex = 0;
    if (ep['2_floating_prompt']?.value && Number(ep['2_floating_prompt'].position) !== 1 && VOLATILE_MACRO.test(String(ep['2_floating_prompt'].value))) fixes.push({ id: 'an:pos', kind: 'note', safe: false, taste: 'little', title: '작가 노트: 위치를 채팅 내로', problem: '부를 때마다 바뀌는 매크로가 든 작가 노트가 프롬프트 앞쪽에 있어요.', effect: '작가 노트가 대화 속으로 들어가요.' });
    VOLATILE_MACRO.lastIndex = 0;
    return fixes;
}

/** 한 번에 맞추기에서 보여 줄 것 — 비용 설정 둘 + 캐시를 깨는 것 */
function collectPlan() {
    const plan = [];
    if (isCustom() && flexOn() && flexRefused()) plan.push({ id: 'flexoff', kind: 'flexoff', safe: true, taste: 'none', title: 'Flex 줄 빼기', problem: `지금 모델(${modelNow()})은 Flex 를 받지 않아요. 구글이 거절해서 정가로 나가거나 400 으로 튕겨요.`, effect: '값은 그대로(정가)고, 오류가 안 나요.' });
    if (isCustom() && !flexOn() && !flexRefused()) plan.push({ id: 'flex', kind: 'flex', safe: true, taste: 'none', title: 'Flex 켜기', problem: '지금은 정가 티어로 나가요.', effect: '반값이에요. 답은 같고, 붐빌 때 늦어지거나 429 가 날 수 있어요. 모델이 Flex 를 안 받으면 첫 요청이 400 으로 실패하는데, 그러면 딸깍이 Flex 를 도로 꺼요.' });
    if (effortNow() !== 'low') plan.push({ id: 'effort', kind: 'effort', safe: true, taste: 'some', title: '추론 강도를 low 로', problem: `지금은 「${(EFFORTS.find(x => x[0] === effortNow()) || [, effortNow()])[1]}」이에요. 생각한 양도 출력 값으로 매겨져요.`, effect: '생각을 덜 해서 싸고 빨라요. 복잡한 장면에서는 답이 얕아질 수 있어요.' });
    const fixes = collectFixes();
    return plan.concat(settings().auto ? fixes.filter(f => !['move', 'extract'].includes(f.kind)) : fixes);
}

const PRESETS = { keep: ['맛 보존', 'Flex 와, 맛이 그대로인 것만 골라 둬요. 추론 강도는 안 건드려요.'], balance: ['균형', 'Flex · 추론 low 와, 맛이 그대로이거나 조금만 달라지는 안전한 것을 골라 둬요.'], max: ['최대 절약', '프리셋 뼈대 항목 옮기기만 빼고 다 골라 둬요. 맛이 달라질 수 있어요.'] };
function preChecked(f) {
    const mode = settings().preset || 'balance';
    if (mode === 'keep') return f.taste === 'none' && !!f.safe && f.kind !== 'effort';
    if (mode === 'max') return !(f.kind === 'move' && f.core) && !(f.kind === 'extract' && !f.safe) && !['pick', 'hide', 'usage'].includes(f.kind);
    return !!f.safe;
}

// 번호 목록을 이어진 구간으로 — 원래 숨겨져 있던 메시지는 구간에 안 들어가게
function runsOf(list) { const out = []; for (const i of list) { const last = out[out.length - 1]; if (last && last[1] === i - 1) last[1] = i; else out.push([i, i]); } return out; }

function applyFixes(list) {
    const st = settings();
    const undo = { t: Date.now(), chatId: ctx().chatId, postproc: null, volNew: false, order: null, memoria: null, memory: null, note: null, relocate: [], body: null, effort: null, content: {}, diet: false, hide: null };
    const done = [];
    const order = presetOrder();
    const touchOrder = () => { if (!undo.order) undo.order = JSON.parse(JSON.stringify(order)); };
    if (list.some(f => ['flex', 'flexoff', 'effort', 'usage'].includes(f.kind))) { undo.body = String(oai().custom_include_body || '').replace(/\r\n?/g, '\n'); undo.effort = oai().reasoning_effort || 'auto'; }
    for (const f of list) {
        if (f.kind === 'flex') { setFlex(true); done.push('Flex 켬'); }
        else if (f.kind === 'flexoff') { setFlex(false); done.push('Flex 줄 뺌'); }
        else if (f.kind === 'postproc') { undo.postproc = String(oai().custom_prompt_post_processing || ''); oai().custom_prompt_post_processing = 'semi'; $('#custom_prompt_post_processing').val('semi').trigger('change'); done.push('프롬프트 후처리 → 반엄격'); }
        else if (f.kind === 'effort') { setEffort('low'); done.push('추론 강도 low'); }
        else if (f.kind === 'usage') { bodySet('stream_options', { include_usage: true }); done.push('토큰 사용량 받기'); }
        else if (f.kind === 'diet') { st.diet = true; undo.diet = true; done.push('옛 메시지의 주석 · 생각 찌꺼기 빼고 보내기'); }
        else if (f.kind === 'hide') { undo.hide = f.list.slice(); try { ctx().executeSlashCommandsWithOptions(runsOf(f.list).map(([x, y]) => `/hide ${x}-${y}`).join(' | ')); } catch (e) { console.warn('[딸깍] 숨기기 실패', e); } done.push(`맨 앞 메시지 ${f.list.length}개 숨김`); }
    }
    // {{pick}} 으로 바꾼 항목은 내리지 않는다 (둘 다 고르면 pick 이 먼저)
    // 바뀌는 줄만 떼기 — 원래 글은 되돌리기에 통째로 적어 둔다
    const cuts = list.filter(f => f.kind === 'extract').map(f => f.target);
    if (cuts.length) {
        touchOrder();
        const o2 = oai();
        let vol = (o2.prompts || []).find(x => x.identifier === VOL_ID);
        if (!vol) { vol = { identifier: VOL_ID, name: '딸깍 · 바뀌는 줄', role: relocAsUser() ? 'user' : 'system', content: '', system_prompt: false, marker: false, injection_position: 0 }; o2.prompts.push(vol); undo.volNew = true; }
        undo.content[VOL_ID] = String(vol.content || '');
        const moved = [];
        for (const id of cuts) {
            const p2 = promptManager?.getPromptById?.(id); if (!p2) continue;
            undo.content[id] = String(p2.content || '');
            const keep = [];
            for (const l of String(p2.content || '').split('\n')) { VOLATILE_MACRO.lastIndex = 0; if (VOLATILE_MACRO.test(l)) moved.push(l.trim()); else keep.push(l); }
            VOLATILE_MACRO.lastIndex = 0;
            p2.content = keep.join('\n').replace(/\n{3,}/g, '\n\n').trim();
        }
        vol.content = [String(vol.content || '').trim(), ...moved].filter(Boolean).join('\n');
        const rest = order.filter(x => x.identifier !== VOL_ID);
        const at = rest.findIndex(x => x.identifier === 'chatHistory');
        rest.splice(at + 1, 0, { identifier: VOL_ID, enabled: true });
        order.splice(0, order.length, ...rest);
        done.push(`바뀌는 줄 ${moved.length}개를 대화 기록 아래로 뗌`);
    }
    const cutSet = new Set(cuts);
    const picked = new Set(list.filter(f => f.kind === 'pick').map(f => f.target));
    for (const id of picked) {
        const p = promptManager?.getPromptById?.(id);
        if (!p) continue;
        if (!(id in undo.content)) undo.content[id] = String(p.content || '');   // 떼기가 먼저 적어 둔 원래 글을 덮지 않는다
        p.content = String(p.content || '').replace(RANDOM_MACRO, (m, sep) => `{{pick${sep}`);
        done.push(`「${p.name || id}」의 random → pick`);
    }
    const moves = list.filter(f => f.kind === 'move' && !picked.has(f.target) && !cutSet.has(f.target)).map(f => f.target);
    if (moves.length) {
        touchOrder();
        const pickedRows = order.filter(o => moves.includes(o.identifier));
        const rest = order.filter(o => !moves.includes(o.identifier));
        const at = rest.findIndex(o => o.identifier === 'chatHistory');
        rest.splice(at + 1, 0, ...pickedRows);
        order.splice(0, order.length, ...rest);
        done.push(`프리셋 항목 ${pickedRows.length}개를 대화 기록 아래로`);
    }
    const offs = list.filter(f => f.kind === 'disable').map(f => f.target);
    if (offs.length) { touchOrder(); for (const o of order) if (offs.includes(o.identifier)) o.enabled = false; done.push(`프리셋 항목 ${offs.length}개 끔`); }
    if (undo.order || picked.size || cuts.length) { try { promptManager.saveServiceSettings?.(); promptManager.render?.(false); } catch { /* 화면만 못 그린 것 */ } }
    const ext = ctx().extensionSettings || {};
    for (const f of list) {
        if (f.kind === 'relocate') { for (const k of f.keys) { st.relocate[k] = 1; undo.relocate.push(k); } done.push(f.title); }
        else if (f.kind === 'memoria' && ext.memoria) {
            undo.memoria = undo.memoria || {};
            for (const [k, v] of Object.entries(f.set)) { if (!(k in undo.memoria)) undo.memoria[k] = ext.memoria[k] ?? null; ext.memoria[k] = v; }
            done.push(f.title);
        } else if (f.kind === 'summarize' && ext.memory) { undo.memory = { position: ext.memory.position }; ext.memory.position = 1; done.push(f.title); }
        else if (f.kind === 'note') { const md = ctx().chatMetadata; undo.note = { position: md.note_position }; md.note_position = 1; ctx().saveMetadataDebounced?.(); done.push(f.title); }
    }
    if (done.length) { st.undo = undo; save(); }
    return done;
}

function undoFixes() {
    const st = settings(); const u = st.undo;
    if (!u) return false;
    if (u.order) { const order = presetOrder(); order.splice(0, order.length, ...u.order); }
    for (const [id, text] of Object.entries(u.content || {})) { const p = promptManager?.getPromptById?.(id); if (p) p.content = text; }
    if (u.volNew) { const arr = oai().prompts || []; const i = arr.findIndex(x => x.identifier === VOL_ID); if (i >= 0) arr.splice(i, 1); }
    if (u.order || Object.keys(u.content || {}).length) { try { promptManager.saveServiceSettings?.(); promptManager.render?.(false); } catch { /* */ } }
    if (u.body !== null && u.body !== undefined) { oai().custom_include_body = u.body; $('#custom_include_body').val(u.body).trigger('input'); }
    if (u.effort) { oai().reasoning_effort = u.effort; $('#openai_reasoning_effort').val(u.effort).trigger('input'); }
    const ext = ctx().extensionSettings || {};
    if (u.memoria && ext.memoria) for (const [k, v] of Object.entries(u.memoria)) { if (v === null) delete ext.memoria[k]; else ext.memoria[k] = v; }
    if (u.memory && ext.memory) ext.memory.position = u.memory.position;
    for (const k of u.relocate || []) { delete st.relocate[k]; restoreRelocated(k); }
    if (u.diet) st.diet = false;
    if (u.postproc !== undefined && u.postproc !== null) { oai().custom_prompt_post_processing = u.postproc; $('#custom_prompt_post_processing').val(u.postproc).trigger('change'); }
    // 채팅에 딸린 것(숨김 · 작가 노트)은 그 채팅이 열려 있을 때만 되돌린다 — 다른 채팅에 대고 하지 않는다
    const sameChat = !u.chatId || u.chatId === ctx().chatId;
    let skipped = false;
    if (Array.isArray(u.hide) && u.hide.length) { if (sameChat) { try { ctx().executeSlashCommandsWithOptions(runsOf(u.hide).map(([x, y]) => `/unhide ${x}-${y}`).join(' | ')); } catch { /* */ } } else skipped = true; }
    if (u.note) { if (sameChat) { ctx().chatMetadata.note_position = u.note.position; ctx().saveMetadataDebounced?.(); } else skipped = true; }
    if (skipped) toastr.info('숨긴 메시지 · 작가 노트 위치는 그 채팅에서 바꾼 것이라, 지금 채팅에서는 되돌리지 않았어요. 그 채팅을 연 다음 직접 풀어 주세요.', '딸깍', { timeOut: 12000 });
    st.undo = null; save();
    return true;
}

/* ============================================================
 * 연결 · Flex · 추론
 * ============================================================ */
// 추가 본문(Include Body Parameters)의 한 줄을 넣고 뺀다 — YAML 이든 JSON 이든 쓰던 꼴을 지킨다
function bodyGet(key) {
    const body = String(oai().custom_include_body || '').replace(/\r\n?/g, '\n');
    if (body.trim().startsWith('{')) { try { const v = JSON.parse(body)[key]; return v == null ? '' : String(v); } catch { return ''; } }
    const m = new RegExp(`^\\s*-?\\s*["']?${key}["']?\\s*:\\s*["']?([^"'\\n#]+)`, 'im').exec(body);
    return m ? m[1].trim() : '';
}
// value 는 글자이거나 한 겹짜리 묶음({ effort: 'low' }). JSON 꼴 본문에는 묶음 그대로, YAML 꼴 본문에는 한 줄 꼴({effort: low})로 적는다
const yamlFlow = (v) => (v && typeof v === 'object' ? `{${Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ')}}` : String(v));
function bodySet(key, value) {
    const o = oai();
    let body = String(o.custom_include_body || '').replace(/\r\n?/g, '\n');
    if (body.trim().startsWith('{')) {
        try { const j = JSON.parse(body); if (value) j[key] = value; else delete j[key]; body = Object.keys(j).length ? JSON.stringify(j, null, 2) : ''; } catch { body = value ? `${key}: ${yamlFlow(value)}` : ''; }
    } else {
        const lines = body.split('\n').filter(l => !new RegExp(`^\\s*-?\\s*["']?${key}["']?\\s*:`).test(l));
        if (value) lines.push(`${key}: ${yamlFlow(value)}`);
        body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    }
    o.custom_include_body = body;
    $('#custom_include_body').val(body).trigger('input');
    save();
}
const isCustom = () => oai().chat_completion_source === 'custom';
function flexOn() { return bodyGet('service_tier').toLowerCase() === 'flex'; }
function setFlex(on) { bodySet('service_tier', on ? 'flex' : ''); }
// 실리태번은 Custom 연결에서 모델 이름이 OpenAI 추론 모델이 아니면 추론 강도를 보내지 않는다 — 그래서 추가 본문에 직접 적는다
const EFFORT_BODY = { auto: '', min: 'minimal', low: 'low', medium: 'medium', high: 'high', max: 'high' };
// reasoning: { effort: low } 또는 reasoning:\n  effort: low (오픈라우터 꼴)
function nestedEffort() {
    const body = String(oai().custom_include_body || '').replace(/\r\n?/g, '\n');
    if (body.trim().startsWith('{')) { try { return String(JSON.parse(body)?.reasoning?.effort || ''); } catch { return ''; } }
    const flow = /^\s*reasoning\s*:\s*\{[^}\n]*effort\s*:\s*["']?(\w+)/im.exec(body);
    if (flow) return flow[1];
    const lines = body.split('\n');
    const at = lines.findIndex(l => /^\s*reasoning\s*:\s*(?:#.*)?$/.test(l));
    if (at < 0) return '';
    for (let i = at + 1; i < lines.length; i++) { const l = lines[i]; if (/^\s*(#.*)?$/.test(l)) continue; if (!/^[ \t]+\S/.test(l)) break; const m = /^[ \t]+effort\s*:\s*["']?(\w+)/.exec(l); if (m) return m[1]; }
    return '';
}
function dropNestedReasoning() {
    const o = oai(); const body = String(o.custom_include_body || '').replace(/\r\n?/g, '\n');
    if (body.trim().startsWith('{')) { try { const j = JSON.parse(body); delete j.reasoning; o.custom_include_body = Object.keys(j).length ? JSON.stringify(j, null, 2) : ''; } catch { /* 그대로 */ } return; }
    const out = []; let skip = false;
    for (const l of body.split('\n')) {
        if (/^\s*reasoning\s*:/.test(l)) { skip = /^\s*reasoning\s*:\s*(?:#.*)?$/.test(l); continue; }   // 한 줄 꼴이면 그 줄만, 여러 줄 꼴이면 딸린 줄까지
        if (skip && (/^[ \t]+\S/.test(l) || /^\s*$/.test(l))) continue;                                      // 들여 쓴 줄과 사이의 빈 줄
        skip = false; out.push(l);
    }
    o.custom_include_body = out.join('\n').trim();
}
function effortNow() {
    if (isCustom()) { const v = (bodyGet('reasoning_effort') || nestedEffort()).toLowerCase(); return !v ? 'auto' : v === 'minimal' ? 'min' : v; }
    return oai().reasoning_effort || 'auto';
}
function setEffort(v) {
    oai().reasoning_effort = v;
    $('#openai_reasoning_effort').val(v).trigger('input');
    if (isCustom()) {
        const val = EFFORT_BODY[v] ?? '';
        dropNestedReasoning(); bodySet('reasoning_effort', '');
        if (val) { if (viaOpenRouter()) bodySet('reasoning', { effort: val }); else bodySet('reasoning_effort', val); }
    }
    save();
}

// 오픈라우터로 바로 연결 — 키만 넣으면 주소 · 모델 · 추가 본문 · 후처리를 맞추고 접속한다
async function connectOpenRouter() {
    const key = String($('#ddk_or_key').val() || '').trim();
    const model = String($('#ddk_or_model').val() || '').trim() || 'google/gemini-4-carbon';
    const out = $('#ddk_or_out');
    if (!/^sk-or-/.test(key) && !(isCustom() && viaOpenRouter())) { out.html('<span class="ddk-bad">오픈라우터 키(sk-or-v1-…)를 넣어 주세요.</span>'); return; }
    $('#ddk_or_connect').addClass('busy');
    $('#main_api').val('openai').trigger('change');
    $('#chat_completion_source').val('custom').trigger('change');
    $('#custom_api_url_text').val('https://openrouter.ai/api/v1').trigger('input');
    if (key) { try { await writeSecret(SECRET_KEYS.CUSTOM, key); } catch (e) { console.warn('[딸깍] 키 저장 실패', e); } $('#ddk_or_key').val(''); }
    $('#custom_model_id').val(model).trigger('input');
    setFlex(true); setEffort('low');
    if (/gemini/i.test(model)) { oai().custom_prompt_post_processing = 'semi'; $('#custom_prompt_post_processing').val('semi').trigger('change'); }
    $('#api_button_openai').trigger('click');
    out.html(`<b class="ddk-ok">맞춰 놨어요.</b> 주소 openrouter.ai · 모델 ${esc(model)} · Flex 켬 · 추론 low${/gemini/i.test(model) ? ' · 후처리 반엄격' : ''}. 접속을 눌렀어요. 한 번 보낸 뒤 <a href="https://openrouter.ai/activity" target="_blank" rel="noopener noreferrer"><u>오픈라우터 활동 기록</u></a>에서 Flex 로 나갔는지 확인해요.`);
    $('#ddk_or_connect').removeClass('busy');
    formOpen = null; HEALTH.url = '';
    setTimeout(refreshQuick, 2000);
}

// Supabase 는 배포 단추가 없다 — 함수 코드를 복사해 주고 차례를 알려 준다
async function supabaseGuide() {
    const out = $('#ddk_supa_out');
    out.text('함수 코드를 가져오는 중…');
    let copied = false;
    try { const r = await (window.__ddkFetch || fetch)(DEPLOY.supabaseCode); if (r.ok) { await navigator.clipboard.writeText(await r.text()); copied = true; } } catch { /* 복사가 막힌 브라우저 */ }
    out.html(`${copied ? '<b class="ddk-ok">함수 코드를 복사했어요.</b>' : `<span class="ddk-warn">코드를 복사하지 못했어요.</span> <a href="${DEPLOY.supabaseCode}" target="_blank" rel="noopener noreferrer"><u>여기</u></a>를 열어 전체를 복사해 주세요.`}<br>① <a href="${DEPLOY.supabase}" target="_blank" rel="noopener noreferrer"><u>Supabase 대시보드</u></a>에서 프로젝트를 만들어요. (DB 지역은 아무거나)<br>② Edge Functions → 새 함수 이름을 <b>relay</b> 로 → 복사한 코드를 붙여넣고 Deploy.<br>③ 함수 설정에서 <b>Verify JWT with legacy secret</b> 을 꺼요.<br>④ Secrets 에 <b>RELAY_KEY</b>(암호)와 <b>API_1</b>(서비스 계정 JSON)을 넣어요.<br>⑤ 위 주소 칸에 <b>https://프로젝트주소.supabase.co/functions/v1/relay</b> 를 넣고 연결.`);
}

async function connectRelay() {
    const st = settings();
    // 끝의 /v1 은 떼되, Supabase 주소의 /functions/v1/relay 는 그대로 둔다
    const base = String($('#ddk_url').val() || '').trim().replace(/\/+$/, '').replace(/(?<!\/functions)\/v1$/, '');
    const key = String($('#ddk_key').val() || '').trim();
    const model = String($('#ddk_model').val() || '').trim();
    const out = $('#ddk_relay_out');
    if (!/^https?:\/\//.test(base)) { out.html('<span class="ddk-bad">중계 주소를 넣어 주세요. (https://… 로 시작)</span>'); return; }
    $('#ddk_connect').addClass('busy');
    out.text('중계에 닿는지 확인하는 중…');
    let health = null;
    try { const r = await (window.__ddkFetch || fetch)(`${base}/health`, { method: 'GET' }); if (r.ok) health = await r.json(); } catch { /* 건강 확인이 안 되는 중계도 있다 */ }
    st.relayUrl = base; st.model = model; save();
    $('#main_api').val('openai').trigger('change');
    $('#chat_completion_source').val('custom').trigger('change');
    $('#custom_api_url_text').val(`${base}/v1`).trigger('input');
    if (key) { try { await writeSecret(SECRET_KEYS.CUSTOM, key); } catch (e) { console.warn('[딸깍] 키 저장 실패', e); } $('#ddk_key').val(''); }
    if (model) $('#custom_model_id').val(model).trigger('input');
    $('#api_button_openai').trigger('click');
    const bits = [];
    if (health) {
        bits.push('<b class="ddk-ok">중계에 닿았어요.</b>');
        if (health.key === false) bits.push('<span class="ddk-bad">중계에 RELAY_KEY 가 없어요.</span>');
        if ('googleKeys' in health) bits.push(`Vertex 키 ${num(health.googleKeys)}개`);
        if ('studioKeys' in health) bits.push(`AI Studio 키 ${num(health.studioKeys)}개`);
        if (health.colo) bits.push(`지역 ${esc(health.colo)}`);
    } else bits.push('<span class="ddk-warn">/health 응답은 못 받았어요. 주소가 맞다면 그대로 쓸 수 있어요.</span>');
    bits.push('연결을 Custom(OpenAI 호환)으로 맞추고 접속을 눌렀어요.');
    out.html(bits.join(' · '));
    $('#ddk_connect').removeClass('busy');
    formOpen = null; HEALTH.url = '';
    setTimeout(refreshQuick, 2000);
}

/* ============================================================
 * 한 번에 — 먼저 살펴서 무엇이 문제이고 무엇을 바꿀지 보여 준 다음, 고른 것만 바꾼다
 * ============================================================ */
const TASTE = { none: ['맛 그대로', 'ok'], little: ['맛 조금', ''], some: ['맛 달라질 수 있음', 'bad'] };
function fixRow(f, on = preChecked(f)) {
    const [label, cls] = TASTE[f.taste] || TASTE.little;
    return `<div class="ddk-fix ${on ? 'on' : ''}" data-fix="${esc(f.id)}" role="checkbox" aria-checked="${on}"><i class="ddk-check"></i><span><b>${esc(f.title)}</b><span class="ddk-tag ${cls}">${label}</span><small><em>문제</em>${esc(f.problem)}</small><small><em>바꾸면</em>${esc(f.effect)}</small></span></div>`;
}
async function oneClick() {
    if (S.dryWant) return;   // 살펴보는 중이면 또 시작하지 않는다
    const out = $('#ddk_all_out'), box = $('#ddk_plan');
    if (ctx().mainApi !== 'openai') { out.html('<span class="ddk-warn">먼저 Chat Completion 연결로 바꿔 주세요. 「연결 · 비용」 탭에서 중계를 연결하면 알아서 바뀌어요.</span>'); return; }
    $('#ddk_all').addClass('busy'); box.empty();
    out.text('보낼 프롬프트를 조립해서 살펴보는 중… 아직 아무것도 안 바꿨어요.');
    await scanNow();
    const plan = collectPlan();
    $('#ddk_all').removeClass('busy');
    refreshQuick(); render();
    if (!plan.length) { out.html('<b class="ddk-ok">고칠 것이 없어요.</b> Flex · 추론 강도 · 캐시 모두 맞춰져 있어요.' + (S.diff ? '' : '<br><span class="ddk-hint">답을 두세 번 받은 뒤 한 번 더 누르면, 턴마다 바뀌는 것(요약 · 트래커 같은 확장)까지 살펴요.</span>')); return; }
    const risky = plan.filter(f => !preChecked(f)).length;
    out.html(`<b>${plan.length}가지를 찾았어요.</b> 아직 아무것도 안 바꿨어요. 아래에서 무엇이 문제이고 바꾸면 어떻게 되는지 보고, 고른 것만 적용해요.${risky ? ' 위에서 고른 기준(맛 보존 · 균형 · 최대 절약)에 따라 일부는 골라 두지 않았어요. 기준을 바꾸면 체크도 따라 바뀌어요.' : ''}${S.instant?.woke?.length ? `<br><span class="ddk-warn">살펴보는 동안 다른 확장(${S.instant.woke.map(esc).join(', ')})이 요청을 보냈어요. 그 확장은 보내지 않는 조립에도 반응해요.</span>` : ''}${S.diff ? '' : '<br><span class="ddk-hint">턴마다 바뀌는 것(요약 · 트래커 같은 확장)은 답을 두세 번 받은 뒤 다시 눌러야 잡혀요.</span>'}`);
    box.html(`${plan.map(f => fixRow(f)).join('')}<div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_plan_apply">고른 것 적용</div><div role="button" tabindex="0" class="ddk-btn text" id="ddk_plan_cancel">그만두기</div></div>`);
}
function applyPlan() {
    const picked = new Set($('#ddk_plan .ddk-fix.on').map((_, el) => el.dataset.fix).get());
    const done = applyFixes(collectPlan().filter(f => picked.has(f.id)));
    $('#ddk_plan').empty();
    $('#ddk_all_out').html(done.length ? `<b class="ddk-ok">적용했어요.</b> ${done.map(esc).join(' · ')}<br><span class="ddk-hint">답이 이상해졌으면 아래 「바꾼 것 되돌리기」를 눌러요.</span>` : '고른 것이 없어서 아무것도 안 바꿨어요.');
    refreshQuick(); render();
}

/* ============================================================
 * 화면
 * ============================================================ */
let renderTimer = null;
function queueRender() { clearTimeout(renderTimer); renderTimer = setTimeout(() => { render(); refreshQuick(); }, 150); }

function paper() {
    const pick = settings().paper;
    if (pick === 'light' || pick === 'dark') return pick;
    try {
        const raw = getComputedStyle(document.body).getPropertyValue('--SmartThemeBlurTintColor') || getComputedStyle(document.body).backgroundColor;
        const m = /(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/.exec(raw);
        if (!m) return 'dark';
        return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255 > 0.55 ? 'light' : 'dark';
    } catch { return 'dark'; }
}
function cacheNow() {
    const used = S.mains.filter(r => r.usage && r.usage.prompt && r.usage.cached != null);
    if (used.length) { const l = used[used.length - 1]; return { v: l.usage.cached / l.usage.prompt, real: true }; }
    if (S.diff) return { v: S.diff.ratio, real: false };
    return null;
}

// 이미 API 탭에서 연결해 둔 사람은 다시 입력할 것이 없다 — 지금 연결을 읽어서 보여 주고, 바꿀 때만 입력 칸을 편다
const HEALTH = { url: '', data: undefined };
let formOpen = null;   // 'relay' | 'or' | null — 펼쳐 둔 "여기로 바꾸기" 칸
async function checkHealth(base) {
    if (HEALTH.url === base) return;
    HEALTH.url = base; HEALTH.data = undefined;
    try { const r = await (window.__ddkFetch || fetch)(`${base}/health`, { method: 'GET' }); HEALTH.data = r.ok ? await r.json() : null; } catch { HEALTH.data = null; }
    if (HEALTH.url === base) refreshConn();
}
function refreshConn() {
    const c = ctx(), o = oai();
    const cc = c.mainApi === 'openai', custom = cc && isCustom();
    const online = c.onlineStatus && c.onlineStatus !== 'no_connection';
    const url = custom ? String(o.custom_url || '').trim() : '';
    const tag = `<span class="ddk-tag ${online ? 'ok' : ''}">${online ? '연결됨' : '접속 안 됨'}</span>`;
    let html;
    if (custom && url && viaOpenRouter()) {
        html = `<div class="ddk-item ${online ? 'ok' : 'warn'}"><div class="ddk-item-h">${tag}<b>오픈라우터로 보내고 있어요</b></div><p class="ddk-hint" style="word-break:break-all !important">${esc(url)}${o.custom_model ? ` · 모델 ${esc(o.custom_model)}` : ''}</p></div>`;
    } else if (custom && url) {
        const base = url.replace(/\/+$/, '').replace(/(?<!\/functions)\/v1$/, '');
        checkHealth(base);
        const h = HEALTH.url === base ? HEALTH.data : undefined;
        const what = h ? '중계로 보내고 있어요' : '사용자 정의 주소로 보내고 있어요';
        const relay = h === undefined ? '중계인지 확인하는 중…' : h ? `<b class="ddk-ok">딸깍 중계예요.</b>${'googleKeys' in h ? ` Vertex 키 ${num(h.googleKeys)}개` : ''}${'studioKeys' in h && h.studioKeys ? ` · AI Studio 키 ${num(h.studioKeys)}개` : ''}${h.colo ? ` · 지역 ${esc(h.colo)}` : ''}${h.key === false ? ' · <span class="ddk-bad">RELAY_KEY 없음</span>' : ''}${!(h.rev >= 3) ? '</p><p class="ddk-hint"><b class="ddk-bad">옛 판 중계예요.</b> 캐시로 읽힌 토큰 수를 알려 주지 않아서, 캐시가 맞아도 <b>늘 0% 로 보여요</b>(다른 계산기에서도요). 중계를 최신 코드로 <b>다시 배포</b>해 줘요.' : ''}` : '중계 상태(/health)는 못 읽었어요. 일반 OpenAI 호환 주소여도 추론 강도 · 캐시 진단은 그대로 써요.';
        html = `<div class="ddk-item ${online ? 'ok' : 'warn'}"><div class="ddk-item-h">${tag}<b>${what}</b></div><p class="ddk-hint" style="word-break:break-all !important">${esc(url)}${o.custom_model ? ` · 모델 ${esc(o.custom_model)}` : ''}</p><p class="ddk-hint">${relay}</p></div>`;
    } else if (cc) {
        html = `<div class="ddk-item"><div class="ddk-item-h">${tag}<b>${esc(o.chat_completion_source || '다른')} 연결로 보내고 있어요</b></div><p class="ddk-hint">이대로 써도 돼요. 한 번에 맞추기 · 캐시 진단 · 추론 강도는 그대로 돼요.</p></div>`;
    } else {
        html = '<div class="ddk-item warn"><div class="ddk-item-h"><b>Chat Completion 연결이 아니에요</b></div><p class="ddk-hint">API 탭에서 Chat Completion 으로 연결하거나, 아래에서 중계나 오픈라우터를 고르면 알아서 바뀌어요.</p></div>';
    }
    if (custom && url && !online) html += '<div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_reconnect">접속하기</div></div>';
    $('#ddk_conn_now').html(html);
    $('#ddk_sw_keep').toggleClass('on', !formOpen); $('#ddk_sw_relay').toggleClass('on', formOpen === 'relay'); $('#ddk_sw_or').toggleClass('on', formOpen === 'or');
    $('#ddk_keep_form').toggleClass('ddk-hide', !!formOpen);
    $('#ddk_keep_note').text(!cc ? 'Chat Completion 연결일 때만 붙을 수 있어요. API 탭에서 Chat Completion 으로 연결해 줘요.' : custom ? '' : 'Flex 줄을 직접 적는 건 사용자 정의(Custom) 연결에서만 돼요. 지금 연결에서는 Flex 스위치만 못 쓰고 나머지는 다 돼요.');
    $('#ddk_conn_form').toggleClass('ddk-hide', formOpen !== 'relay');
    $('#ddk_or_form').toggleClass('ddk-hide', formOpen !== 'or');
}


// 값 계산 — 100만 토큰당 값을 적어 둔 사람한테만 보여 준다 (모델 값은 자주 바뀌어서 넣어 두지 않는다)
// 값 — 달러로 셈하고, 환율을 적어 두면 원으로 보여 준다.
// 미리 넣어 둔 값은 확인한 것만 (모델 값은 자주 바뀐다). 표에 없는 모델은 칸에 직접 적는다.
const PRICE_TABLE = [
    { re: /gemini-4-carbon/i, name: 'Gemini 4 Carbon', in: 4, cached: 0.2, out: 20, asOf: '2026-12-01' },
];
const FLEX_RATE = 0.5;   // 절감 티어는 정가의 절반
// Flex 를 받지 않는 모델 — 제미나이 4 계열(카본 · 아르곤 · 하이드로젠 …)은 버텍스에 Flex 가 없다.
// Vertex 가 "Flex API is not supported for model: gemini-4-carbon"으로 거절하는 것을 확인했다 (2026-12-02).
// 그 밖의 모델도 한 번 거절당하면 기억해 둔다. 반대로 응답이 Flex 로 나갔다고 알려 오면 되는 모델로 친다.
const NO_FLEX = [/gemini-4(?![0-9])/i];
const hostNow = () => { try { return isCustom() ? new URL(String(oai().custom_url || '')).host.toLowerCase() : String(oai().chat_completion_source || ''); } catch { return ''; } };
const viaOpenRouter = () => isCustom() && /openrouter\.ai/i.test(String(oai().custom_url || ''));
// 제미나이 4 의 Flex 는 AI 스튜디오 쪽에만 있다 — 오픈라우터, AI 스튜디오 주소, AI 스튜디오 키가 든 중계는 그쪽으로 나갈 수 있다
const reachesStudio = () => viaOpenRouter() || /generativelanguage\.googleapis\.com/i.test(String(oai().custom_url || '')) || Number(HEALTH.data?.studioKeys) > 0;
const flexKey = (model) => { const m = String(model || ''); return m ? `${hostNow()}|${m}` : ''; };
function flexRefused(model = modelNow()) { const k = flexKey(model); if (!k || settings().flexOk?.[k]) return false; if (settings().noFlex?.[k]) return true; return !reachesStudio() && NO_FLEX.some(re => re.test(String(model))); }
function learnNoFlex(model) { const k = flexKey(model); if (!k) return; const st = settings(); if (!st.noFlex) st.noFlex = {}; if (!st.noFlex[k]) { st.noFlex[k] = true; save(); } }
const numOf = (v) => { const x = parseFloat(String(v ?? '').replace(/,/g, '')); return Number.isFinite(x) && x >= 0 ? x : null; };
function priceFor(model) {
    const p = settings().price || {};
    const i = numOf(p.in), o = numOf(p.out);
    if (i != null && o != null) return { in: i, out: o, cached: numOf(p.cached) ?? i * 0.1, from: 'mine' };
    const t = PRICE_TABLE.find(x => x.re.test(String(model || '')));
    return t ? { in: t.in, out: t.out, cached: t.cached, from: 'table', name: t.name, asOf: t.asOf } : null;
}
// 지금 고른 모델 — Custom 연결이면 설정에 적힌 것, 아니면 마지막으로 보낸 요청의 것
const modelNow = () => ((isCustom() && oai().custom_model) || S.mains[S.mains.length - 1]?.model || oai().openai_model || '');
/** 한 번의 요청 값을 나눠 본다 (달러). base: 캐시도 Flex 도 없었다면 · cached: 캐시만 맞았다면 · actual: 실제 */
function costParts(u, flex, model) {
    const p = priceFor(model); if (!p || !u || u.prompt == null) return null;
    const c = Math.min(u.prompt, u.cached || 0), out = u.out || 0;
    const base = (u.prompt * p.in + out * p.out) / 1e6;
    const cached = ((u.prompt - c) * p.in + c * p.cached + out * p.out) / 1e6;
    const actual = flex ? cached * FLEX_RATE : cached;
    return { base, cached, actual, byCache: base - cached, byFlex: cached - actual };
}
// Flex 로 나갔는지는 응답이 그렇게 알려 온 것만 믿는다 (보냈다고 해서 반값으로 치지 않는다)
const flexServed = (rec) => String(rec?.usage?.tier || '').toLowerCase() === 'flex';
function costOf(u, flex, model = modelNow()) { return costParts(u, flex, model)?.actual ?? null; }
function money(usd) {
    if (usd == null) return '';
    const rate = numOf(settings().price?.rate);
    if (rate) { const w = usd * rate; return `${w >= 100 ? Math.round(w).toLocaleString('ko-KR') : w >= 10 ? w.toFixed(1) : w.toFixed(2)}원`; }
    return `$${usd >= 1 ? usd.toFixed(2) : usd >= 0.01 ? usd.toFixed(3) : usd.toFixed(4)}`;
}

// 아낀 값 장부 — 응답에 적힌 실제 토큰 수로, 요청마다 한 번 적는다 (이번 접속 · 오늘 · 지금까지)
const SESSION = { n: 0, base: 0, actual: 0, cache: 0, flex: 0 };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function addLedger(rec) {
    if (rec.ledgered || !rec.usage?.prompt) return;
    const parts = costParts(rec.usage, flexServed(rec), rec.model);
    if (!parts) return;
    // 응답이 실제로 받은 값을 알려 왔으면(오픈라우터) 그 값을 쓴다
    if (rec.usage.paid != null && rec.usage.paid > 0) { parts.actual = rec.usage.paid; parts.byFlex = Math.max(0, parts.cached - parts.actual); parts.base = Math.max(parts.base, parts.actual); parts.byCache = Math.max(0, parts.base - parts.actual - parts.byFlex); }
    rec.ledgered = true; rec.cost = parts;
    const st = settings();
    if (!st.ledger) st.ledger = { total: { n: 0, base: 0, actual: 0, cache: 0, flex: 0 }, days: {} };
    const day = today();
    if (!st.ledger.days[day]) st.ledger.days[day] = { n: 0, base: 0, actual: 0, cache: 0, flex: 0 };
    for (const b of [SESSION, st.ledger.total, st.ledger.days[day]]) { b.n++; b.base += parts.base; b.actual += parts.actual; b.cache += parts.byCache; b.flex += parts.byFlex; }
    const keys = Object.keys(st.ledger.days).sort(); while (keys.length > 31) delete st.ledger.days[keys.shift()];
    save();
}
function blindHtml() {
    const b = S.blind; if (!b) return '';
    let why, fix = '';
    if (b.tailErr) why = `답 끝에 오류가 실려 왔어요: 「${esc(b.tailErr)}」. 토큰 수는 맨 마지막 조각에 실려 오는데 그 전에 멈춘 거예요.`;
    else if (b.cut) why = `답 흐름이 끝 표시 없이 <b>${num(b.sec)}초 만에 중간에 끊겼어요.</b> 토큰 수는 맨 마지막 조각에 실려 오는데 그 조각이 오기 전에 끊긴 거예요. 중계는 끝까지 가면 반드시 끝 표시를 보내니까, 중계를 돌리는 곳(또는 그 사이 연결)이 먼저 끊은 거예요.${/supabase\.co/.test(String(oai().custom_url || '')) ? ' Supabase 무료 함수는 한 요청을 150초까지만 돌려요 (대기 시간 포함). 답이 길면 여기서 잘려요 — 최대 응답 길이나 추론 강도를 낮추거나, 버셀 · 클라우드플레어 중계를 쓰면 안 끊겨요.' : ''}`;
    else if (!b.custom && !b.stream) why = '지금 연결은 스트리밍을 꺼 두면 실리태번이 답에서 토큰 수를 떼고 넘겨줘요. <b>스트리밍을 켜면</b> 셀 수 있어요.';
    else if (b.custom && b.stream && !bodyGet('stream_options')) { why = '지금 주소가 스트리밍 답에 토큰 수를 안 실어 줘요. 아래 줄을 넣으면 실어 주는 곳이 많아요.'; fix = '<div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_usage_on">토큰 수 받아 오는 줄 넣기</div></div>'; }
    else why = '지금 연결이 답에 토큰 수를 안 실어 줘서 딸깍이 셀 방법이 없어요.';
    return `<div class="ddk-item warn"><div class="ddk-item-h"><b>방금 답 ${num(b.n)}번은 못 셌어요</b></div><p class="ddk-hint">답에 토큰 수(usage)가 없었어요. 그래서 아래 숫자가 안 움직여요. ${why}</p>${fix}</div>`;
}
function oldRelayHtml() { const h = HEALTH.data; if (!isCustom() || !h || h.rev >= 3) return ''; return '<div class="ddk-item warn"><div class="ddk-item-h"><b>캐시가 0% 로만 보일 수 있어요</b></div><p class="ddk-hint">지금 중계가 옛 판이라 답에 「캐시로 읽힌 토큰」이 안 실려 와요. 실제로 캐시가 맞았는지 딸깍이 알 길이 없어요. 중계를 최신 코드로 다시 배포하면 보여요.</p></div>'; }
function savingsHtml() { return oldRelayHtml() + blindHtml() + savingsBody(); }
function savingsBody() {
    const st = settings();
    const p = priceFor(modelNow());
    if (!p) return `<div class="ddk-empty">아낀 값을 보려면 「연결 · 비용」 탭의 「값」에 지금 모델의 100만 토큰당 값을 적어 주세요.<br>미리 넣어 둔 값은 ${PRICE_TABLE.map(x => x.name).join(', ')}뿐이에요.</div>`;
    const row = (label, b) => {
        if (!b || !b.n) return `<div class="ddk-save-row off"><span>${label}</span><b>—</b><small>아직 없음</small></div>`;
        const saved = b.base - b.actual, ratio = b.base > 0 ? saved / b.base : 0;
        return `<div class="ddk-save-row"><span>${label}</span><b>${money(saved)}</b><small>${pct(ratio)} 아낌 · ${num(b.n)}번</small><div class="ddk-save-bar" title="회색: 실제로 낸 값 · 분홍: 캐시로 아낀 값 · 보라: Flex 로 아낀 값"><i class="paid" style="width:${b.base > 0 ? b.actual / b.base * 100 : 0}%"></i><i class="cache" style="width:${b.base > 0 ? b.cache / b.base * 100 : 0}%"></i><i class="flex" style="width:${b.base > 0 ? b.flex / b.base * 100 : 0}%"></i></div><em>아무것도 안 했으면 ${money(b.base)} → 실제 ${money(b.actual)} · 캐시로 ${money(b.cache)} · Flex 로 ${money(b.flex)}</em></div>`;
    };
    const src = p.from === 'table' ? `${p.name} 값(입력 $${p.in} · 캐시 $${p.cached} · 출력 $${p.out} / 100만 토큰, ${p.asOf} 확인)으로 셈했어요.` : `적어 둔 값(입력 $${p.in} · 캐시 $${p.cached} · 출력 $${p.out} / 100만 토큰)으로 셈했어요.`;
    return `${row('이번 접속', SESSION)}${row('오늘', st.ledger?.days?.[today()])}${row('지금까지', st.ledger?.total)}<p class="ddk-hint">응답에 적힌 실제 토큰 수로 셈해요. "아무것도 안 했으면"은 같은 요청을 캐시 없이 정가 티어로 보냈을 때 값이에요. ${src} Flex 로 아낀 값은 응답이 "Flex 로 나갔다"고 알려 온 요청만 세요. 추론 강도를 낮춰서 아낀 것은 견줄 값이 없어서 안 들어가요. 구글 청구서와는 조금 다를 수 있어요.</p>`;
}

const kTok = (n) => (n == null ? '?' : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const COOL_MIN = 5;   // 이만큼 쉬면 캐시가 식었을 수 있다고 알린다

function barHtml() {
    const c = ctx();
    if (c.mainApi !== 'openai') return '';
    const eff = effortNow();
    const last = [...S.mains].reverse().find(r => r.chatId === c.chatId);
    const bits = [];
    if (flexRefused() && flexOn()) bits.push('<div role="button" tabindex="0" class="ddk-bar-b ddk-bar-v bad" data-act="flexoff" title="이 모델은 Flex 를 받지 않는데 service_tier: flex 줄이 남아 있어요. 누르면 그 줄을 빼요.">Flex 줄 빼기</div>');
    else if (flexRefused()) bits.push('<span class="ddk-bar-x" title="이 모델은 Flex 를 받지 않아요. 캐시와 추론 강도로 아껴요.">정가 · Flex 안 됨</span>');
    else bits.push(`<div role="button" tabindex="0" class="ddk-bar-b ${flexOn() ? 'on' : ''}${isCustom() ? '' : ' is-off'}" data-act="flex" title="누르면 Flex 를 켜고 꺼요">${flexOn() ? 'Flex' : '정가'}</div>`);
    bits.push(`<div role="button" tabindex="0" class="ddk-bar-b" data-act="effort" title="누르면 추론 강도가 low → medium → high 로 바뀌어요">추론 ${esc((EFFORTS.find(x => x[0] === eff) || [, eff])[1])}</div>`);
    if (last?.tierMiss && !flexRefused()) bits.push('<span class="ddk-bar-x bad" title="Flex 로 보냈는데 다른 티어로 나갔다고 왔어요">Flex 안 먹음</span>');
    if (S.lastDone) {
        const sec = Math.max(0, Math.floor((Date.now() - S.lastDone) / 1000));
        const cold = sec >= COOL_MIN * 60;
        bits.push(`<span class="ddk-bar-x ${cold ? 'bad' : ''}" title="마지막 답을 받고 지난 시간. 오래 쉬면 캐시가 식어서 다음 턴은 캐시 없이 나갈 수 있어요.">${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} 전${cold ? ' · 캐시 식었을 수 있음' : ''}</span>`);
    }
    if (last?.verdict && last.verdict !== 'ok') { const vd = VERDICT[last.verdict]; bits.push(`<div role="button" tabindex="0" class="ddk-bar-b ddk-bar-v ${vd[1]}" data-act="why" title="${esc(vd[2])}${last.verdict === 'prompt' && last.breakLabel ? ` 바뀐 곳: ${esc(last.breakLabel)}` : ''} (누르면 진단을 열어요)">캐시 ${vd[0]}${last.verdict === 'prompt' && last.breakLabel ? ` · ${esc(String(last.breakLabel).slice(0, 18))}` : ''}${last.lostUsd ? ` · ${money(last.lostUsd)} 더 냄` : ''}</div>`); }
    if (last?.usage?.prompt) {
        const u = last.usage;
        bits.push(`<span class="ddk-bar-x" title="방금 턴 — 입력 토큰(그중 캐시) · 생각 · 답">입력 ${kTok(u.prompt)}${u.cached != null ? ` (캐시 ${pct(u.cached / u.prompt)})` : ''}${u.think ? ` · 생각 ${kTok(u.think)}` : ''}${u.out != null ? ` · 답 ${kTok(Math.max(0, u.out - (u.think || 0)))}` : ''}</span>`);
        const parts = last.cost || costParts(u, flexServed(last), last.model);
        const cost = parts?.actual ?? null;
        if (!parts && u.paid != null) bits.push(`<span class="ddk-bar-x strong" title="응답에 적혀 온 실제 값">방금 ${money(u.paid)}</span>`);
        if (parts) bits.push(`<span class="ddk-bar-x strong" title="방금 턴 — 실제 값, 그리고 캐시 · Flex 가 없었을 때보다 아낀 값">방금 ${money(parts.actual)}${parts.base - parts.actual > 0 ? ` <span class="ddk-bar-save">${money(parts.base - parts.actual)} 아낌</span>` : ''}</span>`);
        // 다음 턴 어림: 입력은 방금과 같고, 캐시는 지난 답과 견준 비율만큼(식었으면 0), 출력은 방금만큼
        if (cost != null) { const cold = S.lastDone && Date.now() - S.lastDone >= COOL_MIN * 60000; const ratio = cold ? 0 : (S.diff ? S.diff.ratio : (u.cached != null ? u.cached / u.prompt : 0)); const next = costOf({ prompt: u.prompt, cached: Math.round(u.prompt * ratio), out: u.out || 0 }, flexServed(last), last.model); bits.push(`<span class="ddk-bar-x" title="다음 턴 어림 — 입력은 방금만큼, 캐시는 지금 맞는 비율만큼, 답은 방금만큼으로 셈">다음 ~${money(next)}</span>`); }
    }
    return bits.join('');
}
function refreshBar(force = false) {
    const st = settings();
    let bar = document.getElementById('ddk_bar');
    if (st.bar === false) { bar?.remove(); return; }
    if (!bar) {
        const host = document.getElementById('send_form'); if (!host?.parentElement) return;
        bar = document.createElement('div'); bar.id = 'ddk_bar'; bar.className = 'ddk-bar';
        host.parentElement.insertBefore(bar, host);
    }
    if (!bar.__paper || force) { bar.__paper = paper(); bar.setAttribute('data-paper', bar.__paper); }
    const html = barHtml();
    if (bar.__html !== html) { bar.innerHTML = html; bar.__html = html; }
    bar.classList.toggle('ddk-hide', !html);
}

function autoNote() {
    const base = '보낼 때만, 부를 때마다 바뀌는 줄을 대화 기록 뒤로 빼서 캐시가 맞게 해요. 프리셋 · 카드 원본은 안 건드리고, 끄면 원래대로 나가요.';
    if (!settings().auto) return base;
    const a = AUTO.last;
    if (!a) return '켜져 있어요. 다음에 보낼 때부터 정리해요. 처음 한두 번은 무엇이 바뀌는지 배우는 중이라 캐시가 안 맞을 수 있어요.';
    if (a.why) return a.why;
    if (!a.moved.length) return '켜져 있어요. 방금 보낸 것에는 뒤로 뺄 바뀌는 줄이 없었어요.';
    const by = new Map(); for (const m of a.moved) by.set(m.label, (by.get(m.label) || 0) + m.lines);
    return `방금 ${[...by].map(([l, n]) => `${l} ${n}줄`).join(' · ')}(${tok(a.moved.reduce((x, m) => x + m.chars, 0))})을 대화 기록 뒤로 빼서 보냈어요.`;
}
function refreshQuick() {
    const c = ctx(), o = oai();
    const custom = isCustom(), cc = c.mainApi === 'openai';
    $('#ddk_panel').attr('data-paper', paper());
    $('#ddk_flex').toggleClass('on', flexOn()).toggleClass('is-off', !custom);
    const eff = effortNow();
    $('#ddk_effort [role="button"]').each((_, el) => $(el).toggleClass('on', el.dataset.v === eff));
    const noFlex = custom && flexRefused();
    $('#ddk_noflex_note').text(noFlex ? `지금 모델(${modelNow()})은 버텍스에서 Flex(반값 티어)가 없어요. 그래서 Flex 스위치는 숨겼어요. 이 모델에서 아끼는 길은 캐시(캐시로 읽힌 입력은 정가의 5%)와 추론 강도예요.` : '').toggleClass('ddk-hide', !noFlex);
    $('#ddk_flex_note').text(viaOpenRouter() && !noFlex ? '추가 본문에 service_tier: flex 한 줄을 넣고 빼요. 오픈라우터는 Flex 를 받는 제공자(Google AI Studio) 쪽으로 보내요. 그쪽이 꽉 차면 오류가 날 수 있어요.' : noFlex ? `지금 모델(${modelNow()})은 Flex 를 받지 않아요. 켜도 정가로 나가요. 이 모델에서 아낄 수 있는 건 캐시와 추론 강도예요.` : custom ? '추가 본문에 service_tier: flex 한 줄을 넣고 빼요. 반값인 대신 답이 늦을 수 있어요.' : `지금 연결(${cc ? o.chat_completion_source || '없음' : c.mainApi || '없음'})은 추가 본문을 못 적어요. Custom(OpenAI 호환) 연결 · 중계에서 써요.`);
    const st = settings();
    if (!$('#ddk_url').val()) $('#ddk_url').val(st.relayUrl || (custom ? String(o.custom_url || '').replace(/\/v1\/?$/, '') : ''));
    if (!$('#ddk_model').val()) $('#ddk_model').val(st.model || (custom ? o.custom_model || '' : ''));
    $('#ddk_undo').toggleClass('ddk-hide', !st.undo);
    $('#ddk_auto').toggleClass('on', !!st.auto);
    $('#ddk_paper [role="button"]').each((_, el) => $(el).toggleClass('on', el.dataset.v === (st.paper || 'auto')));
    $('#ddk_auto_note').text(autoNote());
    refreshConn();
    // 상태 칸
    const online = c.onlineStatus && c.onlineStatus !== 'no_connection';
    let host = '';
    try { host = custom && o.custom_url ? new URL(o.custom_url).host : ''; } catch { host = ''; }
    const cache = cacheNow();
    const tiles = [
        { cls: online ? 'ok' : 'bad', b: !cc ? '다른 방식' : custom ? (host || 'Custom') : (o.chat_completion_source || '—'), s: online ? '연결됨' : '연결 안 됨' },
        (() => { const lastV = [...S.mains].reverse().find(x => x.chatId === c.chatId && x.verdict); if (noFlex || !custom) { const vd = lastV ? VERDICT[lastV.verdict] : null; return { cls: !vd ? 'off' : vd[1] === 'warn' ? '' : vd[1], b: vd ? vd[0] : '—', s: '방금 캐시' }; } return { cls: flexOn() ? 'ok' : 'off', b: flexOn() ? '켜짐' : '꺼짐', s: 'Flex' }; })(),
        { cls: '', b: (EFFORTS.find(x => x[0] === eff) || [, eff])[1], s: '추론 강도' },
        { cls: !cache ? 'off' : cache.v >= 0.9 ? 'ok' : cache.v < 0.6 ? 'bad' : '', b: cache ? pct(cache.v) : '—', s: cache?.real ? '캐시 적중' : '캐시 예상' },
    ];
    $('#ddk_stats').html(tiles.map(t => `<div class="ddk-stat ${t.cls}"><b title="${esc(t.b)}">${esc(t.b)}</b><small>${esc(t.s)}</small></div>`).join(''));
    $('#ddk_head_state').text(cache ? `캐시 ${pct(cache.v)}` : (online ? '연결됨' : ''));
    $('#ddk_preset [role="button"]').each((_, el) => $(el).toggleClass('on', el.dataset.v === (st.preset || 'balance')));
    $('#ddk_preset_note').text(PRESETS[st.preset || 'balance'][1].replace(noFlex || !custom ? /Flex (와, |· )/ : /$^/, (m0, g) => (g === '· ' ? '' : '')));
    $('#ddk_all_lead').text(noFlex ? '이 모델은 Flex 가 없어서, 캐시와 추론 강도로 아껴요. 캐시를 깨는 것을 전부 찾아요.' : custom ? 'Flex · 추론 강도 · 캐시를 깨는 것을 한꺼번에 살펴요.' : '추론 강도 · 캐시를 깨는 것을 한꺼번에 살펴요.');
    $('#ddk_flex_card').toggleClass('ddk-hide', noFlex);
    $('#ddk_flex_off').toggleClass('ddk-hide', !(noFlex && flexOn()));
    $('#ddk_bar_on').toggleClass('on', st.bar !== false);
    $('#ddk_role_user').toggleClass('on', relocAsUser());
    { const auto = PRICE_TABLE.find(x => x.re.test(String(modelNow()))); const ph = { in: auto ? `자동 ${auto.in}` : '100만 토큰당 달러', cached: auto ? `자동 ${auto.cached}` : '비우면 입력의 10%로 셈', out: auto ? `자동 ${auto.out}` : '100만 토큰당 달러 (생각 포함)' }; for (const k of ['in', 'cached', 'out']) { const el = document.getElementById(`ddk_price_${k}`); if (el) el.placeholder = ph[k]; } $('#ddk_price_note').text(auto ? `지금 모델은 ${auto.name} 값을 넣어 뒀어요(${auto.asOf} 확인). 값이 바뀌었으면 칸에 적어서 덮어써요.` : '지금 모델의 값은 넣어 둔 게 없어요. 세 칸을 적으면 아낀 값이 보여요.'); }
    $('#ddk_savings').html(savingsHtml());
    for (const k of ['in', 'cached', 'out', 'rate']) { const el = document.getElementById(`ddk_price_${k}`); if (el && document.activeElement !== el) el.value = st.price?.[k] ?? ''; }
    refreshBar(true);
}

function mapBar(cmp) {
    const head = cmp.same / Math.max(1, cmp.total);
    const prev = Math.min(1, cmp.prevTotal / Math.max(1, cmp.total));
    return `<div class="ddk-map"><i class="same" style="width:${head * 100}%"></i><i class="diff" style="width:${Math.max(0, prev - head) * 100}%"></i><i class="tail" style="width:${Math.max(0, 1 - prev) * 100}%"></i></div><div class="ddk-legend"><span><i style="background:var(--ok)"></i>지난번과 같은 앞부분</span><span><i style="background:var(--bad)"></i>달라져서 다시 계산</span><span><i style="background:var(--faint)"></i>이번에 새로 붙은 것</span></div>`;
}
function snipHtml(s) { return `<div class="ddk-diff">${esc(s.pre)}<s>${esc(s.was)}</s>${s.was && s.now ? ' → ' : ''}<u>${esc(s.now)}</u></div>`; }
function whereTag(c) {
    if (c.where === 'before') return '<span class="ddk-tag bad">대화 기록보다 앞</span>';
    if (c.where === 'inchat') return `<span class="ddk-tag">대화 속 · 끝에서 ${c.depth ?? '?'}번째</span>`;
    if (c.where === 'after') return '<span class="ddk-tag ok">대화 기록 뒤</span>';
    return '<span class="ddk-tag">자리 모름</span>';
}
function changedHtml(list, total) {
    if (!list.length) return '<div class="ddk-item ok">대화가 늘어난 것 말고는 달라진 게 없어요.</div>';
    return list.map(c => {
        const deep = c.where === 'inchat' && (c.depth ?? 0) >= 4;
        const note = c.where === 'before' ? `<p class="ddk-hint ddk-bad">이 자리부터 뒤는 전부 캐시에서 빠져요.${c.tag.ext ? ' 이 확장의 설정에서 주입 위치를 「채팅 내(In-chat)」로 바꾸거나, 아래 「고칠 것」에서 옮겨 보내기를 골라요.' : ''}</p>` : deep ? `<p class="ddk-hint ddk-warn">이 뒤에 항목이 ${c.depth}개 있어요(마지막 답 · 내 입력 · 대화 뒤에 붙는 프리셋 항목까지 센 수예요 — 확장에 적은 깊이와는 달라요). 그것들은 매번 다시 계산돼요.</p>` : '';
        return `<div class="ddk-item ${c.where === 'before' ? 'bad' : deep ? 'warn' : ''}"><div class="ddk-item-h">${whereTag(c)}<b>${esc(c.label)}</b><small>프롬프트의 ${pct(c.off / Math.max(1, total))} 지점 · ${tok(c.len)}${c.isNew ? ' · 새로 생김' : ''}${c.gone ? ' · 사라짐' : ''}</small></div>${snipHtml(c.snip)}${note}</div>`;
    }).join('');
}

function render() {
    const box = $('#ddk_diag');
    if (!box.length) return;
    const html = [];
    const c = ctx();
    if (c.mainApi !== 'openai') { box.html('<div class="ddk-empty">Chat Completion 연결에서만 진단해요.</div>'); return; }

    // 방금 턴 판정
    { const lv = [...S.mains].reverse().find(x => x.chatId === c.chatId && x.verdict); if (lv) { const vd = VERDICT[lv.verdict]; html.push(`<div class="ddk-h">방금 턴</div><div class="ddk-item ${vd[1]}"><div class="ddk-item-h"><span class="ddk-tag ${vd[1] === 'warn' ? '' : vd[1]}">캐시 ${vd[0]}</span><b>${esc(vd[2])}</b></div><p class="ddk-hint">실제로 캐시된 비율 ${pct(lv.usage.cached / lv.usage.prompt)}${lv.expectShare != null ? ` · 프롬프트로 보면 맞았어야 할 비율 ${pct(lv.expectShare)}` : ''}${lv.lostUsd ? ` · 안 맞아서 더 낸 값 ${money(lv.lostUsd)}` : ''}${lv.prevDone && lv.t > lv.prevDone ? (g => ` · 지난 답이 끝나고 ${g >= 60 ? Math.floor(g / 60) + '분 ' : ''}${g % 60}초 뒤에 보냄`)(Math.round((lv.t - lv.prevDone) / 1000)) : ''}${lv.verdict === 'prompt' && lv.breakLabel ? `<br>바뀐 곳: ${esc(lv.breakLabel)}` : ''}</p></div>`); } }
    // 실제 적중률
    const used = S.mains.filter(r => r.usage && r.usage.prompt);
    if (used.length) {
        const last = used[used.length - 1];
        const sumP = used.reduce((a, r) => a + r.usage.prompt, 0), sumC = used.reduce((a, r) => a + (r.usage.cached || 0), 0);
        const known = used.some(r => r.usage.cached != null);
        html.push('<div class="ddk-h">실제 캐시 적중</div>');
        html.push(known ? `<div class="ddk-meter"><i style="width:${(last.usage.cached || 0) / last.usage.prompt * 100}%"></i></div><p class="ddk-hint">마지막 답은 입력 ${num(last.usage.prompt)}토큰 중 <b>${num(last.usage.cached || 0)}토큰(${pct((last.usage.cached || 0) / last.usage.prompt)})</b>이 캐시였어요. 최근 ${used.length}번 평균 ${pct(sumC / Math.max(1, sumP))}${last.usage.think ? ` · 생각 ${num(last.usage.think)}토큰` : ''}${last.usage.out != null ? ` · 답 ${num(Math.max(0, last.usage.out - (last.usage.think || 0)))}토큰` : ''}${last.usage.tier ? ` · 티어 ${esc(last.usage.tier)}` : ''}${(() => { const rs = S.mains.filter(x => x.chatId === last.chatId && x.region).slice(-6).map(x => x.region); return rs.length ? ` · 중계가 내보낸 지역 ${esc(rs.join(' → '))}` : ''; })()}</p>${last.tierMiss ? '<div class="ddk-item bad"><div class="ddk-item-h"><span class="ddk-tag bad">Flex 안 먹음</span><b>Flex 로 보냈는데 다른 티어로 나갔어요</b></div><p class="ddk-hint">반값이 아닐 수 있어요. 중계를 최신으로 다시 배포했는지, 이 모델이 Flex 를 받는지 봐 주세요.</p></div>' : ''}${last.usage.think && last.usage.out && last.usage.think > (last.usage.out - last.usage.think) * 2 ? '<p class="ddk-hint ddk-warn">생각에 쓴 토큰이 답의 두 배가 넘어요. 추론 강도를 내리면 출력 값이 많이 줄어요.</p>' : ''}` : `<p class="ddk-hint">입력 ${num(last.usage.prompt)}토큰. 이 연결은 캐시된 토큰 수를 알려 주지 않아요. 아래 "예상"으로 봐 주세요.</p>`);
    }

    // 턴 사이 견주기
    html.push('<div class="ddk-h">지난 답과 견주기</div>');
    if (S.diff) {
        const d = S.diff;
        const cls = d.ratio >= 0.9 ? 'ddk-ok' : d.ratio >= 0.6 ? 'ddk-warn' : 'ddk-bad';
        html.push(`${mapBar(d)}<p class="ddk-hint">지난번에 보낸 것 중 <b class="${cls}">${pct(d.ratio)}</b>가 이번에도 앞부분 그대로였어요. 그만큼이 캐시될 수 있는 최대치예요.</p>`);
        if (d.breakLabel !== '끝까지 같음') {
            const where = d.breakInj ? '<span class="ddk-tag ok">대화 끝 쪽</span>' : d.breakBeforeHistory ? '<span class="ddk-tag bad">대화 기록보다 앞</span>' : d.tailBreak ? '<span class="ddk-tag ok">대화 맨 끝</span>' : '<span class="ddk-tag">대화 기록 가운데</span>';
            const extra = d.breakInj ? `<p class="ddk-hint">대화 끝 쪽에 끼어 들어가는 주입(${esc(d.breakInj.keys.map(extName).join(' + '))})이 턴마다 뒤로 옮겨 가요. 그래서 지난번에 그 뒤에 있던 항목 ${d.breakInj.depth}개(마지막 답 · 내 입력 · 대화 뒤에 붙는 프리셋 항목)는 이번에 다시 계산돼요. 확장의 주입 깊이가 이미 1이면 <b>더 줄일 수 없는 몫</b>이에요 — 답이 길수록, 대화 뒤에 붙는 프리셋 항목이 클수록 이 몫이 커져요.</p>` : (d.breakInHistory && !d.tailBreak ? '<p class="ddk-hint ddk-warn">옛 메시지가 바뀌었어요. 메시지를 고쳤거나, 메시지가 숨겨졌거나(요약 확장의 자동 숨김), 정규식 · 번역이 옛 메시지를 다시 손댄 경우예요.</p>' : '');
            html.push(`<div class="ddk-item ${d.breakInj || d.tailBreak ? 'ok' : d.breakBeforeHistory ? 'bad' : 'warn'}"><div class="ddk-item-h">${where}<b>처음 달라진 곳</b><small>${esc(d.breakLabel)}</small></div>${d.inside ? snipHtml(d.inside) : ''}${extra}</div>`);
        }
        if (d.slide) html.push(`<div class="ddk-item bad"><div class="ddk-item-h"><span class="ddk-tag bad">컨텍스트 꽉 참</span><b>맨 앞 메시지가 ${d.slide}개 잘려 나갔어요</b></div><p class="ddk-hint">컨텍스트 크기에 닿아서, 턴마다 가장 오래된 메시지가 빠져요. 그러면 대화 기록 전체가 한 칸씩 당겨져서 매번 다시 계산돼요. 옛 메시지를 한꺼번에 숨기거나(아래 「고칠 것」), 요약 확장으로 옛 대화를 줄이면 풀려요.</p></div>`);
        if (d.wi && (d.wi.on.length || d.wi.off.length)) html.push(`<div class="ddk-item warn"><div class="ddk-item-h"><span class="ddk-tag">로어북</span><b>키워드 로어북이 켜졌다 꺼졌어요</b></div><p class="ddk-hint">${d.wi.on.length ? `이번에 켜짐: ${d.wi.on.map(e => esc(e.name)).join(', ')}` : ''}${d.wi.on.length && d.wi.off.length ? ' · ' : ''}${d.wi.off.length ? `이번에 꺼짐: ${d.wi.off.map(e => esc(e.name)).join(', ')}` : ''}</p><p class="ddk-hint">이 항목들은 캐릭터 설명 · 예시 대화 앞뒤(대화 기록보다 앞)에 들어가서, 켜지고 꺼질 때마다 그 뒤가 전부 다시 계산돼요. 로어북에서 이 항목의 위치를 「@D(깊이 지정)」로 바꾸면 대화 속으로 들어가서 앞이 안 흔들려요. 늘 켜 둘 항목(파란 불)은 그대로 둬도 돼요.</p></div>`);
        if (d.unknownTags) html.push('<p class="ddk-hint ddk-warn">프리셋의 「Squash system messages」가 켜져 있어서 어느 항목인지 이름을 못 붙였어요. 내용으로 찾아 주세요.</p>');
        html.push('<div class="ddk-h">매 턴 달라진 것</div>', changedHtml(d.changed, d.total));
    } else html.push('<div class="ddk-empty">같은 대화에서 답을 두 번 받으면 여기에 나와요.<br>지금 바로 보려면 「지금 살펴보기」를 눌러요.</div>');

    // 살펴보기
    if (S.instant) {
        const m = S.instant.cmp;
        html.push(`<div class="ddk-h">지금 살펴본 것 <small>보내지 않고 두 번 조립 · ${tok(S.instant.snap.chars)} · 메시지 ${S.instant.snap.ser.length}개</small></div>`);
        html.push(m.changed.length ? `<p class="ddk-hint ddk-warn">아무것도 안 했는데 조립할 때마다 달라지는 값이 ${m.changed.length}곳 있어요. (랜덤 · 시각 매크로)</p>${changedHtml(m.changed, m.total)}` : '<div class="ddk-item ok">두 번 조립해도 글자 하나 안 달라요. 랜덤 · 시각 매크로는 없어요.</div>');
    }
    const preset = scanPreset();
    try {
        const f = c.getCharacterCardFields?.() || {};
        const hits = [['캐릭터 설명', f.description], ['캐릭터 성격', f.personality], ['시나리오', f.scenario], ['페르소나', f.persona], ['예시 대화', f.mesExamples]].map(([n, t]) => { const m = String(t || '').match(VOLATILE_MACRO) || []; VOLATILE_MACRO.lastIndex = 0; return [n, [...new Set(m.map(x => x.replace(/\s+/g, '')))]]; }).filter(([, m]) => m.length);
        if (hits.length) html.push('<div class="ddk-h">카드 속 바뀌는 매크로</div>', hits.map(([n, m]) => `<div class="ddk-item bad"><div class="ddk-item-h"><span class="ddk-tag bad">대화 기록보다 앞</span><b>${esc(n)}</b><small>${m.map(esc).join(' ')}</small></div><p class="ddk-hint">카드 글에 부를 때마다 바뀌는 매크로가 있어요. 프리셋 항목이 아니라서 딸깍이 옮길 수 없어요. 카드에서 그 줄을 지우거나 작가 노트(채팅 내)로 옮겨 주세요.</p></div>`).join(''));
    } catch { /* 카드를 못 읽으면 건너뛴다 */ }
    if (preset.volatile.length) html.push('<div class="ddk-h">프리셋 속 바뀌는 매크로</div>', preset.volatile.map(v => `<div class="ddk-item ${v.before ? 'bad' : ''}"><div class="ddk-item-h">${v.before ? '<span class="ddk-tag bad">대화 기록보다 앞</span>' : '<span class="ddk-tag ok">대화 기록 뒤</span>'}<b>${esc(v.name)}</b><small>${v.macros.map(esc).join(' ')}</small></div></div>`).join(''));

    // 주입 목록
    const ep = Object.entries(c.extensionPrompts || {}).filter(([, v]) => String(v?.value || '').trim());
    if (ep.length) html.push('<div class="ddk-h">확장 · 기능이 프롬프트에 넣는 것</div>', ep.map(([k, v]) => `<div class="ddk-item"><div class="ddk-item-h"><span class="ddk-tag">${Number(v.position) === 1 ? `대화 속 깊이 ${v.depth ?? 0}` : Number(v.position) === 2 ? '메인 프롬프트 앞' : Number(v.position) === 0 ? '메인 프롬프트 뒤' : '안 넣음'}</span><b>${esc(extName(k))}</b><small>${tok(String(v.value).length)}${k in settings().relocate ? ' · 보낼 때 대화 끝 쪽으로 옮기는 중' : ''}</small></div></div>`).join(''));

    // 딴 요청
    if (S.aux.length) {
        const by = new Map();
        for (const r of S.aux) { const g = by.get(r.origin) || { n: 0, chars: 0, shared: 0, models: new Set() }; g.n++; g.chars += r.chars; g.shared += (r.shared || 0); if (r.model) g.models.add(r.model); by.set(r.origin, g); }
        html.push('<div class="ddk-h">본 답변 말고 따로 나간 요청</div>', [...by].map(([o, g]) => `<div class="ddk-item"><div class="ddk-item-h"><b>${esc(o)}</b><small>${g.n}번 · 평균 ${tok(g.chars / g.n)}${g.models.size ? ` · ${esc([...g.models].join(', '))}` : ''}</small></div><p class="ddk-hint">${g.shared / g.n > 0.5 ? `본 답변과 앞부분이 ${pct(g.shared / g.n)} 겹쳐서 캐시를 같이 써요.` : '본 답변과 앞부분이 달라서 캐시를 따로 써요.'}${S.mains.length && g.models.has(S.mains[S.mains.length - 1].model) && g.shared / g.n <= 0.5 ? ' <b class="ddk-warn">본 답변과 같은 모델로 나가고 있어요.</b> 번역 · 요약 · 삽화 지시는 그 확장 설정에서 싼 모델로 바꿔도 돼요.' : ''}</p></div>`).join(''));
    }

    // 고칠 것
    const fixes = collectFixes();
    html.push('<div class="ddk-h">고칠 것</div>');
    if (fixes.length) {
        html.push(`<div id="ddk_fixes">${fixes.map(f => fixRow(f)).join('')}</div>`);
        html.push('<div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_apply">고른 것 적용</div></div>');
    } else html.push('<div class="ddk-item ok">지금 고칠 것은 없어요.</div>');
    box.html(html.join(''));
}

function panelHtml() {
    return `
<div id="ddk_panel" class="ddk is-open" data-paper="dark">
  <div class="ddk-head" id="ddk_head"><i class="ddk-mark"></i><span class="ddk-brand"><small>DDALKKAK</small><span>딸깍 <em class="ddk-ver">v${VERSION}</em></span></span><span class="ddk-head-state" id="ddk_head_state"></span><i class="ddk-chev"></i></div>
  <div class="ddk-body">
    <div class="ddk-tabs"><div role="button" tabindex="0" class="ddk-tab on" data-tab="home">한 번에</div><div role="button" tabindex="0" class="ddk-tab" data-tab="conn">연결 · 비용</div><div role="button" tabindex="0" class="ddk-tab" data-tab="diag">캐시 진단</div></div>

    <div class="ddk-pane on" data-pane="home">
      <div class="ddk-stats" id="ddk_stats"></div>
      <div class="ddk-toggle" style="margin:0 0 12px !important"><div><strong>자동 정리</strong><small id="ddk_auto_note"></small></div><div role="button" tabindex="0" class="ddk-switch" id="ddk_auto" aria-label="자동 정리"></div></div>
      <div class="ddk-seg ddk-seg3" id="ddk_preset">${Object.entries(PRESETS).map(([v, [n]]) => `<div role="button" tabindex="0" data-v="${v}">${n}</div>`).join('')}</div>
      <p class="ddk-lead" id="ddk_preset_note" style="margin:6px 0 10px !important"></p>
      <div role="button" tabindex="0" class="ddk-btn primary" id="ddk_all">한 번에 맞추기</div>
      <p class="ddk-lead"><span id="ddk_all_lead">추론 강도 · 캐시를 깨는 것을 한꺼번에 살펴요.</span> 누르면 먼저 <b>무엇이 문제이고 무엇을 바꿀지</b> 보여 주고, 고른 것만 바꿔요.</p>
      <div class="ddk-out" id="ddk_all_out"></div>
      <div id="ddk_plan"></div>
      <div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn text ddk-hide" id="ddk_undo">바꾼 것 되돌리기</div></div>
      <div class="ddk-h" style="margin-top:18px !important">아낀 값</div>
      <div id="ddk_savings"></div>
      <div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn text" id="ddk_ledger_reset">아낀 값 기록 지우기</div></div>
    </div>

    <div class="ddk-pane" data-pane="conn">
      <div class="ddk-h">지금 연결</div>
      <div id="ddk_conn_now"></div>
      <p class="ddk-lead">실리태번은 <b>한 번에 한 곳으로만</b> 보내요. 위에 적힌 곳이 지금 쓰는 연결이에요. 이미 연결해 뒀으면 그대로 두면 되고, 아래에서 다른 곳을 고르면 그쪽으로 <b>바뀌어요</b>(둘을 같이 쓰는 게 아니에요). 왔다 갔다 하려면 API 탭 맨 위 「연결 프로필」로 각각 저장해 둬요.</p>
      <div class="ddk-seg ddk-seg3" id="ddk_switch" style="margin:10px 0 0 !important"><div role="button" tabindex="0" id="ddk_sw_keep" data-v="keep">실리 그대로</div><div role="button" tabindex="0" id="ddk_sw_relay" data-v="relay">중계로</div><div role="button" tabindex="0" id="ddk_sw_or" data-v="or">오픈라우터로</div></div>

      <div id="ddk_keep_form">
        <p class="ddk-lead">API 탭에서 이미 연결해 뒀으면 <b>여기서 더 할 것 없어요.</b> 딸깍은 그 연결을 건드리지 않고 그대로 붙어서, 「한 번에」 맞추기와 캐시 진단을 해요. 추론 강도는 아래에서 바꾸면 실리태번 설정에 그대로 들어가요.</p>
        <p class="ddk-hint" id="ddk_keep_note"></p>
      </div>

      <div id="ddk_conn_form" class="ddk-hide">
        <p class="ddk-lead">버텍스 키를 중계에 넣어서 쓰는 길이에요. 버텍스 크레딧을 쓸 수 있어요. 제미나이 4 계열은 Flex 가 없어요.</p>
        <div class="ddk-field"><span>주소</span><input id="ddk_url" class="ddk-in" placeholder="https://내-중계.vercel.app" autocomplete="off" spellcheck="false"></div>
        <div class="ddk-field"><span>암호</span><input id="ddk_key" class="ddk-in" type="password" placeholder="RELAY_KEY 로 정한 값" autocomplete="off"></div>
        <div class="ddk-field"><span>모델</span><input id="ddk_model" class="ddk-in" placeholder="예: gemini-4-carbon" autocomplete="off" spellcheck="false"></div>
        <div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_connect">이 중계로 연결</div><div role="button" tabindex="0" class="ddk-btn" id="ddk_keygen">암호 만들기</div></div>
        <div class="ddk-out" id="ddk_relay_out"></div>
        <p class="ddk-lead">중계가 아직 없으면 먼저 만들어요. 「암호 만들기」로 암호를 만들어 복사해 두고, 배포 화면의 RELAY_KEY 칸에 붙여 넣어요. 배포가 끝나면 나온 주소를 위에 넣어요.</p>
        <p class="ddk-lead"><b>429 가 잦으면</b> 중계 환경 변수에 다른 프로젝트의 키를 API_2 · API_3 … 로 더 넣어요. 중계가 알아서 돌려 써요.</p>
        <div class="ddk-btns"><a class="ddk-btn" href="${DEPLOY.vercel}" target="_blank" rel="noopener noreferrer">Vercel 에 만들기</a><a class="ddk-btn" href="${DEPLOY.cloudflare}" target="_blank" rel="noopener noreferrer">Cloudflare 에 만들기</a><div role="button" tabindex="0" class="ddk-btn" id="ddk_supa">Supabase 에 만들기</div></div>
        <div class="ddk-out" id="ddk_supa_out"></div>
      </div>

      <div id="ddk_or_form" class="ddk-hide">
        <p class="ddk-lead">제미나이 4 의 Flex(반값)가 되는 길이에요. 오픈라우터가 Flex 를 AI 스튜디오 쪽으로 보내 줘요. 키만 넣으면 주소 · 모델 · Flex · 추론 low · 후처리를 맞추고 접속해요. <b>버텍스 크레딧은 못 쓰고</b>, 오픈라우터에 따로 충전해야 해요.</p>
        <div class="ddk-field"><span>키</span><input id="ddk_or_key" class="ddk-in" type="password" placeholder="sk-or-v1-…" autocomplete="off"></div>
        <div class="ddk-field"><span>모델</span><input id="ddk_or_model" class="ddk-in" placeholder="google/gemini-4-carbon" autocomplete="off" spellcheck="false"></div>
        <div class="ddk-btns"><div role="button" tabindex="0" class="ddk-btn rose" id="ddk_or_connect">오픈라우터로 연결</div><a class="ddk-btn" href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">키 만들기</a></div>
        <div class="ddk-out" id="ddk_or_out"></div>
      </div>

      <div class="ddk-h">비용</div>
      <p class="ddk-lead" id="ddk_noflex_note" style="margin-top:0 !important"></p>
      <div class="ddk-btns" style="margin:0 0 8px !important"><div role="button" tabindex="0" class="ddk-btn rose ddk-hide" id="ddk_flex_off">남아 있는 Flex 줄 빼기</div></div>
      <div class="ddk-toggle" id="ddk_flex_card"><div><strong>Flex</strong><small id="ddk_flex_note"></small></div><div role="button" tabindex="0" class="ddk-switch" id="ddk_flex" aria-label="Flex"></div></div>
      <div class="ddk-toggle" style="margin-top:8px !important"><div><strong>입력창 위 한 줄 바</strong><small>Flex · 추론 강도를 바로 바꾸고, 방금 턴의 토큰과 지난 시간을 보여 줘요.</small></div><div role="button" tabindex="0" class="ddk-switch" id="ddk_bar_on" role="switch" aria-label="한 줄 바"></div></div>
      <div class="ddk-h">화면</div>
      <div class="ddk-seg ddk-seg3" id="ddk_paper"><div role="button" tabindex="0" data-v="auto">테마 따라</div><div role="button" tabindex="0" data-v="light">밝게</div><div role="button" tabindex="0" data-v="dark">어둡게</div></div>
      <p class="ddk-lead" style="margin:6px 0 0 !important">「테마 따라」는 실리태번 테마가 밝으면 밝게, 어두우면 어둡게 그려요.</p>
      <div class="ddk-h">값 <small>달러 · 100만 토큰당</small></div>
      <p class="ddk-lead" id="ddk_price_note" style="margin-top:0 !important"></p>
      <div class="ddk-field"><span>입력</span><input id="ddk_price_in" class="ddk-in ddk-price" data-k="in" inputmode="decimal" autocomplete="off"></div>
      <div class="ddk-field"><span>캐시 입력</span><input id="ddk_price_cached" class="ddk-in ddk-price" data-k="cached" inputmode="decimal" autocomplete="off"></div>
      <div class="ddk-field"><span>출력</span><input id="ddk_price_out" class="ddk-in ddk-price" data-k="out" inputmode="decimal" autocomplete="off"></div>
      <div class="ddk-field"><span>환율</span><input id="ddk_price_rate" class="ddk-in ddk-price" data-k="rate" inputmode="decimal" placeholder="1달러에 몇 원 (적으면 원으로 보여요)" autocomplete="off"></div>
      <p class="ddk-lead">정가(Flex 아님) 값을 적어요. Flex 로 나간 요청은 절반으로 셈해요.</p>
      <div class="ddk-h">추론 강도</div>
      <div class="ddk-seg" id="ddk_effort">${EFFORTS.map(([v, n]) => `<div role="button" tabindex="0" data-v="${v}">${n}</div>`).join('')}</div>
      <p class="ddk-lead">생각한 양도 출력 토큰으로 값이 매겨져요. low 를 권하고, 답이 얕으면 올려요. Custom 연결에서는 실리태번이 이 값을 안 보내는 모델이 많아서 추가 본문에 직접 적어요.</p>
    </div>

    <div class="ddk-pane" data-pane="diag">
      <p class="ddk-lead" style="margin-top:0 !important">캐시는 지난번과 앞부분이 글자 하나까지 같을 때 그 부분만 싸게 쳐 줘요. 실리태번이 보내는 요청을 전부 읽어서 어디서부터 달라지는지 찾아요. 번역 · 요약 · 삽화 확장이 따로 보내는 것도 같이 봐요.</p>
      <div class="ddk-btns" style="margin-bottom:14px !important"><div role="button" tabindex="0" class="ddk-btn" id="ddk_scan">지금 살펴보기</div></div>
      <div id="ddk_diag"></div>
      <div class="ddk-toggle" style="margin-top:14px !important"><div><strong>옮긴 주입을 사용자 말로 보내기</strong><small>대화 가운데의 system 글을 맨 앞으로 끌어올려 합치는 연결(구글 직결 · 일부 프록시)에서는 켜야 앞이 안 바뀌어요. 딸깍 중계는 꺼 둬도 돼요.</small></div><div role="button" tabindex="0" class="ddk-switch" id="ddk_role_user" role="switch" aria-label="사용자 말로"></div></div>
    </div>
  </div>
</div>`;
}

function bindUi() {
    const $d = $(document);
    $d.on('keydown', '.ddk [role="button"], .ddk-bar [role="button"]', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); } });
    $d.on('click', '#ddk_head', () => $('#ddk_panel').toggleClass('is-open'));
    $d.on('click', '.ddk-tab', function () { const t = this.dataset.tab; $('.ddk-tab').each((_, el) => $(el).toggleClass('on', el.dataset.tab === t)); $('.ddk-pane').each((_, el) => $(el).toggleClass('on', el.dataset.pane === t)); if (t === 'diag') render(); });
    $d.on('click', '#ddk_all', () => oneClick());
    $d.on('click', '#ddk_connect', () => connectRelay());
    $d.on('click', '#ddk_plan_apply', () => applyPlan());
    $d.on('click', '#ddk_plan_cancel', () => { $('#ddk_plan').empty(); $('#ddk_all_out').html('아무것도 안 바꿨어요.'); });
    $d.on('click', '#ddk_supa', () => supabaseGuide());
    $d.on('input change', '#custom_model_id, #model_custom_select', () => setTimeout(refreshQuick, 200));
    $d.on('click', '#ddk_preset [role="button"]', function () { settings().preset = this.dataset.v; save(); refreshQuick(); if ($('#ddk_plan').children().length) $('#ddk_plan .ddk-fix').each((_, el) => { const f = collectPlan().find(x => x.id === el.dataset.fix); if (f) { const on = preChecked(f); $(el).toggleClass('on', on).attr('aria-checked', String(on)); } }); });
    $d.on('click', '#ddk_keygen', async () => { const a = new Uint8Array(18); crypto.getRandomValues(a); const key = btoa(String.fromCharCode(...a)).replace(/[+/=]/g, c => ({ '+': 'x', '/': 'k', '=': '' }[c])); $('#ddk_key').attr('type', 'text').val(key); let ok = false; try { await navigator.clipboard.writeText(key); ok = true; } catch { /* 복사가 막힌 브라우저 */ } $('#ddk_relay_out').html(`<b class="ddk-ok">암호를 만들었어요.</b> ${ok ? '복사도 해 뒀어요.' : '암호 칸의 글자를 복사해 주세요.'} 배포 화면의 <b>RELAY_KEY</b> 칸에 붙여 넣고, 배포가 끝나면 주소를 넣고 「이 중계로 연결」을 눌러요.`); });
    $d.on('click', '#ddk_auto', () => { const st = settings(); st.auto = !st.auto; AUTO.last = null; save(); refreshQuick(); toastr.info(st.auto ? '자동 정리를 켰어요. 다음에 보낼 때부터 바뀌는 줄을 뒤로 빼요.' : '자동 정리를 껐어요. 원래 프롬프트 그대로 나가요.', '딸깍'); });
    $d.on('click', '#ddk_paper [role="button"]', function () { settings().paper = this.dataset.v; save(); refreshQuick(); refreshBar(true); });
    $d.on('click', '#ddk_bar_on', () => { const st = settings(); st.bar = st.bar === false; save(); refreshQuick(); });
    $d.on('click', '#ddk_role_user', () => { const st = settings(); st.relocRole = relocAsUser() ? 'system' : 'user'; save(); refreshQuick(); });
    $d.on('input', '.ddk-price', function () { const st = settings(); st.price[this.dataset.k] = this.value; save(); refreshBar(true); $('#ddk_savings').html(savingsHtml()); });
    $d.on('click', '#ddk_usage_on', () => { bodySet('stream_options', { include_usage: true }); S.blind = null; refreshQuick(); toastr.info('추가 본문에 stream_options 줄을 넣었어요. 다음 답부터 세어 봐요. 400 이 뜨면 그 줄만 지우면 돼요.', '딸깍', { timeOut: 9000 }); });
    $d.on('click', '#ddk_ledger_reset', () => { const st = settings(); st.ledger = null; for (const k of Object.keys(SESSION)) SESSION[k] = 0; save(); refreshQuick(); });
    $d.on('click', '#ddk_bar [data-act="why"]', () => { const ext = document.querySelector('#extensions-settings-button .drawer-toggle'); if (ext && !$('#rm_extensions_block').is(':visible')) ext.click(); if (!$('#ddk_settings .inline-drawer-content').is(':visible')) $('#ddk_settings .inline-drawer-toggle').trigger('click'); $('#ddk_panel').addClass('is-open'); const lastV = [...S.mains].reverse().find(x => x.verdict && x.chatId === ctx().chatId); if (lastV?.verdict === 'prompt') { $('.ddk-tab[data-tab="home"]').trigger('click'); oneClick(); } else $('.ddk-tab[data-tab="diag"]').trigger('click'); document.getElementById('ddk_panel')?.scrollIntoView({ block: 'start' }); });
    $d.on('click', '#ddk_bar [data-act="flexoff"], #ddk_flex_off', () => { setFlex(false); refreshQuick(); toastr.info('Flex 줄을 뺐어요.', '딸깍'); });
    $d.on('click', '#ddk_or_connect', () => connectOpenRouter());
    $d.on('click', '#ddk_bar [data-act="flex"]', () => { if (!isCustom()) return; setFlex(!flexOn()); refreshQuick(); });
    $d.on('click', '#ddk_bar [data-act="effort"]', () => { const order = ['low', 'medium', 'high']; const now = effortNow(); setEffort(order[(order.indexOf(now) + 1) % order.length]); refreshQuick(); });
    $d.on('click', '#ddk_switch [role="button"]', function () { const v = this.dataset.v; formOpen = v === 'keep' || formOpen === v ? null : v; refreshConn(); });
    $d.on('click', '#ddk_reconnect', () => { $('#api_button_openai').trigger('click'); setTimeout(refreshQuick, 2500); });
    $d.on('click', '#ddk_scan', async function () { $(this).addClass('busy'); $('#ddk_diag').html('<div class="ddk-empty">살펴보는 중…</div>'); await scanNow(); $(this).removeClass('busy'); render(); refreshQuick(); });
    $d.on('click', '#ddk_flex', function () { if ($(this).hasClass('is-off')) return; setFlex(!flexOn()); refreshQuick(); });
    $d.on('click', '#ddk_effort [role="button"]', function () { setEffort(this.dataset.v); refreshQuick(); });
    $d.on('click', '.ddk-fix', function () {
        const on = !$(this).hasClass('on'); $(this).toggleClass('on', on).attr('aria-checked', String(on));
        // 같은 항목을 고치는 길(통째로 내리기 · 줄만 떼기 · pick 으로 바꾸기)은 하나만
        const m = /^(move|cut|pick):(.+)$/.exec(this.dataset.fix || '');
        if (on && m) $(this).parent().find('.ddk-fix').each((_, el) => { const k = /^(move|cut|pick):(.+)$/.exec(el.dataset.fix || ''); if (el !== this && k && k[2] === m[2]) $(el).removeClass('on').attr('aria-checked', 'false'); });
    });
    $d.on('click', '#ddk_apply', () => {
        const picked = new Set($('#ddk_fixes .ddk-fix.on').map((_, el) => el.dataset.fix).get());
        const done = applyFixes(collectFixes().filter(f => picked.has(f.id)));
        toastr[done.length ? 'success' : 'info'](done.length ? done.join('\n') : '고른 것이 없어요.', '딸깍');
        render(); refreshQuick();
    });
    $d.on('click', '#ddk_undo', () => { if (undoFixes()) { $('#ddk_all_out').html('바꾼 것을 되돌렸어요.'); render(); refreshQuick(); } });
}

// 다른 확장들이 다 넣은 뒤(loading_order 맨 끝)에 돌아, 옮기기로 한 주입의 자리만 바꾼다
const RELOC_ORIG = new Map();
// 대화 가운데의 system 글을 맨 앞으로 끌어올려 합치는 연결(구글 직결 등)에서는 옮긴 글을 사용자 말로 보내야 앞이 안 바뀐다
function relocAsUser() { const v = settings().relocRole; return v === 'user' ? true : v === 'system' ? false : (!isCustom() || (viaOpenRouter() && /gemini/i.test(modelNow()))); }
function restoreRelocated(k) { const o = RELOC_ORIG.get(k), p = (ctx().extensionPrompts || {})[k]; if (o && p) { p.position = o.position; p.depth = o.depth; p.role = o.role; } RELOC_ORIG.delete(k); }
globalThis.ddkRelocate = function () {
    try {
        const map = settings().relocate || {};
        const ep = ctx().extensionPrompts || {};
        for (const [k, depth] of Object.entries(map)) {
            const p = ep[k];
            if (!p || !String(p.value || '').trim()) continue;
            if (Number(p.position) !== 1) { if (!RELOC_ORIG.has(k)) RELOC_ORIG.set(k, { position: p.position, depth: p.depth, role: p.role }); p.position = 1; p.depth = Number(depth) || 1; }
            if (RELOC_ORIG.has(k)) p.role = relocAsUser() ? 1 : RELOC_ORIG.get(k).role;
        }
    } catch (e) { console.debug('[딸깍] 주입 자리 옮기기 실패', e); }
};

jQuery(async () => {
    hookFetch();
    $('#ddk_settings, #ddk_panel').remove();   // 두 번 불려도 패널이 겹쳐 붙지 않게
    // 다른 확장들과 같은 틀(접는 서랍)에 담는다 — 확장 목록을 따로 정리해 보여 주는 확장이 딸깍을 한 칸으로 알아보게
    $('#extensions_settings2').append(`<div id="ddk_settings" class="extension_container"><div class="inline-drawer"><div class="inline-drawer-toggle inline-drawer-header"><b>딸깍</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div></div><div class="inline-drawer-content">${panelHtml()}</div></div></div>`);
    bindUi();
    const c = ctx();
    const ev = c.eventTypes || c.event_types;
    c.eventSource.on(ev.GENERATION_STARTED, (type, _opts, dryRun) => { if (!dryRun) S.started = { type: type || 'normal', t: Date.now() }; });
    c.eventSource.on(ev.CHAT_COMPLETION_PROMPT_READY, (data) => {
        try {
            if (!Array.isArray(data?.chat)) return;
            let tags = tagChat(data.chat);
            if (settings().auto) { try { tags = autoTidy(data.chat, tags); } catch (e) { console.warn('[딸깍] 자동 정리 실패 — 이번 요청은 원래대로 보내요', e); } }
            if (settings().diet) stripJunk(data.chat, tags);
            if (data.dryRun) { if (S.dryWant) S.dry.push(snapshot(data.chat, tags)); return; }
            const st = S.started && Date.now() - S.started.t < 120000 ? S.started : null;
            S.started = null;
            S.expect = st ? { type: st.type, tags, t: Date.now() } : null;
        } catch (e) { console.debug('[딸깍] 프롬프트를 읽지 못했어요', e); }
    });
    if (ev.WORLD_INFO_ACTIVATED) c.eventSource.on(ev.WORLD_INFO_ACTIVATED, (list) => { try { S.wiNow = (Array.isArray(list) ? list : []).map(e => ({ uid: e.uid, world: e.world || '', name: e.comment || (Array.isArray(e.key) ? e.key[0] : '') || `#${e.uid}`, position: Number(e.position), constant: !!e.constant })); } catch { S.wiNow = []; } });
    c.eventSource.on(ev.CHAT_CHANGED, () => { S.diff = null; S.instant = null; S.lastDone = 0; S.tierWarned = false; queueRender(); });
    c.eventSource.on(ev.SETTINGS_UPDATED, () => refreshQuick());
    for (const name of ['ONLINE_STATUS_CHANGED', 'CONNECTION_PROFILE_LOADED', 'MAIN_API_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED']) if (ev[name]) c.eventSource.on(ev[name], () => setTimeout(refreshQuick, 300));
    setTimeout(() => { refreshQuick(); render(); }, 800);
    setInterval(() => { if (!document.hidden && S.lastDone) refreshBar(); }, 1000);
});
