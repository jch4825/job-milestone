/**
 * 학습 기록(profile.log) → 선생님 보고서·CSV 에 쓸 줄 (DOM 없음: node 로도 확인할 수 있음)
 *  - 기록마다 run = 그 이야기를 몇 번째 하는 중인지(store.startRun). 2026-12-24 전의 기록에는 없어서 빈칸으로 둡니다.
 *  - 화면(표)은 js/screens/teacher.js, 기록을 남기는 곳은 js/core/runner.js 의 rec()
 */

import { SKILLS } from '../data/skills.js';
import { EPISODES, ENDING, getEpisode } from '../data/episodes/index.js';
import { TASKS, BLOCKS } from '../data/work/tasks.js';

const two = (n) => String(n).padStart(2, '0');
const num = (v) => (Number.isFinite(v) ? v : null);
const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);

/** 기록의 시각(이 컴퓨터 시각). sec: 초까지 */
export function fmtDate(t, { sec = false } = {}) {
  if (!t) return '-';
  const d = new Date(t);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}${sec ? `:${two(d.getSeconds())}` : ''}`;
}
const dayOf = (t) => fmtDate(t).slice(0, 10);

/** 걸린 시간: 12초 · 1분 5초 */
export function fmtSec(ms) {
  if (!Number.isFinite(ms)) return '';
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분${s % 60 ? ` ${s % 60}초` : ''}`;
}

export const stars = (n) => { const v = Math.max(0, Math.min(3, Math.round(n || 0))); return v ? '★'.repeat(v) + '☆'.repeat(3 - v) : ''; };

/** 이야기 이름. 매일 매일 카페 생활은 '1주 차 월요일' */
export function epName(id) {
  const e = id ? getEpisode(id) : null;
  return e ? (e.daily ? e.title : e.label) : (id || '');
}

const MINI_NAME = {
  handwash: '손 씻기', cups: '컵·빨대 채우기', order: '주문서 확인', closing: '퇴근 전 정리', memowrite: '나의 첫 메모', spill: '쏟은 음료 수습',
  catch: '받기', timing: '빵 진열하기', tables: '테이블 닦기', whack: '청소', snake: '쉬는 시간 게임',
};

const beatCache = new Map();
/** 그 이야기의 비트를 기록의 id 로 찾기(id 가 없는 비트는 '이야기@번째') */
function beatOf(l) {
  if (!l.ep) return null;
  if (!beatCache.has(l.ep)) {
    const e = getEpisode(l.ep);
    beatCache.set(l.ep, new Map((e?.script || []).map((b, i) => [b.id || `${l.ep}@${i}`, b])));
  }
  return beatCache.get(l.ep).get(l.id) || null;
}

/** 근무판 '직접 하기'로 한 미니게임이면 그 자석 */
function taskOf(l) {
  const m = l.type === 'mini' && l.ep && String(l.id).startsWith(`${l.ep}:`);
  return m ? TASKS[String(l.id).slice(l.ep.length + 1)] || null : null;
}

/** 장면 이름(짧게) */
export function sceneName(l) {
  const b = beatOf(l);
  if (l.type === 'mini') return `미니게임: ${taskOf(l)?.label || b?.title || MINI_NAME[l.name] || l.name}`;
  if (l.type === 'interview') return '면접 전체';
  if (l.type === 'board') return '근무판 짜기';
  if (l.type === 'shift') return '퇴근 정산';
  if (l.type === 'play') return '이야기 전체';
  if (l.type === 'breathe') return '이야기 속 숨 고르기';
  return b?.title || l.scene || l.to || l.q || l.id || '';
}

/** 다시 해 본 횟수(되감기). 정하지 않는 기록은 null */
function retries(l) {
  if (l.type === 'decide') return l.rewinds || 0;
  if (l.type === 'interview') return Math.max(0, (l.tries || 1) - 1);
  if (l.type === 'ask') return l.tries === undefined ? l.rewinds || 0 : null; // 점수제 면접 문항은 면접 전체로 셈
  if (l.type === 'mini') return l.quit ? null : Math.max(0, (l.attempts || 1) - 1);
  return null;
}
function levelOf(l) {
  if (l.type === 'interview') return l.pass ? Math.max(1, 4 - (l.tries || 1)) : 0;
  return l.level || 0;
}

const secText = (l) => fmtSec(num(l.ms) ?? NaN);
const nth = (l) => (l.run ? `${l.run}번째` : '');

/* ---------------- 판단 기록 ---------------- */
export function decisionRows(p) {
  return p.log.filter((l) => ['decide', 'ask', 'mini', 'interview'].includes(l.type)).map((l) => {
    const extra = [];
    if (l.type === 'mini') extra.push(l.quit ? '그만하기를 눌렀어요' : `실수 ${l.mistakes ?? 0}`);
    if (l.type === 'ask') extra.push(`대답: ${l.mode === 'chips' ? '골라서' : l.mode === 'type' ? '글자' : '말'}`);
    if (l.type === 'interview') extra.push(`알맞은 대답 ${l.ok}/${l.total} · ${l.pass ? '합격' : '탈락'}`);
    if (l.helps) extra.push(`도와주세요 ${l.helps}`);
    if (l.timeouts) extra.push(`시간 초과 ${l.timeouts}`);
    return {
      at: l.at, ep: epName(l.ep), run: nth(l), what: l.q || sceneName(l), skill: l.skill ? SKILLS[l.skill]?.name || '' : '',
      rewinds: retries(l), level: levelOf(l), time: secText(l), tried: (l.tried || []).join(' / '), extra: extra.join(' · '),
    };
  });
}

