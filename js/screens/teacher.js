/**
 * 선생님 모드 (PIN 보호)
 *  - 학생 관리, 진행·스킬·판단 기록(되감기 횟수·걸린 시간·몇 번째 플레이), 처음과 최근 비교, 4막 근무 기록, 쉬기와 도움 요청, 아차 탐색, 기분 기록, 면접 답변
 *  - 인쇄용 보고서, CSV 저장(기록 한 줄에 한 행) — 표에 넣을 줄은 js/core/report.js, 모든 이야기 열기, 설정 잠금, LLM 연결 시험
 *  - 제작·저작권 정보(제작 및 데이터 투명성, 요청 기록, 그림 프롬프트, 음악 저작권): credits.js
 *  - 기록 파일: 학생 한 명 · 학급 전체(이 기기의 모든 학생) 저장, 여러 파일 한꺼번에 불러오기(records.js, 2026-10-17)
 *  기록은 이 기기에만 있습니다. 내보내기는 선생님이 직접 할 때만 파일로 만들어집니다.
 */

import { h } from '../core/dom.js';
import { store } from '../core/store.js';
import { nav } from '../core/nav.js';
import { runner } from '../core/runner.js';
import { ICON } from '../data/icons.js';
import { SKILLS, SKILL_ORDER, LEVELS, STANDARDS, FEELINGS } from '../data/skills.js';
import { EPISODES, ALL_OOPS, getEpisode } from '../data/episodes/index.js';
import { CONFIG, isElectron } from '../config.js';
import { llm } from '../game/llm.js';
import { tts } from '../av/tts.js';
import { ov } from '../ui/overlays.js';
import { openScreen, segmented, row } from './screen.js';
import { showCredits } from './credits.js';
import { saveRecordFile, loadRecordFiles, downloadFile, safe, today } from './records.js';
import { fmtDate, fmtSec, stars, decisionRows, playRows, compareRows, compareSummary, shiftRows, shiftSummary, supportRows, toCSV } from '../core/report.js';

function pinPad() {
  return new Promise((resolve) => {
    const scr = openScreen({ cls: 'scr-pin', title: '선생님 모드', icon: 'lock' });
    let val = '';
    const disp = h('div', { class: 'pin-disp', 'aria-live': 'polite' });
    const msg = h('p', { class: 'pin-msg', text: '선생님 번호 4자리를 눌러 주세요.' });
    const upd = () => { disp.textContent = '●'.repeat(val.length) + '○'.repeat(4 - val.length); };
    const press = (k) => {
      if (k === 'del') val = val.slice(0, -1);
      else if (val.length < 4) val += k;
      upd();
      if (val.length === 4) {
        if (store.checkPin(val)) { scr.close(); resolve(true); } else { msg.textContent = '번호가 달라요. 다시 눌러 주세요.'; val = ''; upd(); disp.classList.add('shake'); setTimeout(() => disp.classList.remove('shake'), 400); }
      }
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0'];
    scr.body.append(msg, disp, h('div', { class: 'pin-grid' }, ...keys.map((k) => h('button', { class: 'pin-key', onclick: (e) => { e.stopPropagation(); press(k); } }, k === 'del' ? '지우기' : k))),
      h('p', { class: 'pin-hint', text: `처음 번호는 ${CONFIG.DEFAULT_TEACHER_PIN} 이에요. 선생님 모드에서 바꿀 수 있어요.` }));
    upd();
  });
}

function fmtMs(ms) {
  const m = Math.round((ms || 0) / 60000);
  return m < 60 ? `${m}분` : `${Math.floor(m / 60)}시간 ${m % 60}분`;
}

const table = (head, rows, small = true) => h('table', { class: `tc-table ${small ? 'small' : ''}` },
  h('thead', {}, h('tr', {}, ...head.map((t) => h('th', { text: t })))),
  h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((t) => h('td', { text: String(t ?? '') }))))));

/** 처음과 최근: 두 번 넘게 한 장면이 어떻게 달라졌는지(그 학생 안에서만 견줌) */
function compareSection(p) {
  const rows = compareRows(p);
  const out = [h('h3', { text: '처음과 최근 (같은 장면을 다시 했을 때)' })];
  if (!rows.length) return [...out, h('p', { class: 'tc-line', text: '아직 다시 한 장면이 없어요. 한 이야기를 처음부터 다시 하면 여기에 나와요.' })];
  const s = compareSummary(rows);
  const one = (r) => `되감기 ${r.rewinds} · ${stars(r.level)}${r.ms === null ? '' : ` · ${fmtSec(r.ms)}`}`;
  return [...out,
    h('p', { class: 'tc-line', text: `다시 한 장면 ${s.n}개 · 되감기 평균 ${s.first.rewinds.toFixed(1)} → ${s.last.rewinds.toFixed(1)}번 · 별 평균 ${s.first.level.toFixed(1)} → ${s.last.level.toFixed(1)}개 · 스스로 한 번에(★★★) ${s.first.alone} → ${s.last.alone}개` }),
    table(['이야기', '장면', '해 본 횟수', '처음', '최근'], rows.map((r) => [r.ep, r.what, r.times, one(r.first), one(r.last)]))];
}