/* ---------------- 이야기마다: 몇 번 시작하고 마쳤나 ---------------- */
export function playRows(p) {
  return [...EPISODES, ENDING].map((e) => {
    const done = e.id === ENDING.id ? p.progress.ending : p.progress.done[e.id];
    const plays = p.log.filter((l) => l.type === 'play' && l.ep === e.id);
    const starts = Math.max(p.progress.runs?.[e.id]?.n || 0, done?.times || 0);
    const ms = plays.reduce((n, l) => n + (l.ms || 0), 0);
    return { ep: e.label, title: e.title, starts, done: done?.times || 0, time: plays.length ? fmtSec(ms) : '-', at: done?.at || 0 };
  }).filter((r) => r.starts);
}

/* ---------------- 처음과 최근 ---------------- */
/** 같은 장면을 다른 번째 플레이에서 다시 했을 때만. 한 번의 플레이 안에서는 처음 한 것만 봄(되감아 답을 안 뒤의 기록은 빼고) */
export function compareRows(p) {
  const by = new Map();
  for (const l of p.log) {
    if (!['decide', 'ask', 'interview', 'mini'].includes(l.type) || !levelOf(l) || retries(l) === null || !l.ep || String(l.ep).startsWith('daily:')) continue;
    const key = `${l.ep}|${l.type}|${l.id}`;
    if (!by.has(key)) by.set(key, new Map());
    const run = l.run || `d${dayOf(l.at)}`; // run 이 없는 옛 기록은 다른 날이면 다시 한 것으로 봄
    if (!by.get(key).has(run)) by.get(key).set(run, l);
  }
  const side = (l) => ({ rewinds: retries(l), level: levelOf(l), ms: num(l.ms), day: dayOf(l.at) });
  const rows = [];
  for (const runs of by.values()) {
    if (runs.size < 2) continue;
    const list = [...runs.values()].sort((a, b) => a.at - b.at);
    rows.push({ ep: epName(list[0].ep), what: sceneName(list[0]), times: list.length, first: side(list[0]), last: side(list[list.length - 1]) });
  }
  return rows;
}

export function compareSummary(rows) {
  const part = (k) => ({
    rewinds: avg(rows.map((r) => r[k].rewinds)),
    level: avg(rows.map((r) => r[k].level)),
    alone: rows.filter((r) => r[k].level === 3).length,
  });
  return { n: rows.length, first: part('first'), last: part('last') };
}

/* ---------------- 4막 근무(근무판) ---------------- */
export function shiftRows(p) {
  return p.log.filter((l) => l.type === 'shift').map((l) => ({
    at: l.at, ep: epName(l.ep), run: nth(l), plans: l.plans ?? null, helps: l.helps ?? null, planFails: l.planFails ?? null, issues: l.issues ?? null,
    plan: l.plan, handle: l.handle, mistakes: l.mistakes ?? null, hands: l.hands ?? null, smiles: l.smiles, guests: l.guests, waited: l.waited ?? null,
  }));
}

/** clean: 계획 사건 없이 끝낸 날(계획 별 3) · alone: 도움도 고치기도 없이 처음 짠 근무판으로 사건 없이 끝낸 날 */
export function shiftSummary(rows) {
  const known = rows.filter((r) => r.plans !== null);
  return {
    n: rows.length,
    clean: rows.filter((r) => r.plan === 3).length,
    known: known.length,
    alone: known.filter((r) => r.plans === 1 && !r.helps && !r.planFails).length,
  };
}

/* ---------------- 쉬기와 도움 요청 ---------------- */
export function supportRows(p) {
  const count = (list) => {
    const by = new Map();
    for (const l of list) { const k = epName(l.ep) || '이야기 모름'; by.set(k, (by.get(k) || 0) + (l.n || 1)); }
    return { n: list.reduce((a, l) => a + (l.n || 1), 0), where: [...by].map(([k, n]) => `${k} ${n}`).join(', ') };
  };
  const of = (type, ok = () => true) => p.log.filter((l) => l.type === type && ok(l));
  const boardHelps = of('board', (l) => l.helps).map((l) => ({ ep: l.ep, n: l.helps }));
  return [
    { name: '스스로 누른 숨 고르기', ...count(of('breathe-self')) },
    { name: '이야기 속 숨 고르기(끝까지 한 것)', ...count(of('breathe', (l) => l.done)) },
    { name: '도와주세요', ...count([...of('help'), ...boardHelps]) },
    { name: '스스로 되감기', ...count(of('rewind')) },
    { name: '시간 초과', ...count(of('fail', (l) => l.timeout)) },
  ];
}