/** 4막: 근무판(계획)과 수습 */
function shiftSection(p) {
  const rows = shiftRows(p);
  if (!rows.length) return [];
  const s = shiftSummary(rows);
  const q = (v) => (v === null ? '-' : v);
  return [
    h('h3', { text: '근무판 기록 (4막 · 매일 매일 카페 생활)' }),
    h('p', { class: 'tc-line', text: `계획 때문에 생긴 일 없이 끝낸 날 ${s.clean} / ${s.n}일${s.known ? ` · 도움도 고치기도 없이 처음 짠 근무판 그대로 끝낸 날 ${s.alone} / ${s.known}일${s.known < s.n ? '(새 기록부터 셈)' : ''}` : ''}` }),
    table(['날짜', '이야기', '몇 번째', '근무판 짠 횟수', '도움', '계획 때문에 생긴 일', '계획 별', '직접 한 일', '실수', '수습 별', '웃은 손님'],
      rows.map((r) => [fmtDate(r.at), r.ep, r.run, q(r.plans), q(r.helps), q(r.planFails), stars(r.plan), q(r.hands), q(r.mistakes), stars(r.handle), `${r.smiles} / ${r.guests}`]))];
}

function report(p) {
  const st = p.stamps || {};
  const done = EPISODES.filter((e) => p.progress.done[e.id]);
  const rows = decisionRows(p);
  const plays = playRows(p);
  const got = new Set(p.oops || []);
  const fl = Object.fromEntries(FEELINGS.map((f) => [f.id, f.label]));
  const std = new Set(SKILL_ORDER.flatMap((k) => SKILLS[k].std));

  return h('div', { class: 'tc-report' },
    h('h2', { text: `${p.name} 학생 기록` }),
    h('p', { class: 'tc-meta', text: `완료한 이야기 ${done.length} / ${EPISODES.length} · 플레이 시간 ${fmtMs(p.playMs)} · 마지막 활동 ${fmtDate(p.updatedAt)}` }),
    h('h3', { text: '스킬별 도장 (별 = 가장 좋은 기록)' }),
    h('table', { class: 'tc-table' },
      h('thead', {}, h('tr', {}, ...['스킬', '별', '단계', '횟수', '연계 성취기준'].map((t) => h('th', { text: t })))),
      h('tbody', {}, ...SKILL_ORDER.map((k) => {
        const s = st[k];
        return h('tr', {}, h('td', { text: SKILLS[k].name }), h('td', { text: (s && stars(s.best)) || '-' }),
          h('td', { text: LEVELS[s?.best]?.short || '-' }), h('td', { text: s ? String(s.count) : '0' }), h('td', { text: SKILLS[k].std.join(' ') }));
      }))),
    plays.length ? h('h3', { text: '이야기마다 (시작 = 처음부터 시작한 횟수)' }) : null,
    plays.length ? table(['이야기', '제목', '시작', '마침', '걸린 시간', '마지막으로 마친 때'], plays.map((r) => [r.ep, r.title, r.starts, r.done, r.time, fmtDate(r.at)])) : null,
    ...compareSection(p),
    ...shiftSection(p),
    h('h3', { text: '쉬기와 도움 요청' }),
    table(['행동', '횟수', '이야기'], supportRows(p).map((r) => [r.name, r.n, r.where])),
    h('h3', { text: '판단 기록 (되감기 = 다시 시도한 횟수)' }),
    rows.length
      ? table(['날짜', '이야기', '몇 번째', '장면', '스킬', '되감기', '별', '걸린 시간', '해 본 다른 길', '비고'],
        rows.map((r) => [fmtDate(r.at), r.ep, r.run, r.what, r.skill, r.rewinds, stars(r.level), r.time, r.tried, r.extra]))
      : h('p', { text: '아직 기록이 없어요.' }),
    h('h3', { text: `아차 노트 (실패 결과 탐색) ${ALL_OOPS.filter((o) => got.has(o.id)).length} / ${ALL_OOPS.length}` }),
    h('ul', { class: 'tc-oops' }, ...ALL_OOPS.filter((o) => got.has(o.id)).map((o) => h('li', { text: `[${getEpisode(o.ep)?.label || o.ep}] ${o.title}` }))),
    h('h3', { text: '기분 기록' }),
    h('ul', { class: 'tc-feel' }, ...(p.diary || []).map((d) => h('li', { text: `${getEpisode(d.ep)?.label || d.ep}: 연우 ${fl[d.feeling] || '-'} / 학생 ${fl[d.myFeeling] || '고르지 않음'}` }))),
    (p.interview || []).length ? h('h3', { text: '면접 답변 (저장 허용 시)' }) : null,
    (p.interview || []).length ? h('ul', { class: 'tc-iv' }, ...p.interview.map((iv) => h('li', { text: `${iv.q} → ${iv.answer} (${iv.mode})` }))) : null,
    h('h3', { text: '연계 성취기준 (2022 개정 특수교육 기본교육과정 고등학교 진로와 직업)' }),
    h('ul', { class: 'tc-std' }, ...[...std].sort().map((c) => h('li', { text: `${c} ${STANDARDS[c] || ''}` }))));
}