/* ---------------- CSV: 기록 한 줄에 한 행 ---------------- */
const KIND = {
  decide: '판단', ask: '면접 대답', interview: '면접 결과', mini: '미니게임', choose: '자유 선택', fail: '아차', help: '도와주세요',
  board: '근무판', shift: '근무 정산', breathe: '숨 고르기(이야기)', 'breathe-self': '숨 고르기(스스로)', rewind: '스스로 되감기', play: '이야기 시간',
};
export const CSV_HEAD = [
  '학생', '시각', '종류', '이야기', '몇 번째', '장면', '스킬', '되감기', '별', '걸린 시간(초)', '처음 고르기(초)', '도와주세요', '시간 초과',
  '고른 것', '해 본 다른 길', '실수', '계획 별', '수습 별', '근무판 짠 횟수', '계획 때문에 생긴 일', '웃은 손님', '손님', '번 돈', '비고', '장면 id',
];
const SET = { help: { many: '도움 많이', some: '도움 보통', self: '도움 스스로' }, timer: { normal: '시간 제한 보통', slow: '시간 제한 넉넉히', off: '시간 제한 끔' } };
const planText = (plan) => BLOCKS.filter((b) => plan?.[b.id]?.length).map((b) => `${b.time} ${plan[b.id].map((t) => TASKS[t]?.label || t).join('+')}`).join(' / ');

function note(l) {
  switch (l.type) {
    case 'mini': return l.quit ? '그만하기' : taskOf(l) ? '근무판에서 직접 하기' : '';
    case 'interview': return `알맞은 대답 ${l.ok}/${l.total} · ${l.pass ? '합격' : '탈락'}`;
    case 'ask': return `${l.mode === 'chips' ? '골라서' : l.mode === 'type' ? '글자로' : '말로'} 대답${l.tries ? ` · 면접 ${l.tries}번째` : ''}`;
    // 하루를 모아 센 것은 비고에만: 미니게임·근무판 행의 숫자와 두 번 더해지지 않게
    case 'shift': return [l.hands ? `직접 한 일 ${l.hands}` : '', l.mistakes ? `실수 모두 ${l.mistakes}` : '', l.rewinds ? `미니게임 되감기 모두 ${l.rewinds}` : '', l.helps ? `근무판 도움 ${l.helps}` : '',
      l.issues ? `끝까지 남은 계획 사건 ${l.issues}` : '', l.waited ? `기다린 손님 ${l.waited}` : ''].filter(Boolean).join(' · ');
    case 'breathe': case 'breathe-self': return l.done ? '끝까지 함' : '도중에 닫음';
    case 'play': return [l.status === 'ended' ? '끝까지 함' : '도중에 나감', l.resumed ? '이어서 함' : '', SET.help[l.set?.help], SET.timer[l.set?.timer], l.set?.scan ? '자동 스캔' : ''].filter(Boolean).join(' · ');
    default: return '';
  }
}

/**
 * 고른 것. 면접에서 쓰거나 말한 대답은 '면접 답변 저장'을 켠 학생만
 * (2026-12-24 전의 틀린 대답 기록에는 대답 방법이 없어, 정해진 선택지에 있는 문장이 아니면 보이지 않게 함)
 */
function chosenText(p, l) {
  if (l.type === 'board') return planText(l.plan);
  if (l.type === 'fail' && l.chosen === 'plan') return '계획';
  const b = beatOf(l);
  if (l.chosen && b?.t === 'ask' && l.mode !== 'chips' && !p.settings?.saveInterview) {
    const chip = (b.chips || []).some((c) => c.label === l.chosen);
    return chip || String(l.chosen).startsWith('(') ? l.chosen : '(직접 한 대답)';
  }
  return l.chosen || '';
}

export function csvRows(p) {
  const sec = (ms) => (Number.isFinite(ms) ? Math.round(ms / 100) / 10 : '');
  return p.log.map((l) => {
    const shift = l.type === 'shift';
    return [
      p.name, fmtDate(l.at, { sec: true }), KIND[l.type] || l.type, epName(l.ep), l.run ?? '', sceneName(l), l.skill ? SKILLS[l.skill]?.name || '' : '',
      retries(l) ?? '', levelOf(l) || '', sec(l.ms), sec(l.firstMs), shift ? '' : l.helps ?? '', l.timeouts ?? '',
      chosenText(p, l), (l.tried || []).join(' / '), shift ? '' : l.mistakes ?? '', shift ? l.plan : '', shift ? l.handle : '', l.plans ?? '', l.planFails ?? '',
      l.smiles ?? '', l.guests ?? '', l.money ?? '', note(l), l.id ?? '',
    ];
  });
}

/** 엑셀이 글을 셈식으로 읽지 않게(=, +, -, @ 로 시작하는 별명·대답) */
const cell = (v) => {
  const t = String(v ?? '');
  return `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`;
};
export function toCSV(p) {
  return `\ufeff${[CSV_HEAD, ...csvRows(p)].map((r) => r.map(cell).join(',')).join('\r\n')}`;
}