function printReport(p) {
  const area = h('div', { class: 'print-area' }, report(p));
  document.body.append(area);
  document.body.classList.add('printing');
  setTimeout(() => {
    window.print();
    setTimeout(() => { area.remove(); document.body.classList.remove('printing'); }, 500);
  }, 100);
}

function dashboard() {
  let reload = false;
  const scr = openScreen({ cls: 'scr-teacher', title: '선생님 모드', icon: 'teacher', onClose: () => { if (reload && !runner.isRunning()) nav.go('title'); } });
  const side = h('aside', { class: 'tc-side' });
  const main = h('div', { class: 'tc-main' });
  let selId = store.active()?.id || store.profiles()[0]?.id || null;

  const renderSide = () => {
    side.replaceChildren(
      h('h3', { text: '학생' }),
      ...store.profiles().map((p) => h('button', { class: `tc-stu ${p.id === selId ? 'on' : ''}`, onclick: (e) => { e.stopPropagation(); selId = p.id; renderAll(); } },
        h('b', { text: p.name }), h('small', { text: `완료 ${Object.keys(p.progress.done).length}/${EPISODES.length}` }))),
      h('button', {
        class: 'btn btn-soft',
        onclick: async (e) => {
          e.stopPropagation();
          const name = await ov.prompt({ text: '새 학생의 별명을 써 주세요. 본명 대신 별명을 권해요.', placeholder: '예: 별빛' });
          if (name) { const cur = store.active()?.id; const p = store.createProfile(name); selId = p.id; if (cur) store.selectProfile(cur); reload = true; renderAll(); }
        },
      }, h('i', { html: ICON('star') }), h('span', { text: '학생 추가' })),
      h('p', { class: 'tc-side-note', text: '본명 대신 별명을 권해요. 누구의 별명인지는 선생님 명부에 따로 적어 두세요.' }),
      h('h3', { text: '기록 파일' }),
      h('div', { class: 'tc-file-btns' },
        h('button', {
          class: 'btn btn-soft',
          onclick: (e) => {
            e.stopPropagation();
            if (!saveRecordFile()) ov.toast('저장할 학생이 없어요', 'idcard');
          },
        }, h('i', { html: ICON('file_save') }), h('span', { text: '학급 전체 저장' })),
        h('button', {
          class: 'btn btn-soft',
          onclick: async (e) => {
            e.stopPropagation();
            const r = await loadRecordFiles({ multiple: true });
            if (!r) return;
            if (!store.profile(selId)) selId = r.ids[0];
            reload = true;
            renderAll();
          },
        }, h('i', { html: ICON('file_load') }), h('span', { text: '기록 파일 불러오기' }))),
      h('p', {
        class: 'tc-side-note',
        text: isElectron()
          ? '기록은 이 컴퓨터에만 있어요. 다른 컴퓨터로 옮기거나 보관할 때 파일로 저장하세요. 같은 학생은 두 기록을 합쳐요.'
          : '웹판은 기록이 이 브라우저에만 남아요. 수업이 끝나면 파일로 저장해 USB나 학교 드라이브에 두세요. 같은 학생은 두 기록을 합쳐요.',
      }),
      h('h3', { text: '전체 설정' }),
      h('button', {
        class: 'btn btn-soft',
        onclick: async (e) => {
          e.stopPropagation();
          const pin = await ov.prompt({ text: '새 선생님 번호 (숫자 4자리)', placeholder: '0000' });
          if (pin && /^\d{4}$/.test(pin)) { store.setPin(pin); ov.toast('선생님 번호를 바꿨어요', 'lock'); }
          else if (pin) ov.toast('숫자 4자리로 써 주세요', 'lock');
        },
      }, h('i', { html: ICON('lock') }), h('span', { text: '번호 바꾸기' })),
      h('h3', { text: '프로그램 정보' }),
      h('button', { class: 'btn btn-soft', onclick: (e) => { e.stopPropagation(); showCredits(); } },
        h('i', { html: ICON('contract') }), h('span', { text: '제작·저작권 정보' })));
  };

  const renderMain = () => {
    const p = store.profile(selId);
    if (!p) { main.replaceChildren(h('p', { text: '학생이 없어요. [학생 추가]를 눌러 주세요.' })); return; }
    const llmCfg = { ...CONFIG.LLM, ...store.llmConfig() };
    const modelIn = h('input', { class: 'tc-in', value: llmCfg.MODEL_NAME, 'aria-label': '모델 이름' });
    const urlIn = h('input', { class: 'tc-in', value: llmCfg.OLLAMA_ENDPOINT, 'aria-label': 'LLM 주소' });
    const llmMsg = h('span', { class: 'tc-llm-msg' });
    const active = store.active()?.id === p.id;

    main.replaceChildren(
      h('div', { class: 'tc-actions' },
        h('button', { class: 'btn btn-red', onclick: (e) => { e.stopPropagation(); printReport(p); } }, h('i', { html: ICON('note') }), h('span', { text: '보고서 인쇄' })),
        h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); downloadFile(`마일스톤_${safe(p.name)}_${today()}.csv`, toCSV(p), 'text/csv;charset=utf-8'); } }, h('i', { html: ICON('checklist') }), h('span', { text: 'CSV로 저장' })),
        h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); saveRecordFile([p.id]); } }, h('i', { html: ICON('file_save') }), h('span', { text: '기록 파일로 저장' })),
        h('button', { class: 'btn', onclick: (e) => { e.stopPropagation(); store.selectProfile(p.id); reload = true; ov.toast(`${p.name} 학생으로 바꿨어요`, 'idcard'); renderAll(); } }, h('i', { html: ICON('idcard') }), h('span', { text: active ? '지금 하는 학생' : '이 학생으로 하기' }))),
      row('모든 이야기 열기', segmented([[false, '순서대로'], [true, '모두 열기']], Boolean(p.progress.unlockedAll), (v) => store.setUnlockedAll(p.id, v)), '수업에서 원하는 에피소드로 바로 갈 수 있어요.'),
      row('설정 잠그기', segmented([[false, '학생이 바꿀 수 있음'], [true, '잠금']], Boolean(p.settingsLocked), (v) => store.setSettingsLocked(p.id, v))),
      row('면접 답변 저장', segmented([[false, '저장 안 함'], [true, '저장']], Boolean(p.settings.saveInterview), (v) => { p.settings.saveInterview = v; store.saveNow(); }), '학생이 쓰거나 말한 대답을 이 기기에 저장해 보고서에 보여 줘요.'),
      report(p),
      h('h3', { text: '로컬 LLM 면접관 (Ollama)' }),
      h('div', { class: 'tc-llm' }, modelIn, urlIn,
        h('button', {
          class: 'btn', onclick: async (e) => {
            e.stopPropagation();
            store.setLlmConfig({ MODEL_NAME: modelIn.value.trim(), OLLAMA_ENDPOINT: urlIn.value.trim() });
            llmMsg.textContent = '확인 중…';
            const r = await llm.test();
            llmMsg.textContent = r.ok ? `연결됨 (${r.ms}ms): ${r.sample}` : '연결 안 됨: 규칙 기반 면접관으로 진행돼요.';
          },
        }, h('span', { text: '저장하고 연결 시험' })), llmMsg),
      h('p', { class: 'tc-note', text: `음성 파일 ${tts.fileCount()}줄 준비됨 (없는 줄은 브라우저 음성으로 읽어요). 기록은 이 기기에만 저장돼요.` }),
      h('div', { class: 'tc-danger' },
        h('button', { class: 'btn btn-soft', onclick: async (e) => { e.stopPropagation(); if (await ov.confirm({ text: `${p.name} 학생의 진행 기록을 모두 지울까요? 되돌릴 수 없어요.`, yes: '지우기', no: '취소' })) { store.resetProgress(p.id); reload = true; renderAll(); } } }, h('span', { text: '진행 기록 지우기' })),
        h('button', { class: 'btn btn-soft', onclick: async (e) => { e.stopPropagation(); if (await ov.confirm({ text: `${p.name} 학생을 목록에서 지울까요? 되돌릴 수 없어요.`, yes: '지우기', no: '취소' })) { store.deleteProfile(p.id); selId = store.profiles()[0]?.id || null; reload = true; renderAll(); } } }, h('span', { text: '학생 지우기' }))));
  };

  const renderAll = () => { renderSide(); renderMain(); };
  scr.body.append(h('div', { class: 'tc-wrap' }, side, main));
  renderAll();
  return scr;
}

export async function showTeacher() {
  const ok = await pinPad();
  if (ok) dashboard();
}
